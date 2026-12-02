-- Vehicle history, service due and rental hand-over (ADR-065, ADR-066, ADR-067).
-- Idempotent. One transaction. Nothing here changes an existing row.
--
-- 1. vehicles: three optional numbers an owner types (odometer, service
--    interval, odometer at the last service). Service due is computed from
--    them on read and never stored (CLAUDE.md principle 1).
-- 2. fleet_handovers / fleet_handover_codes: the rental owner's photo at
--    hand-out and at return, with the rider's live code inside it. Same idea
--    and same code rules as Sahayak Proof (ADR-063), on a vehicle instead of a job.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS odometer_km integer;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS service_interval_km integer;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS last_service_km integer;
ALTER TABLE vehicles DROP CONSTRAINT IF EXISTS vehicles_service_numbers_check;
ALTER TABLE vehicles ADD CONSTRAINT vehicles_service_numbers_check CHECK (
    (odometer_km IS NULL OR odometer_km BETWEEN 0 AND 2000000)
    AND (service_interval_km IS NULL OR service_interval_km BETWEEN 500 AND 20000)
    AND (last_service_km IS NULL OR (last_service_km >= 0
         AND (odometer_km IS NULL OR last_service_km <= odometer_km)))
);

CREATE TABLE IF NOT EXISTS fleet_handovers (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    fleet_id      uuid NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
    member_id     uuid NOT NULL REFERENCES fleet_members(id) ON DELETE CASCADE,
    rider_user_id uuid NOT NULL REFERENCES users(id),
    -- SET NULL: deleting the vehicle must not delete the record of what happened.
    vehicle_id    uuid REFERENCES vehicles(id) ON DELETE SET NULL,
    vehicle_number varchar(20) NOT NULL,           -- snapshot, like jobs.vehicle_number
    direction     varchar(3) NOT NULL CHECK (direction IN ('out', 'in')),
    state         varchar(10) NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'cancelled')),
    started_by    uuid NOT NULL REFERENCES users(id),
    started_at    timestamptz NOT NULL DEFAULT now(),
    tries         integer NOT NULL DEFAULT 0,
    done_by       uuid REFERENCES users(id),
    done_at       timestamptz,
    odometer_km   integer CHECK (odometer_km IS NULL OR odometer_km BETWEEN 0 AND 2000000),
    note          text,
    photo_path    text,
    photo_sha256  char(64),
    fingerprint   varchar(16),
    warnings      text[] NOT NULL DEFAULT '{}',
    photo_deleted_at timestamptz,
    CHECK ((state = 'done') = (done_at IS NOT NULL)),
    CHECK (state <> 'done' OR photo_sha256 IS NOT NULL)
);
-- One open hand-over per person at a time.
CREATE UNIQUE INDEX IF NOT EXISTS uq_fleet_handovers_open
    ON fleet_handovers (member_id) WHERE state = 'open';
CREATE INDEX IF NOT EXISTS ix_fleet_handovers_fleet ON fleet_handovers (fleet_id, started_at DESC);
CREATE INDEX IF NOT EXISTS ix_fleet_handovers_vehicle ON fleet_handovers (vehicle_id, started_at DESC);

CREATE TABLE IF NOT EXISTS fleet_handover_codes (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    handover_id uuid NOT NULL REFERENCES fleet_handovers(id) ON DELETE CASCADE,
    code_hash   char(64) NOT NULL UNIQUE,      -- the code itself is never stored
    issued_at   timestamptz NOT NULL,
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz
);
CREATE INDEX IF NOT EXISTS ix_fleet_handover_codes_handover ON fleet_handover_codes (handover_id, issued_at);

-- ADR-064: the API is the only way in.
ALTER TABLE fleet_handovers ENABLE ROW LEVEL SECURITY;
ALTER TABLE fleet_handover_codes ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON fleet_handovers, fleet_handover_codes FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON fleet_handovers, fleet_handover_codes FROM authenticated;
    END IF;
END $$;

COMMIT;
