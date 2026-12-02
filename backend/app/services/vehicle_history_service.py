"""One vehicle's history (ADR-065): every repair and hand-over, newest first,
with whether it was proven.

Two readers, two scopes:
  * the owner sees every job they asked for on their own vehicle, and every
    hand-over of it;
  * a fleet manager sees a vehicle only while it is a current member's fleet
    vehicle, and then only the fleet's breakdowns and hand-overs of it. What the
    rider did with the vehicle outside the fleet stays private (ADR-062).

Nothing here is stored: it is read from jobs, fleet_jobs, proof attempts,
job_photos and fleet_handovers each time.
"""
import uuid
from datetime import datetime
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import fleet_repository, vehicle_history_repository as repo, vehicle_repository
from app.schemas.vehicle import VehicleItem
from app.schemas.vehicle_history import HistoryItem, HistoryPhoto, VehicleHistory
from app.services import fleet_service, proof_service
from app.utils.errors import ErrorCode, NotFoundError

MAX_LIMIT = 50


def merge(jobs: list[HistoryItem], handovers: list[HistoryItem], limit: int) -> tuple[list[HistoryItem], Optional[datetime]]:
    """Both lists come newest first, each up to limit+1 long. The page is the
    newest `limit` of the two; the cursor is the time of its last item, and is
    set only when something older is left."""
    both = sorted(jobs + handovers, key=lambda i: i.at, reverse=True)
    page = both[:limit]
    return page, (page[-1].at if len(both) > limit and page else None)


async def _job_items(db: AsyncSession, rows) -> list[HistoryItem]:
    ids = [r.id for r in rows]
    attempts: dict = {}
    for a in await fleet_repository.list_attempts(db, ids):
        attempts.setdefault(a.job_id, []).append(a)
    tows: dict = {}
    for job_id, stage, photo_id in await repo.tow_photos(db, ids):
        tows.setdefault(job_id, []).append(HistoryPhoto(stage=stage, photo_id=photo_id))
    out = []
    for r in rows:
        mine = attempts.get(r.id, [])
        is_fleet = r.fleet_id is not None
        state = proof_service.state_of(status=r.status, required=bool(is_fleet and r.proof_required),
                                       overridden=r.override_at is not None, attempts=mine)
        photos = list(tows.get(r.id, []))
        for stage in proof_service.STAGES:
            a = proof_service.counting(mine, stage)
            if a is not None and a.photo_id is not None:
                photos.append(HistoryPhoto(stage=stage, photo_id=a.photo_id))
        out.append(HistoryItem(
            kind="repair", at=r.requested_at, job_id=r.id, status=r.status, service_name=r.service_name,
            partner_name=r.partner_name, completed_at=r.completed_at, price_estimate=r.price_estimate,
            price_final=r.price_final, is_fleet_job=is_fleet, proof=state, photos=photos))
    return out


def _handover_items(rows) -> list[HistoryItem]:
    return [HistoryItem(
        kind="handover_out" if h.direction == "out" else "handover_in", at=h.started_at, handover_id=h.id,
        status=h.state, rider_name=name, completed_at=h.done_at, odometer_km=h.odometer_km,
        proof="proven" if h.state == "done" else "not_required", has_photo=h.photo_path is not None)
        for h, name in rows]


async def _build(db: AsyncSession, vehicle, viewer: str, *, user_id=None, fleet_id=None,
                 before: Optional[datetime], limit: int) -> VehicleHistory:
    limit = max(1, min(limit, MAX_LIMIT))
    jobs = await _job_items(db, await repo.list_jobs(db, vehicle.id, user_id=user_id, fleet_id=fleet_id,
                                                      before=before, limit=limit + 1))
    handovers = []
    if fleet_service.enabled():
        # Only finished and open ones: a cancelled hand-over is noise in a history.
        handovers = _handover_items(await fleet_repository.list_handovers(
            db, vehicle_id=vehicle.id, fleet_id=fleet_id, states=("open", "done"), before=before, limit=limit + 1))
    items, cursor = merge(jobs, handovers, limit)
    return VehicleHistory(vehicle=VehicleItem.model_validate(vehicle), viewer=viewer, items=items, next_before=cursor)


async def owner_history(db: AsyncSession, vehicle_id: uuid.UUID, user_id: uuid.UUID, *,
                        before: Optional[datetime] = None, limit: int = 20) -> VehicleHistory:
    vehicle = await vehicle_repository.get_vehicle_by_id(db, vehicle_id)
    if vehicle is None or vehicle.user_id != user_id:
        raise NotFoundError(ErrorCode.VEHICLE_NOT_FOUND, "Vehicle not found")
    return await _build(db, vehicle, "owner", user_id=user_id, before=before, limit=limit)


async def manager_history(db: AsyncSession, vehicle_id: uuid.UUID, user_id: uuid.UUID, *,
                          before: Optional[datetime] = None, limit: int = 20) -> VehicleHistory:
    """404 unless the vehicle is a current member's fleet vehicle; the same 404
    as a missing vehicle, so a manager cannot probe other people's vehicles."""
    me = await fleet_service._membership_or_404(db, user_id, manager=True)
    fleet_vehicles = {row[0].vehicle_id for row in await fleet_repository.list_members(db, me.fleet_id)}
    vehicle = await vehicle_repository.get_vehicle_by_id(db, vehicle_id) if vehicle_id in fleet_vehicles else None
    if vehicle is None:
        raise NotFoundError(ErrorCode.VEHICLE_NOT_FOUND, "Vehicle not found")
    return await _build(db, vehicle, "manager", fleet_id=me.fleet_id, before=before, limit=limit)
