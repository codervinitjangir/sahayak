"""Rented vehicles (ADR-068). Thin handlers only. Every route: 404 RENTALS_DISABLED
while the switch is off, 404 RENTAL_NOT_FOUND for someone else's rental."""
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import API_V1_PREFIX
from app.config.database import get_db
from app.schemas.common import ApiResponse, envelope
from app.schemas.rental import (
    CheckSubmit,
    ReimbursedUpdate,
    RentalActive,
    RentalCreate,
    RentalDetail,
    RentalPhotoUrl,
    RentalSummary,
    RentalUpdate,
    Side,
    Stage,
)
from app.services import rental_service
from app.services.auth_service import Identity
from app.utils.auth import require_user
from app.utils.errors import AppError, ErrorCode

router = APIRouter(prefix=f"{API_V1_PREFIX}/rentals", tags=["rentals"])

User = Depends(require_user)
Db = Depends(get_db)


async def _body(request: Request) -> bytes:
    """The raw photo. Stops reading as soon as it is too big."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > rental_service.PHOTO_MAX_BYTES:
            raise AppError(413, ErrorCode.PROOF_PHOTO_TOO_LARGE, "The photo is over 5 MB.")
    return bytes(data)


@router.get("/active", response_model=ApiResponse[RentalActive], summary="My active rental, or none")
async def active_rental(identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[RentalActive]:
    return envelope(await rental_service.get_active(db, identity.local_id))


@router.get("", response_model=ApiResponse[list[RentalSummary]], summary="My rentals, newest first")
async def list_rentals(limit: int = Query(20, ge=1, le=50), identity: Identity = User,
                       db: AsyncSession = Db) -> ApiResponse[list[RentalSummary]]:
    return envelope(await rental_service.list_mine(db, identity.local_id, limit=limit))


@router.post("", response_model=ApiResponse[RentalDetail], status_code=status.HTTP_201_CREATED,
             summary="Start a rental of one of my vehicles")
async def start_rental(payload: RentalCreate, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    """409 RENTAL_ALREADY_ACTIVE; 404 VEHICLE_NOT_FOUND."""
    return envelope(await rental_service.start(db, identity.local_id, payload))


@router.get("/{rental_id}", response_model=ApiResponse[RentalDetail], summary="One rental with its checks and bills")
async def get_rental(rental_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    return envelope(await rental_service.get_one(db, rental_id, identity.local_id))


@router.patch("/{rental_id}", response_model=ApiResponse[RentalDetail], summary="Change the shop or the return time")
async def update_rental(rental_id: uuid.UUID, payload: RentalUpdate, identity: Identity = User,
                        db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    """Active rentals only (409 RENTAL_NOT_ACTIVE)."""
    return envelope(await rental_service.update(db, rental_id, identity.local_id, payload))


@router.post("/{rental_id}/end", response_model=ApiResponse[RentalDetail], summary="End the rental")
async def end_rental(rental_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    return envelope(await rental_service.end(db, rental_id, identity.local_id))


@router.post("/{rental_id}/checks/{stage}/photos/{side}", response_model=ApiResponse[RentalDetail],
             summary="Send one side photo of a pick-up or return check (raw image bytes)")
async def send_check_photo(rental_id: uuid.UUID, stage: Stage, side: Side, request: Request,
                           identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    """Retaking a side replaces it until the check is submitted. 409 RENTAL_CHECK_LOCKED after."""
    data = await _body(request)
    received_at = datetime.now(timezone.utc)
    return envelope(await rental_service.send_photo(db, rental_id, identity.local_id, stage, side, data, received_at))


@router.post("/{rental_id}/checks/{stage}/submit", response_model=ApiResponse[RentalDetail],
             summary="Submit a check: checklist, readings, note; it never changes after")
async def submit_check(rental_id: uuid.UUID, stage: Stage, payload: CheckSubmit, identity: Identity = User,
                       db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    """409 RENTAL_CHECK_INCOMPLETE until all four sides are in, plus the odometer photo when a reading is typed; 400 ODOMETER_WENT_DOWN."""
    return envelope(await rental_service.submit_check(db, rental_id, identity.local_id, stage, payload))


@router.get("/{rental_id}/checks/{stage}/photos/{side}/url", response_model=ApiResponse[RentalPhotoUrl],
            summary="A 60-second link to one check photo")
async def check_photo_url(rental_id: uuid.UUID, stage: Stage, side: Side, identity: Identity = User,
                          db: AsyncSession = Db) -> ApiResponse[RentalPhotoUrl]:
    return envelope(await rental_service.photo_url(db, rental_id, identity.local_id, stage, side))


@router.put("/{rental_id}/bills/{job_id}/reimbursed", response_model=ApiResponse[RentalDetail],
            summary="Mark that the shop paid this bill back, or undo it")
async def set_reimbursed(rental_id: uuid.UUID, job_id: uuid.UUID, payload: ReimbursedUpdate,
                         identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[RentalDetail]:
    """404 RENTAL_BILL_NOT_FOUND unless the job is a completed bill of this rental."""
    return envelope(await rental_service.set_reimbursed(db, rental_id, identity.local_id, job_id, payload.reimbursed))
