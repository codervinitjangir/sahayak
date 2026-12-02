"""Rental hand-over (ADR-067): the rental owner's photo when a vehicle is handed
out and when it comes back, with the rider's live code inside it.

It answers "what did the vehicle look like when it changed hands?" so a damage
or deposit fight has a record neither side made alone. The code rules are
Sahayak Proof's (ADR-063): a QR on the rider's phone that changes every 30 s,
works once, and only for this hand-over. The manager takes the photo; the
rider's phone is the check, so the manager cannot make a record without the
rider being there, and the rider cannot deny being there.

What it does not prove: that a scratch in the photo is new, or that the two
were not working together. It is a timed, two-party photo, not an inspection.

Needs FLEET_ENABLED and FLEET_PROOF_ENABLED (it uses the same photo reader).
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

from app.models.fleet import FleetHandover
from app.repositories import fleet_repository as repo
from app.repositories import vehicle_repository
from app.schemas.fleet import (
    HandoverCodeResponse,
    HandoverItem,
    HandoverList,
    HandoverPhotoResponse,
    HandoverPhotoUrl,
)
from app.services import fleet_service, proof_service
from app.services.auth_service import Identity
from app.utils import rate_limit, storage
from app.utils.errors import (
    AppError,
    ConflictError,
    ErrorCode,
    ForbiddenError,
    InternalError,
    NotFoundError,
)
from app.utils.logging import log_event

PREFIX = "SHH1."                  # not SHK1.: a job code can never pass as a hand-over code
MAX_TRIES = 20
PHOTO_RETENTION = timedelta(days=90)

MESSAGES = {**proof_service.MESSAGES,
            "WRONG_HANDOVER": "This code belongs to another hand-over.",
            "NO_CODE": "No live code found in the photo. Keep the rider's whole phone screen and the vehicle in the frame."}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def _require() -> None:
    fleet_service._require_enabled()
    if not fleet_service.proof_enabled():
        raise NotFoundError(ErrorCode.FLEET_DISABLED, "Hand-over photos are not available yet.")


# --- pure rules --------------------------------------------------------------------

def judge(photo, *, code, handover_id: uuid.UUID, at: datetime) -> str:
    """The verdict on a decoded photo. `code` is the stored row its QR points to, or None."""
    if not photo.codes:
        return "NO_CODE"
    if len({c.text for c in photo.codes}) > 1:
        return "MANY_CODES"
    if code is None:
        return "UNKNOWN_CODE"
    if code.handover_id != handover_id:
        return "WRONG_HANDOVER"
    if code.used_at is not None:
        return "USED_CODE"
    if code.expires_at < at:
        return "EXPIRED_CODE"
    if max(c.share for c in photo.codes) > proof_service.TOO_CLOSE:
        return "TOO_CLOSE"
    return "ACCEPTED"


def item(h: FleetHandover, rider_name: str, viewer: str) -> HandoverItem:
    return HandoverItem(
        id=h.id, member_id=h.member_id, rider_name=rider_name, vehicle_id=h.vehicle_id,
        vehicle_number=h.vehicle_number, direction=h.direction, state=h.state, started_at=h.started_at,
        done_at=h.done_at, odometer_km=h.odometer_km, note=h.note, warnings=list(h.warnings or []),
        tries=h.tries, has_photo=h.photo_path is not None, viewer=viewer,
        can_show_code=viewer == "rider" and h.state == "open")


# --- who may touch a hand-over ------------------------------------------------------

async def _manager(db: AsyncSession, user_id: uuid.UUID):
    _require()
    return await fleet_service._membership_or_404(db, user_id, manager=True)


async def _as_manager(db: AsyncSession, handover_id: uuid.UUID, user_id: uuid.UUID, *, lock: bool = False):
    me = await _manager(db, user_id)
    h = await repo.get_handover(db, handover_id, for_update=lock)
    if h is None or h.fleet_id != me.fleet_id:
        await db.rollback()
        raise NotFoundError(ErrorCode.HANDOVER_NOT_FOUND, "Hand-over not found")
    return me, h


def _must_be_open(h: FleetHandover) -> None:
    if h.state != "open":
        raise ConflictError(ErrorCode.HANDOVER_NOT_OPEN,
                            "This hand-over is already finished." if h.state == "done" else "This hand-over was cancelled.")


async def _rider_name(db: AsyncSession, user_id: uuid.UUID) -> str:
    from app.repositories import user_repository

    user = await user_repository.get_user_by_id(db, user_id)
    return (user.name if user and user.deleted_at is None else None) or "Former rider"


# --- the manager starts, lists, cancels ------------------------------------------------

async def start(db: AsyncSession, user_id: uuid.UUID, member_id: uuid.UUID, direction: str) -> HandoverItem:
    _require()
    fleet, me = await fleet_service._locked_fleet(db, user_id, manager=True)
    target = await fleet_service._target(db, fleet, member_id)
    if target.user_id == user_id:
        await db.rollback()
        raise ForbiddenError(ErrorCode.FORBIDDEN, "The rider's own phone must show the code. Pick the rider, not yourself.")
    if target.vehicle_id is None:
        await db.rollback()
        raise ConflictError(ErrorCode.HANDOVER_NO_VEHICLE, "This person has no fleet vehicle set. Ask them to pick one first.")
    vehicle = await vehicle_repository.get_vehicle_by_id(db, target.vehicle_id)
    if vehicle is None:
        await db.rollback()
        raise ConflictError(ErrorCode.HANDOVER_NO_VEHICLE, "This person has no fleet vehicle set. Ask them to pick one first.")
    try:
        h = await repo.add_handover(
            db, fleet_id=fleet.id, member_id=target.id, rider_user_id=target.user_id, vehicle_id=vehicle.id,
            vehicle_number=vehicle.vehicle_number, direction=direction, state="open", started_by=user_id,
            started_at=_now(), tries=0, warnings=[])
        out = item(h, await _rider_name(db, target.user_id), "manager")
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ConflictError(ErrorCode.HANDOVER_ALREADY_OPEN,
                            "This person already has an open hand-over. Finish or cancel it first.") from exc
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not start the hand-over") from exc
    log_event("handover_started", fleet_id=str(fleet.id), direction=direction, outcome="success")
    return out


async def list_mine(db: AsyncSession, user_id: uuid.UUID, *, open_only: bool, limit: int) -> HandoverList:
    """A manager sees the fleet's hand-overs; a rider sees their own."""
    fleet_service._require_enabled()
    member = await fleet_service._membership_or_404(db, user_id)
    if member.role == "manager":
        rows = await repo.list_handovers(db, fleet_id=member.fleet_id, open_only=open_only, limit=limit)
        items = [item(h, name, "manager") for h, name in rows]
    else:
        rows = await repo.list_handovers(db, fleet_id=member.fleet_id, rider_user_id=user_id,
                                         open_only=open_only, limit=limit)
        items = [item(h, name, "rider") for h, name in rows]
    return HandoverList(items=items, proof_enabled=fleet_service.proof_enabled())


