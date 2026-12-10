"""SQL for rented vehicles (ADR-068). Flush only, never commit."""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy import delete, or_, select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.job import Job
from app.models.payment import Payment
from app.models.rental import Rental, RentalCheck, RentalCheckPhoto, RentalReimbursement
from app.models.service import Service


def _fresh(q):
    return q.execution_options(populate_existing=True)


# --- rentals ------------------------------------------------------------------------

async def add_rental(db: AsyncSession, **values) -> Rental:
    row = Rental(**values)
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


async def get_rental(db: AsyncSession, rental_id: uuid.UUID, *, for_update: bool = False) -> Optional[Rental]:
    q = select(Rental).where(Rental.id == rental_id)
    if for_update:
        q = q.with_for_update()
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def get_active_rental(db: AsyncSession, user_id: uuid.UUID) -> Optional[Rental]:
    q = select(Rental).where(Rental.user_id == user_id, Rental.state == "active")
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def list_rentals(db: AsyncSession, user_id: uuid.UUID, *, limit: int) -> list[Rental]:
    q = (select(Rental).where(Rental.user_id == user_id)
         .order_by(Rental.starts_at.desc(), Rental.id.desc()).limit(limit))
    return list((await db.execute(q)).scalars().all())


# --- checks and photos ----------------------------------------------------------------

async def get_checks(db: AsyncSession, rental_id: uuid.UUID) -> list[RentalCheck]:
    q = select(RentalCheck).where(RentalCheck.rental_id == rental_id)
    return list((await db.execute(_fresh(q))).scalars().all())


async def get_check(db: AsyncSession, rental_id: uuid.UUID, stage: str, *,
                    for_update: bool = False) -> Optional[RentalCheck]:
    q = select(RentalCheck).where(RentalCheck.rental_id == rental_id, RentalCheck.stage == stage)
    if for_update:
        q = q.with_for_update()
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def ensure_check(db: AsyncSession, rental_id: uuid.UUID, stage: str) -> RentalCheck:
    """The check row for this stage, created if missing, and locked. Two first photos
    at once both land here; ON CONFLICT makes exactly one insert win."""
    await db.execute(pg_insert(RentalCheck).values(id=uuid.uuid4(), rental_id=rental_id, stage=stage, state="open")
                     .on_conflict_do_nothing(index_elements=["rental_id", "stage"]))
    return await get_check(db, rental_id, stage, for_update=True)


async def get_photos(db: AsyncSession, check_ids: list[uuid.UUID]) -> list[RentalCheckPhoto]:
    if not check_ids:
        return []
    q = select(RentalCheckPhoto).where(RentalCheckPhoto.check_id.in_(check_ids))
    return list((await db.execute(_fresh(q))).scalars().all())


async def get_photo(db: AsyncSession, check_id: uuid.UUID, side: str) -> Optional[RentalCheckPhoto]:
    q = select(RentalCheckPhoto).where(RentalCheckPhoto.check_id == check_id, RentalCheckPhoto.side == side)
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def add_photo(db: AsyncSession, **values) -> RentalCheckPhoto:
    row = RentalCheckPhoto(**values)
    db.add(row)
    await db.flush()
    return row


async def expired_check_photos(db: AsyncSession, *, ended_before: datetime, limit: int = 200) -> list[RentalCheckPhoto]:
    q = (select(RentalCheckPhoto)
         .join(RentalCheck, RentalCheck.id == RentalCheckPhoto.check_id)
         .join(Rental, Rental.id == RentalCheck.rental_id)
         .where(RentalCheckPhoto.photo_path.is_not(None), Rental.ended_at < ended_before)
         .limit(limit))
    return list((await db.execute(q)).scalars().all())


# --- bills (derived) and reimbursements ------------------------------------------------

async def bills(db: AsyncSession, rental: Rental, *, until: Optional[datetime]) -> list[tuple]:
    """The renter's completed jobs on this vehicle during the rental: (job, service name,
    latest payment status). Matched on the vehicle id or the copied number, so editing or
    removing the vehicle later does not lose a bill. `until` is the end of the rental, None
    while it is active (no upper bound, so app/DB clock skew cannot hide a fresh job)."""
    latest_payment = (select(Payment.status).where(Payment.job_id == Job.id)
                      .order_by(Payment.created_at.desc()).limit(1).scalar_subquery())
    vehicle_match = Job.vehicle_number == rental.vehicle_number
    if rental.vehicle_id is not None:
        vehicle_match = or_(Job.vehicle_id == rental.vehicle_id, vehicle_match)
    q = (select(Job, Service.name, latest_payment)
         .join(Service, Service.id == Job.service_id)
         .where(Job.user_id == rental.user_id, Job.status == "completed", vehicle_match,
                Job.requested_at >= rental.starts_at)
         .order_by(Job.requested_at.desc()))
    if until is not None:
        q = q.where(Job.requested_at <= until)
    return [tuple(r) for r in (await db.execute(q)).all()]


async def reimbursements(db: AsyncSession, rental_id: uuid.UUID) -> dict[uuid.UUID, datetime]:
    q = select(RentalReimbursement.job_id, RentalReimbursement.reimbursed_at).where(
        RentalReimbursement.rental_id == rental_id)
    return {j: at for j, at in (await db.execute(q)).all()}


async def set_reimbursed(db: AsyncSession, rental_id: uuid.UUID, job_id: uuid.UUID, value: bool, at: datetime) -> None:
    if value:
        await db.execute(pg_insert(RentalReimbursement).values(rental_id=rental_id, job_id=job_id, reimbursed_at=at)
                         .on_conflict_do_nothing(index_elements=["rental_id", "job_id"]))
    else:
        await db.execute(delete(RentalReimbursement).where(
            RentalReimbursement.rental_id == rental_id, RentalReimbursement.job_id == job_id))

