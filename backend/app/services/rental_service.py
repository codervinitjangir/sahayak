"""Rented vehicles (ADR-068): a rental beside the renter's own vehicle row, the
renter's pick-up and return check, and "the shop paid me back" on the bills.

The check is the renter's own record: four photos the server received at a known
time, re-encoded (no EXIF), hashed, and locked once submitted. It is evidence in
a "that scratch was already there" argument, not proof the shop agreed. A shop
that uses Sahayak has the stronger two-phone hand-over instead (ADR-067).

Lock order for every change: the rentals row, then the rental_checks row.
"""
import asyncio
import hashlib
import io
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.settings import get_settings
from app.models.rental import Rental, RentalCheck, RentalCheckPhoto
from app.repositories import rental_repository as repo
from app.repositories import vehicle_repository
from app.schemas.rental import (
    CHECK_ITEMS,
    PHOTO_SLOTS,
    SIDES,
    CheckPhoto,
    CheckSubmit,
    RentalActive,
    RentalBill,
    RentalCheckOut,
    RentalComparison,
    RentalCreate,
    RentalDetail,
    RentalPhotoUrl,
    RentalSummary,
    RentalUpdate,
)
from app.utils import rate_limit, storage
from app.utils.errors import (
    AppError,
    BadRequestError,
    ConflictError,
    ErrorCode,
    InternalError,
    NotFoundError,
)
from app.utils.logging import log_event

PHOTO_MAX_BYTES = 5 * 1024 * 1024
PHOTOS_PER_MINUTE = 20          # four sides and the odometer, retakes included
PHOTO_RETENTION = timedelta(days=90)
MAX_RENTAL_DAYS = 60            # a return time further away is a typo
STORE_SIDE = 1600
WARN_SAME_AS_PICKUP = "This photo is the same file as the pick-up photo."

_decode_gate: Optional[asyncio.Semaphore] = None


def _gate() -> asyncio.Semaphore:
    """One photo decoded at a time per process, like Proof (memory on a small server)."""
    global _decode_gate
    if _decode_gate is None:
        _decode_gate = asyncio.Semaphore(1)
    return _decode_gate


def _now() -> datetime:
    return datetime.now(timezone.utc)


def enabled() -> bool:
    return get_settings().RENTALS_ENABLED


def _require() -> None:
    if not enabled():
        raise NotFoundError(ErrorCode.RENTALS_DISABLED, "Rented vehicles are not available yet.")


def _bad_input(message: str) -> AppError:
    # The same code FastAPI's own validation errors carry.
    return AppError(422, "VALIDATION_ERROR", message)


# --- pure rules ------------------------------------------------------------------------

@dataclass
class CleanPhoto:
    jpeg: bytes
    sha256: str


