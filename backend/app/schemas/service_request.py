"""Partner skill requests (ADR-059)."""
import re
import uuid
from datetime import datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

CODE_RE = re.compile(r"^[a-z][a-z0-9_]{2,39}$")


class ServiceRequestCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(..., min_length=3, max_length=60, description="e.g. 'Car AC repair'")
    note: Optional[str] = Field(None, max_length=300, description="Experience, tools, anything staff should know.")

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str) -> str:
        v = " ".join(v.split())
        if len(v) < 3:
            raise ValueError("Name is too short")
        return v

    @field_validator("note")
    @classmethod
    def clean_note(cls, v: Optional[str]) -> Optional[str]:
        v = (v or "").strip()
        return v or None


class ServiceRequestItem(BaseModel):
    id: uuid.UUID
    name: str
    note: Optional[str] = None
    status: Literal["pending", "approved", "rejected"]
    service_code: Optional[str] = Field(None, description="Set once approved: the catalogue code you now offer.")
    decision_note: Optional[str] = None
    created_at: datetime
    decided_at: Optional[datetime] = None


class ServiceRequestListResponse(BaseModel):
    items: List[ServiceRequestItem]


class AdminServiceRequestItem(ServiceRequestItem):
    partner_id: uuid.UUID
    partner_name: str
    partner_phone: str


class AdminServiceRequestListResponse(BaseModel):
    items: List[AdminServiceRequestItem]
    total: int


class AdminServiceRequestDecision(BaseModel):
    """Approve by creating a new service, or by mapping to an existing code; or reject."""
    model_config = ConfigDict(extra="forbid")
    approve: bool
    reason: str = Field(..., min_length=3, max_length=500, description="Audited. Shown to the partner when rejecting.")
    existing_code: Optional[str] = Field(None, description="Approve onto a service that already exists.")
    code: Optional[str] = Field(None, description="New service code, lower_snake_case.")
    name: Optional[str] = Field(None, min_length=3, max_length=60, description="Name owners will see.")
    category_code: Optional[str] = Field(None, description="mechanical, towing or washing.")
    base_price: Optional[Decimal] = Field(None, gt=0, le=50000, max_digits=10, decimal_places=2)
    booking_only: bool = False

    @model_validator(mode="after")
    def shape(self):
        if not self.approve or self.existing_code:
            return self
        missing = [f for f in ("code", "name", "category_code", "base_price") if getattr(self, f) in (None, "")]
        if missing:
            raise ValueError(f"To create a new service, give: {', '.join(missing)}")
        if not CODE_RE.match(self.code or ""):
            raise ValueError("code must be lower_snake_case, 3 to 40 characters")
        return self
