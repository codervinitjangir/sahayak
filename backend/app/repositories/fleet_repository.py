"""SQL for fleets and live-code proof (ADR-062, ADR-063). Flush only, never commit."""
import uuid
from datetime import datetime
from typing import Optional, Sequence

from sqlalchemy import case, delete, exists, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.fleet import (
    Fleet, FleetHandover, FleetHandoverCode, FleetJob, FleetMember, FleetProofAttempt, FleetProofCode,
)
from app.models.job import Job, JobAssignment, JobStatusHistory
from app.models.job_trust import JobPhoto, JobPriceRevision
from app.models.partner import Partner
from app.models.service import Service
from app.models.user import User
from app.models.vehicle import Vehicle

LIVE_STATUSES = ("requested", "matching", "assigned", "partner_en_route", "in_progress")


def _fresh(q):
    return q.execution_options(populate_existing=True)


# --- fleets and members ------------------------------------------------------------

async def add_fleet(db: AsyncSession, *, name: str, join_code: str, created_by: uuid.UUID) -> Fleet:
    row = Fleet(name=name, join_code=join_code, created_by=created_by, proof_required=True)
    db.add(row)
    await db.flush()
    return row


async def get_fleet(db: AsyncSession, fleet_id: uuid.UUID, *, for_update: bool = False) -> Optional[Fleet]:
    q = select(Fleet).where(Fleet.id == fleet_id)
    if for_update:
        q = q.with_for_update()
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def get_fleet_by_code(db: AsyncSession, code: str) -> Optional[Fleet]:
    return (await db.execute(select(Fleet).where(Fleet.join_code == code))).scalar_one_or_none()


async def get_membership(db: AsyncSession, user_id: uuid.UUID) -> Optional[FleetMember]:
    """The person's active membership, read fresh."""
    q = select(FleetMember).where(FleetMember.user_id == user_id, FleetMember.removed_at.is_(None))
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def memberships_of(db: AsyncSession, user_id: uuid.UUID) -> list:
    """Every fleet this person was ever in, for their data export (G10)."""
    q = (select(FleetMember, Fleet.name).join(Fleet, Fleet.id == FleetMember.fleet_id)
         .where(FleetMember.user_id == user_id).order_by(FleetMember.joined_at))
    return list((await db.execute(q)).all())


async def add_member(db: AsyncSession, *, fleet_id: uuid.UUID, user_id: uuid.UUID, role: str,
                     vehicle_id: Optional[uuid.UUID] = None) -> FleetMember:
    row = FleetMember(fleet_id=fleet_id, user_id=user_id, role=role, vehicle_id=vehicle_id)
    db.add(row)
    await db.flush()
    return row


async def get_member(db: AsyncSession, fleet_id: uuid.UUID, member_id: uuid.UUID) -> Optional[FleetMember]:
    q = select(FleetMember).where(FleetMember.id == member_id, FleetMember.fleet_id == fleet_id,
                                  FleetMember.removed_at.is_(None))
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def list_members(db: AsyncSession, fleet_id: uuid.UUID) -> list:
    q = (
        select(FleetMember, User.name, User.phone, Vehicle.vehicle_number, Vehicle.make, Vehicle.model,
               Vehicle.odometer_km, Vehicle.service_interval_km, Vehicle.last_service_km)
        .join(User, User.id == FleetMember.user_id)
        .outerjoin(Vehicle, Vehicle.id == FleetMember.vehicle_id)
        .where(FleetMember.fleet_id == fleet_id, FleetMember.removed_at.is_(None))
        .order_by(case((FleetMember.role == "manager", 0), else_=1), User.name, FleetMember.id)
    )
    return list((await db.execute(q)).all())


async def count_members(db: AsyncSession, fleet_id: uuid.UUID) -> int:
    q = select(func.count()).select_from(FleetMember).where(
        FleetMember.fleet_id == fleet_id, FleetMember.removed_at.is_(None))
    return int((await db.execute(q)).scalar_one())


async def manager_user_ids(db: AsyncSession, fleet_id: uuid.UUID) -> list[uuid.UUID]:
    """Managers who can act: not removed, account not deleted or suspended."""
    q = (
        select(FleetMember.user_id).join(User, User.id == FleetMember.user_id)
        .where(FleetMember.fleet_id == fleet_id, FleetMember.role == "manager", FleetMember.removed_at.is_(None),
               User.deleted_at.is_(None), User.suspended_at.is_(None))
    )
    return list((await db.execute(q)).scalars().all())


async def set_vehicle(db: AsyncSession, member: FleetMember, vehicle_id: Optional[uuid.UUID]) -> None:
    member.vehicle_id = vehicle_id
    await db.flush()