def clean_photo(data: bytes) -> CleanPhoto:
    """Decode, re-encode as JPEG without EXIF (no hidden GPS), and hash. Raises BadImage."""
    from PIL import Image

    from app.utils import proof_vision

    im = proof_vision.load(data)
    im.thumbnail((STORE_SIDE, STORE_SIDE), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    jpeg = buf.getvalue()
    return CleanPhoto(jpeg=jpeg, sha256=hashlib.sha256(jpeg).hexdigest())


def compare(pickup: Optional[RentalCheck], ret: Optional[RentalCheck]) -> Optional[RentalComparison]:
    """Item by item, only when both checks are done. Never stored (principle 1)."""
    if pickup is None or ret is None or pickup.state != "done" or ret.state != "done":
        return None
    a, b = pickup.items or {}, ret.items or {}
    km = (ret.odometer_km - pickup.odometer_km
          if ret.odometer_km is not None and pickup.odometer_km is not None else None)
    level = (ret.level_pct - pickup.level_pct
             if ret.level_pct is not None and pickup.level_pct is not None else None)
    return RentalComparison(
        new_problems=[k for k in CHECK_ITEMS if a.get(k) == "ok" and b.get(k) == "problem"],
        fixed=[k for k in CHECK_ITEMS if a.get(k) == "problem" and b.get(k) == "ok"],
        km_driven=km, level_change=level)


def check_out(check: Optional[RentalCheck], photos: list[RentalCheckPhoto]) -> Optional[RentalCheckOut]:
    if check is None:
        return None
    mine = {p.side: p for p in photos if p.check_id == check.id}
    return RentalCheckOut(
        stage=check.stage, state=check.state,
        photos=[CheckPhoto(side=s, taken_at=mine[s].taken_at, warnings=list(mine[s].warnings or []),
                           has_photo=mine[s].photo_path is not None) for s in PHOTO_SLOTS if s in mine],
        missing_sides=[s for s in SIDES if s not in mine],
        items=check.items, level_pct=check.level_pct, odometer_km=check.odometer_km,
        note=check.note, done_at=check.done_at)


def odometer_conflict(stage: str, km: Optional[int], other: Optional[RentalCheck]) -> bool:
    """A return reading below the pick-up reading (or the reverse) is a typo."""
    if km is None or other is None or other.state != "done" or other.odometer_km is None:
        return False
    return km < other.odometer_km if stage == "return" else km > other.odometer_km


def summary(r: Rental) -> RentalSummary:
    return RentalSummary(id=r.id, state=r.state, vehicle_number=r.vehicle_number, shop_name=r.shop_name,
                         starts_at=r.starts_at, return_by=r.return_by, ended_at=r.ended_at)


def _check_return_by(return_by: Optional[datetime], starts_at: datetime) -> None:
    if return_by is None:
        return
    if return_by.tzinfo is None:
        raise _bad_input("return_by needs a time zone, e.g. 2026-12-10T18:00:00+05:30")
    if return_by <= starts_at:
        raise _bad_input("The return time must be after the start of the rental.")
    if return_by > starts_at + timedelta(days=MAX_RENTAL_DAYS):
        raise _bad_input(f"The return time must be within {MAX_RENTAL_DAYS} days.")


# --- reading -----------------------------------------------------------------------------

async def _detail(db: AsyncSession, r: Rental, now: Optional[datetime] = None) -> RentalDetail:
    now = now or _now()
    checks = {c.stage: c for c in await repo.get_checks(db, r.id)}
    photos = await repo.get_photos(db, [c.id for c in checks.values()])
    paid_back = await repo.reimbursements(db, r.id)
    bills: list[RentalBill] = []
    for job, service_name, pay_status in await repo.bills(db, r, until=r.ended_at):
        bills.append(RentalBill(job_id=job.id, service_name=service_name, requested_at=job.requested_at,
                                completed_at=job.completed_at, price_final=job.price_final,
                                paid=pay_status == "paid", reimbursed_at=paid_back.get(job.id)))
    total = sum((b.price_final or Decimal(0) for b in bills), Decimal(0))
    owed = sum((b.price_final or Decimal(0) for b in bills if b.reimbursed_at is None), Decimal(0))
    return RentalDetail(
        id=r.id, state=r.state, vehicle_id=r.vehicle_id, vehicle_number=r.vehicle_number,
        shop_name=r.shop_name, shop_phone=r.shop_phone, starts_at=r.starts_at, return_by=r.return_by,
        ended_at=r.ended_at,
        overdue=r.state == "active" and r.return_by is not None and r.return_by < now,
        checks={s: check_out(checks.get(s), photos) for s in ("pickup", "return")},
        comparison=compare(checks.get("pickup"), checks.get("return")),
        bills=bills, bills_total=total, not_reimbursed_total=owed, check_items=list(CHECK_ITEMS))


async def _own(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID, *, lock: bool = False) -> Rental:
    r = await repo.get_rental(db, rental_id, for_update=lock)
    if r is None or r.user_id != user_id:
        if lock:
            await db.rollback()
        raise NotFoundError(ErrorCode.RENTAL_NOT_FOUND, "Rental not found")  # principle 6
    return r


def _must_be_active(r: Rental) -> None:
    if r.state != "active":
        raise ConflictError(ErrorCode.RENTAL_NOT_ACTIVE, "This rental has ended.")


async def get_active(db: AsyncSession, user_id: uuid.UUID) -> RentalActive:
    _require()
    r = await repo.get_active_rental(db, user_id)
    return RentalActive(rental=await _detail(db, r) if r else None)


async def list_mine(db: AsyncSession, user_id: uuid.UUID, *, limit: int) -> list[RentalSummary]:
    _require()
    return [summary(r) for r in await repo.list_rentals(db, user_id, limit=limit)]


async def get_one(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID) -> RentalDetail:
    _require()
    return await _detail(db, await _own(db, rental_id, user_id))


# --- start, change, end --------------------------------------------------------------

async def start(db: AsyncSession, user_id: uuid.UUID, payload: RentalCreate) -> RentalDetail:
    _require()
    now = _now()
    _check_return_by(payload.return_by, now)
    vehicle = await vehicle_repository.get_vehicle_by_id(db, payload.vehicle_id)
    if vehicle is None or vehicle.user_id != user_id:
        raise NotFoundError(ErrorCode.VEHICLE_NOT_FOUND, "Vehicle not found")  # principle 6
    try:
        r = await repo.add_rental(
            db, user_id=user_id, vehicle_id=vehicle.id, vehicle_number=vehicle.vehicle_number,
            shop_name=payload.shop_name, shop_phone=payload.shop_phone,
            return_by=payload.return_by, state="active")   # starts_at: the database clock (see end())
        out = await _detail(db, r)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if "uq_rentals_active" in str(exc.orig):
            raise ConflictError(ErrorCode.RENTAL_ALREADY_ACTIVE,
                                "You already have an active rental. End it first.") from exc
        raise _bad_input("The return time must be after the start of the rental.") from exc
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not start the rental") from exc
    log_event("rental_started", has_shop_phone=payload.shop_phone is not None,
              has_return_by=payload.return_by is not None, outcome="success")
    return out


async def update(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID, payload: RentalUpdate) -> RentalDetail:
    _require()
    r = await _own(db, rental_id, user_id, lock=True)
    try:
        _must_be_active(r)
        sent = payload.model_fields_set
        if "return_by" in sent:
            _check_return_by(payload.return_by, r.starts_at)
            r.return_by = payload.return_by
        if "shop_name" in sent:
            r.shop_name = payload.shop_name
        if "shop_phone" in sent:
            r.shop_phone = payload.shop_phone
        await db.flush()
        out = await _detail(db, r)
        await db.commit()
    except AppError:
        await db.rollback()
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not change the rental") from exc
    return out


async def end(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID) -> RentalDetail:
    """Ending without a return check is allowed: the renter may simply have forgotten,
    and refusing would keep a finished rental active forever."""
    _require()
    r = await _own(db, rental_id, user_id, lock=True)
    try:
        _must_be_active(r)
        # The database clock, like starts_at and jobs.requested_at: the bill window
        # compares them, and the app server's clock can be a second off.
        r.state, r.ended_at = "ended", func.clock_timestamp()
        await db.flush()
        await db.refresh(r)
        out = await _detail(db, r)
        await db.commit()
    except AppError:
        await db.rollback()
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not end the rental") from exc
    log_event("rental_ended", outcome="success")
    return out


# --- checks ------------------------------------------------------------------------

async def _check_open_for_change(db: AsyncSession, r: Rental, stage: str, check: Optional[RentalCheck]) -> None:
    _must_be_active(r)
    if check is not None and check.state == "done":
        raise ConflictError(ErrorCode.RENTAL_CHECK_LOCKED, "This check is already submitted and cannot change.")
    if stage == "pickup":
        other = await repo.get_check(db, r.id, "return")
        if other is not None and other.state == "done":
            raise ConflictError(ErrorCode.RENTAL_CHECK_LOCKED,
                                "The return check is done, so a pick-up check can no longer be added.")


async def send_photo(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID, stage: str, side: str,
                     data: bytes, received_at: datetime) -> RentalDetail:
    """One side of the vehicle. Retaking a side replaces it until the check is submitted."""
    _require()
    await rate_limit.check("rental-photo", str(user_id), PHOTOS_PER_MINUTE)
    r = await _own(db, rental_id, user_id)
    try:
        await _check_open_for_change(db, r, stage, await repo.get_check(db, r.id, stage))
    finally:
        await db.rollback()          # release the connection while the photo is decoded

    from app.utils import proof_vision

    try:
        async with _gate():
            photo = await asyncio.to_thread(clean_photo, data)
    except proof_vision.BadImage as exc:
        raise AppError(422, ErrorCode.RENTAL_BAD_PHOTO, "That file is not a readable photo. Take it again.") from exc

    path = f"rentals/{rental_id}/{stage}/{side}-{uuid.uuid4()}.jpg"  # never r.id after a rollback
    try:
        await storage.upload(path, photo.jpeg, "image/jpeg")
    except storage.StorageError as exc:
        log_event("rental_storage_unavailable", level=logging.ERROR, error_type=type(exc).__name__)
        raise AppError(503, ErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
                       "Photo storage is not available right now. Take the photo again in a minute.") from exc

    old_path = None
    try:
        # Under the locks: an "End rental" or a submit that landed while the photo
        # was read is seen here.
        r = await _own(db, rental_id, user_id, lock=True)
        check = await repo.ensure_check(db, r.id, stage)
        await _check_open_for_change(db, r, stage, check)
        warnings: list[str] = []
        if stage == "return":
            pickup = await repo.get_check(db, r.id, "pickup")
            if pickup is not None and any(p.photo_sha256 == photo.sha256 for p in await repo.get_photos(db, [pickup.id])):
                warnings.append(WARN_SAME_AS_PICKUP)
        row = await repo.get_photo(db, check.id, side)
        if row is None:
            await repo.add_photo(db, check_id=check.id, side=side, photo_path=path, photo_sha256=photo.sha256,
                                 taken_at=received_at, warnings=warnings)
        else:
            old_path = row.photo_path
            row.photo_path, row.photo_sha256, row.taken_at, row.warnings = path, photo.sha256, received_at, warnings
            row.photo_deleted_at = None
            await db.flush()
        out = await _detail(db, r)
        await db.commit()
    except AppError:
        await db.rollback()
        await _discard(path)
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        await _discard(path)
        raise InternalError("Could not save the photo") from exc
    await _discard(old_path)
    log_event("rental_photo", stage=stage, side=side, retake=old_path is not None, outcome="success")
    return out


async def submit_check(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID, stage: str,
                       payload: CheckSubmit) -> RentalDetail:
    _require()
    r = await _own(db, rental_id, user_id, lock=True)
    try:
        check = await repo.get_check(db, r.id, stage, for_update=True)
        await _check_open_for_change(db, r, stage, check)
        have = {p.side for p in await repo.get_photos(db, [check.id])} if check else set()
        missing = [s for s in SIDES if s not in have]
        if payload.odometer_km is not None and "odometer" not in have:
            missing.append("odometer")  # a typed reading needs the photo behind it
        if missing:
            raise ConflictError(ErrorCode.RENTAL_CHECK_INCOMPLETE,
                                f"Take the {', '.join(missing)} photo{'s' if len(missing) > 1 else ''} first.")
        other = await repo.get_check(db, r.id, "pickup" if stage == "return" else "return")
        if odometer_conflict(stage, payload.odometer_km, other):
            raise BadRequestError(ErrorCode.ODOMETER_WENT_DOWN,
                                  "The return odometer cannot be below the pick-up odometer.")
        check.items, check.level_pct, check.odometer_km = payload.items, payload.level_pct, payload.odometer_km
        check.note, check.state, check.done_at = payload.note, "done", _now()
        await db.flush()
        out = await _detail(db, r)
        await db.commit()
    except AppError:
        await db.rollback()
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not save the check") from exc
    log_event("rental_check_submitted", stage=stage,
              problems=sum(1 for v in payload.items.values() if v == "problem"), outcome="success")
    return out


async def photo_url(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID, stage: str, side: str) -> RentalPhotoUrl:
    """A 60-second link, for the renter only."""
    _require()
    r = await _own(db, rental_id, user_id)
    check = await repo.get_check(db, r.id, stage)
    row = await repo.get_photo(db, check.id, side) if check else None
    if row is None or row.photo_path is None:
        raise NotFoundError(ErrorCode.RENTAL_PHOTO_NOT_FOUND, "No photo is kept for this side.")
    try:
        url = await storage.signed_view_url(row.photo_path)
    except storage.StorageError as exc:
        raise AppError(503, ErrorCode.DOCUMENT_STORAGE_UNAVAILABLE, "Photo storage is not available right now.") from exc
    return RentalPhotoUrl(url=url, expires_in=storage.VIEW_URL_TTL_S)


# --- bills -----------------------------------------------------------------------------

async def set_reimbursed(db: AsyncSession, rental_id: uuid.UUID, user_id: uuid.UUID, job_id: uuid.UUID,
                         value: bool) -> RentalDetail:
    """Only the renter marks it: the renter is the one who received the money (ADR-022's
    rule). Allowed after the rental has ended, because shops pay back later."""
    _require()
    r = await _own(db, rental_id, user_id, lock=True)
    try:
        now = _now()
        if job_id not in {job.id for job, _, _ in await repo.bills(db, r, until=r.ended_at)}:
            raise NotFoundError(ErrorCode.RENTAL_BILL_NOT_FOUND, "This job is not a completed bill of this rental.")
        await repo.set_reimbursed(db, r.id, job_id, value, now)
        await db.flush()
        out = await _detail(db, r, now)
        await db.commit()
    except AppError:
        await db.rollback()
        raise
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not save it") from exc
    return out


# --- storage helpers and retention --------------------------------------------------------

async def _discard(path: Optional[str]) -> None:
    """A stored file that ended up not counting, or a replaced side. Best effort."""
    if path is None:
        return
    try:
        await storage.delete_objects([path])
    except storage.StorageError as exc:
        log_event("rental_photo_orphan", level=logging.WARNING, error_type=type(exc).__name__)


async def sweep_photo_retention(db: AsyncSession, now: Optional[datetime] = None) -> int:
    """Check photos can show a face or a plate: deleted 90 days after the rental ends
    (ADR-055, ADR-067). The record and each photo's SHA-256 stay."""
    if not enabled():
        return 0
    rows = await repo.expired_check_photos(db, ended_before=(now or _now()) - PHOTO_RETENTION)
    if not rows:
        return 0
    try:
        await storage.delete_objects([r.photo_path for r in rows])
    except storage.StorageError as exc:
        await db.rollback()
        log_event("rental_retention_storage_error", level=logging.WARNING, error_type=type(exc).__name__)
        return 0
    at = now or _now()
    for r in rows:
        r.photo_path, r.photo_deleted_at = None, at
    await db.commit()
    return len(rows)
