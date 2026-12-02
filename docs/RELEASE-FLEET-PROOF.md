# Release: security fix, then Fleet, then Proof

**Date:** 1 December 2026. Nothing here has been applied or deployed. Each step needs an owner's yes.

**The most important step is 1.** It closes a hole that exists in production today.

## Order

| # | Step | Check | If it fails |
|---|---|---|---|
| 1 | Apply `alembic/0026_close_public_table_access.sql` | `check_data_exposure.py` all pass; sign in on the live site | Rollback A |
| 2 | Apply `alembic/0025_fleets_and_proof.sql`, then 0026 **again** (it is safe twice) | `check_data_exposure.py`; 5 new tables | Rollback B |
| 3 | Commit, push, pull request, green CI, merge | CI | Fix on the branch |
| 4 | Deploy with both switches `false`. The image now installs zxing-cpp, Pillow and numpy | `/health`; one ordinary job end to end | Redeploy the previous commit |
| 5 | Set `FLEET_ENABLED=true`, run `check_fleet.py` against this database, then try a fleet with your own numbers | 119 of 119; `/fleets/me` says `enabled: true` | Set it back to `false` |
| 6 | Phone test (below). Only then `FLEET_PROOF_ENABLED=true` | 16 of 20 | Leave it `false`; Fleet still works |

Step 5 note: `check_fleet.py` makes and deletes rows on its own phone range. Run it when nobody is using the site.

## Phone test (about 1 hour)

Two phones, one scooter. Rider page on one, the mechanic's website page on the other.

| Place | Tries |
|---|---|
| Outdoor sun | 5 |
| Shade or indoor | 5 |
| Evening or street light | 5 |
| Cracked or dirty glass, or an old phone | 5 |

Pass = **16 of 20** accepted within two attempts, and these must be refused: yesterday's photo, the same photo twice, a screenshot sent by chat after 2 minutes. Write the numbers down; they are the best slide you can have.

## Checked already

- Linux / Python 3.11 wheels exist for all three image libraries (the production image is `python:3.11-slim`). The image itself was not built: there is no Docker on this laptop.
- Memory on this laptop: API 131 MB; a 25-megapixel photo peaks at 202 MB, one photo at a time. Render's own figure is not known.
- The name of the constraint that 0025 changes matches production. `job_photos_uploader_check` accepts the new stages.
- With both switches off no fleet table is read: 23 live scripts pass on the unmigrated production database.

## Rollback

**A (0026).** Per table: `ALTER TABLE <name> DISABLE ROW LEVEL SECURITY;` and, only if something really needs it, `GRANT SELECT ON <name> TO anon, authenticated;`. This reopens the hole, so fix the caller instead.

**B (0025).** Set both switches `false` and redeploy; leave the tables. Dropping them would lose proof records.

## Next release: vehicle history, service due, hand-over (2026-12-03)

Steps 1 to 5 above are done (0025 and 0026 are on production). **Steps 1 to 3 below were done on 2026-12-03** (0027 applied twice, deployed, 24 harnesses 1,327/1,327 on production). This one adds alembic/0027 (ADR-065, 066, 067). **The order matters: the new code reads three new vehicle columns, so deploying it before 0027 breaks every vehicle and job request.**

| # | Step | Check | If it fails |
|---|---|---|---|
| 1 | Apply `alembic/0027_vehicle_history_and_handover.sql` (adds 3 nullable columns and 2 tables; changes no row; safe twice) | 3 columns on `vehicles`; `fleet_handovers`, `fleet_handover_codes` exist with row security on | Rollback C |
| 2 | Merge the pull request; Render deploys | `/health`; `GET /vehicles` on the live site | Redeploy the previous commit (the old code ignores the new columns) |
| 3 | Run `check_data_exposure.py`, `check_fleet.py`, `check_vehicle_history.py` | all pass | Fix forward |
| 4 | Hand-over stays off until `FLEET_PROOF_ENABLED=true`, after the phone test above | | |

**C (0027).** Nothing to undo for the old code: the columns are nullable and the tables unused. Drop them only if the feature is abandoned.

## Also before real users

Always-on hosting, database backups, real support and grievance contact, lawyer's read, phone builds: see [LAUNCH-READINESS](LAUNCH-READINESS-2026-11-21.md). Render's free instance sleeps, so open `/health` before a demo.
