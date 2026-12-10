"""
Application errors that carry a stable machine-readable code.

The API contract is `{"error": {"code": ..., "message": ...}, "request_id": ...}`,
which means every failure needs a code a client can branch on. Plain
HTTPException only carries a human message, so AppError adds the code while
staying an HTTPException — FastAPI keeps handling it natively, and the service
layer still reads as "raise 404 here".

Messages are written for a human; codes are the part clients are allowed to
depend on, so they change only with an API version.
"""
from typing import Optional

from fastapi import HTTPException


class ErrorCode:
    """The stable, machine-readable half of every error response.

    Collected in one place so a code is defined once and reused across
    features rather than retyped as a literal — INVALID_SERVICE_CODE means the
    same thing whether a job or a partner is being created, and a client that
    branches on it must not have to care which endpoint produced it.

    These are API contract: they change only with an API version.
    """

    # Shared
    INVALID_SERVICE_CODE = "INVALID_SERVICE_CODE"
    INTERNAL_ERROR = "INTERNAL_ERROR"

    # Auth
    #
    # UNAUTHORIZED covers every "we could not establish who you are" case —
    # missing header, wrong scheme, bad signature, expired, no `sub`. They are
    # deliberately one code: telling a caller *which* part of their token failed
    # helps an attacker probing for a valid one far more than it helps a client,
    # and a client's response is identical in all cases (re-authenticate).
    UNAUTHORIZED = "UNAUTHORIZED"
    # FORBIDDEN is the opposite: identity is established, the action is not
    # permitted. A partner touching another partner's profile, or a user calling
    # a partner-only route.
    FORBIDDEN = "FORBIDDEN"
    # Valid Supabase token whose `sub` matches no row — but an *unlinked profile
    # for this person already exists*, found by the token's phone claim. The
    # remedy is link-auth, not signup. 403 rather than 401 — the token is
    # genuine, it simply is not bound to the profile yet.
    IDENTITY_NOT_LINKED = "IDENTITY_NOT_LINKED"
    # Valid Supabase token, no local row, and no unlinked profile to bind to:
    # the caller passed OTP but never completed signup. Split out from
    # IDENTITY_NOT_LINKED because the two have *different client remedies* and a
    # client cannot guess which one applies — this one means "show the signup
    # screen", the other means "call link-auth". Both are 403 and neither is
    # 401, which matters more than it looks: a client that reads a 401 sends the
    # user back to OTP entry, and since the token is already valid that loop has
    # no exit. See ADR-011.
    USER_NOT_REGISTERED = "USER_NOT_REGISTERED"
    # The target row already points at a different Supabase account. Refusing is
    # what stops a second account from claiming a partner profile that is
    # already in use.
    AUTH_ALREADY_LINKED = "AUTH_ALREADY_LINKED"

    # Vehicles
    VEHICLE_NOT_FOUND = "VEHICLE_NOT_FOUND"
    VEHICLE_HAS_ACTIVE_JOB = "VEHICLE_HAS_ACTIVE_JOB"
    # The registration number is empty, over-long, or contains something other
    # than letters and digits once spaces and hyphens are stripped. Its own code
    # rather than a bare 400 because the client's remedy is specific and local —
    # re-prompt for this one field — and because it must not be confused with a
    # rejection of the *vehicle*. There is deliberately no VEHICLE_ALREADY_EXISTS
    # beside it: registration numbers are not unique in this system, by choice.
    # See ADR-014.
    INVALID_VEHICLE_NUMBER = "INVALID_VEHICLE_NUMBER"

    # Jobs
    JOB_NOT_FOUND = "JOB_NOT_FOUND"
    # The job is not in a state from which the requested status is reachable —
    # a skipped step ('assigned' straight to 'completed'), or a job that has
    # already finished. 409 rather than 400: the body is perfectly valid, it is
    # the *current state of the resource* that makes it impossible, and the
    # client's remedy is to re-read the job rather than to fix the request.
    INVALID_STATUS_TRANSITION = "INVALID_STATUS_TRANSITION"
    # Completing a job without saying what it cost. Its own code rather than a
    # generic validation error because the field is only required for one
    # target status, which a schema-level "required" cannot express without
    # making every other transition carry a price.
    PRICE_FINAL_REQUIRED = "PRICE_FINAL_REQUIRED"
    # A final price implausibly far above the quote (a typo, or a prefilled
    # field typed over). Bounded against the job's own estimate rather than a
    # global constant so the same rule fits a ₹399 jumpstart and a tow.
    PRICE_FINAL_OUT_OF_RANGE = "PRICE_FINAL_OUT_OF_RANGE"
    # A field was sent that does not belong to the requested transition — a
    # price on an 'in_progress' move, a cancellation reason on a completion.
    # Refused rather than ignored: silently dropping it is how a price goes
    # missing with a 200 and nothing in the log.
    FIELD_NOT_APPLICABLE = "FIELD_NOT_APPLICABLE"
    # The job has already finished — 'completed' or 'cancelled' — so there is
    # nothing left to cancel. Distinct from INVALID_STATUS_TRANSITION, which
    # answers "you cannot get *there* from here" and belongs to a caller who
    # named a target status. An owner cancelling names no target, so the only
    # thing that can be wrong is the job being over already, and the client's
    # remedy is specific: stop offering a cancel button for this job.
    JOB_ALREADY_TERMINAL = "JOB_ALREADY_TERMINAL"
    # The 4-digit code the owner read out does not match the one stored on the
    # job. Its own code because the client's remedy is specific — re-ask the
    # customer — and because it must stay distinguishable from a generic
    # validation failure on the same request.
    INVALID_START_CODE = "INVALID_START_CODE"

    # 2026-11-21 trust and safety pass.
    # ADR-039: completing above the estimate (+10%) without the owner's approval.
    PRICE_APPROVAL_REQUIRED = "PRICE_APPROVAL_REQUIRED"            # 409
    PRICE_REVISION_PENDING = "PRICE_REVISION_PENDING"              # 409, one at a time
    PRICE_REVISION_NOT_FOUND = "PRICE_REVISION_NOT_FOUND"          # 404
    PRICE_REVISION_NOT_NEEDED = "PRICE_REVISION_NOT_NEEDED"        # 400, amount within the free margin
    PRICE_REVISION_CLOSED = "PRICE_REVISION_CLOSED"                # 409, already answered or job moved on
    # ADR-040: the partner's fresh GPS fix is too far from the pickup to start.
    PARTNER_NOT_AT_PICKUP = "PARTNER_NOT_AT_PICKUP"                # 409
    # ADR-041: owner asked for another partner before the overdue point.
    PARTNER_NOT_OVERDUE = "PARTNER_NOT_OVERDUE"                    # 409
    # ADR-042: a towing job cannot complete without before and after photos.
    JOB_PHOTOS_REQUIRED = "JOB_PHOTOS_REQUIRED"                    # 409
    JOB_PHOTO_NOT_FOUND = "JOB_PHOTO_NOT_FOUND"                    # 404
    JOB_PHOTO_NOT_UPLOADED = "JOB_PHOTO_NOT_UPLOADED"              # 409

    # Sahayak Fleet (ADR-062) and Proof (ADR-063)
    FLEET_DISABLED = "FLEET_DISABLED"                              # 404, the feature is switched off
    FLEET_NOT_FOUND = "FLEET_NOT_FOUND"                            # 404, not in a fleet / not its manager
    FLEET_CODE_INVALID = "FLEET_CODE_INVALID"                      # 404, no fleet with this join code
    FLEET_ALREADY_MEMBER = "FLEET_ALREADY_MEMBER"                  # 409, one fleet at a time
    FLEET_FULL = "FLEET_FULL"                                      # 409
    FLEET_LAST_MANAGER = "FLEET_LAST_MANAGER"                      # 409, hand over first
    FLEET_MEMBER_NOT_FOUND = "FLEET_MEMBER_NOT_FOUND"              # 404
    FLEET_MANAGER_DECIDES = "FLEET_MANAGER_DECIDES"                # 403, the rider cannot approve a fleet price
    PROOF_REQUIRED = "PROOF_REQUIRED"                              # 409, completing without the proof photos
    PROOF_NOT_OPEN = "PROOF_NOT_OPEN"                              # 409, no proof step is open on this job now
    PROOF_ATTEMPT_NOT_FOUND = "PROOF_ATTEMPT_NOT_FOUND"            # 404
    PROOF_TOO_MANY_TRIES = "PROOF_TOO_MANY_TRIES"                  # 409, ask the manager
    PROOF_PHOTO_TOO_LARGE = "PROOF_PHOTO_TOO_LARGE"                # 413
    # ADR-066 service due, ADR-067 rental hand-over
    ODOMETER_WENT_DOWN = "ODOMETER_WENT_DOWN"                      # 400, the odometer can only go up
    HANDOVER_NOT_FOUND = "HANDOVER_NOT_FOUND"                      # 404
    HANDOVER_NOT_OPEN = "HANDOVER_NOT_OPEN"                        # 409, already done or cancelled
    HANDOVER_ALREADY_OPEN = "HANDOVER_ALREADY_OPEN"                # 409, one open hand-over per person
    HANDOVER_NO_VEHICLE = "HANDOVER_NO_VEHICLE"                    # 409, the person has no fleet vehicle set
    # ADR-068 rented vehicles
    RENTALS_DISABLED = "RENTALS_DISABLED"                          # 404, the feature is switched off
    RENTAL_NOT_FOUND = "RENTAL_NOT_FOUND"                          # 404, missing or someone else's
    RENTAL_ALREADY_ACTIVE = "RENTAL_ALREADY_ACTIVE"                # 409, one active rental per person
    RENTAL_NOT_ACTIVE = "RENTAL_NOT_ACTIVE"                        # 409, the rental has ended
    RENTAL_CHECK_LOCKED = "RENTAL_CHECK_LOCKED"                    # 409, a submitted check never changes
    RENTAL_CHECK_INCOMPLETE = "RENTAL_CHECK_INCOMPLETE"            # 409, a side photo is missing
    RENTAL_PHOTO_NOT_FOUND = "RENTAL_PHOTO_NOT_FOUND"              # 404
    RENTAL_BILL_NOT_FOUND = "RENTAL_BILL_NOT_FOUND"                # 404, not a completed job of this rental
    RENTAL_BAD_PHOTO = "RENTAL_BAD_PHOTO"                          # 422, not a readable photo

    # Ratings
    #
    # The job is not in a state where rating it means anything. Only a
    # 'completed' job can be rated: there is no service to judge before the work
    # is done, and a cancelled job had no work in it.
    #
    # Its own code rather than INVALID_STATUS_TRANSITION, which the lifecycle
    # endpoint owns. That one answers "you cannot reach *that* status from here"
    # and belongs to a caller who named a target status; a rater names none, so
    # the only thing that can be wrong is the job's own state. The client
    # remedies also differ: this one means "do not show the rating form yet",
    # which is a UI decision made before the request rather than after it.
    JOB_NOT_RATEABLE = "JOB_NOT_RATEABLE"
    # This side of this job has already been rated. 409 rather than 200-idempotent
    # because a rating is a judgement, not a state to converge on: silently
    # accepting the second one would either overwrite the first without saying so
    # or discard the second without saying so, and both look like a working
    # submit button to whoever pressed it.
    #
    # Reached from the UNIQUE (job_id, rated_by) constraint rather than from a
    # preceding SELECT, which is what makes it correct when the same person taps
    # submit twice on a bad connection. See ADR-018.
    RATING_ALREADY_SUBMITTED = "RATING_ALREADY_SUBMITTED"

    # Dispatch
    #
    # The job has already left 'requested', so dispatch has run for it. Its own
    # code rather than a bare 409 because the client's remedy is specific and
    # not a retry: stop asking, read the job and show its current assignment.
    JOB_ALREADY_DISPATCHED = "JOB_ALREADY_DISPATCHED"
    ASSIGNMENT_NOT_FOUND = "ASSIGNMENT_NOT_FOUND"
    # The offer was already accepted, rejected or timed out. Distinct from
    # JOB_ALREADY_DISPATCHED because it is the *partner's* view of a race —
    # typically their own second tap, or an offer that expired under them — and
    # a partner app should refresh its offer list, not the job.
    ASSIGNMENT_ALREADY_ANSWERED = "ASSIGNMENT_ALREADY_ANSWERED"
    # The partner already holds MAX_CONCURRENT_JOBS active jobs, so this accept
    # is refused and the job goes to the next candidate instead.
    #
    # Its own code rather than ASSIGNMENT_ALREADY_ANSWERED, even though both are
    # 409 and both mean "this offer is not yours to take any more", because the
    # remedies differ and a partner app should be able to say something true:
    # ASSIGNMENT_ALREADY_ANSWERED means the offer is gone, PARTNER_AT_CAPACITY
    # means *you are full* — finish or hand off a job and the next offer will
    # work. Showing "this offer expired" to a mechanic who is simply at their
    # limit would make the cap look like a bug in the app.
    #
    # 409 rather than 403: nothing about the partner's permission is wrong, it is
    # the current state of their workload that makes the request impossible, and
    # that state changes on its own. See ADR-009.
    PARTNER_AT_CAPACITY = "PARTNER_AT_CAPACITY"

    # Partners
    PARTNER_ALREADY_EXISTS = "PARTNER_ALREADY_EXISTS"
    PARTNER_NOT_FOUND = "PARTNER_NOT_FOUND"
    PARTNER_ACCOUNT_DELETED = "PARTNER_ACCOUNT_DELETED"  # ADR-045
    INVALID_CATEGORY_CODE = "INVALID_CATEGORY_CODE"
    # ADR-035: a feature id that is not on the caller profile's coming-soon list.
    INVALID_FEATURE = "INVALID_FEATURE"
    # ADR-038: partner documents.
    DOCUMENT_NOT_FOUND = "DOCUMENT_NOT_FOUND"            # 404, also for another partner's
    DOCUMENT_NOT_UPLOADED = "DOCUMENT_NOT_UPLOADED"      # 409, confirm before the file arrived
    DOCUMENT_NOT_REQUIRED = "DOCUMENT_NOT_REQUIRED"      # 400, tow documents for a non-towing partner
    PARTNER_DOCUMENTS_INCOMPLETE = "PARTNER_DOCUMENTS_INCOMPLETE"  # 409, verify before every required one is approved
    DOCUMENT_STORAGE_UNAVAILABLE = "DOCUMENT_STORAGE_UNAVAILABLE"  # 503

    # Notifications
    #
    # No notification with this id is addressed to the caller. Deliberately one
    # code for "does not exist" and "belongs to someone else", and a 404 for
    # both, per principle 6 — a notification's existence is itself the fact it
    # conveys, so a 403 on a foreign id would confirm that some other account
    # was told something, which is the whole of the secret.
    #
    # Note what this code does *not* cover: marking an already-read notification
    # read is a success returning `updated: 0`, not an error. See ADR-019.
    NOTIFICATION_NOT_FOUND = "NOTIFICATION_NOT_FOUND"

    # Users
    USER_NOT_FOUND = "USER_NOT_FOUND"
    # Phone (or email) already belongs to a registered vehicle owner. Mirrors
    # PARTNER_ALREADY_EXISTS rather than reusing it, so a client that talks to
    # both signup paths does not have to disambiguate by endpoint.
    USER_ALREADY_EXISTS = "USER_ALREADY_EXISTS"
    # The number being registered is not the number the caller's token proves
    # they control. See register_user in app/services/user_service.py.
    PHONE_MISMATCH = "PHONE_MISMATCH"

    # Admin analytics
    # `from` is later than `to`. Refused rather than answered, because the
    # honest answer to an inverted window is "no jobs", and a report full of
    # zeros reads as a finding about the pilot rather than a typo in a query
    # string. The one error in this feature: everything else it can be asked is
    # either a valid window or a 403.
    INVALID_DATE_RANGE = "INVALID_DATE_RANGE"

    # Admin operations (ADR-024)
    ACCOUNT_SUSPENDED = "ACCOUNT_SUSPENDED"
    # ADR-025: self-service deletion while a request is live.
    ACCOUNT_HAS_ACTIVE_JOB = "ACCOUNT_HAS_ACTIVE_JOB"

    # Payments
    PAYMENT_NOT_FOUND = "PAYMENT_NOT_FOUND"
    PAYMENT_ALREADY_SETTLED = "PAYMENT_ALREADY_SETTLED"
    INVALID_PAYMENT_AMOUNT = "INVALID_PAYMENT_AMOUNT"
    INVALID_PAYMENT_STATE = "INVALID_PAYMENT_STATE"

    # ADR-030: staff reassign only applies while a partner holds or is offered
    # the job and work has not started.
    JOB_NOT_REASSIGNABLE = "JOB_NOT_REASSIGNABLE"

    # Staff accounts and invites (ADR-029)
    STAFF_ALREADY_EXISTS = "STAFF_ALREADY_EXISTS"
    STAFF_NOT_FOUND = "STAFF_NOT_FOUND"
    # One code for an unknown, used, revoked, expired or wrong-number invite:
    # distinguishing them would let a caller probe which tokens exist.
    INVITE_INVALID = "INVITE_INVALID"
    CANNOT_MODIFY_SELF = "CANNOT_MODIFY_SELF"

    # Disputes (ADR-027)
    DISPUTE_NOT_FOUND = "DISPUTE_NOT_FOUND"
    # Only a completed job can be disputed: before that the owner cancels instead.
    JOB_NOT_DISPUTABLE = "JOB_NOT_DISPUTABLE"
    # One open dispute per job (partial unique index), so a double tap is a 409.
    DISPUTE_ALREADY_OPEN = "DISPUTE_ALREADY_OPEN"
    # Staff tried to resolve a dispute someone already closed.
    DISPUTE_ALREADY_CLOSED = "DISPUTE_ALREADY_CLOSED"

    # Scheduled jobs (ADR-050)
    SLOT_NOT_AVAILABLE = "SLOT_NOT_AVAILABLE"
    # Reschedule only while the booking is still waiting for its slot.
    JOB_NOT_SCHEDULED = "JOB_NOT_SCHEDULED"
    TOO_MANY_SCHEDULED_JOBS = "TOO_MANY_SCHEDULED_JOBS"
    # ADR-056: car wash and other booking-only services cannot be requested "now".
    BOOKING_REQUIRED = "BOOKING_REQUIRED"
    # ADR-057/058: chat and owner location need an accepted partner on a live job.
    JOB_NOT_ACTIVE = "JOB_NOT_ACTIVE"
    # ADR-059: partner skill requests.
    SERVICE_REQUEST_NOT_FOUND = "SERVICE_REQUEST_NOT_FOUND"
    SERVICE_REQUEST_CLOSED = "SERVICE_REQUEST_CLOSED"
    TOO_MANY_SERVICE_REQUESTS = "TOO_MANY_SERVICE_REQUESTS"
    SERVICE_CODE_TAKEN = "SERVICE_CODE_TAKEN"
    # ADR-058 amendment: chat reports.
    MESSAGE_NOT_FOUND = "MESSAGE_NOT_FOUND"
    MESSAGE_REPORT_CLOSED = "MESSAGE_REPORT_CLOSED"

    # Sahayak Care (ADR-051)
    CARE_PLAN_NOT_FOUND = "CARE_PLAN_NOT_FOUND"
    # One membership in force at a time; staff revoke and grant to change it.
    CARE_ALREADY_ACTIVE = "CARE_ALREADY_ACTIVE"
    CARE_NOT_ACTIVE = "CARE_NOT_ACTIVE"