async def set_role(db: AsyncSession, member: FleetMember, role: str) -> None:
    member.role = role
    await db.flush()


async def set_join_code(db: AsyncSession, fleet: Fleet, code: str) -> None:
    fleet.join_code = code
    await db.flush()


async def set_proof_required(db: AsyncSession, fleet: Fleet, value: bool) -> None:
    fleet.proof_required = value
    await db.flush()


async def end_membership(db: AsyncSession, user_id: uuid.UUID) -> None:
    await db.execute(update(FleetMember).where(FleetMember.user_id == user_id, FleetMember.removed_at.is_(None))
                     .values(removed_at=func.now(), vehicle_id=None))


# --- fleet jobs --------------------------------------------------------------------

async def add_fleet_job(db: AsyncSession, *, job_id: uuid.UUID, fleet_id: uuid.UUID, proof_required: bool) -> None:
    db.add(FleetJob(job_id=job_id, fleet_id=fleet_id, proof_required=proof_required))
    await db.flush()


async def get_fleet_job(db: AsyncSession, job_id: uuid.UUID) -> Optional[FleetJob]:
    return (await db.execute(_fresh(select(FleetJob).where(FleetJob.job_id == job_id)))).scalar_one_or_none()


async def list_jobs(db: AsyncSession, fleet_id: uuid.UUID, *, live: Optional[bool] = None,
                    since: Optional[datetime] = None, job_id: Optional[uuid.UUID] = None,
                    limit: int = 50, offset: int = 0) -> list:
    """Rows for the manager's board and report, newest first. No coordinates."""
    holder = aliased(Partner)
    # The partner who holds the job now, or held it when it ended.
    partner_name = (
        select(holder.name).join(JobAssignment, JobAssignment.partner_id == holder.id)
        .where(JobAssignment.job_id == Job.id, JobAssignment.status.in_(("accepted", "completed")))
        .order_by(JobAssignment.accepted_at.desc().nulls_last()).limit(1).correlate(Job).scalar_subquery())
    accepted_at = (
        select(func.min(JobAssignment.accepted_at)).where(JobAssignment.job_id == Job.id)
        .correlate(Job).scalar_subquery())
    started_at = (
        select(func.min(JobStatusHistory.changed_at))
        .where(JobStatusHistory.job_id == Job.id, JobStatusHistory.status == "in_progress")
        .correlate(Job).scalar_subquery())
    pending = (
        select(func.count()).select_from(JobPriceRevision)
        .where(JobPriceRevision.job_id == Job.id, JobPriceRevision.status == "pending")
        .correlate(Job).scalar_subquery())
    q = (
        select(Job.id, Job.status, Job.vehicle_number, Job.pickup_address_text, Job.issue_description,
               Job.price_estimate, Job.price_final, Job.requested_at, Job.completed_at, Job.cancelled_at,
               Service.name.label("service_name"), User.name.label("rider_name"), User.phone.label("rider_phone"),
               User.deleted_at.label("rider_deleted_at"),
               partner_name.label("partner_name"), accepted_at.label("accepted_at"),
               started_at.label("started_at"), pending.label("pending_prices"),
               FleetJob.proof_required, FleetJob.override_at)
        .join(FleetJob, FleetJob.job_id == Job.id)
        .join(Service, Service.id == Job.service_id)
        .outerjoin(User, User.id == Job.user_id)
        .where(FleetJob.fleet_id == fleet_id)
        .order_by(Job.requested_at.desc(), Job.id).limit(limit).offset(offset)
    )
    if live is True:
        q = q.where(Job.status.in_(LIVE_STATUSES))
    elif live is False:
        q = q.where(Job.status.not_in(LIVE_STATUSES))
    if since is not None:
        q = q.where(Job.requested_at >= since)
    if job_id is not None:
        q = q.where(Job.id == job_id)
    return list((await db.execute(q)).all())


async def timeline(db: AsyncSession, job_id: uuid.UUID) -> list:
    q = (select(JobStatusHistory.status, JobStatusHistory.changed_at)
         .where(JobStatusHistory.job_id == job_id).order_by(JobStatusHistory.changed_at, JobStatusHistory.id))
    return list((await db.execute(q)).all())


# --- proof -------------------------------------------------------------------------

async def set_override(db: AsyncSession, row: FleetJob, *, reason: str, by: uuid.UUID, at: datetime) -> None:
    row.override_reason, row.override_by, row.override_at = reason, by, at
    await db.flush()


