"""Partner skill requests (ADR-059).

A partner cannot type a skill into the catalogue: dispatch can only match
catalogue services, and an unreviewed skill would be offered to owners with no
price and no check. Instead the partner asks, and staff either create a new
service (code, owner-facing name, category, price) or map the request to a
service that already exists. Only then does an owner see it, and the partner is
linked to it in the same transaction.
"""
import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories import admin_ops_repository, partner_repository, service_request_repository as repo
from app.schemas.service_request import (
    AdminServiceRequestDecision,
    AdminServiceRequestItem,
    AdminServiceRequestListResponse,
    ServiceRequestCreate,
    ServiceRequestItem,
    ServiceRequestListResponse,
)
from app.services.auth_service import Identity
from app.utils.errors import BadRequestError, ConflictError, ErrorCode, NotFoundError
from app.utils.logging import log_event

MAX_PENDING_PER_PARTNER = 3
ALLOWED_CATEGORIES = ("mechanical", "towing", "washing")


def _item(row, code: Optional[str]) -> ServiceRequestItem:
    return ServiceRequestItem(id=row.id, name=row.name, note=row.note, status=row.status, service_code=code,
                              decision_note=row.decision_note, created_at=row.created_at, decided_at=row.decided_at)


async def create_request(db: AsyncSession, payload: ServiceRequestCreate, identity: Identity) -> ServiceRequestItem:
    partner_id = identity.local_id
    if await repo.pending_with_name(db, partner_id, payload.name):
        raise ConflictError(ErrorCode.TOO_MANY_SERVICE_REQUESTS, "You have already asked for this skill.")
    if await repo.count_pending(db, partner_id) >= MAX_PENDING_PER_PARTNER:
        raise ConflictError(ErrorCode.TOO_MANY_SERVICE_REQUESTS,
                            f"You can have at most {MAX_PENDING_PER_PARTNER} requests waiting for review.")
    row = await repo.add_request(db, partner_id=partner_id, name=payload.name, note=payload.note)
    item = _item(row, None)
    await db.commit()
    log_event("service_request_created", actor_role="partner", outcome="success")
    return item


async def list_mine(db: AsyncSession, identity: Identity) -> ServiceRequestListResponse:
    rows = await repo.list_for_partner(db, identity.local_id)
    return ServiceRequestListResponse(items=[_item(r, code) for r, code in rows])


async def list_for_staff(db: AsyncSession, status: Optional[str]) -> AdminServiceRequestListResponse:
    rows = await repo.list_for_staff(db, status)
    items = [
        AdminServiceRequestItem(**_item(r, code).model_dump(), partner_id=r.partner_id,
                                partner_name=pname, partner_phone=pphone)
        for r, pname, pphone, code in rows
    ]
    return AdminServiceRequestListResponse(items=items, total=len(items))


async def decide(db: AsyncSession, request_id: uuid.UUID, payload: AdminServiceRequestDecision,
                 identity: Identity) -> ServiceRequestItem:
    from app.services import notification_service

    row = await repo.get_for_update(db, request_id)
    if row is None:
        raise NotFoundError(ErrorCode.SERVICE_REQUEST_NOT_FOUND, "Skill request not found")
    if row.status != "pending":
        await db.rollback()
        raise ConflictError(ErrorCode.SERVICE_REQUEST_CLOSED, "This request has already been decided.")

    code: Optional[str] = None
    prompt: list = []
    details: dict = {"request_name": row.name}
    if payload.approve:
        if payload.existing_code:
            service = await repo.get_service_by_code(db, payload.existing_code)
            if service is None:
                raise BadRequestError(ErrorCode.INVALID_SERVICE_CODE, "No service with that code")
            details["mapped_to"] = service.code
        else:
            if payload.category_code not in ALLOWED_CATEGORIES:
                raise BadRequestError(ErrorCode.INVALID_CATEGORY_CODE,
                                      f"category_code must be one of {', '.join(ALLOWED_CATEGORIES)}")
            if await repo.get_service_by_code(db, payload.code):
                raise ConflictError(ErrorCode.SERVICE_CODE_TAKEN,
                                    "A service with that code exists. Approve onto it with existing_code instead.")
            category = await repo.get_category_by_code(db, payload.category_code)
            if category is None:
                raise BadRequestError(ErrorCode.INVALID_CATEGORY_CODE, "Unknown category")
            service = await repo.create_service(db, code=payload.code, name=payload.name, category_id=category.id,
                                                base_price=payload.base_price, booking_only=payload.booking_only)
            details.update(created=service.code, base_price=str(payload.base_price),
                           category=payload.category_code, booking_only=payload.booking_only)
            # ADR-059 amendment: others in the trade may offer it too.
            prompt = list(await repo.partners_to_prompt(
                db, category_id=category.id, service_id=service.id, exclude=row.partner_id))
            details["prompted_partners"] = len(prompt)
        await partner_repository.link_services(db, partner_id=row.partner_id, service_ids=[service.id])
        row.service_id = service.id
        row.status = "approved"
        code = service.code
    else:
        row.status = "rejected"
    row.decided_by = identity.local_id
    row.decided_at = datetime.now(timezone.utc)
    row.decision_note = payload.reason
    await db.flush()
    await admin_ops_repository.add_audit(
        db, admin_id=identity.local_id,
        action="service_request_approved" if payload.approve else "service_request_rejected",
        target_type="partner", target_id=row.partner_id, reason=payload.reason, details=details,
    )
    await notification_service.notify_partner(
        db, row.partner_id, "service_request_approved" if payload.approve else "service_request_rejected")
    for pid in prompt:
        await notification_service.notify_partner(db, pid, "service_available")
    item = _item(row, code)
    await db.commit()
    log_event("service_request_decided", admin_id=str(identity.local_id), approved=payload.approve, outcome="success")
    return item
