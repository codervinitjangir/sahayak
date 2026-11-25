-- ADR-058 amendment: either side can report a chat message; staff review it.
ALTER TABLE job_messages
    ADD COLUMN IF NOT EXISTS reported_at timestamptz,
    ADD COLUMN IF NOT EXISTS reported_by varchar(10) CHECK (reported_by IS NULL OR reported_by IN ('user', 'partner')),
    ADD COLUMN IF NOT EXISTS report_reason varchar(30),
    ADD COLUMN IF NOT EXISTS report_reviewed_at timestamptz,
    ADD COLUMN IF NOT EXISTS report_reviewed_by uuid REFERENCES admins(id),
    ADD COLUMN IF NOT EXISTS report_outcome varchar(20) CHECK (report_outcome IS NULL OR report_outcome IN ('dismissed', 'action_taken'));
CREATE INDEX IF NOT EXISTS ix_job_messages_open_reports ON job_messages (reported_at)
    WHERE reported_at IS NOT NULL AND report_reviewed_at IS NULL;
