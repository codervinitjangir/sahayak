import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional, List, Literal
from pydantic import BaseModel, ConfigDict, Field

# Sahayak support / dispatch helpline (confirmed by the team 2026-11-15).
# Mirrors mobile/src/constants/support.ts and web LegalPage.
SUPPORT_HELPLINE = "+91 92505 43490"


# Job Assignment schemas
class JobAssignmentBase(BaseModel):
    partner_id: Optional[uuid.UUID] = None
    status: Optional[
        Literal["offered", "accepted", "rejected", "timed_out", "completed"]
    ] = "offered"
    distance_at_offer_m: Optional[Decimal] = None
    estimated_arrival_min: Optional[int] = None
    matching_score: Optional[Decimal] = None
    assignment_rank: Optional[int] = None
    rejection_reason: Optional[str] = None


class JobAssignmentCreate(JobAssignmentBase):
    job_id: uuid.UUID


class JobAssignmentResponse(JobAssignmentBase):
    id: uuid.UUID
    job_id: uuid.UUID
    offered_at: datetime
    responded_at: Optional[datetime] = None
    accepted_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


# Job Status History schemas
class JobStatusHistoryBase(BaseModel):
    status: Optional[str] = None
    note: Optional[str] = None


class JobStatusHistoryCreate(JobStatusHistoryBase):
    job_id: uuid.UUID


class JobStatusHistoryResponse(JobStatusHistoryBase):
    id: uuid.UUID
    job_id: uuid.UUID
    changed_at: datetime

    model_config = ConfigDict(from_attributes=True)


# Job schemas
class JobBase(BaseModel):
    service_id: int
    vehicle_id: Optional[uuid.UUID] = None
    vehicle_number: Optional[str] = None
    pickup_address_text: Optional[str] = None
    issue_description: Optional[str] = None
    issue_photo_urls: Optional[List[str]] = None
    price_estimate: Optional[Decimal] = None


class JobCreate(JobBase):
    user_id: Optional[uuid.UUID] = None
    pickup_latitude: float
    pickup_longitude: float
    drop_latitude: Optional[float] = None
    drop_longitude: Optional[float] = None


class JobResponse(JobBase):
    id: uuid.UUID
    user_id: Optional[uuid.UUID] = None
    status: str
    scheduled_for: Optional[datetime] = None
    slot_end: Optional[datetime] = None
    repeat_weekly: bool = False
    # ADR-051: owner-facing. True when the job used a Sahayak Care call-out.
    care_covered: bool = False
    price_final: Optional[Decimal] = None
    requested_at: datetime
    completed_at: Optional[datetime] = None
    cancelled_at: Optional[datetime] = None
    cancellation_reason: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class JobCreateRequest(BaseModel):
    """Inbound payload for POST /jobs — what a driver's app sends on breakdown.

    Deliberately different from JobCreate above: it takes a service_code instead
    of a service_id and plain pickup_lat/pickup_lng floats, so a client never has
    to know database ids or how to spell PostGIS WKT. The service layer resolves
    the code and builds the geography point.

    There is no user_id here, and there must not be one. The requester's identity
    comes from the verified Supabase token via Depends(require_user); a client
    that sends user_id anyway has it ignored, because Pydantic drops unknown
    fields by default. Re-adding it would reopen the impersonation hole this
    field used to be.
    """
    vehicle_id: uuid.UUID
    service_code: str = Field(..., min_length=1, max_length=40)
    pickup_lat: float = Field(..., ge=-90.0, le=90.0)
    pickup_lng: float = Field(..., ge=-180.0, le=180.0)
    pickup_address_text: Optional[str] = None
    issue_description: Optional[str] = None
    scheduled_for: Optional[datetime] = Field(
        None, description="ADR-050: book a slot instead of asking for help now. The start of one of "
                          "GET /jobs/schedule-slots, with a timezone. Omit for an emergency request.")
    repeat_weekly: bool = Field(
        False, description="ADR-061: book the same slot every week. Needs scheduled_for.")


class JobRepeatRequest(BaseModel):
    repeat_weekly: bool


