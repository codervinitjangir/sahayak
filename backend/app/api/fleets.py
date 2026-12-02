"""Sahayak Fleet (ADR-062) and Proof (ADR-063). Thin handlers only."""
import uuid
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api import API_V1_PREFIX
from app.config.database import get_db
from app.schemas.common import ApiResponse, envelope
from app.schemas.fleet import (
    FleetCreate,
    FleetJobDetail,
    FleetJobList,
    FleetJoin,
    FleetMemberItem,
    FleetReport,
    FleetSettings,
    FleetVehicle,
    JobProofResponse,
    MemberRole,
    MyFleetResponse,
    OverrideRequest,
    ProofCodeResponse,
    ProofPhotoResponse,
    ReviewRequest,
)
from app.services import fleet_service, proof_service
from app.services.auth_service import Identity
from app.utils.auth import get_current_identity, require_partner, require_user
from app.utils.errors import AppError, ErrorCode

router = APIRouter(prefix=f"{API_V1_PREFIX}/fleets", tags=["fleets"])
proof_router = APIRouter(prefix=f"{API_V1_PREFIX}/jobs", tags=["proof"])

User = Depends(require_user)
Db = Depends(get_db)


@router.get("/me", response_model=ApiResponse[MyFleetResponse], summary="My fleet, or none")
async def my_fleet(identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    """200 even when the feature is off (enabled=false) or the caller has no fleet (fleet=null)."""
    return envelope(await fleet_service.my_fleet(db, identity.local_id))


@router.post("", response_model=ApiResponse[MyFleetResponse], status_code=status.HTTP_201_CREATED,
             summary="Start a fleet; the caller becomes its manager")
async def create_fleet(payload: FleetCreate, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    return envelope(await fleet_service.create_fleet(db, identity.local_id, payload.name))


@router.post("/join", response_model=ApiResponse[MyFleetResponse], summary="Join a fleet as a rider with its code")
async def join_fleet(payload: FleetJoin, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    return envelope(await fleet_service.join_fleet(db, identity.local_id, payload.code, payload.vehicle_id))


@router.put("/me/vehicle", response_model=ApiResponse[MyFleetResponse], summary="Which of my vehicles is the fleet's")
async def set_my_vehicle(payload: FleetVehicle, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    return envelope(await fleet_service.set_my_vehicle(db, identity.local_id, payload.vehicle_id))


@router.post("/me/leave", response_model=ApiResponse[MyFleetResponse], summary="Leave my fleet")
async def leave_fleet(identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    return envelope(await fleet_service.leave_fleet(db, identity.local_id))


@router.post("/me/join-code", response_model=ApiResponse[MyFleetResponse], summary="Manager: make a new join code")
async def rotate_code(identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    return envelope(await fleet_service.rotate_code(db, identity.local_id))


@router.patch("/me", response_model=ApiResponse[MyFleetResponse], summary="Manager: switch proof on or off")
async def change_settings(payload: FleetSettings, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[MyFleetResponse]:
    return envelope(await fleet_service.change_settings(db, identity.local_id, payload.proof_required))


@router.get("/me/members", response_model=ApiResponse[list[FleetMemberItem]], summary="Manager: people in the fleet")
async def list_members(identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[list[FleetMemberItem]]:
    return envelope(await fleet_service.list_members(db, identity.local_id))


@router.delete("/me/members/{member_id}", response_model=ApiResponse[list[FleetMemberItem]], summary="Manager: remove a person")
async def remove_member(member_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[list[FleetMemberItem]]:
    return envelope(await fleet_service.remove_member(db, identity.local_id, member_id))


@router.put("/me/members/{member_id}/role", response_model=ApiResponse[list[FleetMemberItem]], summary="Manager: change a role")
async def set_role(member_id: uuid.UUID, payload: MemberRole, identity: Identity = User,
                   db: AsyncSession = Db) -> ApiResponse[list[FleetMemberItem]]:
    return envelope(await fleet_service.set_role(db, identity.local_id, member_id, payload.role))


@router.get("/me/jobs", response_model=ApiResponse[FleetJobList], summary="Manager: breakdowns, newest first")
async def list_jobs(state: Literal["live", "past", "all"] = "all", limit: int = Query(50, ge=1, le=100),
                    offset: int = Query(0, ge=0, le=100_000), identity: Identity = User,
                    db: AsyncSession = Db) -> ApiResponse[FleetJobList]:
    live: Optional[bool] = {"live": True, "past": False, "all": None}[state]
    return envelope(await fleet_service.list_fleet_jobs(db, identity.local_id, live=live, limit=limit, offset=offset))


@router.get("/me/jobs/{job_id}", response_model=ApiResponse[FleetJobDetail], summary="Manager: one breakdown")
async def job_detail(job_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[FleetJobDetail]:
    return envelope(await fleet_service.fleet_job_detail(db, identity, job_id))


@router.get("/me/report", response_model=ApiResponse[FleetReport], summary="Manager: breakdown report")
async def report(days: int = Query(30, ge=1, le=365), identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[FleetReport]:
    return envelope(await fleet_service.report(db, identity.local_id, days))


# --- proof ---------------------------------------------------------------------------

@proof_router.get("/{job_id}/proof", response_model=ApiResponse[JobProofResponse], summary="Proof state of a job")
async def get_proof(job_id: uuid.UUID, identity: Identity = Depends(get_current_identity), db: AsyncSession = Db) -> ApiResponse[JobProofResponse]:
    """Owner, assigned partner, fleet manager or staff; anyone else 404. required=false on an ordinary job."""
    return envelope(await proof_service.get_proof(db, job_id, identity))


@proof_router.post("/{job_id}/proof/code", response_model=ApiResponse[ProofCodeResponse], summary="Rider: the live code to show")
async def issue_code(job_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[ProofCodeResponse]:
    """409 PROOF_NOT_OPEN when no photo is needed now. Never available to the partner or the manager."""
    return envelope(await proof_service.issue_code(db, job_id, identity.local_id))


async def _body(request: Request) -> bytes:
    """The raw photo. Stops reading as soon as it is too big."""
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > proof_service.PHOTO_MAX_BYTES:
            raise AppError(413, ErrorCode.PROOF_PHOTO_TOO_LARGE, "The photo is over 5 MB.")
    return bytes(data)


@proof_router.post("/{job_id}/proof/photos/{stage}", response_model=ApiResponse[ProofPhotoResponse],
                   summary="Partner: send a proof photo (raw image bytes)")
async def send_photo(job_id: uuid.UUID, stage: Literal["before", "after"], request: Request,
                     identity: Identity = Depends(require_partner), db: AsyncSession = Db) -> ApiResponse[ProofPhotoResponse]:
    """200 with accepted=false and the reason when refused; every try is recorded."""
    data = await _body(request)
    # After the whole body: a stalled upload must not buy time to edit the photo.
    received_at = datetime.now(timezone.utc)
    return envelope(await proof_service.send_photo(db, job_id, identity.local_id, stage, data, received_at))


@proof_router.post("/{job_id}/proof/attempts/{attempt_id}/review", response_model=ApiResponse[JobProofResponse],
                   summary="Manager: answer a warning on a photo")
async def review(job_id: uuid.UUID, attempt_id: uuid.UUID, payload: ReviewRequest, identity: Identity = User,
                 db: AsyncSession = Db) -> ApiResponse[JobProofResponse]:
    return envelope(await proof_service.review(db, job_id, attempt_id, identity, ok=payload.ok, note=payload.note))


@proof_router.post("/{job_id}/proof/override", response_model=ApiResponse[JobProofResponse],
                   summary="Manager: continue without proof (job says NOT PROVEN)")
async def override(job_id: uuid.UUID, payload: OverrideRequest, identity: Identity = User,
                   db: AsyncSession = Db) -> ApiResponse[JobProofResponse]:
    return envelope(await proof_service.override(db, job_id, identity, payload.reason))
