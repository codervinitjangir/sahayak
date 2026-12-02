"""Sahayak Fleet (ADR-062): a manager sees, times and approves breakdowns of
the fleet's own vehicles.

A manager or rider is an ordinary owner account plus one membership row, so
sign-in and roles are untouched. A job belongs to a fleet only when the server
finds, at creation, that its vehicle is the one this rider linked to the fleet.
Nothing about a fleet is ever read from a request to create a job.

With FLEET_ENABLED=false every function here answers without a query.
"""
import secrets
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from statistics import median
from typing import Optional

from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config.settings import get_settings
from app.models.fleet import Fleet, FleetJob, FleetMember
from app.repositories import fleet_repository as repo
from app.repositories import vehicle_repository
from app.schemas.fleet import (
    DayStat,
    FleetInfo,
    FleetJobDetail,
    FleetJobItem,
    FleetJobList,
    FleetMemberItem,
    FleetReport,
    MyFleetResponse,
    RepeatVehicle,
    TimelineItem,
    TimeStat,
)
from app.schemas.vehicle import next_service_km, service_due
from app.services import notification_service
from app.services.auth_service import Identity
from app.utils import rate_limit
from app.utils.errors import ConflictError, ErrorCode, InternalError, NotFoundError
from app.utils.logging import log_event

CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I/L
CODE_LENGTH = 8
MAX_MEMBERS = 500
JOIN_TRIES_PER_MINUTE = 10
REPORT_MAX_JOBS = 2000
REPORT_NOTE = (
    "Times start when the rider asked for help in Sahayak. Breakdowns not reported here are not counted. "
    "'Work started' is when the rider's start code was entered at the vehicle. "
    "Costs are the final prices of completed jobs."
)


def enabled() -> bool:
    return get_settings().FLEET_ENABLED


def proof_enabled() -> bool:
    s = get_settings()
    return s.FLEET_ENABLED and s.FLEET_PROOF_ENABLED


def _require_enabled() -> None:
    if not enabled():
        raise NotFoundError(ErrorCode.FLEET_DISABLED, "Sahayak Fleet is not available yet.")


def new_code() -> str:
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(CODE_LENGTH))


def clean_code(raw: str) -> str:
    return "".join(c for c in raw.upper() if c.isalnum())


def plate_key(number: Optional[str]) -> str:
    return "".join(c for c in (number or "").upper() if c.isalnum())


# --- hooks used by the job services ------------------------------------------------

async def link_new_job(db: AsyncSession, job) -> None:
    """Inside create_job's transaction. Links the job when its vehicle is the
    rider's fleet vehicle, and tells the managers."""
    if not enabled() or job.user_id is None or job.vehicle_id is None:
        return
    member = await repo.get_membership(db, job.user_id)
    if member is None or member.vehicle_id != job.vehicle_id:
        return
    fleet = await repo.get_fleet(db, member.fleet_id)
    await repo.add_fleet_job(db, job_id=job.id, fleet_id=fleet.id, proof_required=fleet.proof_required)
    await tell_managers(db, fleet.id, "fleet_breakdown_reported", skip=job.user_id)


async def active_fleet_job(db: AsyncSession, job_id: uuid.UUID) -> Optional[FleetJob]:
    """The fleet link, if a manager exists who can act on it. A fleet whose last
    manager deleted their account must never strand its riders, so then the job
    behaves like any other."""
    if not enabled():
        return None
    return await repo.get_managed_fleet_job(db, job_id)


async def manages_job(db: AsyncSession, job_id: uuid.UUID, identity: Identity) -> bool:
    if not enabled() or identity.role != "user":
        return False
    member = await repo.get_membership(db, identity.local_id)
    if member is None or member.role != "manager":
        return False
    link = await repo.get_fleet_job(db, job_id)
    return link is not None and link.fleet_id == member.fleet_id


async def tell_managers(db: AsyncSession, fleet_id: uuid.UUID, event: str, *, skip: Optional[uuid.UUID] = None) -> None:
    ids = [i for i in await repo.manager_user_ids(db, fleet_id) if i != skip]
    await notification_service.notify_users(db, ids, event)


