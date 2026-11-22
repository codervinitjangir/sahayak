-- ADR-059: a partner asks for a skill that is not in the catalogue; staff approve
-- it (creating or reusing a service) before any owner can see or book it.
CREATE TABLE IF NOT EXISTS service_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    partner_id uuid NOT NULL REFERENCES partners(id) ON DELETE CASCADE,
    name varchar(60) NOT NULL CHECK (char_length(name) >= 3),
    note text CHECK (note IS NULL OR char_length(note) <= 300),
    status varchar(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    service_id integer REFERENCES services(id),
    decided_by uuid REFERENCES admins(id),
    decided_at timestamptz,
    decision_note text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (status <> 'approved' OR service_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS ix_service_requests_status ON service_requests (status, created_at);
CREATE INDEX IF NOT EXISTS ix_service_requests_partner ON service_requests (partner_id, created_at DESC);
ALTER TABLE service_requests ENABLE ROW LEVEL SECURITY;
