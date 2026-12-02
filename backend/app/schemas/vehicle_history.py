"""One vehicle's history (ADR-065)."""
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, Field

from app.schemas.fleet import ProofState
from app.schemas.vehicle import VehicleItem

Kind = Literal["repair", "handover_out", "handover_in"]


class HistoryPhoto(BaseModel):
    """A job photo: get a 60-second link from GET /jobs/{job_id}/photos/{photo_id}/url."""
    stage: Literal["before", "after", "pickup", "drop"]
    photo_id: uuid.UUID


class HistoryItem(BaseModel):
    kind: Kind
    at: datetime                             # when it was asked for (repair) or started (hand-over)
    job_id: Optional[uuid.UUID] = None
    handover_id: Optional[uuid.UUID] = None
    status: str                              # job status, or the hand-over state
    service_name: Optional[str] = None
    partner_name: Optional[str] = None
    rider_name: Optional[str] = None
    completed_at: Optional[datetime] = None
    price_estimate: Optional[Decimal] = None
    price_final: Optional[Decimal] = None
    odometer_km: Optional[int] = None
    is_fleet_job: bool = False
    proof: ProofState = "not_required"
    photos: list[HistoryPhoto] = Field(default_factory=list)
    # Hand-over photo: GET /fleets/me/handovers/{handover_id}/photo-url
    has_photo: bool = False


class VehicleHistory(BaseModel):
    vehicle: VehicleItem
    viewer: Literal["owner", "manager"]
    items: list[HistoryItem]
    next_before: Optional[datetime] = None   # send back as ?before= for the next page