async def forget_user(db: AsyncSession, user_id: uuid.UUID) -> None:
    """Account deletion (ADR-025): the membership ends with the account."""
    if enabled():
        await repo.end_membership(db, user_id)


async def export_rows(db: AsyncSession, user_id: uuid.UUID) -> list:
    return await repo.memberships_of(db, user_id) if enabled() else []


# --- membership --------------------------------------------------------------------

async def _membership_or_404(db: AsyncSession, user_id: uuid.UUID, *, manager: bool = False) -> FleetMember:
    _require_enabled()
    member = await repo.get_membership(db, user_id)
    if member is None or (manager and member.role != "manager"):
        raise NotFoundError(ErrorCode.FLEET_NOT_FOUND, "You do not manage a fleet." if manager else "You are not in a fleet.")
    return member


async def _locked_fleet(db: AsyncSession, user_id: uuid.UUID, *, manager: bool = False) -> tuple[Fleet, FleetMember]:
    """Lock the fleet, then read the membership again under that lock, so two
    managers leaving at once cannot both think the other one stays."""
    member = await _membership_or_404(db, user_id, manager=manager)
    fleet = await repo.get_fleet(db, member.fleet_id, for_update=True)
    try:
        member = await _membership_or_404(db, user_id, manager=manager)
    except NotFoundError:
        await db.rollback()
        raise
    if fleet is None or member.fleet_id != fleet.id:
        await db.rollback()
        raise NotFoundError(ErrorCode.FLEET_NOT_FOUND, "You are not in a fleet.")
    return fleet, member


def _my_view(fleet: Optional[Fleet], member: Optional[FleetMember]) -> MyFleetResponse:
    if fleet is None or member is None:
        return MyFleetResponse(enabled=True, proof_enabled=proof_enabled())
    return MyFleetResponse(
        enabled=True, proof_enabled=proof_enabled(), role=member.role, vehicle_id=member.vehicle_id,
        fleet=FleetInfo(id=fleet.id, name=fleet.name, proof_required=fleet.proof_required,
                        join_code=fleet.join_code if member.role == "manager" else None),
    )


async def my_fleet(db: AsyncSession, user_id: uuid.UUID) -> MyFleetResponse:
    if not enabled():
        return MyFleetResponse(enabled=False)
    member = await repo.get_membership(db, user_id)
    return _my_view(await repo.get_fleet(db, member.fleet_id) if member else None, member)


async def create_fleet(db: AsyncSession, user_id: uuid.UUID, name: str) -> MyFleetResponse:
    _require_enabled()
    if await repo.get_membership(db, user_id) is not None:
        raise ConflictError(ErrorCode.FLEET_ALREADY_MEMBER, "You are already in a fleet. Leave it first.")
    try:
        fleet = await repo.add_fleet(db, name=name, join_code=new_code(), created_by=user_id)
        member = await repo.add_member(db, fleet_id=fleet.id, user_id=user_id, role="manager")
        view = _my_view(fleet, member)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ConflictError(ErrorCode.FLEET_ALREADY_MEMBER, "You are already in a fleet. Try again.") from exc
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not create the fleet") from exc
    log_event("fleet_created", fleet_id=str(view.fleet.id), user_id=str(user_id), outcome="success")
    return view


async def _own_vehicle_or_404(db: AsyncSession, user_id: uuid.UUID, vehicle_id: uuid.UUID) -> None:
    vehicle = await vehicle_repository.get_vehicle_by_id(db, vehicle_id)
    if vehicle is None or vehicle.user_id != user_id:
        await db.rollback()
        raise NotFoundError(ErrorCode.VEHICLE_NOT_FOUND, "Vehicle not found for this user")


