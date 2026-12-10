-- Rented vehicles (ADR-068). Idempotent. One transaction. Nothing here changes
-- an existing table or row: four new tables only.
--
-- rentals                one rental of one vehicle by one renter; the shop is
--                        a name and a phone, not an account
-- rental_checks          the renter's pick-up and return check (checklist)
-- rental_check_photos    the four photos of a check, one per side
-- rental_reimbursements  "the shop paid me back" for one job; the bills
--                        themselves are derived from jobs and never stored

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS rentals (
    id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    -- SET NULL: removing the vehicle after the rental keeps the record.
    vehicle_id     uuid REFERENCES vehicles(id) ON DELETE SET NULL,
    vehicle_number varchar(20) NOT NULL,          -- snapshot, like jobs.vehicle_number
    shop_name      varchar(80) NOT NULL,
    shop_phone     varchar(16),
    starts_at      timestamptz NOT NULL DEFAULT now(),
    return_by      timestamptz,
    state          varchar(10) NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'ended')),
    ended_at       timestamptz,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CHECK ((state = 'ended') = (ended_at IS NOT NULL)),
    CHECK (return_by IS NULL OR return_by > starts_at),
    CHECK (char_length(btrim(shop_name)) >= 2)
);
-- One active rental per person.
CREATE UNIQUE INDEX IF NOT EXISTS uq_rentals_active ON rentals (user_id) WHERE state = 'active';
CREATE INDEX IF NOT EXISTS ix_rentals_user ON rentals (user_id, starts_at DESC);

CREATE TABLE IF NOT EXISTS rental_checks (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    rental_id   uuid NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
    stage       varchar(10) NOT NULL CHECK (stage IN ('pickup', 'return')),
    state       varchar(10) NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done')),
    items       jsonb,
    level_pct   smallint CHECK (level_pct IS NULL OR level_pct BETWEEN 0 AND 100),
    odometer_km integer CHECK (odometer_km IS NULL OR odometer_km BETWEEN 0 AND 2000000),
    note        text CHECK (note IS NULL OR char_length(note) <= 300),
    created_at  timestamptz NOT NULL DEFAULT now(),
    done_at     timestamptz,
    UNIQUE (rental_id, stage),
    CHECK ((state = 'done') = (done_at IS NOT NULL)),
    CHECK (state <> 'done' OR items IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS rental_check_photos (
    id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    check_id         uuid NOT NULL REFERENCES rental_checks(id) ON DELETE CASCADE,
    side             varchar(5) NOT NULL CHECK (side IN ('front', 'back', 'left', 'right')),
    photo_path       text,
    photo_sha256     char(64) NOT NULL,
    taken_at         timestamptz NOT NULL,          -- when the server received it
    warnings         text[] NOT NULL DEFAULT '{}',
    photo_deleted_at timestamptz,
    UNIQUE (check_id, side)
);

CREATE TABLE IF NOT EXISTS rental_reimbursements (
    rental_id     uuid NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
    -- CASCADE: a child row must never block deleting a job (lesson of migration 006).
    job_id        uuid NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    reimbursed_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (rental_id, job_id)
);
CREATE INDEX IF NOT EXISTS ix_rental_reimbursements_job ON rental_reimbursements (job_id);

-- ADR-064: the API is the only way in.
ALTER TABLE rentals ENABLE ROW LEVEL SECURITY;
ALTER TABLE rental_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE rental_check_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE rental_reimbursements ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON rentals, rental_checks, rental_check_photos, rental_reimbursements FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON rentals, rental_checks, rental_check_photos, rental_reimbursements FROM authenticated;
    END IF;
END $$;

COMMIT;
