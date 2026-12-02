"""Schemas for Sahayak Fleet and Proof (ADR-062, ADR-063)."""
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.job_safeguards import PriceRevisionResponse

Role = Literal["manager", "rider"]
Stage = Literal["before", "after"]
ProofState = Literal["not_required", "waiting", "needs_review", "proven", "not_proven"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FleetCreate(_Strict):
    name: str = Field(..., max_length=80)

    @field_validator("name")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 2:
            raise ValueError("name is too short")
        return v


class FleetJoin(_Strict):
    code: str = Field(..., min_length=4, max_length=16)
    vehicle_id: uuid.UUID


class FleetVehicle(_Strict):
    vehicle_id: Optional[uuid.UUID] = None


class FleetSettings(_Strict):
    proof_required: bool


class MemberRole(_Strict):
    role: Role


class ReviewRequest(_Strict):
    ok: bool
    note: Optional[str] = Field(None, max_length=300)


class OverrideRequest(_Strict):
    reason: str = Field(..., max_length=300)

    @field_validator("reason")
    @classmethod
    def _clean(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 5:
            raise ValueError("say why, in at least 5 characters")
        return v


class FleetInfo(BaseModel):
    id: uuid.UUID
    name: str
    join_code: Optional[str] = None          # managers only
    proof_required: bool


class MyFleetResponse(BaseModel):
    """enabled=false: hide everything about fleets."""
    enabled: bool
    proof_enabled: bool = False
    fleet: Optional[FleetInfo] = None
    role: Optional[Role] = None
    vehicle_id: Optional[uuid.UUID] = None


class FleetMemberItem(BaseModel):
    id: uuid.UUID
    role: Role
    name: str
    phone: str
    vehicle_number: Optional[str] = None
    vehicle_name: Optional[str] = None
    joined_at: datetime
    is_me: bool = False


class FleetJobItem(BaseModel):
    id: uuid.UUID
    status: str
    service_name: str
    vehicle_number: Optional[str] = None
    rider_name: Optional[str] = None
    rider_phone: Optional[str] = None
    partner_name: Optional[str] = None
    address: Optional[str] = None
    issue: Optional[str] = None
    price_estimate: Optional[Decimal] = None
    price_final: Optional[Decimal] = None
    requested_at: datetime
    accepted_at: Optional[datetime] = None
    started_at: Optional[datetime] = None    # the rider's start code was entered at the vehicle
    completed_at: Optional[datetime] = None
    cancelled_at: Optional[datetime] = None
    price_waiting: bool = False
    proof: ProofState
    needs_you: bool = False


class FleetJobList(BaseModel):
    items: list[FleetJobItem]
    has_more: bool


class TimelineItem(BaseModel):
    status: str
    at: datetime


class ProofAttemptItem(BaseModel):
    id: uuid.UUID
    stage: Stage
    result: str
    message: str
    warnings: list[str] = Field(default_factory=list)
    review: Literal["none", "pending", "ok", "rejected"]
    review_note: Optional[str] = None
    photo_id: Optional[uuid.UUID] = None
    sha256: Optional[str] = None
    created_at: datetime


class JobProofResponse(BaseModel):
    """GET /jobs/{id}/proof. required=false: show nothing."""
    job_id: uuid.UUID
    required: bool
    state: ProofState
    viewer: Literal["owner", "partner", "manager", "staff"]
    fleet_name: Optional[str] = None
    next_stage: Optional[Stage] = None
    # False while the step is not open yet, for example 'after' before work starts.
    can_send_now: bool = False
    attempts: list[ProofAttemptItem] = Field(default_factory=list)
    override_reason: Optional[str] = None
    override_at: Optional[datetime] = None


class FleetJobDetail(BaseModel):
    job: FleetJobItem
    timeline: list[TimelineItem]
    revisions: list[PriceRevisionResponse]
    price_allowed_max: Optional[Decimal] = None
    proof: JobProofResponse


class ProofCodeResponse(BaseModel):
    stage: Stage
    qr: str                                  # a PNG data URI
    refresh_in: int


class ProofPhotoResponse(BaseModel):
    accepted: bool
    attempt: ProofAttemptItem
    proof: JobProofResponse


class DayStat(BaseModel):
    """One India calendar day of the report, for the "fixed in" chart. Only days with a breakdown."""
    day: date
    breakdowns: int
    fixed: int
    fixed_median_min: Optional[float] = None


class TimeStat(BaseModel):
    """Median over `count` breakdowns that have both times. Null with none."""
    count: int
    median_min: Optional[float] = None
    slowest_min: Optional[float] = None


class RepeatVehicle(BaseModel):
    vehicle_number: str
    breakdowns: int
    cost: Decimal


class FleetReport(BaseModel):
    days: int
    from_at: datetime
    breakdowns: int
    completed: int
    cancelled: int
    no_mechanic: int
    live: int
    to_accept: TimeStat
    to_start: TimeStat
    to_fixed: TimeStat
    total_cost: Decimal
    average_cost: Optional[Decimal] = None
    repeat_vehicles: list[RepeatVehicle]
    proven: int
    not_proven: int
    photos_refused: int
    daily: list[DayStat] = []
    truncated: bool = False
    note: str