async def join_fleet(db: AsyncSession, user_id: uuid.UUID, code: str, vehicle_id: uuid.UUID) -> MyFleetResponse:
    _require_enabled()
    await rate_limit.check("fleet-join", str(user_id), JOIN_TRIES_PER_MINUTE)
    if await repo.get_membership(db, user_id) is not None:
        raise ConflictError(ErrorCode.FLEET_ALREADY_MEMBER, "You are already in a fleet. Leave it first.")
    await _own_vehicle_or_404(db, user_id, vehicle_id)
    found = await repo.get_fleet_by_code(db, clean_code(code))
    if found is None:
        raise NotFoundError(ErrorCode.FLEET_CODE_INVALID, "No fleet has this code. Ask your manager for the new one.")
    fleet = await repo.get_fleet(db, found.id, for_update=True)
    if fleet is None or fleet.join_code != clean_code(code):      # changed while we waited
        await db.rollback()
        raise NotFoundError(ErrorCode.FLEET_CODE_INVALID, "No fleet has this code. Ask your manager for the new one.")
    if await repo.count_members(db, fleet.id) >= MAX_MEMBERS:
        await db.rollback()
        raise ConflictError(ErrorCode.FLEET_FULL, "This fleet is full.")
    try:
        member = await repo.add_member(db, fleet_id=fleet.id, user_id=user_id, role="rider", vehicle_id=vehicle_id)
        view = _my_view(fleet, member)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ConflictError(ErrorCode.FLEET_ALREADY_MEMBER, "You are already in a fleet.") from exc
    except SQLAlchemyError as exc:
        await db.rollback()
        raise InternalError("Could not join the fleet") from exc
    log_event("fleet_joined", fleet_id=str(view.fleet.id), user_id=str(user_id), outcome="success")
    return view


async def set_my_vehicle(db: AsyncSession, user_id: uuid.UUID, vehicle_id: Optional[uuid.UUID]) -> MyFleetResponse:
    fleet, member = await _locked_fleet(db, user_id)
    if vehicle_id is not None:
        await _own_vehicle_or_404(db, user_id, vehicle_id)
    await repo.set_vehicle(db, member, vehicle_id)
    view = _my_view(fleet, member)
    await db.commit()
    return view


async def _refuse_last_manager(db: AsyncSession, fleet: Fleet, leaving: FleetMember) -> None:
    if leaving.role != "manager":
        return
    others = [i for i in await repo.manager_user_ids(db, fleet.id) if i != leaving.user_id]
    if not others and await repo.count_members(db, fleet.id) > 1:
        await db.rollback()
        raise ConflictError(ErrorCode.FLEET_LAST_MANAGER,
                            "Make someone else a manager first, or remove the riders.")


async def leave_fleet(db: AsyncSession, user_id: uuid.UUID) -> MyFleetResponse:
    fleet, member = await _locked_fleet(db, user_id)
    await _refuse_last_manager(db, fleet, member)
    await repo.end_membership(db, user_id)
    await db.commit()
    log_event("fleet_left", user_id=str(user_id), outcome="success")
    return _my_view(None, None)


async def rotate_code(db: AsyncSession, user_id: uuid.UUID) -> MyFleetResponse:
    fleet, member = await _locked_fleet(db, user_id, manager=True)
    await repo.set_join_code(db, fleet, new_code())
    view = _my_view(fleet, member)
    await db.commit()
    return view


async def change_settings(db: AsyncSession, user_id: uuid.UUID, proof_required: bool) -> MyFleetResponse:
    """Applies to breakdowns reported from now on; running ones keep their rule."""
    fleet, member = await _locked_fleet(db, user_id, manager=True)
    await repo.set_proof_required(db, fleet, proof_required)
    view = _my_view(fleet, member)
    await db.commit()
    log_event("fleet_proof_setting", fleet_id=str(view.fleet.id), user_id=str(user_id),
              proof_required=proof_required, outcome="success")
    return view


async def list_members(db: AsyncSession, user_id: uuid.UUID) -> list[FleetMemberItem]:
    member = await _membership_or_404(db, user_id, manager=True)
    out = []
    for m, name, phone, number, make, model, odo, interval, last in await repo.list_members(db, member.fleet_id):
        out.append(FleetMemberItem(
            id=m.id, role=m.role, name=name, phone=phone, vehicle_id=m.vehicle_id, vehicle_number=number,
            vehicle_name=" ".join(x for x in (make, model) if x) or None,
            joined_at=m.joined_at, is_me=m.user_id == user_id,
            odometer_km=odo, next_service_km=next_service_km(interval, last),
            service_due=service_due(odo, interval, last)))
    return out