# Codes for HTTPExceptions raised by FastAPI itself (unknown route, unsupported
# method) or by third-party dependencies, which never went through AppError.
_DEFAULT_CODES = {
    400: "BAD_REQUEST",
    # Matches ErrorCode.UNAUTHORIZED on purpose: a client branching on the code
    # must not have to handle two spellings of the same condition depending on
    # whether our code or Starlette's produced the 401.
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    500: "INTERNAL_ERROR",
    503: "SERVICE_UNAVAILABLE",
}


def default_code_for_status(status_code: int) -> str:
    """Best-effort error code for an exception that did not supply one."""
    if status_code in _DEFAULT_CODES:
        return _DEFAULT_CODES[status_code]
    return "SERVER_ERROR" if status_code >= 500 else "REQUEST_ERROR"


class AppError(HTTPException):
    """An HTTPException plus the error code that goes into the response body."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Optional[list[str]] = None,
        headers: Optional[dict] = None,
    ) -> None:
        # headers is forwarded to HTTPException rather than stored separately so
        # that error_handlers.http_exception_handler, which reads exc.headers,
        # picks it up. It exists for WWW-Authenticate on 401s, which RFC 9110
        # requires on that status.
        super().__init__(status_code=status_code, detail=message, headers=headers)
        self.code = code
        self.message = message
        self.details = details


class NotFoundError(AppError):
    """Requested row does not exist, or the caller is not allowed to see it."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(status_code=404, code=code, message=message)


