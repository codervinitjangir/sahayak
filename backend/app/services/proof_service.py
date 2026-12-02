"""Sahayak Proof (ADR-063): the rider's live code inside the mechanic's photo.

The rider's phone shows a QR that changes every 30 seconds. The mechanic takes
a photo with that QR and the vehicle in one frame, once before the work and once
after. The server reads the QR; a code that is old, used, from another job or
from another step is refused. A fleet job with proof switched on cannot be
completed until both photos are accepted, or the manager continues without
proof, which marks the job NOT PROVEN for good.

What this does not prove: that the rider and mechanic are not working together,
that the number plate in the picture is right, or that a hidden part was fixed.
"""
import asyncio
import hashlib
import logging
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import fleet_repository as repo
from app.repositories import job_repository
from app.schemas.fleet import JobProofResponse, ProofAttemptItem, ProofCodeResponse, ProofPhotoResponse
from app.services import fleet_service
from app.services.auth_service import Identity
from app.utils import rate_limit, storage
from app.utils.errors import AppError, ConflictError, ErrorCode, ForbiddenError, InternalError, NotFoundError
from app.utils.logging import log_event

PREFIX = "SHK1."
ROTATE_S = 30            # a new code this often
UPLOAD_GRACE_S = 45      # after its 30 s, time left to send the photo
TOO_CLOSE = 0.5          # the QR may not fill more than half the photo
REUSE_DISTANCE = 4       # of 64 bits
KEEP_CODES = timedelta(hours=1)
PHOTO_MAX_BYTES = 5 * 1024 * 1024
MAX_TRIES_PER_JOB = 40
CODES_PER_MINUTE = 20
PHOTOS_PER_MINUTE = 12

CODE_STATUSES = ("partner_en_route", "in_progress")
OVERRIDE_STATUSES = ("assigned", "partner_en_route", "in_progress")
STAGES = ("before", "after")

MESSAGES = {
    "ACCEPTED": "Photo accepted.",
    "BAD_IMAGE": "This file is not a usable photo. Take it again.",
    "NO_CODE": "No live code found in the photo. Keep the rider's whole phone screen and the vehicle in the frame.",
    "MANY_CODES": "More than one live code is in the photo. Show one phone only.",
    "UNKNOWN_CODE": "This code was not made by Sahayak.",
    "WRONG_JOB": "This code belongs to another job.",
    "WRONG_STAGE": "This code is from another step of the job. Use the one on the rider's screen now.",
    "USED_CODE": "This code was already used. Take a new photo with the new code.",
    "EXPIRED_CODE": "This photo is too old. Take a new photo and send it at once.",
    "TOO_CLOSE": "Too close. Step back so the vehicle is in the photo too.",
}
WARN_DIGITAL = "Looks like a screenshot, not a camera photo."
WARN_REUSED = "Looks like a photo from another job."

# One photo is decoded at a time, so a burst cannot use up the server's memory.
_decode_gate: Optional[asyncio.Semaphore] = None


def _gate() -> asyncio.Semaphore:
    global _decode_gate
    if _decode_gate is None:
        _decode_gate = asyncio.Semaphore(1)
    return _decode_gate


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


# --- pure rules --------------------------------------------------------------------

def counting(attempts, stage: str, partner_id=None):
    """The accepted photo that stands for a step, or None. A photo by a partner
    who was replaced does not count for the new one."""
    for a in attempts:
        if a.stage == stage and a.result == "ACCEPTED" and a.review != "rejected" and partner_id in (None, a.partner_id):
            return a
    return None


def next_stage(attempts, partner_id=None) -> Optional[str]:
    return next((s for s in STAGES if counting(attempts, s, partner_id) is None), None)


def state_of(*, status: str, required: bool, overridden: bool, attempts, partner_id=None) -> str:
    """`attempts` of one job. Looking back at a finished job, the partner who
    finished it is the one whose two photos count."""
    if not fleet_service.proof_enabled() or not required:
        return "not_required"
    if overridden:
        return "not_proven"
    if partner_id is not None:
        holders = [partner_id]
    else:
        holders = list({a.partner_id for a in attempts}) or [None]
    best = "waiting"
    for h in holders:
        pair = [counting(attempts, s, h) for s in STAGES]
        if all(p is not None and p.review in ("none", "ok") for p in pair):
            return "proven"
        if any(p is not None and p.review == "pending" for p in pair):
            best = "needs_review"
    if status == "completed":
        return "not_proven"
    if status in ("cancelled", "no_match_found"):
        return "not_required"
    return best


