"""SQL for partner skill requests (ADR-059). flush(), never commit()."""
import uuid
from decimal import Decimal
from typing import Optional, Sequence

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.partner import Partner, PartnerService
from app.models.service import Service, ServiceCategory
from app.models.service_request import ServiceRequest


async def add_request(db: AsyncSession, *, partner_id: uuid.UUID, name: str, note: Optional[str]) -> ServiceRequest:
    row = ServiceRequest(partner_id=partner_id, name=name, note=note, status="pending")
    db.add(row)
    await db.flush()
    await db.refresh(row)
    return row


async def count_pending(db: AsyncSession, partner_id: uuid.UUID) -> int:
    q = select(func.count()).select_from(ServiceRequest).where(
        ServiceRequest.partner_id == partner_id, ServiceRequest.status == "pending")
    return int((await db.execute(q)).scalar_one())


async def pending_with_name(db: AsyncSession, partner_id: uuid.UUID, name: str) -> Optional[ServiceRequest]:
    q = select(ServiceRequest).where(
        ServiceRequest.partner_id == partner_id, ServiceRequest.status == "pending",
        func.lower(ServiceRequest.name) == name.lower())
    return (await db.execute(q)).scalars().first()


async def list_for_partner(db: AsyncSession, partner_id: uuid.UUID) -> Sequence[tuple[ServiceRequest, Optional[str]]]:
    q = (select(ServiceRequest, Service.code)
         .outerjoin(Service, Service.id == ServiceRequest.service_id)
         .where(ServiceRequest.partner_id == partner_id)
         .order_by(ServiceRequest.created_at.desc()).limit(50))
    return (await db.execute(q)).all()


async def list_for_staff(db: AsyncSession, status: Optional[str]) -> Sequence[tuple[ServiceRequest, str, str, Optional[str]]]:
    q = (select(ServiceRequest, Partner.name, Partner.phone, Service.code)
         .join(Partner, Partner.id == ServiceRequest.partner_id)
         .outerjoin(Service, Service.id == ServiceRequest.service_id))
    if status:
        q = q.where(ServiceRequest.status == status)
    q = q.order_by(ServiceRequest.created_at.asc() if status == "pending" else ServiceRequest.created_at.desc()).limit(200)
    return (await db.execute(q)).all()


async def get_for_update(db: AsyncSession, request_id: uuid.UUID) -> Optional[ServiceRequest]:
    q = select(ServiceRequest).where(ServiceRequest.id == request_id).with_for_update()
    return (await db.execute(q)).scalar_one_or_none()


async def get_service_by_code(db: AsyncSession, code: str) -> Optional[Service]:
    return (await db.execute(select(Service).where(Service.code == code))).scalar_one_or_none()


async def get_category_by_code(db: AsyncSession, code: str) -> Optional[ServiceCategory]:
    return (await db.execute(select(ServiceCategory).where(ServiceCategory.code == code))).scalar_one_or_none()


async def create_service(db: AsyncSession, *, code: str, name: str, category_id: int,
                         base_price: Decimal, booking_only: bool) -> Service:
    row = Service(code=code, name=name, category_id=category_id, base_price=base_price,
                  booking_only=booking_only, requires_vehicle_equipment=False)
    db.add(row)
    await db.flush()
    return row


PROMPT_CAP = 500


async def partners_to_prompt(db: AsyncSession, *, category_id: int, service_id: int,
                             exclude: uuid.UUID) -> Sequence[uuid.UUID]:
    """ADR-059 amendment. Verified partners in the new service's trade (their
    primary category, or any service they offer in it) who do not offer it yet.
    Not filtered by distance: a partner's location exists only in Redis, and only
    while on duty (Principle 2), so "nearby" would mean "on duty right now"."""
    in_trade = select(PartnerService.partner_id).join(Service, Service.id == PartnerService.service_id).where(
        Service.category_id == category_id)
    has_it = select(PartnerService.partner_id).where(PartnerService.service_id == service_id)
    q = (select(Partner.id)
         .where(Partner.verification_status == "verified", Partner.deleted_at.is_(None), Partner.id != exclude,
                (Partner.primary_category_id == category_id) | Partner.id.in_(in_trade),
                Partner.id.not_in(has_it))
         .order_by(Partner.id).limit(PROMPT_CAP))
    return (await db.execute(q)).scalars().all()