class ScheduleSlot(BaseModel):
    start: datetime
    end: datetime
    label: str = Field(..., description="'Sun 23 Nov, 10:00-12:00' in India time")


class ScheduleSlotsResponse(BaseModel):
    slots: List[ScheduleSlot]
    release_lead_min: int = Field(..., description="Matching starts this many minutes before a slot.")


class JobRescheduleRequest(BaseModel):
    scheduled_for: datetime


class CurrentAssignmentResponse(BaseModel):
    """The job's current partner situation, flattened from job_assignments plus
    the partners row it points at, so a client can render "who is coming" without
    a second round trip."""
    status: str
    partner_id: Optional[uuid.UUID] = None
    partner_name: Optional[str] = None
    partner_phone: Optional[str] = None
    partner_rating: Optional[Decimal] = None
    # The sample size behind partner_rating, so a client can render "4.5 (12
    # jobs)" rather than a bare number. It matters more here than it usually
    # would: the score is Bayesian-smoothed toward a 3.5 prior (ADR-009), so a
    # mechanic with one rating and one with fifty are pulled toward the middle
    # by very different amounts, and the average alone cannot say which is which.
    partner_rating_count: Optional[int] = None
    estimated_arrival_min: Optional[int] = None


class JobTimelineEntry(BaseModel):
    """One state change from job_status_history, oldest first in the response.

    The timeline is what turns a status field into an explanation: it answers
    "how long did this sit unmatched?" and "was a partner assigned and then
    replaced?" without a second request or database access."""
    status: str
    changed_at: datetime
    note: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class JobDetailResponse(BaseModel):
    """Response for GET /jobs/{job_id}: the core job fields, the newest
    assignment, and the full status timeline. current_assignment is null until
    the dispatch engine offers the job to a partner, which is the signal a
    tracking screen polls on."""
    id: uuid.UUID
    status: str
    service_id: int
    service_code: Optional[str] = None
    service_name: Optional[str] = None
    vehicle_id: Optional[uuid.UUID] = None
    vehicle_number: Optional[str] = None
    pickup_address_text: Optional[str] = None
    # Released only to the owner and the assigned partner, on the same gate as
    # the partner contact details below. An offered-but-not-accepted partner
    # still gets only the address text.
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    issue_description: Optional[str] = None
    price_estimate: Optional[Decimal] = None
    price_final: Optional[Decimal] = None
    requested_at: datetime
    completed_at: Optional[datetime] = None
    scheduled_for: Optional[datetime] = None
    slot_end: Optional[datetime] = None
    repeat_weekly: bool = False
    # ADR-051: owner-facing. True when the job used a Sahayak Care call-out.
    care_covered: bool = False
    # The owner's contact details, for the assigned partner. Owner callers
    # already know them; bystanders get None.
    owner_name: Optional[str] = None
    owner_phone: Optional[str] = None
    # Owner-only. The partner must never receive the code through a read; they
    # verify it by submitting it to POST /jobs/{id}/start.
    start_code: Optional[str] = None
    # Owner-only. Appended to the public share link as ?t=...; without it
    # GET /jobs/{id}/public-tracking answers 404.
    share_token: Optional[str] = None
    current_assignment: Optional[CurrentAssignmentResponse] = None
    timeline: list[JobTimelineEntry] = Field(default_factory=list)

    # extra="forbid" because these last two fields were missing from this class
    # while job_service.get_job_with_status was already passing them. Pydantic
    # ignores undeclared keyword arguments by default, so the service built the
    # assignment and the timeline on every request and the response model threw
    # both away — silently, with a 200 and no log line. The endpoint's own
    # docstring promised "the signal a tracking screen polls on", and a client
    # polling for it would have waited forever.
    #
    # Forbidding extras turns that class of mistake into an immediate error at
    # the point of construction instead of missing data at the client. Safe
    # here: get_job_with_status is the only caller, and it passes exactly these
    # fields.
    model_config = ConfigDict(from_attributes=True, extra="forbid")