async def add_code(db: AsyncSession, *, job_id: uuid.UUID, stage: str, code_hash: str,
                   issued_at: datetime, expires_at: datetime) -> None:
    db.add(FleetProofCode(job_id=job_id, stage=stage, code_hash=code_hash,
                          issued_at=issued_at, expires_at=expires_at))
    await db.flush()


async def delete_old_codes(db: AsyncSession, job_id: uuid.UUID, *, issued_before: datetime) -> None:
    """Unused codes long past their time. Recent ones stay, so an old photo is
    told 'too old' and not 'unknown'."""
    await db.execute(delete(FleetProofCode).where(
        FleetProofCode.job_id == job_id, FleetProofCode.used_at.is_(None), FleetProofCode.issued_at < issued_before))


async def get_code(db: AsyncSession, code_hash: str) -> Optional[FleetProofCode]:
    return (await db.execute(_fresh(select(FleetProofCode).where(FleetProofCode.code_hash == code_hash)))
            ).scalar_one_or_none()


async def consume_code(db: AsyncSession, code_id: uuid.UUID, *, at: datetime) -> bool:
    """True for exactly one caller, however many ask at once."""
    result = await db.execute(
        update(FleetProofCode).where(FleetProofCode.id == code_id, FleetProofCode.used_at.is_(None),
                                     FleetProofCode.expires_at >= at)
        .values(used_at=at).returning(FleetProofCode.id))
    return result.scalar_one_or_none() is not None


async def add_attempt(db: AsyncSession, **fields) -> FleetProofAttempt:
    row = FleetProofAttempt(**fields)
    db.add(row)
    await db.flush()
    return row


async def list_attempts(db: AsyncSession, job_ids: Sequence[uuid.UUID]) -> list[FleetProofAttempt]:
    if not job_ids:
        return []
    q = (select(FleetProofAttempt).where(FleetProofAttempt.job_id.in_(job_ids))
         .order_by(FleetProofAttempt.created_at, FleetProofAttempt.id))
    return list((await db.execute(_fresh(q))).scalars().all())


async def get_attempt(db: AsyncSession, job_id: uuid.UUID, attempt_id: uuid.UUID) -> Optional[FleetProofAttempt]:
    q = select(FleetProofAttempt).where(FleetProofAttempt.id == attempt_id, FleetProofAttempt.job_id == job_id)
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def set_review(db: AsyncSession, row: FleetProofAttempt, *, review: str, note: Optional[str],
                     by: uuid.UUID, at: datetime) -> None:
    row.review, row.review_note, row.reviewed_by, row.reviewed_at = review, note, by, at
    await db.flush()


async def earlier_fingerprints(db: AsyncSession, fleet_id: uuid.UUID, job_id: uuid.UUID, limit: int = 500) -> list:
    """(sha256, fingerprint) of accepted photos on this fleet's other jobs."""
    q = (
        select(FleetProofAttempt.sha256, FleetProofAttempt.fingerprint)
        .join(FleetJob, FleetJob.job_id == FleetProofAttempt.job_id)
        .where(FleetJob.fleet_id == fleet_id, FleetProofAttempt.job_id != job_id,
               FleetProofAttempt.result == "ACCEPTED")
        .order_by(FleetProofAttempt.created_at.desc()).limit(limit)
    )
    return list((await db.execute(q)).all())


async def add_photo_row(db: AsyncSession, *, photo_id: uuid.UUID, job_id: uuid.UUID, partner_id: uuid.UUID,
                        stage: str, path: str, at: datetime) -> None:
    db.add(JobPhoto(id=photo_id, job_id=job_id, partner_id=partner_id, stage=stage,
                    content_type="image/jpeg", file_url=path, uploaded_at=at))
    await db.flush()


async def count_refused(db: AsyncSession, fleet_id: uuid.UUID, *, since: datetime) -> int:
    """Photos refused on this fleet's breakdowns reported since `since`."""
    q = (select(func.count()).select_from(FleetProofAttempt)
         .join(FleetJob, FleetJob.job_id == FleetProofAttempt.job_id).join(Job, Job.id == FleetJob.job_id)
         .where(FleetJob.fleet_id == fleet_id, Job.requested_at >= since, FleetProofAttempt.result != "ACCEPTED"))
    return int((await db.execute(q)).scalar_one())


async def get_managed_fleet_job(db: AsyncSession, job_id: uuid.UUID) -> Optional[FleetJob]:
    """The fleet link, only while the fleet has a manager who can act. One query."""
    manager = exists().where(
        FleetMember.fleet_id == FleetJob.fleet_id, FleetMember.role == "manager",
        FleetMember.removed_at.is_(None), FleetMember.user_id == User.id,
        User.deleted_at.is_(None), User.suspended_at.is_(None))
    q = select(FleetJob).where(FleetJob.job_id == job_id, manager)
    return (await db.execute(_fresh(q))).scalar_one_or_none()


