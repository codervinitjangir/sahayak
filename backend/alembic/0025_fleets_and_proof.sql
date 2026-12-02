-- Sahayak Fleet and Sahayak Proof (ADR-062, ADR-063). Idempotent. One transaction.
--
-- No column is added to jobs: fleet_jobs is a side table, so the running code
-- (FLEET_ENABLED=false) works with or without this migration.
-- Nothing here changes an existing row.

BEGIN;

CREATE TABLE IF NOT EXISTS fleets (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name           varchar(80) NOT NULL,
    join_code      varchar(8) NOT NULL UNIQUE,
    proof_required boolean NOT NULL DEFAULT true,
    created_by     uuid NOT NULL REFERENCES users(id),
    created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS fleet_members (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    fleet_id   uuid NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
    user_id    uuid NOT NULL REFERENCES users(id),
    role       varchar(10) NOT NULL CHECK (role IN ('manager', 'rider')),
    -- The one vehicle of this member that belongs to the fleet. Breakdowns of
    -- any other vehicle they own stay private to them.
    vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
    joined_at  timestamptz NOT NULL DEFAULT now(),
    removed_at timestamptz
);
-- One fleet at a time per person.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fleet_members_user_active
    ON fleet_members (user_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_fleet_members_fleet ON fleet_members (fleet_id) WHERE removed_at IS NULL;

CREATE TABLE IF NOT EXISTS fleet_jobs (
    job_id          uuid PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
    fleet_id        uuid NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
    proof_required  boolean NOT NULL DEFAULT true,
    override_reason text,
    override_by     uuid REFERENCES users(id),
    override_at     timestamptz,
    created_at      timestamptz NOT NULL DEFAULT now(),
    CHECK ((override_at IS NULL) = (override_reason IS NULL))
);
CREATE INDEX IF NOT EXISTS ix_fleet_jobs_fleet ON fleet_jobs (fleet_id, created_at DESC);

CREATE TABLE IF NOT EXISTS fleet_proof_codes (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id     uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    stage      varchar(10) NOT NULL CHECK (stage IN ('before', 'after')),
    code_hash  char(64) NOT NULL UNIQUE,   -- the code itself is never stored
    issued_at  timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    used_at    timestamptz
);
CREATE INDEX IF NOT EXISTS ix_fleet_proof_codes_job ON fleet_proof_codes (job_id, issued_at);

-- Every try, accepted or refused. The file is kept only when accepted.
CREATE TABLE IF NOT EXISTS fleet_proof_attempts (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id        uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    partner_id    uuid NOT NULL REFERENCES partners(id),
    stage         varchar(10) NOT NULL CHECK (stage IN ('before', 'after')),
    result        varchar(16) NOT NULL,
    warnings      text[] NOT NULL DEFAULT '{}',
    review        varchar(10) NOT NULL DEFAULT 'none'
                  CHECK (review IN ('none', 'pending', 'ok', 'rejected')),
    review_note   text,
    reviewed_by   uuid REFERENCES users(id),
    reviewed_at   timestamptz,
    photo_id      uuid REFERENCES job_photos(id) ON DELETE SET NULL,
    sha256        char(64),
    fingerprint   varchar(16),
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_fleet_proof_attempts_job ON fleet_proof_attempts (job_id, created_at);
-- A step has at most one photo that still counts.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fleet_proof_accepted
    ON fleet_proof_attempts (job_id, partner_id, stage) WHERE result = 'ACCEPTED' AND review <> 'rejected';

-- Proof photos reuse the private job_photos store and its 90-day deletion (ADR-055).
ALTER TABLE job_photos DROP CONSTRAINT IF EXISTS job_photos_stage_check;
ALTER TABLE job_photos ADD CONSTRAINT job_photos_stage_check
    CHECK (stage IN ('pickup', 'drop', 'issue', 'before', 'after'));

ALTER TABLE fleets ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_proof_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_proof_attempts ENABLE ROW LEVEL SECURITY;

COMMIT;
