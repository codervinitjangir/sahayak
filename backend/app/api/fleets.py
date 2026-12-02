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
    HandoverCodeResponse,
    HandoverItem,
    HandoverList,
    HandoverPhotoResponse,
    HandoverPhotoUrl,
    HandoverStart,
    JobProofResponse,
    MemberRole,
    MyFleetResponse,
    OverrideRequest,
    ProofCodeResponse,
    ProofPhotoResponse,
    ReviewRequest,
)
from app.schemas.vehicle_history import VehicleHistory
from app.services import fleet_service, handover_service, proof_service, vehicle_history_service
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


@router.get("/me/vehicles/{vehicle_id}/history", response_model=ApiResponse[VehicleHistory],
            summary="Manager: one fleet vehicle's repairs and hand-overs (ADR-065)")
async def vehicle_history(vehicle_id: uuid.UUID, before: Optional[datetime] = None,
                          limit: int = Query(20, ge=1, le=50), identity: Identity = User,
                          db: AsyncSession = Db) -> ApiResponse[VehicleHistory]:
    """Only a current member's fleet vehicle, and only the fleet's own records of it; otherwise 404 VEHICLE_NOT_FOUND."""
    return envelope(await vehicle_history_service.manager_history(db, vehicle_id, identity.local_id,
                                                                  before=before, limit=limit))


# --- rental hand-over (ADR-067) --------------------------------------------------------

@router.post("/me/handovers", response_model=ApiResponse[HandoverItem], status_code=status.HTTP_201_CREATED,
             summary="Manager: start a hand-out or a return")
async def start_handover(payload: HandoverStart, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[HandoverItem]:
    """409 HANDOVER_ALREADY_OPEN, HANDOVER_NO_VEHICLE; 404 FLEET_MEMBER_NOT_FOUND."""
    return envelope(await handover_service.start(db, identity.local_id, payload.member_id, payload.direction))


@router.get("/me/handovers", response_model=ApiResponse[HandoverList], summary="Hand-overs: a manager's fleet, or a rider's own")
async def list_handovers(open_only: bool = False, limit: int = Query(50, ge=1, le=100), identity: Identity = User,
                         db: AsyncSession = Db) -> ApiResponse[HandoverList]:
    return envelope(await handover_service.list_mine(db, identity.local_id, open_only=open_only, limit=limit))


@router.post("/me/handovers/{handover_id}/code", response_model=ApiResponse[HandoverCodeResponse],
             summary="Rider: the live code to show")
async def handover_code(handover_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[HandoverCodeResponse]:
    """Only the rider of this hand-over. 409 HANDOVER_NOT_OPEN once it is done or cancelled."""
    return envelope(await handover_service.issue_code(db, handover_id, identity.local_id))


@router.post("/me/handovers/{handover_id}/photo", response_model=ApiResponse[HandoverPhotoResponse],
             summary="Manager: send the hand-over photo (raw image bytes)")
async def handover_photo(handover_id: uuid.UUID, request: Request,
                         odometer_km: Optional[int] = Query(None, ge=0, le=2_000_000),
                         note: Optional[str] = Query(None, max_length=200),
                         identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[HandoverPhotoResponse]:
    """200 with accepted=false and the reason when refused."""
    data = await _body(request)
    received_at = datetime.now(timezone.utc)
    return envelope(await handover_service.send_photo(db, handover_id, identity.local_id, data, received_at,
                                                      odometer_km=odometer_km, note=note))


@router.post("/me/handovers/{handover_id}/cancel", response_model=ApiResponse[HandoverItem], summary="Manager: cancel an open hand-over")
async def cancel_handover(handover_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[HandoverItem]:
    return envelope(await handover_service.cancel(db, handover_id, identity.local_id))


@router.get("/me/handovers/{handover_id}/photo-url", response_model=ApiResponse[HandoverPhotoUrl],
            summary="A 60-second link to the hand-over photo")
async def handover_photo_url(handover_id: uuid.UUID, identity: Identity = User, db: AsyncSession = Db) -> ApiResponse[HandoverPhotoUrl]:
    return envelope(await handover_service.photo_url(db, handover_id, identity))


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