# --- rental hand-over (ADR-067) -------------------------------------------------------

async def add_handover(db: AsyncSession, **fields) -> FleetHandover:
    row = FleetHandover(**fields)
    db.add(row)
    await db.flush()
    return row


async def get_handover(db: AsyncSession, handover_id: uuid.UUID, *, for_update: bool = False) -> Optional[FleetHandover]:
    q = select(FleetHandover).where(FleetHandover.id == handover_id)
    if for_update:
        q = q.with_for_update()
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def list_handovers(db: AsyncSession, *, fleet_id: Optional[uuid.UUID] = None,
                         rider_user_id: Optional[uuid.UUID] = None, vehicle_id: Optional[uuid.UUID] = None,
                         open_only: bool = False, states: Optional[Sequence[str]] = None,
                         before: Optional[datetime] = None, limit: int = 50) -> list:
    """(handover, rider name) rows, newest first."""
    q = (select(FleetHandover, User.name).join(User, User.id == FleetHandover.rider_user_id)
         .order_by(FleetHandover.started_at.desc(), FleetHandover.id).limit(limit))
    if fleet_id is not None:
        q = q.where(FleetHandover.fleet_id == fleet_id)
    if rider_user_id is not None:
        q = q.where(FleetHandover.rider_user_id == rider_user_id)
    if vehicle_id is not None:
        q = q.where(FleetHandover.vehicle_id == vehicle_id)
    if open_only:
        q = q.where(FleetHandover.state == "open")
    if states is not None:
        q = q.where(FleetHandover.state.in_(states))
    if before is not None:
        q = q.where(FleetHandover.started_at < before)
    return list((await db.execute(_fresh(q))).all())


async def add_handover_code(db: AsyncSession, *, handover_id: uuid.UUID, code_hash: str,
                            issued_at: datetime, expires_at: datetime) -> None:
    db.add(FleetHandoverCode(handover_id=handover_id, code_hash=code_hash, issued_at=issued_at, expires_at=expires_at))
    await db.flush()


async def delete_old_handover_codes(db: AsyncSession, handover_id: uuid.UUID, *, issued_before: datetime) -> None:
    await db.execute(delete(FleetHandoverCode).where(
        FleetHandoverCode.handover_id == handover_id, FleetHandoverCode.used_at.is_(None),
        FleetHandoverCode.issued_at < issued_before))


async def get_handover_code(db: AsyncSession, code_hash: str) -> Optional[FleetHandoverCode]:
    q = select(FleetHandoverCode).where(FleetHandoverCode.code_hash == code_hash)
    return (await db.execute(_fresh(q))).scalar_one_or_none()


async def consume_handover_code(db: AsyncSession, code_id: uuid.UUID, *, at: datetime) -> bool:
    """True for exactly one caller, however many ask at once."""
    result = await db.execute(
        update(FleetHandoverCode).where(FleetHandoverCode.id == code_id, FleetHandoverCode.used_at.is_(None),
                                        FleetHandoverCode.expires_at >= at)
        .values(used_at=at).returning(FleetHandoverCode.id))
    return result.scalar_one_or_none() is not None


async def handover_fingerprints(db: AsyncSession, fleet_id: uuid.UUID, handover_id: uuid.UUID, limit: int = 500) -> list:
    """(sha256, fingerprint) of this fleet's other hand-over photos."""
    q = (select(FleetHandover.photo_sha256, FleetHandover.fingerprint)
         .where(FleetHandover.fleet_id == fleet_id, FleetHandover.id != handover_id,
                FleetHandover.photo_sha256.is_not(None))
         .order_by(FleetHandover.done_at.desc()).limit(limit))
    return list((await db.execute(q)).all())


async def raise_odometer(db: AsyncSession, vehicle_id: uuid.UUID, km: int) -> None:
    """ADR-066: a reading taken at hand-over moves the vehicle's odometer up, never down."""
    await db.execute(update(Vehicle).where(
        Vehicle.id == vehicle_id, (Vehicle.odometer_km.is_(None)) | (Vehicle.odometer_km < km))
        .values(odometer_km=km))


async def expired_handover_photos(db: AsyncSession, *, done_before: datetime, limit: int = 200) -> list[FleetHandover]:
    q = (select(FleetHandover).where(FleetHandover.photo_path.is_not(None), FleetHandover.done_at < done_before)
         .limit(limit))
    return list((await db.execute(q)).scalars().all())