def judge(photo, *, code, stage: str, job_id: uuid.UUID, at: datetime) -> str:
    """The verdict on a decoded photo. `code` is the stored row its QR points to, or None."""
    if not photo.codes:
        return "NO_CODE"
    if len({c.text for c in photo.codes}) > 1:
        return "MANY_CODES"
    if code is None:
        return "UNKNOWN_CODE"
    if code.job_id != job_id:
        return "WRONG_JOB"
    if code.used_at is not None:
        return "USED_CODE"
    if code.stage != stage:
        return "WRONG_STAGE"
    if code.expires_at < at:
        return "EXPIRED_CODE"
    if max(c.share for c in photo.codes) > TOO_CLOSE:
        return "TOO_CLOSE"
    return "ACCEPTED"


# --- reading -----------------------------------------------------------------------

def _item(a) -> ProofAttemptItem:
    return ProofAttemptItem(
        id=a.id, stage=a.stage, result=a.result, message=MESSAGES.get(a.result, "Refused."),
        warnings=list(a.warnings or []), review=a.review, review_note=a.review_note,
        photo_id=a.photo_id, sha256=a.sha256, created_at=a.created_at)


async def _job_or_404(db: AsyncSession, job_id: uuid.UUID, *, lock: bool = False):
    job = await (job_repository.get_job_by_id_for_update(db, job_id) if lock
                 else job_repository.get_job_by_id(db, job_id))
    if job is None:
        await db.rollback()
        raise NotFoundError(ErrorCode.JOB_NOT_FOUND, "Job not found")
    return job


async def _holder(db: AsyncSession, job_id: uuid.UUID):
    a = await job_repository.get_responsible_assignment(db, job_id)
    return a.partner_id if a is not None else None


async def _view(db: AsyncSession, job, link, viewer: str) -> JobProofResponse:
    if link is None or not link.proof_required or not fleet_service.proof_enabled():
        return JobProofResponse(job_id=job.id, required=False, state="not_required", viewer=viewer)
    holder = await _holder(db, job.id)
    attempts = await repo.list_attempts(db, [job.id])
    live = job.status not in ("completed", "cancelled", "no_match_found")
    # With no partner there is nobody to send a photo, so there is no next step.
    stage = next_stage(attempts, holder) if live and holder is not None and link.override_at is None else None
    fleet = await repo.get_fleet(db, link.fleet_id)
    return JobProofResponse(
        job_id=job.id, required=True, viewer=viewer, fleet_name=fleet.name if fleet else None,
        state=state_of(status=job.status, required=True, overridden=link.override_at is not None,
                       attempts=attempts, partner_id=holder),
        next_stage=stage, can_send_now=stage is not None and _open(job.status, stage),
        attempts=[_item(a) for a in attempts],
        override_reason=link.override_reason, override_at=link.override_at)


def _open(status: str, stage: str) -> bool:
    return status == "in_progress" or (stage == "before" and status in CODE_STATUSES)


async def get_proof(db: AsyncSession, job_id: uuid.UUID, identity: Identity) -> JobProofResponse:
    from app.services.job_safeguard_service import _viewer_or_404

    job = await _job_or_404(db, job_id)
    viewer = await _viewer_or_404(db, job, identity)
    return await _view(db, job, await fleet_service.active_fleet_job(db, job_id), viewer)


# --- the rider's code ----------------------------------------------------------------

async def issue_code(db: AsyncSession, job_id: uuid.UUID, user_id: uuid.UUID) -> ProofCodeResponse:
    """Only the rider's own login ever receives a code. The mechanic has to
    photograph it off the rider's screen."""
    await rate_limit.check("proof-code", str(user_id), CODES_PER_MINUTE)
    job = await _job_or_404(db, job_id)
    if job.user_id != user_id:
        raise NotFoundError(ErrorCode.JOB_NOT_FOUND, "Job not found")
    view = await _view(db, job, await fleet_service.active_fleet_job(db, job_id), "owner")
    if not view.can_send_now:
        raise ConflictError(ErrorCode.PROOF_NOT_OPEN, "No photo is needed right now.")
    from app.utils import proof_vision

    code, now = PREFIX + secrets.token_urlsafe(16), _now()
    qr = proof_vision.qr_data_uri(code)
    try:
        await repo.delete_old_codes(db, job.id, issued_before=now - KEEP_CODES)
        await repo.add_code(db, job_id=job.id, stage=view.next_stage, code_hash=_hash(code), issued_at=now,
                            expires_at=now + timedelta(seconds=ROTATE_S + UPLOAD_GRACE_S))
        await db.commit()
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not make a code") from exc
    return ProofCodeResponse(stage=view.next_stage, qr=qr, refresh_in=ROTATE_S)