class AssignmentRespondRequest(BaseModel):
    """Inbound payload for POST /job-assignments/{assignment_id}/respond.

    Literal rather than a free string so an unrecognised action is a 422 naming
    the two valid values, not a silent fall-through to whichever branch the
    service happens to treat as the default. "accept" and "reject" are the only
    two answers a partner can give; letting an offer expire is a different thing
    entirely and is not a client action.

    rejection_reason is optional because requiring one would mean a partner in a
    hurry types anything to get the dialog closed, and a column full of "x" is
    worse than a column full of nulls.
    """
    action: Literal["accept", "reject"]
    rejection_reason: Optional[str] = Field(default=None, max_length=500)


class AssignmentRespondResponse(BaseModel):
    """What the partner app gets back after answering an offer.

    Confirmation, not the job. GET /jobs/{job_id} already owns the job
    representation — including the PII redaction rules about which fields a
    partner may see — and duplicating that shape here would mean two places to
    update the next time a field becomes sensitive, with one of them certain to
    be forgotten. So this returns the state that changed and nothing else.

    next_assignment_id is the offer that was passed to the following partner
    after a rejection. It is null on accept, and also null on a rejection that
    exhausted the candidate pool — in which case job_status will read
    'no_match_found', which is how the two cases are told apart.
    """
    assignment_id: uuid.UUID
    assignment_status: str
    job_id: uuid.UUID
    job_status: str
    responded_at: Optional[datetime] = None
    next_assignment_id: Optional[uuid.UUID] = None


class JobStartRequest(BaseModel):
    """Inbound payload for POST /jobs/{job_id}/start.

    The 4-digit code the owner reads out. This is a separate route from
    /status because it is the one transition that carries a proof: a partner
    can only move a job to in_progress by demonstrating they are on scene.
    Letting /status reach in_progress without the code would make the code
    advisory, which is the same as not having one.
    """

    start_code: str = Field(..., min_length=4, max_length=4, pattern=r"^\d{4}$")


class JobStatusTransitionRequest(BaseModel):
    """Inbound payload for POST /jobs/{job_id}/status — a partner moving a job
    they are working through its remaining states.

    Literal rather than a free string, for the same reason as
    AssignmentRespondRequest: an unrecognised status is a 422 naming the four
    valid values, not a database CHECK violation surfaced as a 500. The four
    listed here are the ones a *partner* can reach. 'requested', 'matching',
    'assigned' and 'no_match_found' are all written by the server — dispatch
    owns them — so accepting them here would let a client rewind a job.

    price_final and cancellation_reason are conditionally meaningful rather
    than conditionally valid, which is why neither is enforced here. Pydantic
    can express "required when status == 'completed'" with a model_validator,
    but the resulting failure is a 422 VALIDATION_ERROR, and the specification
    for this endpoint calls for a 400 with a code the client can branch on.
    job_service.transition_job_status owns both checks.
    """
    status: Literal["partner_en_route", "in_progress", "completed", "cancelled"]
    # ge=0 because a negative final price is not a discount, it is a bug. The
    # column is NUMERIC(10,2); Decimal rather than float keeps the value the
    # client sent from acquiring a binary-rounding tail on the way to money.
    price_final: Optional[Decimal] = Field(default=None, ge=0)
    cancellation_reason: Optional[str] = Field(default=None, max_length=500)


class JobStatusTransitionResponse(BaseModel):
    """What a partner gets back after moving a job.

    Confirmation, not the job — the same call AssignmentRespondResponse makes.
    GET /jobs/{job_id} already owns the full job representation *including* the
    rules about which fields each caller may see, and duplicating that shape
    here would mean two places to update the next time a field becomes
    sensitive, with one of them certain to be forgotten.

    It also keeps jobs.user_id out of a partner's hands. JobResponse carries it,
    and while it is only an opaque uuid, it is the owner's primary key — the
    same reasoning that withholds partner_id from non-participants in
    get_job_with_status applies in the other direction.

    assignment_status is here because it is the half of the transition a client
    cannot otherwise see, and on a completion or a cancellation it is the field
    that says the partner has actually been released from the job.
    """
    id: uuid.UUID
    status: str
    assignment_status: Optional[str] = None
    price_final: Optional[Decimal] = None
    completed_at: Optional[datetime] = None
    cancelled_at: Optional[datetime] = None
    cancellation_reason: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class JobCancelRequest(BaseModel):
    """Inbound payload for POST /jobs/{job_id}/cancel — an owner calling off
    their own booking.

    One optional field, and no `status`. That absence is the design: the
    partner's endpoint takes a target status because a partner has four of them
    to choose between, whereas an owner has exactly one thing they can do to a
    live job. Accepting a status here would mean accepting 'completed' as a
    value a customer can post, and no amount of downstream validation is as
    reliable as a field that does not exist.

    The reason is optional for the same reason it is optional on the partner
    side: a mandatory free-text field on a screen someone is tapping through in
    a hurry produces a column full of "x", which is worse than a column full of
    nulls because it looks like data.

    extra="forbid" so a client that sends `{"status": "cancelled"}` — the
    obvious guess if they have only read the other endpoint — gets a 422 naming
    the offending field rather than a silent 200 that ignored it.
    """
    cancellation_reason: Optional[str] = Field(default=None, max_length=500)

    model_config = ConfigDict(extra="forbid")