async def _target(db: AsyncSession, fleet: Fleet, member_id: uuid.UUID) -> FleetMember:
    target = await repo.get_member(db, fleet.id, member_id)
    if target is None:
        await db.rollback()
        raise NotFoundError(ErrorCode.FLEET_MEMBER_NOT_FOUND, "This person is not in your fleet.")
    return target


async def remove_member(db: AsyncSession, user_id: uuid.UUID, member_id: uuid.UUID) -> list[FleetMemberItem]:
    fleet, me = await _locked_fleet(db, user_id, manager=True)
    target = await _target(db, fleet, member_id)
    if target.user_id == user_id:
        await db.rollback()
        raise ConflictError(ErrorCode.FLEET_LAST_MANAGER, "Use 'Leave fleet' to remove yourself.")
    await repo.end_membership(db, target.user_id)
    await db.commit()
    log_event("fleet_member_removed", fleet_id=str(me.fleet_id), user_id=str(user_id), outcome="success")
    return await list_members(db, user_id)


async def set_role(db: AsyncSession, user_id: uuid.UUID, member_id: uuid.UUID, role: str) -> list[FleetMemberItem]:
    fleet, me = await _locked_fleet(db, user_id, manager=True)
    target = await _target(db, fleet, member_id)
    if target.user_id == user_id:
        await db.rollback()
        raise ConflictError(ErrorCode.FLEET_LAST_MANAGER, "You cannot change your own role.")
    await repo.set_role(db, target, role)
    await db.commit()
    log_event("fleet_role_changed", fleet_id=str(me.fleet_id), user_id=str(user_id), role=role, outcome="success")
    return await list_members(db, user_id)


# --- the manager's board -------------------------------------------------------------

async def _items(db: AsyncSession, rows) -> list[FleetJobItem]:
    from app.services import proof_service

    by_job: dict = {}
    for a in await repo.list_attempts(db, [r.id for r in rows]):
        by_job.setdefault(a.job_id, []).append(a)
    out = []
    for r in rows:
        state = proof_service.state_of(status=r.status, required=r.proof_required,
                                       overridden=r.override_at is not None, attempts=by_job.get(r.id, []))
        waiting = r.pending_prices > 0 and r.status in repo.LIVE_STATUSES
        out.append(FleetJobItem(
            id=r.id, status=r.status, service_name=r.service_name, vehicle_number=r.vehicle_number,
            rider_name=r.rider_name, rider_phone=None if r.rider_deleted_at else r.rider_phone,
            partner_name=r.partner_name, address=r.pickup_address_text, issue=r.issue_description,
            price_estimate=r.price_estimate, price_final=r.price_final, requested_at=r.requested_at,
            accepted_at=r.accepted_at, started_at=r.started_at, completed_at=r.completed_at,
            cancelled_at=r.cancelled_at, price_waiting=waiting, proof=state,
            needs_you=waiting or state == "needs_review"))
    return out


async def list_fleet_jobs(db: AsyncSession, user_id: uuid.UUID, *, live: Optional[bool], limit: int, offset: int) -> FleetJobList:
    member = await _membership_or_404(db, user_id, manager=True)
    rows = await repo.list_jobs(db, member.fleet_id, live=live, limit=limit + 1, offset=offset)
    return FleetJobList(items=await _items(db, rows[:limit]), has_more=len(rows) > limit)


async def fleet_job_detail(db: AsyncSession, identity: Identity, job_id: uuid.UUID) -> FleetJobDetail:
    from app.repositories import job_repository, job_trust_repository
    from app.schemas.job_safeguards import PriceRevisionResponse
    from app.services import job_safeguard_service, proof_service

    member = await _membership_or_404(db, identity.local_id, manager=True)
    rows = await repo.list_jobs(db, member.fleet_id, job_id=job_id, limit=1)
    if not rows:
        raise NotFoundError(ErrorCode.JOB_NOT_FOUND, "Job not found")
    job = await job_repository.get_job_by_id(db, job_id)
    return FleetJobDetail(
        job=(await _items(db, rows))[0],
        # No notes: they can hold staff wording and reasons meant for others.
        timeline=[TimelineItem(status=s or "", at=at) for s, at in await repo.timeline(db, job_id)],
        revisions=[PriceRevisionResponse.model_validate(r)
                   for r in await job_trust_repository.list_revisions(db, job_id)],
        price_allowed_max=await job_safeguard_service.allowed_max(db, job),
        proof=await proof_service.get_proof(db, job_id, identity),
    )