# --- the mechanic's photo --------------------------------------------------------------

async def _partner_job(db: AsyncSession, job_id: uuid.UUID, partner_id: uuid.UUID, *, lock: bool = False):
    """(job, link, attempts) for the assigned partner, with the step still open."""
    job = await _job_or_404(db, job_id, lock=lock)
    if await _holder(db, job_id) != partner_id:
        await db.rollback()
        raise ForbiddenError(ErrorCode.FORBIDDEN, "You are not the partner assigned to this job")
    link = await fleet_service.active_fleet_job(db, job_id)
    if link is None or not link.proof_required or not fleet_service.proof_enabled() or link.override_at is not None:
        await db.rollback()
        raise ConflictError(ErrorCode.PROOF_NOT_OPEN, "No photo is needed on this job.")
    return job, link, await repo.list_attempts(db, [job_id])


def _check_step(status: str, stage: str, attempts, partner_id) -> None:
    if next_stage(attempts, partner_id) != stage or not _open(status, stage):
        raise ConflictError(
            ErrorCode.PROOF_NOT_OPEN,
            "Enter the rider's start code first, then take the after photo." if stage == "after" and status != "in_progress"
            else "This step is not open. Refresh the page.")


async def _warnings(db: AsyncSession, photo, fleet_id: uuid.UUID, job_id: uuid.UUID) -> list[str]:
    from app.utils import proof_vision

    out = [WARN_DIGITAL] if photo.digital else []
    for sha, fp in await repo.earlier_fingerprints(db, fleet_id, job_id):
        if sha == photo.sha256 or (fp and photo.fingerprint
                                   and proof_vision.distance(fp, photo.fingerprint) <= REUSE_DISTANCE):
            out.append(WARN_REUSED)
            break
    return out


async def send_photo(db: AsyncSession, job_id: uuid.UUID, partner_id: uuid.UUID, stage: str, data: bytes,
                     received_at: datetime) -> ProofPhotoResponse:
    """Check one photo. A refusal is an answer, not an error: it is recorded and
    returned with the reason, so the manager sees every try."""
    from app.utils import proof_vision

    await rate_limit.check("proof-photo", str(partner_id), PHOTOS_PER_MINUTE)
    job, link, attempts = await _partner_job(db, job_id, partner_id)
    _check_step(job.status, stage, attempts, partner_id)
    if len(attempts) >= MAX_TRIES_PER_JOB:
        raise ConflictError(ErrorCode.PROOF_TOO_MANY_TRIES, "Too many tries. Ask the fleet manager to continue without proof.")
    fleet_id = link.fleet_id
    await db.rollback()          # release the connection while the photo is decoded

    photo = None
    try:
        async with _gate():
            photo = await asyncio.to_thread(proof_vision.analyse, data, PREFIX)
    except proof_vision.BadImage:
        pass
    code = await repo.get_code(db, _hash(photo.codes[0].text)) if photo and photo.codes else None
    verdict = "BAD_IMAGE" if photo is None else judge(photo, code=code, stage=stage, job_id=job_id, at=received_at)
    code_id = code.id if code is not None else None
    await db.rollback()

    photo_id, path = uuid.uuid4(), None
    if verdict == "ACCEPTED":
        path = f"jobs/{job_id}/{photo_id}.jpg"
        try:
            await storage.upload(path, photo.jpeg, "image/jpeg")
        except storage.StorageError as exc:
            log_event("proof_storage_unavailable", level=logging.ERROR, error_type=type(exc).__name__)
            raise AppError(503, ErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
                           "Photo storage is not available right now. Take the photo again in a minute.") from exc

    try:
        # Under the job lock: a completion, a swap of partner or an override that
        # happened while the photo was read is seen here, and only one photo wins.
        job, link, attempts = await _partner_job(db, job_id, partner_id, lock=True)
        _check_step(job.status, stage, attempts, partner_id)
        if verdict == "ACCEPTED" and not await repo.consume_code(db, code_id, at=received_at):
            verdict = "USED_CODE"
        warnings = await _warnings(db, photo, fleet_id, job_id) if verdict == "ACCEPTED" else []
        fields: dict = dict(id=uuid.uuid4(), job_id=job_id, partner_id=partner_id, stage=stage, result=verdict,
                            warnings=warnings, review="pending" if warnings else "none", created_at=_now())
        if verdict == "ACCEPTED":
            await repo.add_photo_row(db, photo_id=photo_id, job_id=job_id, partner_id=partner_id, stage=stage,
                                     path=path, at=fields["created_at"])
            fields.update(photo_id=photo_id, sha256=photo.sha256, fingerprint=photo.fingerprint or None)
        row = await repo.add_attempt(db, **fields)
        if warnings:
            await fleet_service.tell_managers(db, fleet_id, "fleet_proof_review")
        item = _item(row)
        await db.commit()
    except AppError:
        await db.rollback()
        await _discard(path)
        raise
    except IntegrityError as exc:
        await db.rollback()
        await _discard(path)
        raise ConflictError(ErrorCode.PROOF_NOT_OPEN, "This step is not open. Refresh the page.") from exc
    except SQLAlchemyError as exc:
        await db.rollback()
        await _discard(path)
        raise InternalError("Could not save the photo") from exc
    if verdict != "ACCEPTED":
        await _discard(path)
    log_event("proof_photo", job_id=str(job_id), stage=stage, result=verdict, warnings=len(warnings), outcome="success")
    job = await _job_or_404(db, job_id)
    view = await _view(db, job, await fleet_service.active_fleet_job(db, job_id), "partner")
    return ProofPhotoResponse(accepted=verdict == "ACCEPTED", attempt=item, proof=view)