async def cancel(db: AsyncSession, handover_id: uuid.UUID, user_id: uuid.UUID) -> HandoverItem:
    me, h = await _as_manager(db, handover_id, user_id, lock=True)
    try:
        _must_be_open(h)
    except ConflictError:
        await db.rollback()
        raise
    h.state = "cancelled"
    await db.flush()
    out = item(h, await _rider_name(db, h.rider_user_id), "manager")
    await db.commit()
    log_event("handover_cancelled", fleet_id=str(me.fleet_id), outcome="success")
    return out


# --- the rider's code ----------------------------------------------------------------

async def issue_code(db: AsyncSession, handover_id: uuid.UUID, user_id: uuid.UUID) -> HandoverCodeResponse:
    """Only the rider's own login, while still in the fleet, ever receives a code."""
    _require()
    await rate_limit.check("handover-code", str(user_id), proof_service.CODES_PER_MINUTE)
    member = await fleet_service._membership_or_404(db, user_id)
    h = await repo.get_handover(db, handover_id)
    if h is None or h.rider_user_id != user_id or h.member_id != member.id:
        raise NotFoundError(ErrorCode.HANDOVER_NOT_FOUND, "Hand-over not found")
    _must_be_open(h)
    from app.utils import proof_vision

    code, now = PREFIX + secrets.token_urlsafe(16), _now()
    qr = proof_vision.qr_data_uri(code)
    try:
        await repo.delete_old_handover_codes(db, h.id, issued_before=now - proof_service.KEEP_CODES)
        await repo.add_handover_code(db, handover_id=h.id, code_hash=_hash(code), issued_at=now,
                                     expires_at=now + timedelta(seconds=proof_service.ROTATE_S + proof_service.UPLOAD_GRACE_S))
        await db.commit()
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not make a code") from exc
    return HandoverCodeResponse(qr=qr, refresh_in=proof_service.ROTATE_S)


# --- the manager's photo ---------------------------------------------------------------

async def _warnings(db: AsyncSession, photo, fleet_id: uuid.UUID, handover_id: uuid.UUID) -> list[str]:
    from app.utils import proof_vision

    out = [proof_service.WARN_DIGITAL] if photo.digital else []
    for sha, fp in await repo.handover_fingerprints(db, fleet_id, handover_id):
        if sha == photo.sha256 or (fp and photo.fingerprint
                                   and proof_vision.distance(fp, photo.fingerprint) <= proof_service.REUSE_DISTANCE):
            out.append("Looks like a photo from another hand-over.")
            break
    return out