class BadRequestError(AppError):
    """Request was well-formed but asks for something invalid."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(status_code=400, code=code, message=message)


class UnauthorizedError(AppError):
    """Caller's identity could not be established — no token, or a bad one.

    Carries `WWW-Authenticate: Bearer` because RFC 9110 requires a 401 to say
    how to authenticate. Without it a strict HTTP client cannot tell a genuine
    auth challenge from a misconfigured endpoint.

    The default message is deliberately vague. Distinguishing "expired" from
    "bad signature" in a response body tells an attacker which of their guesses
    was closer; a legitimate client's next move is the same either way.
    """

    def __init__(
        self,
        message: str = "Authentication required.",
        code: str = ErrorCode.UNAUTHORIZED,
    ) -> None:
        super().__init__(
            status_code=401,
            code=code,
            message=message,
            headers={"WWW-Authenticate": "Bearer"},
        )


class ForbiddenError(AppError):
    """Identity is known; this action is not permitted for it."""

    def __init__(self, code: str = ErrorCode.FORBIDDEN, message: str = "Not permitted.") -> None:
        super().__init__(status_code=403, code=code, message=message)


class ConflictError(AppError):
    """Request contradicts the current state of the resource."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(status_code=409, code=code, message=message)


class InternalError(AppError):
    """Something on our side failed; the client can safely retry."""

    def __init__(
        self, message: str = "An unexpected error occurred.", code: str = "INTERNAL_ERROR"
    ) -> None:
        super().__init__(status_code=500, code=code, message=message)


class DispatchUnavailableError(InternalError):
    """Dispatch could not run because a dependency it needs is unreachable.

    Specifically: the Redis location store did not answer. Distinct as a *Python
    type* from every other InternalError raised during dispatch — the response
    is identical (500, INTERNAL_ERROR, same message), because a client's remedy
    does not change and the wire contract must not.

    It exists so that job_service._try_dispatch can tell "we could not look" from
    "we looked and nobody was there", and from "the database write failed". Those
    three leave the job in three different places and only one of them is a
    normal outcome. Before this existed the first case was indistinguishable from
    the third inside a bare `except Exception`, and the job was simply left in
    'requested' with nothing anywhere to say why. See ADR-016.
    """
