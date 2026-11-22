"""Partner skill requests and their staff review (ADR-059). Thin handlers only."""
import uuid
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import API_V1_PREFIX
from app.config.database import get_db
from app.schemas.common import ApiResponse, envelope
from app.schemas.service_request import (
    AdminServiceRequestDecision,
    AdminServiceRequestListResponse,
    ServiceRequestCreate,
    ServiceRequestItem,
    ServiceRequestListResponse,
)
from app.services import service_request_service as svc
from app.services.auth_service import Identity
from app.utils.auth import require_partner, require_staff

partner_router = APIRouter(prefix=f"{API_V1_PREFIX}/partners/me/service-requests", tags=["partner skill requests"])
admin_router = APIRouter(prefix=f"{API_V1_PREFIX}/admin/service-requests", tags=["admin skill requests"])


@partner_router.post("", response_model=ApiResponse[ServiceRequestItem], status_code=status.HTTP_201_CREATED,
                     summary="Ask staff to add a skill that is not in the catalogue")
async def create_request(payload: ServiceRequestCreate, identity: Identity = Depends(require_partner),
                         db: AsyncSession = Depends(get_db)) -> ApiResponse[ServiceRequestItem]:
    """409 TOO_MANY_SERVICE_REQUESTS for a duplicate or more than 3 waiting."""
    return envelope(await svc.create_request(db, payload, identity))


@partner_router.get("", response_model=ApiResponse[ServiceRequestListResponse], summary="My skill requests")
async def list_mine(identity: Identity = Depends(require_partner),
                    db: AsyncSession = Depends(get_db)) -> ApiResponse[ServiceRequestListResponse]:
    return envelope(await svc.list_mine(db, identity))


@admin_router.get("", response_model=ApiResponse[AdminServiceRequestListResponse], summary="Skill requests to review")
async def list_for_staff(status_filter: Optional[Literal["pending", "approved", "rejected"]] = Query("pending", alias="status"),
                         identity: Identity = Depends(require_staff("partners")),
                         db: AsyncSession = Depends(get_db)) -> ApiResponse[AdminServiceRequestListResponse]:
    return envelope(await svc.list_for_staff(db, status_filter))


@admin_router.post("/{request_id}/decision", response_model=ApiResponse[ServiceRequestItem],
                   summary="Approve (new or existing service) or reject a skill request (audited)")
async def decide(request_id: uuid.UUID, payload: AdminServiceRequestDecision,
                 identity: Identity = Depends(require_staff("partners")),
                 db: AsyncSession = Depends(get_db)) -> ApiResponse[ServiceRequestItem]:
    """404 SERVICE_REQUEST_NOT_FOUND; 409 SERVICE_REQUEST_CLOSED if already decided;
    409 SERVICE_CODE_TAKEN for a new code that exists; 400 INVALID_SERVICE_CODE /
    INVALID_CATEGORY_CODE."""
    return envelope(await svc.decide(db, request_id, payload, identity))