class JobCancelResponse(BaseModel):
    """What the owner's app gets back after cancelling.

    Confirmation, not the job — the same call JobStatusTransitionResponse and
    AssignmentRespondResponse make, so GET /jobs/{job_id} stays the single place
    that owns the job representation and its visibility rules.

    Deliberately *not* a reuse of JobStatusTransitionResponse, despite the
    overlap. That model carries price_final and completed_at, which on a
    cancellation are null by definition; shipping them would invite an owner app
    to render a price field that can never be populated on this path. It also
    exists to describe a *partner's* view, and its docstring reasons about
    withholding jobs.user_id from a partner — reasoning that does not transfer
    to the person who owns the row.

    assignment_status is null when the job was cancelled before anyone had been
    offered it, which is the normal case for a cancel from 'requested'. When it
    reads 'cancelled', a partner was released — and 'cancelled' is the point:
    see ADR-012 on why this must not be recorded as a rejection.
    """
    id: uuid.UUID
    status: str
    assignment_status: Optional[str] = None
    cancelled_at: Optional[datetime] = None
    cancellation_reason: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)


class DispatchAssignmentResponse(BaseModel):
    """One offer, as dispatch created it.

    Carries the audit fields — matching_score, score_components and
    was_baseline_choice — because the point of storing them is that they can be
    read back and argued with. A number with no breakdown is not an explanation.
    """
    id: uuid.UUID
    job_id: uuid.UUID
    partner_id: Optional[uuid.UUID] = None
    status: str
    assignment_rank: Optional[int] = None
    distance_at_offer_m: Optional[Decimal] = None
    matching_score: Optional[Decimal] = None
    score_components: Optional[dict] = None
    was_baseline_choice: Optional[bool] = None
    offered_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)



class JobHistoryItem(BaseModel):
    """One row of GET /api/v1/jobs — a job the caller was party to.

    Deliberately not JobDetailResponse. That shape carries the full status
    timeline and the assignment's contact details, which a list does not need and
    should not multiply: returning it per row would mean a twenty-row page hands
    out twenty phone numbers to render twenty dates.

    **What identity this does and does not carry.** `counterpart_name` is the other
    side of the job — the partner for an owner, the owner for a partner — and there
    is deliberately no `counterpart_phone`. ADR-017's rule is that contact release
    follows the assignment, and for a job that reached an assignment it already
    released; a name in your own history is within that. A phone number is not a
    label, it is an action, and the action belongs on the screen that performs it —
    `GET /jobs/{job_id}`, where the gate already lives. So a history row can say
    "Ramesh Kumar helped you" and a client that wants to call him reads the job.

    `price_final` is included and `price_estimate` is not, because the estimate is
    never written: `jobs.price_estimate` is nullable and nothing in the application
    sets it. Returning a column that is NULL on every row would read as "this job
    had no estimate" rather than "this system has no estimates".
    """

    id: uuid.UUID
    status: Literal[
        "scheduled",
        "requested",
        "matching",
        "assigned",
        "partner_en_route",
        "in_progress",
        "completed",
        "cancelled",
        "no_match_found",
    ]
    service_code: str
    service_name: str
    vehicle_id: Optional[uuid.UUID] = None
    vehicle_number: Optional[str] = None
    pickup_address_text: Optional[str] = None
    issue_description: Optional[str] = None
    price_final: Optional[Decimal] = Field(
        None, description="Set when a partner completes the job; null otherwise."
    )
    requested_at: datetime
    completed_at: Optional[datetime] = None
    cancelled_at: Optional[datetime] = None
    cancellation_reason: Optional[str] = None
    scheduled_for: Optional[datetime] = None
    slot_end: Optional[datetime] = None
    repeat_weekly: bool = False
    # ADR-051: owner-facing. True when the job used a Sahayak Care call-out.
    care_covered: bool = False
    counterpart_name: Optional[str] = Field(
        None,
        description=(
            "The partner's name for an owner, the owner's name for a partner. "
            "Null when no partner ever accepted — requested, matching and "
            "no_match_found jobs have no counterpart. No phone number here by "
            "design: read GET /jobs/{job_id} for contact details (ADR-017)."
        ),
    )

    model_config = ConfigDict(from_attributes=True)