async def send_photo(db: AsyncSession, handover_id: uuid.UUID, user_id: uuid.UUID, data: bytes, received_at: datetime,
                     *, odometer_km: Optional[int] = None, note: Optional[str] = None) -> HandoverPhotoResponse:
    """Check one photo. A refusal is an answer (HTTP 200, accepted=false) with the
    reason; it counts towards MAX_TRIES."""
    from app.utils import proof_vision

    await rate_limit.check("handover-photo", str(user_id), proof_service.PHOTOS_PER_MINUTE)
    me, h = await _as_manager(db, handover_id, user_id)
    try:
        _must_be_open(h)
    except ConflictError:
        await db.rollback()
        raise
    if h.tries >= MAX_TRIES:
        await db.rollback()
        raise ConflictError(ErrorCode.PROOF_TOO_MANY_TRIES, "Too many tries. Cancel this hand-over and start again.")
    await db.rollback()          # release the connection while the photo is decoded

    photo = None
    try:
        async with proof_service._gate():
            photo = await asyncio.to_thread(proof_vision.analyse, data, PREFIX)
    except proof_vision.BadImage:
        pass
    code = await repo.get_handover_code(db, _hash(photo.codes[0].text)) if photo and photo.codes else None
    verdict = "BAD_IMAGE" if photo is None else judge(photo, code=code, handover_id=handover_id, at=received_at)
    code_id = code.id if code is not None else None
    await db.rollback()

    path = None
    if verdict == "ACCEPTED":
        path = f"handovers/{handover_id}/{uuid.uuid4()}.jpg"
        try:
            await storage.upload(path, photo.jpeg, "image/jpeg")
        except storage.StorageError as exc:
            log_event("handover_storage_unavailable", level=logging.ERROR, error_type=type(exc).__name__)
            raise AppError(503, ErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
                           "Photo storage is not available right now. Take the photo again in a minute.") from exc

    warnings: list[str] = []
    try:
        # Under the row lock: a cancel or a second photo that landed while this
        # one was read is seen here, and only one photo wins.
        me, h = await _as_manager(db, handover_id, user_id, lock=True)
        _must_be_open(h)
        if verdict == "ACCEPTED" and not await repo.consume_handover_code(db, code_id, at=received_at):
            verdict = "USED_CODE"
        if verdict == "ACCEPTED":
            warnings = await _warnings(db, photo, h.fleet_id, h.id)
            h.state, h.done_at, h.done_by = "done", _now(), user_id
            h.photo_path, h.photo_sha256, h.fingerprint = path, photo.sha256, photo.fingerprint or None
            h.warnings, h.odometer_km = warnings, odometer_km
            h.note = (note or "").strip() or None
            if odometer_km is not None and h.vehicle_id is not None:
                await repo.raise_odometer(db, h.vehicle_id, odometer_km)
        else:
            h.tries += 1
        await db.flush()
        out = item(h, await _rider_name(db, h.rider_user_id), "manager")
        await db.commit()
    except AppError:
        await db.rollback()
        await proof_service._discard(path)
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        await proof_service._discard(path)
        raise InternalError("Could not save the photo") from exc
    if verdict != "ACCEPTED":
        await proof_service._discard(path)
    log_event("handover_photo", result=verdict, warnings=len(warnings), outcome="success")
    return HandoverPhotoResponse(accepted=verdict == "ACCEPTED", result=verdict,
                                 message=MESSAGES.get(verdict, "Refused."), warnings=warnings, handover=out)


async def photo_url(db: AsyncSession, handover_id: uuid.UUID, identity: Identity) -> HandoverPhotoUrl:
    """A 60-second link, for the fleet's managers and the rider in the photo."""
    fleet_service._require_enabled()
    if identity.role != "user":
        raise NotFoundError(ErrorCode.HANDOVER_NOT_FOUND, "Hand-over not found")
    h = await repo.get_handover(db, handover_id)
    member = await repo.get_membership(db, identity.local_id)
    allowed = h is not None and (
        h.rider_user_id == identity.local_id
        or (member is not None and member.role == "manager" and member.fleet_id == h.fleet_id))
    if not allowed:
        raise NotFoundError(ErrorCode.HANDOVER_NOT_FOUND, "Hand-over not found")
    if h.photo_path is None:
        raise NotFoundError(ErrorCode.JOB_PHOTO_NOT_FOUND, "No photo is kept for this hand-over.")
    try:
        url = await storage.signed_view_url(h.photo_path)
    except storage.StorageError as exc:
        raise AppError(503, ErrorCode.DOCUMENT_STORAGE_UNAVAILABLE, "Photo storage is not available right now.") from exc
    return HandoverPhotoUrl(url=url, expires_in=storage.VIEW_URL_TTL_S)


# --- retention ------------------------------------------------------------------------

async def sweep_photo_retention(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """Hand-over photos can show a face or a plate: deleted 90 days after the
    hand-over, like job photos (ADR-055). The record and the photo's SHA-256 stay."""
    if not fleet_service.enabled():
        return 0
    rows = await repo.expired_handover_photos(db, done_before=(now or _now()) - PHOTO_RETENTION)
    if not rows:
        return 0
    try:
        await storage.delete_objects([r.photo_path for r in rows])
    except storage.StorageError as exc:
        await db.rollback()
        log_event("handover_retention_storage_error", level=logging.WARNING, error_type=type(exc).__name__)
        return 0
    at = now or _now()
    for r in rows:
        r.photo_path, r.photo_deleted_at = None, at
    await db.commit()
    return len(rows)