# --- the report ------------------------------------------------------------------------

def time_stat(pairs) -> TimeStat:
    mins = [(b - a).total_seconds() / 60 for a, b in pairs if a is not None and b is not None and b >= a]
    if not mins:
        return TimeStat(count=0)
    return TimeStat(count=len(mins), median_min=round(median(mins), 1), slowest_min=round(max(mins), 1))


IST = timezone(timedelta(hours=5, minutes=30))


def daily_stats(items: list[FleetJobItem]) -> list[DayStat]:
    """Per India day: breakdowns reported, how many were fixed, and the fixed-in median."""
    days: dict = {}
    for i in items:
        days.setdefault(i.requested_at.astimezone(IST).date(), []).append(i)
    out = []
    for day in sorted(days):
        done = [i for i in days[day] if i.status == "completed"]
        out.append(DayStat(day=day, breakdowns=len(days[day]), fixed=len(done),
                           fixed_median_min=time_stat((i.requested_at, i.completed_at) for i in done).median_min))
    return out


def build_report(items: list[FleetJobItem], *, days: int, from_at: datetime, refused: int, truncated: bool) -> FleetReport:
    done = [i for i in items if i.status == "completed"]
    costs = [i.price_final for i in done if i.price_final is not None]
    total = sum(costs, Decimal("0"))
    groups: dict[str, list[FleetJobItem]] = {}
    for i in items:
        if plate_key(i.vehicle_number):
            groups.setdefault(plate_key(i.vehicle_number), []).append(i)
    # A cancelled request is not counted as a breakdown of the vehicle.
    repeats = []
    for key, rows in groups.items():
        real = [r for r in rows if r.status != "cancelled"]
        if len(real) >= 2:
            repeats.append(RepeatVehicle(vehicle_number=key, breakdowns=len(real),
                                         cost=sum((r.price_final or Decimal("0") for r in real), Decimal("0"))))
    repeats.sort(key=lambda r: (-r.breakdowns, -r.cost, r.vehicle_number))
    return FleetReport(
        days=days, from_at=from_at, breakdowns=len(items), completed=len(done),
        cancelled=sum(i.status == "cancelled" for i in items),
        no_mechanic=sum(i.status == "no_match_found" for i in items),
        live=sum(i.status in repo.LIVE_STATUSES for i in items),
        to_accept=time_stat((i.requested_at, i.accepted_at) for i in items),
        to_start=time_stat((i.requested_at, i.started_at) for i in items),
        to_fixed=time_stat((i.requested_at, i.completed_at) for i in done),
        total_cost=total,
        average_cost=(total / len(costs)).quantize(Decimal("0.01")) if costs else None,
        repeat_vehicles=repeats[:20],
        proven=sum(i.proof == "proven" for i in done),
        not_proven=sum(i.proof == "not_proven" for i in done),
        photos_refused=refused, daily=daily_stats(items), truncated=truncated, note=REPORT_NOTE,
    )


async def report(db: AsyncSession, user_id: uuid.UUID, days: int, now: Optional[datetime] = None) -> FleetReport:
    member = await _membership_or_404(db, user_id, manager=True)
    from_at = (now or datetime.now(timezone.utc)) - timedelta(days=days)
    rows = await repo.list_jobs(db, member.fleet_id, since=from_at, limit=REPORT_MAX_JOBS + 1)
    kept = rows[:REPORT_MAX_JOBS]
    items = await _items(db, kept)
    refused = await repo.count_refused(db, member.fleet_id, since=from_at)
    return build_report(items, days=days, from_at=from_at, refused=refused, truncated=len(rows) > len(kept))