class JobHistoryResponse(BaseModel):
    """A page of the caller's jobs, newest first.

    Field-for-field the shape NotificationListResponse uses, down to `has_more`.
    Two paginated reads in one API that page differently is two things a client has
    to learn, and the second one is always the one someone gets wrong.
    """

    items: List[JobHistoryItem]
    total: int = Field(
        ...,
        description=(
            "The caller's jobs in total, not on this page. For a partner this "
            "counts accepted jobs only — offers declined or never answered are "
            "not work they did."
        ),
    )
    limit: int
    offset: int
    has_more: bool = Field(
        ..., description="True when offset + len(items) < total."
    )


class JobPartnerLocationResponse(BaseModel):
    """Real-time GPS coordinate response for an assigned partner.

    Read from Redis GEO set for an active job, enabling the owner's app to
    render a smooth moving marker on their map. Latitude and longitude are null
    if the partner has not yet reported a coordinate.
    """

    partner_id: Optional[uuid.UUID] = None
    status: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    updated_at: Optional[datetime] = None
    # ADR-060: estimate from the last fix while the partner is on the way; null
    # when the fix is older than 3 minutes or work has started.
    distance_km: Optional[float] = None
    live_eta_min: Optional[int] = None

    model_config = ConfigDict(from_attributes=True)


class PublicJobTrackingResponse(BaseModel):
    """Sanitized public tracking projection for trip / live status sharing.

    Allows family members, friends, or emergency dispatchers to monitor rescue
    progress without an account or login. All owner PII (phone, full name) and
    job secrets (such as the start code) are strictly excluded.
    """

    id: uuid.UUID
    status: str
    service_name: Optional[str] = None
    vehicle_number: Optional[str] = None
    pickup_address_text: Optional[str] = None
    pickup_lat: Optional[float] = None
    pickup_lng: Optional[float] = None
    partner_name: Optional[str] = None
    partner_rating: Optional[float] = None
    partner_rating_count: int = 0
    partner_lat: Optional[float] = None
    partner_lng: Optional[float] = None
    partner_location_updated_at: Optional[str] = None
    estimated_arrival_min: Optional[int] = None
    emergency_helpline: str = SUPPORT_HELPLINE
    sos_number: str = "112"
    requested_at: datetime
    completed_at: Optional[datetime] = None

    model_config = ConfigDict(extra="forbid")


class JobSearchStatusResponse(BaseModel):
    """Response for POST /jobs/{job_id}/retry-search (ADR-023).

    The owner's searching screen polls this while the job is 'no_match_found'.
    It stops when `status` is no longer 'no_match_found' (a partner was found,
    or the job was cancelled) or when `window_open` is false.
    """

    status: str
    radius_m: float = Field(..., description="Radius this search used, in metres.")
    elapsed_s: float = Field(..., description="Seconds since the job was requested.")
    window_s: int = Field(..., description="How long re-searching stays open, in seconds.")
    window_open: bool
    searched: bool = Field(..., description="False when nothing was searched (not no_match_found, or window closed).")
    assignment_id: Optional[uuid.UUID] = Field(default=None, description="The new offer, when one was made.")
