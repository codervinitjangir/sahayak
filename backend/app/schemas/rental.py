"""Schemas for rented vehicles (ADR-068)."""
import re
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

Stage = Literal["pickup", "return"]
Side = Literal["front", "back", "left", "right", "odometer"]
BodySide = Literal["front", "back", "left", "right"]
ItemState = Literal["ok", "problem"]
RentalState = Literal["active", "ended"]

SIDES: tuple[str, ...] = ("front", "back", "left", "right")    # always required
# The odometer photo is required only when a reading is typed (submit_check).
PHOTO_SLOTS: tuple[str, ...] = SIDES + ("odometer",)
# Fixed in code so a pick-up and a return always compare item by item.
CHECK_ITEMS: tuple[str, ...] = ("tyres", "brakes", "lights", "horn", "mirrors", "indicators", "body", "seat")


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


def clean_shop_name(v: str) -> str:
    v = " ".join(v.split())
    if len(v) < 2:
        raise ValueError("shop name is too short")
    return v


def clean_shop_phone(v: Optional[str]) -> Optional[str]:
    """An Indian mobile number, stored as +91XXXXXXXXXX. Empty means none."""
    if v is None:
        return None
    digits = re.sub(r"\D", "", v)
    if not digits:
        return None
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    elif len(digits) == 11 and digits.startswith("0"):
        digits = digits[1:]
    if len(digits) != 10 or digits[0] not in "6789":
        raise ValueError("shop phone must be a 10-digit Indian mobile number")
    return "+91" + digits


class RentalCreate(_Strict):
    vehicle_id: uuid.UUID
    shop_name: str = Field(..., max_length=80)
    shop_phone: Optional[str] = Field(None, max_length=20)
    return_by: Optional[datetime] = None

    @field_validator("shop_name")
    @classmethod
    def _name(cls, v: str) -> str:
        return clean_shop_name(v)

    @field_validator("shop_phone")
    @classmethod
    def _phone(cls, v: Optional[str]) -> Optional[str]:
        return clean_shop_phone(v)


class RentalUpdate(_Strict):
    """Only the fields sent change. return_by: null clears it."""

    shop_name: Optional[str] = Field(None, max_length=80)
    shop_phone: Optional[str] = Field(None, max_length=20)
    return_by: Optional[datetime] = None

    @field_validator("shop_name")
    @classmethod
    def _name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            raise ValueError("shop name cannot be removed")
        return clean_shop_name(v)

    @field_validator("shop_phone")
    @classmethod
    def _phone(cls, v: Optional[str]) -> Optional[str]:
        return clean_shop_phone(v)


class CheckSubmit(_Strict):
    items: dict[str, ItemState]
    level_pct: Optional[int] = Field(None, ge=0, le=100)
    odometer_km: Optional[int] = Field(None, ge=0, le=2_000_000)
    note: Optional[str] = Field(None, max_length=300)

    @field_validator("items")
    @classmethod
    def _all_items(cls, v: dict[str, str]) -> dict[str, str]:
        if set(v) != set(CHECK_ITEMS):
            raise ValueError(f"items must have exactly these keys: {', '.join(CHECK_ITEMS)}")
        return {k: v[k] for k in CHECK_ITEMS}

    @field_validator("note")
    @classmethod
    def _note(cls, v: Optional[str]) -> Optional[str]:
        v = " ".join((v or "").split())
        return v or None


class ReimbursedUpdate(_Strict):
    reimbursed: bool


class CheckPhoto(BaseModel):
    side: Side
    taken_at: datetime
    warnings: list[str] = []
    has_photo: bool


class RentalCheckOut(BaseModel):
    stage: Stage
    state: Literal["open", "done"]
    photos: list[CheckPhoto]
    missing_sides: list[BodySide]
    items: Optional[dict[str, ItemState]] = None
    level_pct: Optional[int] = None
    odometer_km: Optional[int] = None
    note: Optional[str] = None
    done_at: Optional[datetime] = None


class RentalBill(BaseModel):
    job_id: uuid.UUID
    service_name: str
    requested_at: datetime
    completed_at: Optional[datetime] = None
    price_final: Optional[Decimal] = None
    paid: bool
    reimbursed_at: Optional[datetime] = None


class RentalComparison(BaseModel):
    """Computed on read when both checks are done; never stored."""

    new_problems: list[str]
    fixed: list[str]
    km_driven: Optional[int] = None
    level_change: Optional[int] = None


class RentalDetail(BaseModel):
    id: uuid.UUID
    state: RentalState
    vehicle_id: Optional[uuid.UUID] = None
    vehicle_number: str
    shop_name: str
    shop_phone: Optional[str] = None
    starts_at: datetime
    return_by: Optional[datetime] = None
    ended_at: Optional[datetime] = None
    overdue: bool
    checks: dict[str, Optional[RentalCheckOut]]
    comparison: Optional[RentalComparison] = None
    bills: list[RentalBill]
    bills_total: Decimal
    not_reimbursed_total: Decimal
    check_items: list[str]


class RentalSummary(BaseModel):
    id: uuid.UUID
    state: RentalState
    vehicle_number: str
    shop_name: str
    starts_at: datetime
    return_by: Optional[datetime] = None
    ended_at: Optional[datetime] = None


class RentalActive(BaseModel):
    rental: Optional[RentalDetail] = None


class RentalPhotoUrl(BaseModel):
    url: str
    expires_in: int
