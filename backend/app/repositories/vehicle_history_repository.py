"""SQL for one vehicle's history (ADR-065). Read only."""
import uuid
from datetime import datetime
from typing import Optional, Sequence

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models.fleet import FleetJob
from app.models.job import Job, JobAssignment
from app.models.job_trust import JobPhoto
from app.models.partner import Partner
from app.models.service import Service

TOW_STAGES = ("pickup", "drop")


async def list_jobs(db: AsyncSession, vehicle_id: uuid.UUID, *, user_id: Optional[uuid.UUID] = None,
                    fleet_id: Optional[uuid.UUID] = None, before: Optional[datetime] = None, limit: int = 20) -> list:
    """Jobs on this vehicle, newest first. `user_id` keeps the owner's own jobs;
    `fleet_id` keeps only that fleet's breakdowns, so a manager never sees what
    the rider did with the vehicle before joining or outside the fleet."""
    holder = aliased(Partner)
    partner_name = (
        select(holder.name).join(JobAssignment, JobAssignment.partner_id == holder.id)
        .where(JobAssignment.job_id == Job.id, JobAssignment.status.in_(("accepted", "completed")))
        .order_by(JobAssignment.accepted_at.desc().nulls_last()).limit(1).correlate(Job).scalar_subquery())
    q = (
        select(Job.id, Job.status, Job.requested_at, Job.completed_at, Job.cancelled_at, Job.price_estimate,
               Job.price_final, Service.name.label("service_name"), partner_name.label("partner_name"),
               FleetJob.fleet_id, FleetJob.proof_required, FleetJob.override_at)
        .join(Service, Service.id == Job.service_id)
        .outerjoin(FleetJob, FleetJob.job_id == Job.id)
        .where(Job.vehicle_id == vehicle_id)
        .order_by(Job.requested_at.desc(), Job.id).limit(limit)
    )
    if user_id is not None:
        q = q.where(Job.user_id == user_id)
    if fleet_id is not None:
        q = q.where(FleetJob.fleet_id == fleet_id)
    if before is not None:
        q = q.where(Job.requested_at < before)
    return list((await db.execute(q)).all())


async def tow_photos(db: AsyncSession, job_ids: Sequence[uuid.UUID]) -> list:
    """(job_id, stage, photo_id) of uploaded towing photos (ADR-042)."""
    if not job_ids:
        return []
    q = (select(JobPhoto.job_id, JobPhoto.stage, JobPhoto.id)
         .where(JobPhoto.job_id.in_(job_ids), JobPhoto.stage.in_(TOW_STAGES), JobPhoto.uploaded_at.is_not(None),
                JobPhoto.file_url.is_not(None))
         .order_by(JobPhoto.uploaded_at))
    return list((await db.execute(q)).all())
