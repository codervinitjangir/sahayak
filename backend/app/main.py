import asyncio
import contextlib
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.middlewares.security_headers import SecurityHeadersMiddleware

from app.api.admin import router as admin_router, admin_partners_router, admin_ops_router
from app.api.admin_staff import admin_staff_router
from app.api.auth import router as auth_router
from app.api.disputes import admin_disputes_router, router as disputes_router
from app.api.health import router as health_router
from app.api.job_assignments import router as job_assignments_router
from app.api.jobs import router as jobs_router
from app.api.job_safeguards import router as job_safeguards_router
from app.api.fleets import proof_router, router as fleets_router
from app.api.job_contact import admin_router as job_contact_admin_router
from app.api.job_contact import router as job_contact_router
from app.api.client_errors import router as client_errors_router
from app.api.feature_interest import router as feature_interest_router
from app.api.notifications import router as notifications_router
from app.api.partners import router as partners_router
from app.api.service_requests import admin_router as service_requests_admin_router
from app.api.service_requests import partner_router as service_requests_partner_router
from app.api.payments import router as payments_router
from app.api.devices import router as devices_router
from app.api.ratings import router as ratings_router
from app.api.rentals import router as rentals_router
from app.api.services import router as services_router
from app.api.users import router as users_router
from app.api.vehicles import router as vehicles_router
from app.config.redis_client import close_redis
from app.config.settings import get_settings
from app.middlewares.error_handlers import register_error_handlers
from app.middlewares.request_id import RequestIdMiddleware
from app.services import dispatch_worker, document_retention, push_service
from app.utils.logging import configure_logging, log_event

configure_logging()


@asynccontextmanager
async def lifespan(app: FastAPI):
    log_event("app_started", outcome="success")
    settings = get_settings()
    worker = None
    retention = None
    if settings.DISPATCH_WORKER_ENABLED:
        # ADR-032: offer timeouts and server-side search escalation.
        worker = asyncio.create_task(
            dispatch_worker.run_forever(settings.DISPATCH_WORKER_INTERVAL_S)
        )
        # ADR-038: partner document retention, hourly.
        retention = asyncio.create_task(document_retention.run_forever(3600))
    yield
    if retention is not None:
        retention.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await retention
    # Stop the worker first, so it cannot start a sweep (and stage pushes)
    # after the push drain below has run.
    if worker is not None:
        worker.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await worker
    # Close the Redis pool on the way out. Not strictly required — the process
    # is ending — but an un-awaited connection produces a noisy "Task was
    # destroyed but it is pending" on shutdown, and a clean exit is worth more
    # than the two lines it costs.
    await push_service.drain()
    await close_redis()
    log_event("app_stopped", outcome="success")


_docs = get_settings().API_DOCS_ENABLED
app = FastAPI(
    title="Sahayak API",
    description="Real-Time Emergency Vehicle Assistance & Service Dispatch Platform",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/docs" if _docs else None,
    redoc_url="/redoc" if _docs else None,
    openapi_url="/openapi.json" if _docs else None,
)

# CORS: origins come from CORS_ALLOWED_ORIGINS ("*" by default, for local
# development). Auth is a bearer header, never a cookie, so credentials are only
# allowed once the origin list is explicit; "*" with credentials would let any
# site make credentialed calls.
_cors_origins = get_settings().cors_origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=_cors_origins != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# Added last, so it sits outermost: every request — including ones CORS or a
# validation error short-circuits — gets a correlation id and an access log line.
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RequestIdMiddleware)

# Render HTTPException, validation failures and unhandled errors in the
# standard error envelope instead of FastAPI's three different default shapes.
register_error_handlers(app)

# Include the health router (unversioned /health, for container probes)
app.include_router(health_router)

# Include the auth router (GET /api/v1/auth/me). First of the versioned routers
# because it is the first call a client makes after sign-in: every other route
# here needs an identity, and this is the one that reports what the token
# resolves to instead of leaving the client to infer it from a failure.
app.include_router(auth_router)

# Include the jobs router (POST /api/v1/jobs, GET /api/v1/jobs/{job_id})
app.include_router(jobs_router)
app.include_router(job_safeguards_router)
app.include_router(fleets_router)   # ADR-062
app.include_router(proof_router)    # ADR-063
app.include_router(rentals_router)  # ADR-068
app.include_router(job_contact_router)
app.include_router(job_contact_admin_router)

# Include the partners router (registration, availability, location, coverage)
# Before partners_router, so /partners/me/... is not read as /partners/{partner_id}.
app.include_router(service_requests_partner_router)
app.include_router(service_requests_admin_router)
app.include_router(partners_router)

# Include the job assignments router (a partner accepting or rejecting an offer)
app.include_router(job_assignments_router)

# Include the users router (owner registration and the auth link)
app.include_router(users_router)

# Include the vehicles router (an owner registering and listing their vehicles)
app.include_router(vehicles_router)

# Include the ratings router (both sides rating a completed job). Registered
# after jobs_router and sharing its /api/v1/jobs prefix: the paths are distinct
# ("/{job_id}/ratings" against "/{job_id}"), so ordering does not change routing
# here, but keeping it adjacent means the two routers that answer under one
# prefix are read together.
app.include_router(ratings_router)

# Include the payments router (UPI, cash orders, payment confirmation)
app.include_router(payments_router)

# Device push tokens (ADR-026).
app.include_router(devices_router)

# Include the notifications router (the in-app feed both sides poll). Its own
# prefix, /api/v1/notifications, shared with nothing.
app.include_router(notifications_router)
app.include_router(feature_interest_router)
# Client crash reports (ADR-037): unauthenticated, rate-limited, logged only.
app.include_router(client_errors_router)

# Include the services router (/api/v1/services). Unauthenticated: a seeded
# reference table with no user data, which both frontends need before a token
# exists — see the module docstring for the argument.
app.include_router(services_router)

# Include the admin analytics router (/api/v1/admin/analytics). Last, and under
# its own /admin prefix rather than beside the resource each report reads: the
# three routes return data spanning every job and every partner in the system,
# and keeping the one admin-only surface together in the path means an auth rule
# or a reverse-proxy restriction can be written against the prefix. Every route
# carries Depends(require_admin) individually — see the module docstring for why
# that is not set on the router instead.
app.include_router(admin_router)
app.include_router(admin_partners_router)
app.include_router(admin_ops_router)
app.include_router(admin_staff_router)

# Problem reports and the staff dispute queue (ADR-027)
app.include_router(disputes_router)
app.include_router(admin_disputes_router)

