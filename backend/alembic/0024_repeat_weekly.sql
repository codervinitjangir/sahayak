-- ADR-061: a booking can repeat every week. The next occurrence is booked when
-- the current one is released to matching (schedule_service.release_scheduled_job).
ALTER TABLE jobs
    ADD COLUMN IF NOT EXISTS repeat_weekly boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS repeat_of uuid REFERENCES jobs(id) ON DELETE SET NULL;
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS check_repeat_needs_slot;
ALTER TABLE jobs ADD CONSTRAINT check_repeat_needs_slot
    CHECK (NOT repeat_weekly OR scheduled_for IS NOT NULL);
