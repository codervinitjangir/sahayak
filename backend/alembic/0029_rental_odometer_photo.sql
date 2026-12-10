-- Rented vehicles: a fifth check photo, the odometer (ADR-068, amended 2026-12-11).
-- Idempotent. One transaction. Widens one column and its CHECK; no row changes,
-- and every existing side value stays valid.
--
-- Apply BEFORE deploying the code that sends side 'odometer': the old CHECK would
-- turn that insert into a 500.

BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE rental_check_photos DROP CONSTRAINT IF EXISTS rental_check_photos_side_check;
ALTER TABLE rental_check_photos ALTER COLUMN side TYPE varchar(8);
ALTER TABLE rental_check_photos ADD CONSTRAINT rental_check_photos_side_check
    CHECK (side IN ('front', 'back', 'left', 'right', 'odometer'));

COMMIT;