async def _discard(path: Optional[str]) -> None:
    """A stored file that ended up not counting. Best effort."""
    if path is None:
        return
    try:
        await storage.delete_objects([path])
    except storage.StorageError as exc:
        log_event("proof_photo_orphan", level=logging.WARNING, error_type=type(exc).__name__)


# --- the manager ---------------------------------------------------------------------

async def _managed_job(db: AsyncSession, job_id: uuid.UUID, identity: Identity):
    job = await _job_or_404(db, job_id, lock=True)
    if not await fleet_service.manages_job(db, job_id, identity):
        await db.rollback()
        raise NotFoundError(ErrorCode.JOB_NOT_FOUND, "Job not found")
    return job, await repo.get_fleet_job(db, job_id)


async def review(db: AsyncSession, job_id: uuid.UUID, attempt_id: uuid.UUID, identity: Identity,
                 *, ok: bool, note: Optional[str]) -> JobProofResponse:
    """Answer a warning. Not after the job ended: the record is closed then."""
    job, link = await _managed_job(db, job_id, identity)
    row = await repo.get_attempt(db, job_id, attempt_id)
    if row is None:
        await db.rollback()
        raise NotFoundError(ErrorCode.PROOF_ATTEMPT_NOT_FOUND, "Photo not found")
    if row.review != "pending" or job.status in ("completed", "cancelled"):
        await db.rollback()
        raise ConflictError(ErrorCode.PROOF_NOT_OPEN, "This photo does not need an answer.")
    await repo.set_review(db, row, review="ok" if ok else "rejected", note=(note or "").strip() or None,
                          by=identity.local_id, at=_now())
    await db.commit()
    log_event("proof_reviewed", job_id=str(job_id), ok=ok, outcome="success")
    return await get_proof(db, job_id, identity)


async def override(db: AsyncSession, job_id: uuid.UUID, identity: Identity, reason: str) -> JobProofResponse:
    """Continue without proof, so nobody is left stranded by a broken phone or no
    signal. The job says NOT PROVEN from then on; there is no undo."""
    job, link = await _managed_job(db, job_id, identity)
    if not link.proof_required or not fleet_service.proof_enabled() or link.override_at is not None \
            or job.status not in OVERRIDE_STATUSES:
        await db.rollback()
        raise ConflictError(ErrorCode.PROOF_NOT_OPEN, "This job is not waiting for proof.")
    await repo.set_override(db, link, reason=reason, by=identity.local_id, at=_now())
    await db.commit()
    log_event("proof_overridden", job_id=str(job_id), user_id=str(identity.local_id), outcome="success")
    return await get_proof(db, job_id, identity)


# --- the completion gate (called under the job lock) ------------------------------------

async def check_completion(db: AsyncSession, job) -> None:
    if not fleet_service.proof_enabled():
        return
    link = await fleet_service.active_fleet_job(db, job.id)
    if link is None or not link.proof_required or link.override_at is not None:
        return
    attempts = await repo.list_attempts(db, [job.id])
    holder = await _holder(db, job.id)
    if state_of(status=job.status, required=True, overridden=False, attempts=attempts, partner_id=holder) == "proven":
        return
    stage = next_stage(attempts, holder)
    raise ConflictError(
        ErrorCode.PROOF_REQUIRED,
        f"Fleet job: the {stage} photo with the rider's live code is missing. Send it from the Sahayak website, "
        "or ask the fleet manager to continue without proof." if stage else
        "Fleet job: the manager must look at a proof photo first.")
