# ADR-001: FastAPI for Backend APIs

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

Use FastAPI and Python for backend services.

## Context

The team has Python familiarity and needs validated async-friendly APIs. FastAPI provides Pydantic validation, automatic OpenAPI documentation, and native async support.

## Consequences

FastAPI is used. The team must maintain async/database-session discipline and avoid blocking map/network calls in request paths.

---

# ADR-002: Redis GEO for Live Partner Location; PostgreSQL for Durable Data

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

Store current available-partner positions in Redis GEO, not in the relational `partners` table.

## Rationale

Coordinates change frequently and nearby search is latency-sensitive; completed jobs and their geography need durable relational storage.

## Consequence

Redis loss does not corrupt history, but live presence must be republished and matching degrades to manual handling during an outage.

---

# ADR-003: Unified Partner Application and Capability Model

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

One partner application supports mechanics, tow operators and fuel agents through `partner_services` and `partner_equipment`.

## Rationale

Separate apps/codebases by service type duplicate flow and block multi-capability partners.

## Consequence

Eligibility rules are more important and must explicitly enforce service/equipment verification.

---

# ADR-004: Assignment Attempts are First-Class Records

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

Model a job request separately from `job_assignments`.

## Rationale

An assignment is an offer/attempt; one job can require several. Losing rejected/timeout attempts would hide dispatch quality and weaken evaluation.

## Consequence

Reports can calculate acceptance/retry metrics; state transitions are slightly more complex.

**Addendum, 2026-09-18 (implementation):** `job_assignments.status` ended up with a CHECK constraint permitting only `('offered','accepted','rejected','timed_out','completed')`. `timed_out` is written by nothing yet — there is no expiry worker — so today every terminal attempt is an explicit `rejected`. The column is not dead: it is the state a sweep will need, and adding it to the constraint later would be a migration on a table with live rows. See ADR-008.

---

# ADR-005: Weighted Matching with a Nearest-Only Baseline

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

Rank eligible candidates using distance, load, skill and rating while retaining nearest eligible partner as experimental baseline.

## Rationale

Product differentiation needs evidence beyond claiming that a score is smarter.

## Consequence

Weights and scenario data must be documented; results are evaluation evidence, not a claim of universal optimality.

**Addendum, 2026-09-18 — the weights, as promised above.** `app/utils/scoring.py`:

| Component | Weight | Form |
|---|---|---|
| `distance_score` | 0.40 | `1 - d/10000`, clamped to [0, 1] |
| `load_score` | 0.20 | `1 / (1 + active_job_count)` |
| `skill_score` | 0.20 | constant `1.0` — every candidate is an exact service match today |
| `rating_score` | 0.20 | Bayesian-smoothed rating / 5 (ADR-009) |

Chosen, not fitted. Distance carries roughly twice any other term because a stranded driver experiences minutes, not ratings; the remaining three are equal because nothing yet justifies ranking them against each other. They are asserted at import to sum to 1.0, so a total score stays in [0, 1] and remains comparable across jobs — which is the only reason a stored `matching_score` from week 6 can be compared with one from week 20.

Every offer stores its own `score_components` JSONB, so re-tuning is an analysis over real offers rather than an argument. Bounded components are load-bearing, not cosmetic: the obvious `1/distance` diverges at zero, and one partner standing on the pickup point would then outrank any weighting of anything else.

The baseline is deliberately the dumbest possible strategy — sort by distance, take the first — and is computed independently of the ranking over the same candidate set, with exactly one candidate flagged `was_baseline_choice`. Comparing against a cleverer baseline would flatter the result.

---

# ADR-006: Docker Compose Before Kubernetes

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

Use Docker Compose for MVP/local/staging parity; postpone Kubernetes.

## Rationale

Five-month, two-person scope should prove product correctness before cluster complexity.

---

# ADR-007: Test-Mode Payments Only

**Status:** Accepted  
**Date:** 2026-09-06  

## Decision

Persist payment intent/status simulation without moving money.

## Rationale

A student MVP does not have the regulatory/operational foundation for payment aggregation.

**Addendum, 2026-11-12 (what was actually built):** Only the data layer exists: the `payments` table, its SQLAlchemy model and Pydantic schemas. There is no payment route, service or repository, so `POST /payments/{job_id}/simulate` (PRD BR-09, a "Should") was never implemented, and no code writes a `payments` row. This is deliberate at the freeze: it would touch the money path, which requires full regression, and weeks 11-12 are viva prep with no new features. The product flow instead states the payment position directly: the job-complete screen shows "Cash to roadside partner". No gateway (Razorpay, UPI or otherwise) is integrated, test mode included, because even a test-mode gateway needs order creation, signature verification, webhooks and a checkout UI on both clients, and would imply a settlement path this project cannot lawfully operate. If the stub is built later, it extends this ADR rather than superseding it.

---

# ADR-008: Partner Load is Counted Through `jobs.status`, Not Assignment Status

**Status:** Accepted  
**Date:** 2026-09-18  

## Decision

A partner's active-job count is `job_assignments.status = 'accepted'` **joined to** `jobs.status IN ('assigned','partner_en_route','in_progress')` — not the assignment-status filter the internal dispatch specification named.

## Context

The specification said to count `job_assignments WHERE status IN ('accepted','in_progress')`. That is not implementable as written: the column's CHECK constraint permits only `('offered','accepted','rejected','timed_out','completed')`, so `'in_progress'` can never appear in it — it is a *job* status, not an assignment status.

This is worth recording because of how it would have failed. Written literally the query is valid SQL, runs without error, returns plausible rows, and silently degrades to `status = 'accepted'`. Nothing surfaces the dropped term. The bug would have been a load score that was subtly wrong in exactly the situation the cap exists for.

Taking `'accepted'` alone is also wrong, in the opposite direction: nothing in the API yet moves an assignment from `'accepted'` to `'completed'` (that transition belongs to job completion, which is not built). An assignment-only count would therefore treat every job a partner has ever finished as still occupying them — their `load_score` would decay toward zero permanently, and after a few jobs a good partner would stop being dispatched for reasons nobody could see.

## Rationale

The job's status is the fact that actually answers "is this partner busy right now", and it is maintained — job status transitions are a first-class part of the flow with a `job_status_history` row behind each one. The assignment status answers "did they say yes", which is a different question. Joining the two asks both.

## Consequence

The eligibility query carries a correlated subquery across `job_assignments` → `jobs` rather than a single-table count. The constants are named and commented at the point of use (`ACTIVE_ASSIGNMENT_STATUSES`, `ACTIVE_JOB_STATUSES` in `app/repositories/dispatch_repository.py`), so the pairing cannot be half-edited later. When assignment completion *is* implemented, this stays correct without modification.

---

# ADR-009: Bayesian-Smoothed Ratings, and Concurrency as a Filter Not a Score

**Status:** Accepted  
**Date:** 2026-09-18  

## Decision

Two rules that a weighted score alone gets wrong:

1. `rating_score` smooths toward a prior of `PRIOR_MEAN = 3.5` with `PRIOR_WEIGHT = 5.0` imaginary reviews, rather than using the raw `rating_avg / 5`.
2. A partner holding `MAX_CONCURRENT_JOBS = 2` active jobs is removed from the candidate set entirely, in the eligibility filter — not penalised in `load_score`.

## Rationale

**On smoothing.** The raw average treats one five-star review as identical evidence to fifty. The failure is predictable and visible: the top of the board fills with partners holding a single review, because a perfect 5.0 from one customer beats a 4.7 earned over a year. It runs the other way too — one bad night gives a new partner a 1.0 they can never climb out of, since a partner nobody dispatches never earns a second rating.

Smoothing makes evidence accumulate before it moves the score: one 5★ review lands at 3.75/5, five at 4.25, fifty at 4.86. It also removes a special case — an earlier version scored unrated partners at a flat 0.6, which meant "no reviews" and "some reviews" were two different pieces of arithmetic that disagreed at the boundary, so a partner's score jumped the instant their first review landed. With a prior there is no boundary: an unrated partner simply *is* the prior (0.7), and every rating moves them off it continuously.

**On the cap.** One mechanic with one van can be in one place. A preference is not a limit: with the weights as they stand, a partner juggling four jobs 200 m away still outscores an idle partner 6 km out, so the busiest partner in a dense area becomes the default answer for everything near them. The second job is defensible — it is the one they drive to next, and holding it stops the queue stalling. The third is a promise nobody can keep, and the customer waiting on it has no way to know they are third in line.

It is a filter rather than a score of zero because it is a rule about physical capacity, not an opinion about quality. Expressed as a score it would sit inside the weighted sum where a future re-tuning could silently overrule it.

## Consequence

A perfect `1.0` total score is now unreachable — smoothing is asymptotic, so a heavily-reviewed 5★ partner at the pickup point approaches 1.0 without touching it. Scores stored before 2026-09-18 are not comparable with scores after it; there are none, because nothing has run in production.

`MAX_CONCURRENT_JOBS` can starve a thin candidate set: in a sparse area, capping the only nearby partner yields `no_match_found` where an uncapped system would have offered a third job. That is the intended trade — a refused match is visible and recoverable, an over-committed partner is neither.

**Amendment, 2026-09-24 — the filter is currently the cap's *only* enforcement point, and that is not sufficient.** Recorded here rather than as a new ADR because it is a consequence of this decision, not a separate one.

Choosing to express the cap as an eligibility filter means it is evaluated once, when candidates are selected, and never again. Two things follow that were not intended:

- An `'offered'` assignment costs no capacity — `ACTIVE_ASSIGNMENT_STATUSES` is `("accepted",)` (ADR-008) — so a partner can hold any number of outstanding offers while still looking idle to the filter.
- `POST /api/v1/job-assignments/{id}/respond` does not re-check the cap before accepting. `MAX_CONCURRENT_JOBS` appears nowhere in `assignment_service.py`.

So a partner who is offered five jobs before answering any of them can accept all five, and the filter that was supposed to stop the third one was satisfied — correctly — five offers ago. The 2026-09-24 load test observed one partner holding **four** accepted jobs against a cap of 2, and six distinct partners over cap in a single two-minute run; it also occurred at only 4 creations/s, so this is a missing check rather than a narrow race.

Full evidence: [`docs/load-test-dispatch-concurrency.md`](../load-test-dispatch-concurrency.md) §7.1.

The general lesson is the one worth keeping: **a filter enforces an invariant at the moment it runs, not for the lifetime of the thing it filtered.** Any rule expressed only as a candidate-selection filter needs a second check wherever the filtered-on state can change between selection and commit.

**Closed 2026-09-25 — the second enforcement point.** `dispatch_service._require_capacity()` now runs as the first statement of `_accept()`: it counts the partner's active jobs again and refuses with **`409 PARTNER_AT_CAPACITY`** when the accept would take them past `MAX_CONCURRENT_JOBS`. Four things about it were decisions rather than mechanics.

**1. The lock is on the `partners` row, not the `jobs` row — and the spec that asked for this fix assumed otherwise.** The obvious reading is to re-check "inside the transaction already locked for the accept-vs-cancel race" (ADR-015), but that lock is on the job, and the failure mode here is *one partner, two different jobs*: two job rows, so neither transaction waits for the other, both count the same pre-accept number, and both commit. The job lock cannot order them because they never contend for it. The `partners` row is the only row the two transactions have in common, so `dispatch_repository.lock_partner_for_update()` takes `FOR UPDATE` on it and the count runs after. Under READ COMMITTED the count is a later statement with a fresh snapshot, so the transaction that waits sees the accept that went first (the same EvalPlanQual property ADR-015 depends on). Nothing is written to the partner row; the lock is being used purely as a mutex on a number derived from other tables, which is why it has to be taken explicitly rather than falling out of an `UPDATE`.

**The lock order is now `jobs` → `partners` → `job_assignments`.** Verified acyclic by inspection before the change rather than after: `with_for_update()` appeared in exactly one place in the codebase (`job_repository.py`), so no path locked `partners` ahead of `jobs`, and the new lock could only be inserted in the middle. `pg_stat_database.deadlocks` held at 4 → 4 across the capacity harness. ADR-015's Resolved section records why that measurement is evidence and not proof.

**2. A refused offer stays `'offered'`; it is not written `'rejected'`.** Being full is not declining. Marking it rejected would charge a mechanic's acceptance rate for a limit the platform imposed on them — the same reasoning that gave owner-cancelled assignments their own status in ADR-012. The cost is that the job can briefly carry two live offers, the refused one and the re-dispatched one; the first accepted wins and the other gets the ordinary `ASSIGNMENT_ALREADY_ANSWERED`, which is already what happens to any offer a job outruns.

**3. The refusal re-dispatches, so a capacity refusal is indistinguishable from a decline on the customer's side.** `_require_capacity()` commits (releasing both row locks — `_offer_next()` reaches Redis, and this module holds no Postgres lock across a call to another service) and calls the same `_offer_next()` a rejection uses, *then* raises the 409. The 409 is the partner's answer; the customer's job simply moves to the next candidate.

**4. The re-dispatch is guarded on `assignment_rank`, which the spec did not ask for and the design needs.** Because the refused offer survives at `'offered'`, the partner's app keeps showing it and it will be tapped again. Unguarded, every tap fires another `_offer_next()`: one more candidate burned per tap, the pool walked to exhaustion, and the job finally landed in `no_match_found` while several partners were still holding live offers for it. Re-offering only when this offer is the newest one on the job (`assignment.assignment_rank >= get_max_assignment_rank()`) makes the refusal idempotent.

**`PARTNER_AT_CAPACITY` is its own error code rather than a reuse of `ASSIGNMENT_ALREADY_ANSWERED`,** because the remedies differ: that one means the offer is gone and there is nothing to retry, this one means *you are full* and the same offer may well be acceptable in ten minutes. 409 rather than 403 because permission is not the problem — the state is, and it changes on its own.

**Evidence.** 21 unit tests (`tests/unit/test_dispatch_capacity.py`), **11 failing** with `_require_capacity` neutered to a no-op; the 10 survivors are the regression guards and the pure contract assertions, which deliberately do not depend on the new call site. Live: **49 of 49** in `tests/integration/check_dispatch_capacity.py` against **28 of 45** with the same call removed. The control run reproduced the original defect exactly — six QA partners ending on **3** active jobs against a cap of 2 — including a scaled-down replay of the load test's own shape (12 jobs, 4 partners, all offers made while the fleet was idle, then every accept fired at once): **12 accepted / 0 refused / every partner over cap** reverted, against **8 accepted / 6 refused / every partner at exactly 2** fixed. The two-way race at `MAX_CONCURRENT_JOBS - 1` splits one 200 and one `PARTNER_AT_CAPACITY` with the fix and two 200s without it, and the assertion that discriminates them is the count on the row, not the status codes.

**Amendment, 2026-09-29 — until this date the smoothing above had no input to smooth.** `rating_score` reads `partners.rating_avg` and `partners.rating_count`, and nothing in the system could write either column: the Postgres trigger meant to maintain them resolved the rated partner through `job_assignments.status = 'accepted'`, which completing a job has already left. So `rating_count` was zero for every partner forever, every candidate took the `UNRATED_PARTNER_RATING_SCORE = 0.7` branch, and this ADR's entire rationale — that evidence should accumulate before it moves a score — described arithmetic that never ran on a real rating. Ranking was decided by distance, load and skill alone, at effective weights of 0.5 / 0.25 / 0.25 rather than the documented 0.4 / 0.2 / 0.2 / 0.2.

**ADR-018** records who maintains those two columns now and why the aggregate is recomputed from source rather than incremented. The division of ownership between the two ADRs is deliberate: the formula, the prior and the cap live here; the writer, its lock and its storage exception live there. It also matters for reading any earlier dispatch measurement — no ranking *produced by the application* before 2026-09-29 exercised this dimension, though the load-test harness did, by writing the columns itself (ADR-018's Consequence, corrected 2026-09-30). What that dimension is worth was measured on 2026-09-30 and is load-test report §4.2: without it this formula reduces exactly to `argmin(distance)`.

---

# ADR-010: Stale Partner Locations are Observed, Not Enforced

**Status:** Accepted  
**Date:** 2026-09-18  

## Decision

`MAX_LOCATION_AGE_S = 300` is measured and logged per candidate (`dispatch_stale_partner_location`, `enforced=False`). No partner is excluded for a stale position.

## Rationale

There is no partner client yet, so nothing pushes location on a timer — positions are written only when something explicitly calls `POST /partners/{id}/location`. A hard cutoff today would empty every candidate set within five minutes of the pilot starting, and the failure would present as "the matching engine finds nobody", which is the most expensive possible way to learn this.

Beyond the timing, "stop offering work to a partner because their signal dropped" is a decision about someone's earnings. It belongs to whoever owns that call, not to a matching change.

## Consequence

Dispatch can offer a job based on a position that is hours old. The staleness is visible in the logs rather than hidden, which is the part that cannot be added retroactively — the timestamp has to have been written all along.

Revisit when the partner client pings periodically (blocked on the partner frontend). At that point a stale position genuinely means the app is closed or the signal is gone, and enforcing it is a one-line change.

---

# ADR-011: Owner Registration Binds the Auth Account in the Same INSERT, and "Not Registered" is a Distinct Error From "Not Linked"

**Status:** Accepted  
**Date:** 2026-09-19  

## Decision

`POST /api/v1/users` creates a vehicle owner's profile with `auth_user_id` set from the verified token's `sub` **in the same INSERT**. Owner signup is therefore one round trip, not registration followed by `link-auth`.

`POST /api/v1/users/{user_id}/link-auth` is kept, unchanged, for rows that arrive by some other route.

`resolve_identity` now answers two different 403s where it previously answered one:

| Evidence | Code | Client remedy |
|---|---|---|
| An **unclaimed** profile (`auth_user_id IS NULL`) matches the token's phone claim | `IDENTITY_NOT_LINKED` | call the matching `link-auth` |
| No local row and no unclaimed profile | `USER_NOT_REGISTERED` | call `POST /api/v1/users` |

`users.phone_verified` is written `true` only when the token's phone claim matches the submitted number, `false` when the token carries no phone claim, and the request is refused with `400 PHONE_MISMATCH` when the two differ.

## Context

Until this change nothing in the API created a `users` row. A brand-new owner could pass OTP, hold a perfectly valid token, and be refused by every endpoint forever — which made the Month 2 pilot (10–20 manual bookings with real owners) unrunnable, since every one of those owners hits it on first launch.

## Rationale

**One INSERT, not two calls.** Partner signup is two steps because the two events genuinely happen at different times and by different people: ops onboards a mechanic in person, frequently before that mechanic has ever opened an app, so the profile has to be able to exist before the Supabase account does. An owner's situation is the opposite — they have just passed OTP, they are holding the token, and nobody else is involved. Splitting that into two calls would add a window in which a `users` row exists that no account owns, for no benefit. Doing it in one statement means registration either happened or did not.

`link-auth` survives because it covers what registration cannot: a row already in the table. `db/seed.sql` produces those today and a data migration would produce more. Deleting the endpoint would leave those rows permanently unreachable.

**Why the error split is not cosmetic.** The obvious move — rename `IDENTITY_NOT_LINKED` to `USER_NOT_REGISTERED` — breaks partner onboarding. A mechanic registered by ops through the open `POST /api/v1/partners` sits with `auth_user_id` NULL by design, waiting for `link-auth`. Send that mechanic to owner signup and their next call fails with `PARTNER_ALREADY_EXISTS`: a dead end with no instruction that escapes it. So the two are distinguished by evidence rather than by guess, at the cost of one indexed query (`phone IN (...) AND auth_user_id IS NULL`) on a path that has already failed. `IN` over the two spellings of the number keeps the unique index usable; normalising the column with a function would turn this into a table scan on every unregistered request.

**Why both are 403 and neither is 401.** 401 means "your credentials are not good enough", and the standard client response to it is to re-authenticate. Here the credentials are perfect — the token verified. A client that reads 401 sends the user back to OTP entry, they pass OTP again, they get another valid token, and they arrive at the same 401. The loop has no exit. 403 says the token is fine and the account is not yet entitled, which is exactly true and which the client can act on.

**`phone_verified` — the spec said X, the schema made X mean something else.** The specification for this endpoint said to insert `phone_verified=true` unconditionally, reasoning that Supabase had already verified the number by OTP for the caller to get this far. That reasoning is correct about the **token** and silent about the **body**. Supabase verified the number in the token; nothing in the request connected that to the number in the payload.

Set `true` unconditionally, the column would record "the client asserted this" while its name promises "this was proved" — and the gap is exploitable, not merely untidy. `users.phone` is UNIQUE, so anyone holding any valid Supabase session could register a stranger's number as verified, and the real owner would then be permanently unable to sign up: their own registration would return `USER_ALREADY_EXISTS` with no path around it.

Resolved by making the column record what was actually proved, using only material already in hand — a consistency check between token and body, not the independent OTP step the spec explicitly ruled out. Tokens with no phone claim (email and OAuth sign-ins, which this Supabase project can issue) store `false` rather than being refused: blocking a legitimate signup over a claim that was never required would be worse than an honest `false` that `link-auth` or a later profile update can correct.

Comparison is exact equality on digits only. Supabase reports the claim without the leading `+` (`919000000801`) while the schema stores E.164 (`+919000000801`), so the two never match as strings. Suffix matching was rejected because it collides across country codes — `+1 9000000801` is a suffix of `+91 9000000801`.

## Consequence

Owner signup is a single authenticated call, and no code path now produces a `users` row without an owner.

`phone_verified` is meaningful for the first time: `true` means a Supabase OTP proved that number for that account. Rows created before this change, and rows from email or OAuth signups, read `false` — so the column must be read as "proved" and never as "reachable". Any feature that needs a reachable number (dispatch SMS, job notifications) has to treat `false` as unknown rather than as bad.

Clients must handle three codes on an authenticated route instead of one. `USER_NOT_REGISTERED` was added rather than repurposing an existing code precisely so that older clients fail loudly on something they do not recognise, instead of quietly routing a mechanic into owner signup.

### Amendment, 2026-10-07: the two codes needed something to be *asked*, so `GET /api/v1/auth/me` exists

A client could act on this fork only after provoking it. The codes arrive on whatever authenticated route the app happened to call first, so every sign-in made its routing decision out of the wreckage of a request that was meant to do something else — and a freshly signed-in app has no safe request to try, since it does not yet know whether it is holding an owner's token or a mechanic's.

`GET /api/v1/auth/me` returns `{role, id}` and nothing else: the role (`user` | `partner` | `admin`) and our own local id. It depends on `get_current_identity`, so it raises exactly the two 403s above, unchanged — the endpoint adds no behaviour and no security surface, it only makes the question askable.

Three things about its shape follow from the table above rather than from preference:

- **Not scoped to a role.** A `require_user` here would 403 every mechanic and admin on the one route whose purpose is to tell them what they are. The unit test pins the dependency by name for that reason.
- **No name, phone or email.** Every signed-in account on the platform can call this, so a field added here is published to all of them. Contact details stay behind ADR-017's read-time gate, and `auth_user_id` is omitted because the caller already holds it.
- **It cannot report "not registered".** That is a 403, raised before the handler runs. A nullable field here would collapse `USER_NOT_REGISTERED` and `IDENTITY_NOT_LINKED` into one answer and throw away the only information the call exists to deliver.

The `IDENTITY_NOT_LINKED` branch was also asserted live for the first time in this change. Every integration harness signs in with email and password, and an email token carries no phone claim — so `_find_unlinked_profile`, which searches *by phone*, could never match, and the branch was unreachable from any harness despite being reasoned about here since 2026-09-19. `check_auth_flow.py` now mints a phone-based Supabase account (`phone_identity`, admin-create plus password grant — a real token with a real phone claim and no SMS sent) and walks the whole ops-onboarding path: register by phone, discover `IDENTITY_NOT_LINKED`, link, resolve. The measured claim is `919000000809` for `+919000000809`, confirming the un-prefixed spelling this ADR describes.

**Still open, and flagged rather than fixed here:** neither `link-auth` endpoint compares the token's phone claim against the target row's phone. An unlinked profile is therefore protected only by the secrecy of its UUID — anyone holding any verified token can claim any unclaimed profile whose id they learn. For an owner row seeded from `db/seed.sql` that is untidy; for a partner row it is a privilege grant, since a linked partner receives offers and sees owner contact details once assigned. ADR-020 noticed the same gap from the admin side and declined to act on it there. Closing it means requiring `claims.phone` to match, which in turn means converting every harness identity from email to phone — so it is its own task, not a rider on this one.

### Amendment, 2026-10-07 (later the same day): the gap above is closed — `link-auth` binds on the verified phone claim

Both endpoints now refuse unless the token has proved the number on the row. The check order matters and is deliberate:

1. **Already linked to *this* account → 200, no write.** First, so a client retrying after a dropped response still gets its success even if the row's number was edited since.
2. **Claim does not match the row → `404`, with the same body a missing row produces.** Not 403, and not `PHONE_MISMATCH`.
3. **Claim matches but the row belongs to another account → `409 AUTH_ALREADY_LINKED`.**
4. Otherwise link.

**Why a mismatch answers 404 rather than naming the reason.** A distinct code would answer "that id exists, wrong number", which turns UUID guessing into an existence oracle for exactly the rows this check protects. Principle 6 in `CLAUDE.md` covers it: 404, not 403, when the alternative leaks existence. The real reason goes to the log — `auth_link_rejected` with `reason="phone_claim_does_not_match_profile"` and `claim_present` — where an operator can read it and an attacker cannot.

Nothing legitimate lands on that branch. A mechanic whose number matches no profile never learns an id to send: they get `USER_NOT_REGISTERED` from `resolve_identity` instead. A client that has just created a profile is sending back the number it registered. So a mismatch is a bug or an attempt, and neither deserves a helpful error.

**Why the 409 survives, and why it sits *after* the phone check.** Same number, different account is a real situation rather than an attack — a mechanic who lost their phone and re-verified the same number on a new Supabase account. The remedy needs a person to unlink the old account, so hiding it behind a 404 would conceal something that needs attention. Putting it after the claim check is what keeps the oracle shut: a stranger probing ids cannot tell a claimed profile from one that does not exist, because both answer 404 for them, while the rightful holder of the number still gets the actionable 409.

**A token with no phone claim can now link nothing.** This Supabase project can issue email and OAuth sessions, and such a token has proved no number. `same_number` treats a missing claim as equal to nothing — including to a missing column, which would otherwise hand every email session a link to any row with a null phone.

**The comparison lives in one place.** `app/utils/phone.py` (`digits_only`, `same_number`), moved out of `user_service` where owner registration's `phone_verified` check had it privately. Three call sites now ask the same question, and three private copies would stay consistent right up until one of them was changed. Comparison is exact equality on digits: Supabase omits the leading `+` that the schema stores, and suffix matching was rejected because `+1 9000000801` is a suffix of `+91 9000000801`.

**What it cost in the harnesses, which is the interesting part.** Every one of the thirteen integration harnesses mints identities with admin-create(email) + password grant, and an email-only token carries no phone claim — so the new check failed all twelve that link anything. The cheap fix came from a two-minute probe before any of them was touched: **one Supabase account can hold both an email and a confirmed phone, and an email+password sign-in still carries the phone claim.** So each harness's `supabase_identity(label, phone=None)` gained two fields on its admin-create call, every sign-in path stayed as it was, and the email-domain-based Supabase cleanup needed no change at all. Without that probe the alternative was phone-only accounts in thirteen files plus rewritten cleanup in each.

One consequence worth recording, because it bit during the regression: **Supabase enforces phone uniqueness project-wide**, and every harness's owner identity now carries the same shared `Test Driver QA` number. Sequential clean runs are fine, since each harness purges its own accounts — but a run that crashes before cleanup leaves the number taken and fails the *next* harness with `phone_exists`, for something it did not do. Each helper now reclaims the number first (`_reclaim_phone`), so a crash costs nothing downstream.

**Evidence:** 14 unit tests in `test_link_auth_phone_binding.py` — five of which fail with `DID NOT RAISE` when the guard is reverted, and they are exactly the five refusal cases — plus `check_auth_flow.py` scenario 2b (7 assertions, **77/77** total), which aims a genuine token for one number at another number's unclaimed profile, confirms the row is still unclaimed afterwards, then links it with the account that actually proved the number. Full regression: **399 unit/api**, **763 live across fourteen harnesses**, database back to baseline.

One assertion changed meaning rather than being added: "hijacking a linked partner is refused" expected 409 and now expects 404, because partner B's token proves partner B's number and so cannot distinguish partner A's profile from a nonexistent one. The 409 it used to cover is asserted separately, in the case where the number does match.

---

# ADR-012: The Job Lifecycle Endpoint — a Cancelled Assignment Gets Its Own Status, and What Actually Frees a Partner

**Status:** Accepted  
**Date:** 2026-09-21  

## Decision

`POST /api/v1/jobs/{job_id}/status` lets the partner responsible for a job move it along its lifecycle. Four decisions sit inside it:

1. **Legal moves are a table, not a chain of branches.** `ALLOWED_TRANSITIONS` maps every one of the eight statuses in the `jobs` CHECK constraint to the set reachable from it: `assigned → partner_en_route → in_progress → completed`, plus `cancelled` from any of those three. `completed`, `cancelled`, `no_match_found`, `requested` and `matching` reach nothing a partner can ask for. Anything outside the table is `409 INVALID_STATUS_TRANSITION`.

2. **A cancelled job's assignment becomes `'cancelled'`, not `'rejected'`.** This needed a new value in the `job_assignments.status` CHECK constraint — `db/migrations/003_assignment_cancelled_status.sql`, applied.

3. **Check order is 404 → 403 → 409 → 400**, and "responsible partner" means an assignment in `('accepted', 'completed', 'cancelled')`, not `'accepted'` alone.

4. **Every transition writes a `job_status_history` row** in the same transaction as the job columns and the assignment status.

## Context

Before this endpoint, nothing in the API could move a job off `assigned`, `partner_en_route` or `in_progress`. Dispatch created jobs and offers; `POST /job-assignments/{id}/respond` accepted them; and there the lifecycle stopped. A partner who accepted one job was one job busier for the rest of time.

## Rationale

**Why `'cancelled'` and not `'rejected'` on the assignment.** The specification left this open and asked for a decision with reasons. `'rejected'` already means something specific and narrow: *the partner was offered this job and said no*. It is the partner's answer to an offer, it is set on the `respond` path next to `responded_at`, and it is the raw material for an acceptance-rate metric — the number that will eventually decide who gets offered work.

A customer cancelling a job the partner had already accepted is a different event with a different author. Recording it as `'rejected'` would take a decision made by the customer and write it onto the partner's record, where it would read as a refusal and, once acceptance rate is scored, cost that partner future work for something they did not do. Doing that to a mechanic's livelihood to save one line in a CHECK constraint is not a trade worth making. The alternative considered — leaving it `'accepted'` — was ruled out by the specification and independently by correctness: it would leave a closed job occupying its partner's capacity.

The cost is a migration against a live database and one more value clients must recognise. Both are cheap; the audit trail's honesty is not recoverable later.

**What actually frees the partner — a correction to the premise.** The task described the assignment update as "what finally frees the partner from the active-job-count query", and asked for that to be confirmed explicitly. Confirmed, but not in the way stated, and the difference matters. The count in `dispatch_repository.get_eligible_partners` ANDs both sides:

```
JobAssignment.status IN ('accepted')  AND  Job.status IN ('assigned','partner_en_route','in_progress')
```

Moving the **job** to `completed` or `cancelled` already drops it from the count on the `Job.status` side, whatever the assignment says. So the assignment update is not the mechanism that releases the partner — the job status transition is, and the assignment update is the second half of a consistent write.

That makes it worth keeping rather than optional. Both sides are written in one transaction, and the join is what keeps the count correct if they ever disagree: an assignment stranded at `'accepted'` by a partial write would otherwise occupy its partner indefinitely, with the job status — the side a human reading the database would trust — saying the opposite. Both halves are verified in `tests/integration/check_job_lifecycle.py` §2 and §3.

The real bug this task fixed is the plainer one: **no endpoint could move a job off an active status at all**, so no partner's load ever went back down. The regression test is §3 — drive a partner to `MAX_CONCURRENT_JOBS`, confirm dispatch stops returning them as a candidate, close the jobs out, confirm they come back. It measures load by calling the production eligibility query rather than re-implementing the SQL it is checking.

**Why 403 before 409.** The legality of a transition is a fact about a job's current status. If the legality check ran first, anyone holding a partner token could sweep the four requestable statuses against a job id and read that job's state off the 409/403 pattern without ever being on it. Authorising first means a non-participant gets the same 403 whatever the job's state.

**Why "responsible" is wider than "currently accepted".** The first implementation looked up the assignment by `status = 'accepted'`, which is correct for a live job and wrong the instant one finishes: completion closes the assignment out, so the lookup found nothing and the job's own partner was told `403 — you are not the partner assigned to this job`. Both the code and the sentence were wrong; they had just completed it. The integration harness caught this and the unit tests did not, because the unit fixture paired a `completed` job with an `'accepted'` assignment — a state the database cannot hold. The fixture now mirrors reality and the case is pinned directly.

So authorisation asks *whose job is this*, and the answer does not expire when the job does: `('accepted', 'completed', 'cancelled')`, all three of which descend from an acceptance. `'offered'`, `'rejected'` and `'timed_out'` mean the partner was asked, which confers nothing. The probing defence is untouched — an intruder is still refused on `partner_id` before any status is consulted.

**Why 409 before 400.** A client completing an already-completed job should be told the job is finished, not told to add a `price_final`. The other order costs two round trips to learn one fact, and the second one is a 409 anyway.

**Why `price_final` on a non-completion is a 400 rather than ignored.** A client sending it has the wrong state in mind. Accepting the request silently would confirm a price was recorded when none was. Same for `cancellation_reason` outside a cancellation. A missing `cancellation_reason` **is** allowed — a mandatory reason field produces a column full of "x".

**Timestamps come off the database clock.** `completed_at`, `cancelled_at` and `changed_at` are written as `func.now()`, so "how long did this job take" does not depend on which API process served which request, or on that machine's clock drift. The cost is that the in-memory object holds a SQL expression until `db.refresh()` resolves it — which is why the unit suite's fake session substitutes a datetime on refresh rather than being a no-op.

**The repository's write path is allowlisted.** `update_job_fields` is a generic setter, which keeps the "does this status need a price?" branching in the service where it belongs. Generic setters write anything, so it refuses any field outside `{status, price_final, completed_at, cancelled_at, cancellation_reason}` with a `ValueError` — a programming error, not an HTTP one. It is the guard against a future edit reaching for a convenient writer and landing on `user_id`.

## Consequence

A job can now reach a terminal state, so a partner's capacity is released and `MAX_CONCURRENT_JOBS` stops being a one-way ratchet. This is visible in Adarsh's tracking screen without any frontend change: job status will now actually advance past `assigned`.

`job_assignments.status` has a sixth value. Anything grouping assignments by status — an acceptance-rate metric above all — must treat `'cancelled'` as neither an acceptance nor a refusal, or it will read a customer's decision as the partner's.

The endpoint is partner-only. An owner cancelling their own job needs a different route with different authorisation, and deliberately does not reuse this one, since a partner-authenticated path that also accepted owners would make `require_partner` a lie. That route was built next — `POST /api/v1/jobs/{job_id}/cancel`, ADR-013 — and it inherits the `'cancelled'`-not-`'rejected'` rule decided here, for the same reason and with more force: on this endpoint the partner at least made the decision themselves.

One detail of this endpoint changed when ADR-013 landed. The `job_status_history` note on a partner cancellation used to be the bare `cancellation_reason`; it is now prefixed with the actor, so `"car started"` is written as `"Cancelled by partner: car started"`. `job_status_history` has no actor column, and once both roles can write a `cancelled` row, an unprefixed note makes the two indistinguishable. Both paths call one helper so the spellings cannot drift.

---

# ADR-013: Owner Cancellation is Its Own Route, and `no_match_found` is Not Terminal for the Person Who Asked

**Status:** Accepted
**Date:** 2026-09-22

## Decision

`POST /api/v1/jobs/{job_id}/cancel` lets a vehicle owner call off their own job. Six decisions sit inside it:

1. **A separate route, not a role branch on `/status`.** `/status` is the partner's, `/cancel` is the owner's. They are guarded by different dependencies (`require_partner` vs `require_user`), answer to different ownership columns (`job_assignments.partner_id` vs `jobs.user_id`), work from different status sets, and take different request bodies.

2. **`Depends(require_user)` rather than the specified `get_current_identity` plus an inline role check.** Same behaviour, declared in the route signature.

3. **Check order is 404 → 403 → 409.** Ownership is established before the job's state is consulted.

4. **Every non-terminal status is cancellable, including `no_match_found`.** Terminal here means `{completed, cancelled}` and nothing else — a deliberately different rule from `ALLOWED_TRANSITIONS`, held in its own constant, `TERMINAL_JOB_STATUSES`.

5. **`409 JOB_ALREADY_TERMINAL`, a new error code**, rather than reusing `INVALID_STATUS_TRANSITION`.

6. **Every open assignment is closed as `'cancelled'`** — `('offered', 'accepted')`, plural, via `job_repository.get_open_assignments`.

## Context

Before this endpoint the booking flow had no exit. Dispatch created jobs and offers, partners accepted and completed them, and an owner who changed their mind had nothing to press. Worse, the window with no exit was precisely the window where a driver is most likely to change their mind: `requested` and `matching`, while they are sitting at the roadside watching a spinner and deciding whether to call a friend instead. The partner endpoint cannot reach those statuses at all — there is no assigned partner yet to authorise the call.

## Rationale

**Why a separate route.** One route branching on `identity.role` would carry two authorisation models in one handler, and the branch would sit *after* the dependency had already decided the caller was acceptable — which means the dependency could no longer be either `require_user` or `require_partner`, only `get_current_identity`. That trades a precise declared guard for an imprecise one plus an `if`, and it is exactly the shape in which a future edit drops the `if` on one path. It would also read wrong in OpenAPI: one operation whose description has to explain that half of it does not apply to you.

They are also not the same operation in product terms. A partner cancelling is a mechanic declaring they cannot do the job — a reliability event, and one that should eventually cost them something. An owner cancelling is a customer changing their mind — a refund conversation at worst. Collapsing them into one route makes that distinction a column value rather than a route, and the whole point of ADR-012's `'cancelled'` status is that the distinction must survive.

**Why `require_user` over the specification's literal `get_current_identity`.** The specification asked for `Depends(get_current_identity)` and then `role == "user"`. `require_user` *is* those two things, already written, already used by `create_job`, and mirrored by `require_partner` on the sibling endpoint. Putting the role gate in the signature means it appears in the generated OpenAPI security documentation and cannot be skipped by an early `return` added later. The deviation is naming only; the behaviour is what was asked for.

**Why `no_match_found` is cancellable.** This is the one genuinely contested status, and the two endpoints disagree about it on purpose.

`ALLOWED_TRANSITIONS` gives `no_match_found` an empty set, so by the partner's rules it looks terminal — correctly, because no partner was ever assigned and none has standing to move it. The owner's question is a different one. A job that found nobody is not a finished job; it is a request that was never served. From the driver's side it is still open, and it is the *most* likely thing they want to clear: nobody came, so they called a tow truck, and the app still shows a live booking.

Refusing would leave that row permanently un-closable by the only person with an interest in closing it, and would leave it eligible for the re-dispatch sweep that will exist later. Nothing is lost by allowing it — `job_status_history` keeps the `no_match_found` entry, so "we failed to find anyone for this job" remains answerable, and the analytics question is asked of the history table, not of the current status.

`TERMINAL_JOB_STATUSES` is therefore a separate constant rather than a derivation like `ALLOWED_TRANSITIONS[s] == frozenset()`. The two rules genuinely disagree on one value; deriving one from the other would silently make them agree the next time either is edited, and the direction that failure takes is the harmful one — a driver who cannot cancel.

**Why a new error code.** `INVALID_STATUS_TRANSITION` answers "you cannot get *there* from here", which requires a caller who named a target status. An owner cancelling names no target — the body has one optional field and deliberately no `status`. The only thing that can be wrong is that the job is already over. The client remedies differ too: the partner's 409 means retry with a different status, the owner's means stop rendering a cancel button for this job. Two different remedies behind one code is a code that tells the client nothing.

**Why 403 before 409, again.** Same reasoning as ADR-012 and it binds harder here. The cancel body carries nothing worth guessing, so the error code would be the *entire* oracle: a stranger holding any user token could sweep job ids and read each one's state off whether they got 403 or 409. Both the unit suite and the integration harness pin this by asking a second real registered owner to cancel a *completed* job that is not theirs and asserting 403 — the case where the two orderings visibly differ.

The 403 message also names neither the owner nor the status: *"This job belongs to a different account"*. The caller has established that the id exists and nothing else.

**Why the assignment close is plural.** At most one assignment should be open at a time — dispatch offers to one partner and moves on only after that offer closes. But "should" is doing work there that no UNIQUE constraint is doing, and the cost of the assumption being wrong is specific and bad: a `job_assignments` row left at `'offered'` against a job that no longer exists for anyone, sitting on a mechanic's phone with an accept button that still works. Closing every open row costs one loop and removes the need for the invariant to hold.

`'offered'` is closed as well as `'accepted'` for the same reason. Being offered a job confers no authority — which is why `RESPONSIBLE_ASSIGNMENT_STATUSES` excludes it — but it does create an obligation to tell that partner the job is gone. The two constants overlap on `'accepted'` and differ on everything else, so neither is derived from the other.

And the value written is `'cancelled'`, never `'rejected'`, for ADR-012's reason: `'rejected'` is the partner's own answer to an offer and feeds acceptance rate. On this route the partner did not answer at all — the customer removed the question. Charging a mechanic's record for that would be worse here than on the partner path, where at least the partner made the decision.

**The actor is in the note, and that is a workaround.** `job_status_history` has `status`, `changed_at` and `note`, and no actor column. Once both roles can write a `cancelled` row, the table cannot answer the single most useful question about a cancellation: did the customer call it off, or did the mechanic? That is the difference between a refund conversation and a reliability problem, and it is the first thing anyone will ask of this data.

The real fix is a `changed_by_role` column, and it is deliberately not in this task: it is a schema change plus a backfill decision for the existing rows, whose actor is not recoverable. Until then the note carries it — `"Cancelled by owner"`, `"Cancelled by partner: car started"` — written by one helper, `_cancellation_note`, used on both paths so the two spellings cannot drift and leave the column unqueryable by the `LIKE` that will eventually be run against it.

This changed the partner endpoint's existing behaviour: a note that used to read `"car started"` now reads `"Cancelled by partner: car started"`. Visible in Adarsh's timeline UI, and written down in the handoff rather than left to be discovered.

**Closed 2026-09-23: the cancel-versus-complete lost update.** This ADR originally named a deferral here — neither endpoint locked the job row, so an owner cancelling at the same moment as the partner completed had both transactions read `in_progress`, both pass their checks, and the later commit win, leaving the job `completed` with a `cancelled_at` set or `cancelled` with a `price_final`. It was fixed in its own task, as planned, with `SELECT … FOR UPDATE` on both mutating reads.

The decision has its own record in **ADR-015**, because the substance of it is not owner cancellation: it is that the locking read had to be a *second* repository function so the polled `GET /jobs/{job_id}` could stay lock-free, and that the whole thing rests on the connection running at READ COMMITTED. Nothing in this ADR's contract changed — the 409 `JOB_ALREADY_TERMINAL` documented above simply became reachable in practice, where before it could be raced past.

## Alternatives considered

**A `DELETE /jobs/{job_id}`.** Rejected: a cancelled job is not a deleted job. It keeps its history, its partner's time, and its place in "how many bookings did we lose before anyone arrived" — which is the retention question the pilot exists to answer.

**A 204 with no body.** Rejected: the client needs to know whether a partner was released, because that decides whether the confirmation screen says "your booking is cancelled" or "we've let Ramesh know". That is `assignment_status`, which is `null` when the job had never been offered.

**Reusing `JobStatusTransitionResponse`.** Rejected: it carries `price_final` and `completed_at`, both null by definition on this path, and its field-visibility reasoning is about withholding `jobs.user_id` from a *partner* — the wrong audience entirely.

## Consequence

The booking flow has a cancel button for the first time, and it works from every status a driver can actually be looking at, including the pre-match window that had no exit at all.

Adarsh's owner app needs the new endpoint wired up; `HANDOFF-frontend-contract.md` §7 has the contract, and §6.3 — which previously told him no owner cancel endpoint existed — is corrected. The timeline-note change on the partner path is flagged there too.

`job_status_history` notes are now structured-ish text with an actor prefix. Anything parsing them should expect that; the proper `changed_by_role` column remains open.

Verified by 28 unit tests (`tests/unit/test_job_cancellation.py`) and 54 live assertions against real Postgres and real Supabase tokens (`tests/integration/check_job_cancellation.py`), including the regression that matters most: cancelling an accepted job drops the partner's active-job count back to zero, measured through the production eligibility query rather than a count written by the test.

---

# ADR-014: Registration Numbers are Normalised, Not Validated, and Deliberately Not Unique

**Status:** Accepted
**Date:** 2026-09-23

## Decision

`POST /api/v1/vehicles`, `GET /api/v1/vehicles` and `GET /api/v1/vehicles/{vehicle_id}` let a vehicle owner register their own vehicles and read them back. Eight decisions sit inside them:

1. **`vehicle_number` is normalised on the way in — uppercased, with whitespace and dashes removed — and is not format-validated.** There is no Indian-registration regex. `"ka 01 ab 1234"`, `"KA-01-AB-1234"` and `"KA01AB1234"` all store as `KA01AB1234`.

2. **`vehicle_number` is not unique, globally or per owner.** Two owners can each register the same string, and so can one owner twice. There is no `VEHICLE_ALREADY_EXISTS` error code, by choice rather than by omission.

3. **Normalisation rejects non-ASCII alphanumerics.** A Cyrillic `А` in `KА01AB1234` is a 400, not a stored row.

4. **`404 VEHICLE_NOT_FOUND` for a vehicle that belongs to someone else**, identical in status, code and message to the 404 for a vehicle that does not exist.

5. **An owner with no vehicles gets `200` and `[]`.** Not a 404, not an error of any kind.

6. **`vehicle_type` is required by the API although `vehicles.vehicle_type` is nullable** — and is typed `Literal[...]` inbound but `Optional[str]` outbound.

7. **`get_vehicle_by_id` moved out of `job_repository` into `vehicle_repository`** rather than being copied into it.

8. **`Depends(require_user)` rather than the specified `get_current_identity` plus an inline role check** — the same substitution as ADR-013 item 2, for the same reason.

## Context

Every job that has ever been created in this system used a vehicle row inserted by hand. The jobs endpoint shipped with an ownership check against `vehicles.user_id`, dispatch matched against it, the lifecycle and cancellation endpoints both read it — and none of that was reachable by a real person, because there was no way to get a vehicle into the table without database access. The owner-facing happy path had a hole in the middle that no amount of testing the surrounding endpoints could have found, because every one of those tests started by stepping over it.

That is what makes this a blocker rather than a feature. Ratings, notifications and admin endpoints are additions to a working product; this was a missing segment of the one path the Month 2 pilot depends on.

## Rationale

**Why normalise and not validate.** Indian registration formats vary by state, by vehicle class and by era: the current `XX 00 XX 0000` series, the newer BH series (`22 BH 1234 AA`), older single-letter series codes, trade plates, and military and diplomatic formats that follow none of it. A regex tight enough to be worth writing will refuse a real plate on a real vehicle in front of a real owner at the roadside — and the failure lands at the worst possible moment, on someone who needs help now and is being told their car does not exist. The false-rejection cost is asymmetric with the benefit: a malformed number that gets stored is a data-quality annoyance an admin can fix later, while a rejected valid number is a customer who cannot use the product at all.

Normalisation is the part that carries real value, and it is not validation. Its job is that one physical vehicle produces one string, so `vehicles.vehicle_number` can be searched, matched against a job's snapshot, and eventually deduplicated. That works without knowing anything about what a valid plate looks like.

**Why dashes, beyond the literal specification.** The task said "uppercase, strip whitespace". Stripping only whitespace does not meet the specification's own stated goal — that two spellings of one vehicle must not become two rows — because `KA-01-AB-1234` and `KA 01 AB 1234` are the same plate written by two people, and phone keyboards emit en- and em-dashes where the user meant a hyphen. So ASCII hyphen, en-dash, em-dash and underscore are stripped too. The goal was followed rather than the letter, and the divergence is recorded here because that is the rule for this project.

**Why the ASCII guard.** `str.isalnum()` is Unicode-aware. Cyrillic `А`, Greek `Α` and Latin `A` all pass it and all render identically in every font anyone will use. Without the guard, `KА01AB1234` with one Cyrillic character stores as a row that is byte-different from `KA01AB1234` and visually indistinguishable from it — reintroducing the exact duplicate normalisation exists to prevent, in the single form that cannot be spotted by reading the data or by any `SELECT` anyone would think to write. `normalised.isascii() and normalised.isalnum()` closes it for the price of one line.

**Why registration numbers are not unique.** This is the decision most likely to be "fixed" into a bug later, so the reasoning is explicit.

A `UNIQUE` constraint on `vehicle_number` means that the first person to typo their plate as someone else's permanently locks the real owner of that plate out of the product. The error that owner sees is unanswerable: their number is correct, their car is real, and the system tells them to contact support. There is no self-service remedy, because the fix requires editing a row belonging to a different account.

A per-owner unique constraint is narrower but buys little and still misfires — a family that shares one car across two accounts, a fleet owner re-registering after deleting a vehicle, or simply someone adding the same car twice, which is a UI problem to solve with a confirmation prompt rather than a database error.

The case a `UNIQUE` index is reached for is real — two accounts claiming one vehicle is either a typo or fraud — but the response to it is admin review with both accounts' history in view, not a hard refusal at insert time that cannot tell the two apart. Insert time has the least information available and the worst place to fail.

The decision is also cheap to reverse in the direction that matters: adding a constraint later is a migration plus a duplicate-resolution pass. Removing one after clients have shipped error handling for it is harder. And it required no schema work now — `vehicles.vehicle_number` is `String(20)` with no `UNIQUE`, so the model already agreed.

Both suites assert it rather than assume it: `test_duplicate_number_is_not_refused` in the unit tests, and a live registration of the same plate twice in the harness. A future `UNIQUE` index would fail those tests instead of silently changing the product.

**Why 404 and not 403 for someone else's vehicle.** ADR-012's and ADR-013's reasoning, applied to a resource with a much larger attack surface. A 403 here would mean the endpoint answers "does this UUID name a vehicle?" for any authenticated caller, and vehicle ids are the one identifier that appears in a job body — so an owner who has seen one job can probe around it. The 404 is byte-identical in both cases: same status, same code, same message. Pinned by `test_the_two_404s_are_indistinguishable` in the unit suite and, more meaningfully, in the harness by a *second real registered owner* asking for a vehicle that genuinely exists and genuinely is not theirs. A 404 that is only ever produced by ids that do not exist is not anti-enumeration at all, and a forged id could not tell the difference.

**Why an empty list is not an error.** Every user is in this state between finishing signup and adding their first vehicle. It is the most ordinary moment in the product. A 404 there would make a client render an error screen for a new user who has done nothing wrong, and would push every client into treating a normal empty collection as an exception — which is how "you have no vehicles yet, add one" becomes "something went wrong".

**Why `vehicle_type` is required inbound and nullable in the column.** The column predates this endpoint and is nullable; existing rows may have a NULL. Requiring it at the API stops *new* rows being created without it, which is the only part still in anyone's control, and does so without a migration or a backfill decision about rows whose type is not recoverable. Tightening at the edge and leaving the column alone is the reversible direction: relaxing the schema later costs nothing, while a `NOT NULL` migration has to answer for every existing row first.

The inbound/outbound type asymmetry follows from the same fact and is not an inconsistency. `Literal["two_wheeler", "four_wheeler"]` on `VehicleCreateRequest` is validation, and rejecting `"spaceship"` is correct. The same `Literal` on `VehicleItem` would be response validation, and a legacy row with a NULL or an unexpected `vehicle_type` would then produce a 500 — the API refusing to show an owner their own vehicle because it disapproves of data it already stored. Outbound is `Optional[str]`. Strict on the way in, tolerant on the way out.

**Why the repository function moved instead of being copied.** `job_repository.get_vehicle_by_id` already existed, because job creation was the only caller that had ever needed to read a vehicle. Writing a second copy in `vehicle_repository` would have left job creation's ownership check and `GET /vehicles/{id}`'s 404 reading the same row through two different `SELECT`s — and they have to agree about what "this vehicle" means, since between them they decide whether a job can be raised against it. Two copies of one query is the mechanism by which they would eventually stop agreeing. Nothing patched or imported it by name outside `job_service`, checked before moving it, so the move was free.

`get_vehicle_by_id` is deliberately not filtered by owner. Ownership is a rule, and the two callers apply it differently: `get_user_vehicle` returns 404 for a vehicle that is not yours, while `create_job` returns 404 with a different message from a different code path. A repository that pre-filtered by `user_id` would make both of those the same query returning `None`, which reads fine until one of them needs to distinguish "no such vehicle" from "not yours" — for a log line, or for an admin endpoint.

**Why `vehicle_number` is in the redaction list but not in the success log.** `_REDACTED_KEYS` gained `vehicle_number` as a backstop, and `register_vehicle` separately does not pass it to `log_event` at all. A registration number is quasi-identifying — it maps to a person through a public register — and logs are the artifact most likely to be read by someone with no business reading customer data. The `vehicle_registered` event records `vehicle_id`, `user_id` and `vehicle_type`, which is enough to debug with and not enough to identify a car. Verified that the redaction entry changes no existing log line: the only other use of that key name is a `JobDetailResponse` field, which is a response body, not a log.

## Alternatives considered

**A regex per state series.** Rejected. It is a maintenance commitment to a dataset that changes by government notification, the failure mode is refusing real vehicles, and the benefit — cleaner data — is available later through an admin review pass with no customer-facing downside.

**`UNIQUE (user_id, vehicle_number)`.** Rejected, above. The genuine duplicate problem it addresses is a review problem; the 409 it produces has no self-service remedy.

**Soft-flagging duplicates at registration** — store the row, mark it for admin attention. Not rejected, deferred. It is the right eventual answer and it needs somewhere for the flag to go and someone to look at it, neither of which exists yet. Registering the row without blocking is the half of it that is useful now, and the half that does not have to be undone later.

**`PATCH`/`DELETE /vehicles/{vehicle_id}`.** Out of scope for this task and genuinely harder than it looks: `jobs.vehicle_id` has no `ON DELETE` clause, and a job's `vehicle_number` snapshot exists precisely so that history stays truthful when the vehicle changes. Deletion has to be a soft delete or it rewrites the past.

**Returning `user_id` on `VehicleItem`.** Rejected. All three responses are already scoped to the caller by their token, so the field could only ever echo back the id of the account making the request. Omitting it keeps the response from being a place where an ownership bug could look like a feature.

## Consequence

The owner-facing path is complete end to end for the first time: register → add a vehicle → request help → get matched, with nothing inserted by hand at any point. `tests/integration/check_vehicle_registration.py` §8 drives exactly that sequence over HTTP and asserts the resulting offer against `job_assignments` — which is the first test in this project that a real user's first session could have produced.

The jobs endpoint's vehicle-ownership check is now exercised by real registered vehicles rather than a seeded row, including the cross-owner refusal.

Adarsh's owner app needs the three endpoints wired up; `HANDOFF-frontend-contract.md` §8 has the contract, and §2.6 — which listed vehicle registration among the endpoints that did not exist — is corrected. The client must send the registration number as typed and display the normalised form the response returns, rather than normalising locally: two implementations of that rule will drift, and the server's is the one the database agrees with.

`vehicle_number` is not unique. Anything that assumes otherwise — a join, a cache key, a lookup by plate — is wrong today, not merely fragile.

Verified by 38 unit tests (`tests/unit/test_vehicle_service.py`) and 54 live assertions against real Postgres and real Supabase tokens (`tests/integration/check_vehicle_registration.py`), run twice to confirm the cleanup restores the baseline.

---

# ADR-015: Two Reads of the Same Row — `FOR UPDATE` on the Mutating Job Paths, and Nothing on the Polled One

**Status:** Accepted
**Date:** 2026-09-23

## Decision

`app/repositories/job_repository.py` now exposes two ways to read a job by primary key, and which one a caller picks is a correctness decision rather than a preference:

1. **`get_job_by_id_for_update(db, job_id)`** — the same `SELECT` plus `.with_for_update()`, so Postgres takes a `FOR UPDATE` row lock that is held until the surrounding transaction ends. Used by exactly the callers that intend to write the row they just read: `job_service.transition_job_status()` (the partner lifecycle endpoint) and `job_service.cancel_job_by_owner()` — and, since the Resolved section below, `dispatch_service.respond_to_assignment()` and `dispatch_service._offer_next()`.

2. **`get_job_by_id(db, job_id)`** — unchanged, and deliberately still lock-free. It serves `GET /jobs/{job_id}` and everything else that only reads.

The locking read also carries `.execution_options(populate_existing=True)`. No caller needs it today; it is there because the failure it prevents is invisible. If the job were already in the session's identity map, SQLAlchemy would take the row lock and then hand back the *stale* in-memory object — the query ran, the lock is held, the code looks right, and the status the legality check reads is the one from before the winning transaction committed. That is the original bug wearing the fix's clothes.

Both mutating paths take the job row lock as the first statement of their transaction, before touching `job_assignments`. The two dispatch paths added later keep that same `jobs` → `job_assignments` ordering, though `_offer_next()` takes its lock after a Redis round trip rather than first — for a reason given in the Resolved section.

**Amended 2026-09-25: the order is now `jobs` → `partners` → `job_assignments`.** A third table joined it when the concurrency cap gained a second enforcement point — `dispatch_repository.lock_partner_for_update()`, taken inside the accept path between the job lock and the assignment write. The reasoning for that lock belongs to the decision that needed it and is recorded in the ADR-009 amendment; what belongs here is the order itself, because this is where a future caller will look it up. It was checkable in advance for once: `with_for_update()` existed in exactly one place in the codebase before the change, so nothing locked `partners` ahead of `jobs` and the new lock could only be inserted in the middle. Measured delta across the capacity harness: `pg_stat_database.deadlocks` 4 → 4.

## Context

ADR-013 named this as a known deferral: neither `POST /jobs/{job_id}/status` nor `POST /jobs/{job_id}/cancel` locked the job row, so a partner completing a job and its owner cancelling it at the same moment both read `in_progress`, both passed their own legality check, and both committed. The loser's write simply landed second. The observable result was a row that contradicted itself — `status = 'cancelled'` with a `price_final` and a `completed_at`, or `completed` with a `cancelled_at` — two terminal rows in `job_status_history`, and HTTP 200 returned to both callers, neither of whom had any way to know.

The sequencing was fixed before this was: close the race first, then load-test dispatch, so that a load test surfaces known-and-already-fixed behaviour instead of producing a fresh mystery under concurrency.

## Rationale

**The window was never the write. It was the decision in front of it.** This is the part that is easy to get wrong in the retelling. The trailing `UPDATE` always took a row lock — Postgres gives every `UPDATE` an exclusive lock on the rows it touches, and it always did. Nothing about the pre-fix code let two writes to the same row proceed simultaneously; they queued, politely, one after the other. The defect was that each transaction evaluated "is `in_progress → completed` legal?" *outside* any lock, got "yes", and only then queued up to write. Both answers were correct at the moment they were computed and one of them was stale by the time it was acted on. Moving the read under `FOR UPDATE` does not add a lock to the write; it extends the write's lock backwards to cover the decision, so the check and the write become one indivisible step.

**Why the loser gets an honest 409 rather than an error or an overwrite.** When the second transaction's `FOR UPDATE` blocks and is then granted, it does not resume with the snapshot it started with. Under READ COMMITTED, Postgres re-reads the latest committed version of the row before locking it (the EvalPlanQual path). So the second request genuinely sees `completed`, its existing check fires, and it returns the 409 it would have returned had the two requests arrived a second apart — `JOB_ALREADY_TERMINAL` when the owner loses, `INVALID_STATUS_TRANSITION` when the partner does. No new error code, no new branch, no retry logic: the fix makes an already-correct check see the truth.

**That behaviour is isolation-level-specific, so it is asserted, not assumed.** Under REPEATABLE READ or SERIALIZABLE the same statement does not re-read — it aborts with a serialization failure (`40001`). These two endpoints have no retry wrapper, so the loser would get a 500 instead of a 409, and the symptom would be indistinguishable from a bug. The application never sets an isolation level, so it inherits the Postgres default of READ COMMITTED; `check_job_race.py` queries `transaction_isolation` through the application's *own* engine and asserts `read committed`, so a future `isolation_level=` added to `create_async_engine()` for some unrelated reason fails here loudly rather than quietly converting a 409 into a 500.

**Both sides, or neither.** One endpoint locking alone buys nothing at all — the unlocked side still reads a stale status and still writes. This is why the fix is two call sites and why the unit fixtures for *both* endpoints enforce it.

**Consistent lock ordering, which is what keeps it from being a deadlock instead.** Both paths lock the job row first and reach `job_assignments` second. Had one endpoint locked the assignment first, two simultaneous requests would each hold what the other wanted, and the lost update would have been traded for a deadlock — arguably worse, because Postgres resolves it by aborting one transaction with `40P01` and the client sees a 500. That is not a hypothetical: one path *did* order them the other way and the deadlock was real, measured, and fixed the same day. See Resolved, below.

**The polled read is the reason this is two functions and not one clause.** `GET /jobs/{job_id}` is called every few seconds, for the entire life of a job, by every tracking screen watching it. Adding `FOR UPDATE` there would be invisible to every test that checks status codes and bodies, and would make each poll queue behind every mutation of that job and vice versa — so the customer's map would freeze for exactly as long as the mechanic's status update took, and a slow update would stall a fleet of polls. Postgres' MVCC means a plain `SELECT` never waits on a row lock, so keeping this read unchanged keeps it free. The harness proves this rather than asserting it: with a `FOR UPDATE` held on the row from a connection outside the application, three concurrent polls answered 200 in 534ms worst case (against 480ms unlocked) while a mutating request on the same row could not get through in 2000ms.

That timing comparison is only worth anything if the lock was really held, so a third connection probes it with `FOR UPDATE NOWAIT` and requires `LockNotAvailable`. Without that probe, "the GET came back instantly" would also be exactly what you would see if the test had stopped locking anything.

**Evidence, and why a green concurrency test is not evidence.** `tests/integration/check_job_race.py` drives six independent jobs to `in_progress` — the only status where both a completion and an owner cancellation are legal, per ADR-012's transition table — and fires the two requests at each with `asyncio.gather()`. Sequential calls cannot reproduce this defect *even with the bug present*, because the first request has committed by the time the second reads; that is precisely why five green integration harnesses had been living alongside it.

So the harness was run against the broken code on purpose. With only the two call sites reverted to the non-locking read: **23 of 43 assertions passed**, the defect reproducing in 5 of 6 trials, each leaving `status = 'cancelled'` with `price_final = 450.00` and a non-null `completed_at`, two terminal history rows, and HTTP 200 on both requests. With the fix in place: **43 of 43**, winner split 4 completed / 2 cancelled, so both 409 paths were exercised live rather than one being inferred from the other.

The sharpest assertion is not the status codes. Counting 409s does catch this bug, since it returned 200 twice — but the unambiguous fingerprint is a job row that claims both that the mechanic finished and charged for the work and that the customer called it off, and that is the assertion written to fail loudest.

Two of the harness's six sections pass even against the unfixed code, and the module docstring says so. Section 4 ("the mutation waits for the lock") was never testing the broken part, for the reason above: the `UPDATE` always locked. Leaving it in is useful — it is how the lock is shown to exist at all — but recording it as proof of the fix would have been a false claim about the test's own power.

**`tests/unit/test_job_repository_locking.py` pins the clause in both directions** by compiling both statements against the Postgres dialect, so it needs no database and runs in milliseconds. It asserts `FOR UPDATE` present on the locking read and absent on the polled one, and separately rejects the three near-misses: `FOR SHARE` (two transactions can hold a share lock, so both would pass the check and both would write — the original bug with a lock in front of it for reassurance), `SKIP LOCKED` (right for a queue worker claiming any free item, wrong here, where the row is not interchangeable and "someone else is mid-write" must become a 409 and never a spurious 404), and `NOWAIT` (turns an ordinary double-tap into a 500 instead of a ~millisecond wait). It also asserts that stripping `FOR UPDATE` from the locking statement yields the polled one exactly, so the two can never drift into fetching different rows.

**The old call is now a tripwire, not a stub.** In `test_job_cancellation.py` and `test_job_lifecycle.py`, the fixtures stub `get_job_by_id_for_update` and replace `get_job_by_id` with a function that raises `AssertionError` naming this ADR. A future edit that swaps back to the non-locking read — which is a plausible edit, because it looks like a harmless simplification and every response body stays identical — now fails across roughly 28 tests at once instead of silently reopening the lost update.

## Alternatives considered

**An optimistic `version` column with `UPDATE … WHERE version = :seen`.** Rejected, though it is the better answer at a different scale. It takes no locks and would leave the polled read untouched by construction, but it needs a schema migration on a shipped table, a re-read-and-retry loop in both services, and a decision about what to do when the retry also loses. It buys throughput under contention that does not exist here: two people acting on the same job in the same instant is a rare event, and the lock is held for a single-digit number of milliseconds. Paying migration and retry complexity to avoid a lock nobody is queuing for is the wrong trade today. Worth revisiting if job mutation ever becomes a hot path.

**`SELECT … FOR UPDATE` on both endpoints via a single read used everywhere.** Rejected — this is the version that looks simplest and is the actual hazard, since it silently converts the most-called endpoint in the system into a lock-taking one. The whole decision here is the split.

**`SERIALIZABLE` (or `REPEATABLE READ`) on the two endpoints' transactions.** Rejected: it would also close the race, by aborting the loser with `40001`, but the correct handling of `40001` is to retry, and a retry loop is more code in more places than one clause in one repository function. It would also convert the loser's clean 409 into either a 500 or a retried request that then produces the 409 anyway — the same outcome, later, through more machinery.

**A Postgres advisory lock keyed on the job id.** Rejected: it is the tool for coordinating things that are not rows, and the thing being coordinated here is a row. `FOR UPDATE` is released by transaction end automatically; an advisory lock outlives the transaction unless explicitly released, so a path that raised before its release would hold the lock for the life of the connection — and the connection is pooled, so the next request to borrow it would inherit the problem.

**Serialising in the application — a per-job `asyncio.Lock`, or Redis.** Rejected: an in-process lock is correct only while there is exactly one process, and the deployment target is multiple uvicorn workers. Redis would work across processes but puts the correctness of a database write behind the availability of a cache, which inverts the dependency: a Redis blip would then mean either a refused cancellation or an unprotected one.

## Consequence

The two 409s were always in the contract; they are now actually enforceable under simultaneous action rather than racing past each other. No request or response shape changed, no new error code exists, and no client needs to be updated to *work* — but a client that treated a 409 on cancel or status as a hard error state will now show it to a real user occasionally, so `HANDOFF-frontend-contract.md` records that the right response is to refresh the job and show its true state.

`GET /jobs/{job_id}` is unchanged and measured to be unchanged. Any future caller that reads a job intending to write it must use `get_job_by_id_for_update()`; the repository docstrings say so at both functions, since "which read did you use" is not a question a reviewer will think to ask.

Verified by 6 unit tests on the emitted SQL (`tests/unit/test_job_repository_locking.py`), tripwires in the two endpoints' existing unit fixtures, a full unit suite at 158 passing, and 43 live assertions against real Postgres (`tests/integration/check_job_race.py`) — the latter first shown to fail at 23/43 against the unfixed code.

**Resolved 2026-09-23 — the third race, in dispatch, plus a deadlock nobody predicted.** This section previously recorded `dispatch_service.respond_to_assignment()` as a known gap of the same class: it read the job through the non-locking `get_job_by_id()` and then `_accept()` wrote both the assignment and the job, so an owner cancelling while a partner accepted could resurrect a cancelled job as `assigned` and re-commit a mechanic to work the customer had called off. It is closed. What follows is the record, in the same form as the fix above it.

Two changes in `app/services/dispatch_service.py`:

1. **`respond_to_assignment()` reads the job through `get_job_by_id_for_update()`, and checks `job.status != 'matching'` *after* that call returns rather than before.** `'matching'` is the only status an answerable offer can coexist with — `dispatch_job()` requires `'requested'`, commits the move to `'matching'`, and only then creates the offer; the job stays `'matching'` through an entire rejection chain — so anything else means the job moved underneath a live offer. Both branches take the lock, not only the accept: a rejection writes the job's history and can re-dispatch, so it has the same interest in the job not vanishing mid-flight.

2. **A second exposure in the same endpoint, found while fixing the first and outside the task's letter.** `_reject()` commits — and so releases the lock — before calling `_offer_next()`, deliberately, so that a failing candidate search cannot lose the partner's recorded "no". That commit reopens exactly the window this ADR is about: an owner cancelling inside it would get a fresh `'offered'` row written against a cancelled job, or `no_match_found` written over `cancelled`. `_offer_next()` now re-reads the job under `FOR UPDATE` and abandons the re-dispatch if it has left `'matching'`, logging `matching_abandoned` — abandoning is the right answer rather than an error, since the rejection is already committed and correct and there is simply no longer a job to re-offer. The lock goes *after* the Redis candidate search and immediately before the writes, not at the top of the function, because holding a Postgres row lock across a network call to another service is how one slow dependency becomes a queue of blocked writers. That is the same reasoning that keeps `dispatch_job()` unlocked entirely: it is the only path that reaches Redis *between* reading the job and writing it, and also the one path with nothing to lose, since it requires `'requested'`, a status no other endpoint can leave a job in. Here the `populate_existing=True` above is load-bearing rather than defensive — the job is already in the session's identity map from the outer read, so without it the re-read would return the stale object and the whole check would be theatre.

This second one was not theoretical. Reverted, it produced a job at `status = 'no_match_found'` whose history read `requested → matching → no_match_found → cancelled`: a cancellation overwritten by a matching attempt that had already been told to stop.

**The loser gets `409 ASSIGNMENT_ALREADY_ANSWERED`, not `JOB_ALREADY_TERMINAL`, and that is a choice.** Whichever path moved the job also closed this assignment, so by the time the partner re-reads their offer list the row will not say `'offered'` either. Returning a different code purely because our `SELECT` landed a few milliseconds before their `UPDATE` would make the client's error handling depend on timing. It is also honest: the offer has been answered, by the job going away.

**The pre-existing `assignment.status != 'offered'` guard was never wrong — it was incomplete — and it still comes first.** Owner cancellation closes every open assignment it finds (`OPEN_ASSIGNMENT_STATUSES = ('offered','accepted')`), so the *sequential* cancel-then-accept case was already caught, and still answers on the assignment's own status before the job is read at all. That ordering is asserted rather than left to inspection: four settled assignment statuses and a stranger's 403 each refuse with no locking read taken, because taking a job row lock for what is usually a double tap is wasted contention.

**"Exactly one wins" needed reframing before it could be asserted.** The task asked for confirmation that either the job ends `'cancelled'` with its assignment `'cancelled'`, or it ends `'assigned'` with the cancel refused. The second branch cannot occur, and should not: `'assigned'` is not terminal, and `ALLOWED_TRANSITIONS` carries `assigned → cancelled` on purpose, because a driver is allowed to change their mind after a mechanic has accepted. So the owner's cancel is always a 200 and the final status is always `'cancelled'`; the two correct outcomes differ only in ordering — **(A)** cancel commits first, the accept is refused 409, timeline `requested → matching → cancelled`; **(B)** the accept commits first, both requests get 200, timeline `requested → matching → assigned → cancelled`. Status codes therefore cannot discriminate the fix from the bug, because outcome B is two 200s and so was the bug. The invariant the harness asserts instead is **a committed cancellation is never overwritten**, read off the job row and the history chain rather than the response codes.

**The lock-ordering claim was checked rather than asserted, and checking it found a second defect.** All three paths that now lock a job — `transition_job_status`, `cancel_job_by_owner`, `respond_to_assignment` — order **`jobs` → `job_assignments`**, and none of them holds one row lock while acquiring another, so the structural argument says no cycle can exist. The harness measures it anyway, as the delta in `pg_stat_database.deadlocks` for the current database across the race trials. Post-fix: **0 → 0**.

Pre-fix: **0 → 4**, with four of six trials dying on `MissingGreenlet("greenlet_spawn has not been called…")` — asyncpg connections killed mid-statement by Postgres' deadlock detector, surfacing through SQLAlchemy's async layer as a greenlet error rather than a clean `DeadlockDetected`. The cause is precisely the ordering the Rationale above warns about, and the *first* fix is what introduced it: the pre-fix accept path updated `job_assignments` first (`mark_assignment_accepted`) and `jobs` second (`set_job_status`), while `cancel_job_by_owner` — once this ADR gave it `FOR UPDATE` on `jobs` — locks `jobs` first and reaches assignments second. Opposite order, real cycle. So for one day the accept-vs-cancel race could surface as a **500 to a real user**, not only as a self-contradictory row, and closing the race removed that as a side effect by bringing the accept into the same order. The measurement is evidence, not proof — the proof is the ordering argument; a nonzero delta would refute it. The lesson generalises past this ADR: a fix that adds a lock changes the lock order of every path that touches the same rows, and the paths it breaks are the ones it did not edit.

**Evidence.** 17 unit tests (`tests/unit/test_dispatch_locking.py`), using the same tripwire technique — `get_job_by_id` is replaced by a function that raises `AssertionError` naming this ADR, so a future revert fails with a sentence instead of passing quietly. Reverted, **12 of 17 fail**; the 5 survivors are exactly the assignment-guard and ownership tests, whose behaviour deliberately did not change, which is itself the check that the new tests test the new thing. Live: **69 of 69** assertions in `tests/integration/check_dispatch_race.py` against **37 of 45** reverted. The `asyncio.gather()` race split 5 cancel-first / 1 accept-first across six trials, so both orderings were observed rather than one inferred from the other; a separate section reproduces outcome A with no timing luck at all by holding the job row from an outside connection, firing the accept so that it queues on the lock instead of deciding, then cancelling and committing inside the holding transaction. That section leaves the assignment `'offered'` on purpose, so that a pass isolates the new post-lock job-status check and cannot be credited to the assignment guard.

Full regression after the change: **175 unit tests** and **443 live assertions** across nine harnesses, baseline restored.

**Amendment 2026-09-27 — a third polled read, and why it takes no lock either.** `GET /api/v1/partners/me/offers` (`dispatch_repository.get_open_offers_for_partner`) is the second endpoint in the system polled on a timer, and it falls on the same side of this split as `GET /jobs/{job_id}`: no `FOR UPDATE`, no transaction, no `commit()`. The reasoning is the one above, sharpened by what this particular read is *for* — it exists to produce accepts, and the accept path locks the job row. A lock here would make every idle partner app queue against the very writes the list is trying to cause. A unit test compiles the emitted SQL and asserts `for update` does not appear in it, and a second asserts the service never calls `commit()` or `rollback()`, so the two halves of the split are now each pinned by a test rather than by a docstring.

The consequence is one a client has to be told about, and it is recorded in `HANDOFF-frontend-contract.md`: because the list is a snapshot taken without a lock, an offer can be answered — by this partner on another device, by the owner cancelling, or by the offer being reassigned — between the read and the tap. `409 ASSIGNMENT_ALREADY_ANSWERED` on a freshly-listed `assignment_id` is therefore **ordinary traffic, not an error state**, and the correct handling is to re-read the list. A filter cannot fix this and should not be attempted: any predicate evaluated at read time is a guess about the state at write time, which is the whole reason the guard lives under the lock.

**Capacity is deliberately not one of the list's filters, for the same reason.** A partner at `MAX_CONCURRENT_JOBS` still sees their outstanding offers. Hiding them would look kinder and be worse: the cap is enforced in `_require_capacity` under the job lock (ADR-008 counts load through `jobs.status`, which is live data that moves independently of this list), so a hidden offer would still be answerable by a partner who completed a job a second later, while a shown-then-refused offer produces a `409 PARTNER_AT_CAPACITY` the mechanic can actually understand. An offer the app never displayed cannot be explained to the person holding the phone.

---

# ADR-016: A Dispatch Outage Shares a Status With "Nobody Available", and Stays Distinguishable in the Timeline

**Status:** Accepted
**Date:** 2026-09-25

## Decision

When the partner location store cannot be reached, dispatch no longer leaves the job where it was. Three pieces:

1. `find_candidates()` raises **`DispatchUnavailableError`** — a new Python *type*, a subclass of `InternalError`, with a deliberately unchanged wire contract (500, `INTERNAL_ERROR`, same message).
2. `job_service._try_dispatch()` catches that type specifically, separately from its existing catch-all, and calls `dispatch_service.mark_dispatch_unavailable()`.
3. That function moves the job to **`no_match_found`** — the same status as "we searched and nobody was eligible" — with a `job_status_history` note fixed by the constant `DISPATCH_UNAVAILABLE_NOTE`: `"Dispatch unavailable: could not reach the partner location service"`.

No new job status, no new error code, no migration, and no synchronous retry.

## Context

`POST /jobs` triggers dispatch inside a guard, on the principle that a dispatch fault must never fail a job creation that genuinely succeeded — the job exists, it is durable, and returning a 500 would tell a stranded driver their request failed while inviting a retry that creates a second job for one breakdown. That principle is not in question and did not change.

What the guard also did was leave the status alone, and for most faults that is right: `'requested'` is the honest description of a job nobody has been asked about yet. It is wrong for exactly one fault — the one where *nothing will ever look again*. There is no background worker in this system (deliberately deferred), so a job left in `'requested'` by a Redis timeout has no path out of it. The driver's app shows a live request card. Nothing in the timeline says otherwise. Nobody is coming.

The 2026-09-24 dispatch load test produced these at **0.08%** of creations — 5 jobs out of roughly 6,000. Low frequency, and the worst failure mode this particular product has: a stranded customer with no assignment, no signal, and no retry path.

## Rationale

**Why an exception type and not a return value.** `find_candidates()` already has a meaningful empty answer — no eligible partners — and that answer is correctly handled as `no_match_found` today. Overloading it to also mean "the search did not run" would put the distinction in a flag that every caller has to remember to check, which is the shape of bug that gets reintroduced. As a type, it is impossible to catch by accident and impossible to ignore: `_try_dispatch`'s `except DispatchUnavailableError` sits above its `except Exception`, and anything that is not this specific fault still takes the old path.

**Why it is an `InternalError` subclass with an identical response.** A client's remedy does not change, so the contract must not. The type exists to let one internal caller tell three situations apart — "we could not look", "we looked and nobody was there", "the database write failed" — that leave the job in three different places, only one of which is normal. Before it existed, the first was indistinguishable from the third inside a bare `except Exception`.

**Why `no_match_found` rather than a new status — the part that contradicts an earlier comment in this codebase.** `find_candidates()` carried a warning against exactly this conflation, and `_try_dispatch`'s docstring still says that marking a job `no_match_found` would confuse "we looked and there was nobody" with "we never got to look". That warning was about *silently* conflating them, and it stands. The resolution here is that the **status** is shared while the **cause** stays separable:

- From the driver's seat the two situations are identical. Nobody is coming, the request did not find help, and the action available is the same one: cancel, or ask again. A status is a description of the customer's situation, not a diagnosis of ours.
- `no_match_found` is already the one non-terminal dead end in the system. ADR-013 kept it out of `TERMINAL_JOB_STATUSES` precisely so an owner can still cancel or re-request from it, which is what makes it safe to route an infrastructure fault there. A genuinely terminal status would strand the driver a second way.
- The cause lives in `job_status_history.note`, which is the same mechanism ADR-013 already uses to carry a cancellation's actor. The note is a module constant rather than a literal because the reporting query matches on it:

```sql
SELECT count(*) FROM job_status_history
 WHERE status = 'no_match_found'
   AND note LIKE 'Dispatch unavailable:%';
```

That query is what keeps the evaluation honest: coverage and match-rate numbers can exclude the outages instead of quietly counting an infrastructure failure as a legitimate "no partners nearby". A single blended number would have been the actually misleading outcome.

**Why not a new status.** It was the first instinct and the blast radius decided it: a `jobs.status` CHECK-constraint migration on a shipped table, a new key in `ALLOWED_TRANSITIONS`, a terminality decision, matching work in the owner and partner clients, and a new value Adarsh's frontend must learn to render — all for a path that occurs in under one job in a thousand and whose correct handling is byte-for-byte what `no_match_found` already gets. If the evaluation ever needed to report on it as a first-class outcome the trade would change; the note-based split covers the reporting need at none of the cost.

**Why the recovery is itself guarded.** `mark_dispatch_unavailable()` is wrapped in its own `try`. Recovery from a failure must not become a second failure, and if the recording write also fails the job stays in `'requested'` — exactly where it was a moment earlier, so strictly no worse than before this ADR existed.

**Why nothing retries.** A retry inside the request would block the driver's POST on a dependency that has just timed out, paying the timeout twice to create one job. Whether the job is retried later is a background-worker question, and there is no background worker; when there is one, the natural sweep is over jobs in `'requested'` past some age, which this change does not obstruct. `mark_dispatch_unavailable()` re-reads the job under `FOR UPDATE` and does nothing if it has already left `'requested'`, so it cannot overwrite a dispatch that succeeded on a later path.

## Alternatives considered

**Leave it, and fix it when the background worker is built.** Rejected. The worker is deferred indefinitely, and "invisible until some future task" is the property that makes this the product's worst failure mode rather than a cosmetic gap.

**Fail the POST with a 503 so the client can retry.** Rejected, and it is the tempting one. It would be honest about the dependency, but it breaks the principle the guard exists for: the job *was* created, durably, before dispatch ran. A 503 after a successful write invites the client to create a duplicate job for the same breakdown, which turns one unmatched request into two.

**Retry dispatch inline with a short backoff.** Rejected: it converts a single timeout into a multiple of that timeout inside the driver's request, for a dependency that has already declined to answer once.

**A separate `dispatch_failed` column or flag alongside the status.** Rejected as a worse version of the note — a second field carrying the same information, which every query would then have to know to consult, and which no client would render.

## Consequence

A Redis outage during job creation is now visible in three places instead of none: the job's status, its timeline, and a `dispatch_after_create_failed` log event carrying `reason="location_store_unavailable"`. `POST /jobs` still returns 201 and still returns it promptly — measured at 782ms with the location store hard-timing-out on every call, against an 8s ceiling in the harness.

Owners will occasionally see a job go straight to `no_match_found` seconds after creation with no offers ever made. That is correct and was already possible (an empty candidate set does the same), so no client change is required; `HANDOFF-frontend-contract.md` notes that a `no_match_found` job with zero assignments is a legitimate state to render.

The evaluation write-up must split the two causes using the query above rather than reporting a single `no_match_found` count.

**Evidence.** 6 unit tests in `tests/unit/test_dispatch_capacity.py` covering the branch selection — that `DispatchUnavailableError` is recorded, that every other exception is not, that a success records nothing, that a failure *while* recording still does not fail the POST, and that nothing retries. Live: `tests/integration/check_dispatch_capacity.py` §8 injects the outage at the Redis client that `find_candidates()` fetches, so the real `except RedisError` handler and the real exception are exercised rather than a mock one level higher. Reverted (with `job_service.DispatchUnavailableError` rebound so the specific catch never matches, which is precisely the pre-fix path): the job stays `'requested'`, the 201 body reports `'requested'`, and the timeline is empty of any explanation — the three assertions that now pass.

---

# ADR-017: An Offer Carries No Way to Reach the Customer — Contact Release is Keyed to Assignment, Not to Role

**Status:** Accepted
**Date:** 2026-09-27

## Decision

`GET /api/v1/partners/me/offers` returns, for each outstanding offer, the `assignment_id`, the offer's own frozen facts (distance at offer, ETA, rank, timestamp) and a nested job object containing the service, the vehicle number, the human pickup address string, the issue description, the price estimate and the request time.

It deliberately does **not** contain the owner's `user_id`, their name, their phone number, or the pickup coordinates. The mechanic learns none of those by being offered the job; they learn them by accepting it, from `GET /api/v1/jobs/{job_id}`, which already gates contact details on `may_see_contact_details = is_owner or is_assigned_partner`.

The rule this generalises: **contact release follows the assignment, not the role.** "Partner" is not a permission to see a customer. The permission is "partner who has taken responsibility for *this* job".

## Context

Until this endpoint, the partner side of the API had no GET route at all. A partner could be offered a job by the dispatch engine and had no way to discover the `assignment_id` that `POST /job-assignments/{assignment_id}/respond` requires — the load-test harness worked around it by reading ids out of Postgres, which a phone cannot do. This endpoint is that missing read, and it is the first time the system has had to answer "what may a mechanic see about a customer *before* agreeing to help them?"

The question is not academic. An offer is made by the engine to whoever scores best; the partner has done nothing to earn it and may well decline. The rejection path is a normal, frequent outcome — `_reject()` exists, re-dispatches, and is exercised in the race harness. So any field in this payload is a field handed to a mechanic who may say no and walk away with it, and by design the same job is then offered onward to the next candidate, who gets the same payload. A phone number in this response is a phone number distributed to every partner the engine considered.

There was a real pull the other way, which is why this needed deciding rather than assuming. A mechanic deciding whether to accept genuinely wants to know where they are going, and "coordinates plus the customer's number" is the obvious way to let them judge and call ahead. The pilot's partner base is small and known; the tempting argument is that these are trusted contractors.

## Rationale

**The precedent already existed and was found rather than invented.** `job_service` (around lines 348–416) computes `may_see_contact_details` as `is_owner or is_assigned_partner`, and when it redacts, it withholds even `partner_id` — the comment there notes that on its own it is only an opaque uuid, but it is the lookup key for every partner-scoped read in the API. An *offered* partner is not an *assigned* partner. Reading the existing rule literally answers this endpoint's question without a new policy, and inventing a second, looser policy for the same data one endpoint over is how a codebase ends up with two contradictory privacy rules and no way to say which is authoritative.

**`pickup_address_text` is enough to decide with, and is categorically different from a coordinate.** "Outer Ring Rd, near Marathahalli bridge" tells a mechanic which side of the city the job is on and whether to take it. A lat/lng to six decimal places is a person's position to within a few metres, which is what is needed to *arrive*, not to *choose*. The distance the engine measured at offer time is on the offer itself (`distance_at_offer_m`), so the trip length is answered without the point. That split — a description to decide, a coordinate to navigate — is the whole of the decision in one line.

**The trusted-contractor argument fails on the timeline, not on trust.** The partner base is small now; the data handling has to be defensible for the base the platform is built for. And the cost of getting it wrong is asymmetric in a way that does not recover: a rescinded permission un-shows a screen, but a phone number that has been on a stranger's device cannot be recalled. Withholding it until acceptance costs a mechanic one extra read after they have already committed to the job.

**It also keeps the offer payload honest about what it is.** An offer is a question. If answering "no" costs the customer their phone number, then the question was never really a question.

## Alternatives considered

**Include the coordinates but not the phone number.** Rejected, and this was the closest call. It reads as a reasonable middle — but a precise pickup point is identifying on its own: it is very often a home address, and combined with the vehicle number (which *is* in this payload, and which maps to a person through a public register) it is arguably more identifying than a phone number, not less. The vehicle number stays because a mechanic must be able to recognise the car on arrival and there is no substitute for it; the coordinate has a substitute, which is the address string.

**Include the owner's first name.** Rejected as unnecessary rather than dangerous. Nothing in the accept/decline decision depends on the customer's name, and it would put the endpoint in the business of returning identity fields "because they're harmless", which is the disposition this ADR exists to prevent.

**Reuse `JobDetailResponse` with its existing redaction and skip the new schemas.** Rejected. It would work, and it would make the privacy rule conditional on a flag computed at runtime — so the guarantee would hold only as long as nobody passed the wrong actor into that computation. `PartnerOfferJob` cannot leak an owner's phone number because it has no field for one. A shape that cannot express the mistake is stronger than a branch that avoids it, and it also stops this endpoint from inheriting every future addition to the owner's view by default.

**Flatten the job's fields into the offer.** Rejected for a non-privacy reason, recorded here because the nesting is visible in the contract: the offer's fields are frozen at offer time and never change, while the job's keep moving. Nesting keeps "what was offered to me" and "what the job is" visibly separate, so a client re-rendering on job movement does not invite the assumption that the distance was recomputed too.

## Consequence

A partner app cannot show a "call the customer" button, or a map pin, on an offer card. It shows the address line, the distance and the ETA, and both of the withheld things appear once the offer is accepted. `HANDOFF-frontend-contract.md` §10 records the shipped shape and names this explicitly, so it is not discovered as a missing field mid-build.

The list's filter — assignment `'offered'` **and** job `'matching'` — is the same predicate `respond_to_assignment` enforces under the job lock (ADR-015). Two copies of one rule in two modules is a drift risk, so `dispatch_repository.OFFER_ANSWERABLE_JOB_STATUS` and `dispatch_service.STATUS_MATCHING` are asserted equal by a unit test; if someone changes one, that test names the other.

**Evidence.** 8 unit tests (`tests/unit/test_partner_offers.py`), including one that asserts the two schemas' field names do not intersect a forbidden set (`owner_phone`, `pickup_latitude`, `pickup_location`, …) and one that compiles the statement and reads the `WHERE` clause. Failing-first was done by mutation, since this is a new feature with no buggy predecessor to revert: three deliberate mutations (widen the schema, break the shared constant, drop a predicate) produced exactly the three expected failures — 3 failed, 5 passed — and the originals were restored from `.bak`.

Live: **28 of 28** assertions in `tests/integration/check_partner_offers.py` against real Postgres and real Supabase tokens. The privacy section asserts against the owner's actual phone number and the job's actual coordinates read out of the database, not against a list of field names, so a field nobody thought to forbid still fails it. One section is worth naming: it puts an `'offered'` assignment row onto a `'cancelled'` job by hand — the remnant a lost cancel-vs-accept race leaves behind — and asserts the list hides it, which is the `jobs.status` half of the filter, and the half that stops a mechanic being sent to a job the customer already called off. Another takes the `assignment_id` from the HTTP response and answers the offer with it, never touching Postgres, because that round trip is the entire reason the endpoint exists.

The control run (`--reverted`) removes the route from the router before the app is built — literally the state of the repository before this task — and scores **9 of 28**. Four of those nine passes are vacuous under the control (a 404 body trivially contains no phone number); they are meaningful only because the positive assertion in the same section fails. Noted rather than counted as coverage.

Full regression: **205 unit tests** (197 + 8) and **520 live assertions** across eleven harnesses, database returned to baseline.

*(Figure corrected 2026-09-29. This line originally read 492, which was the ten-harness total from before this task; when `check_partner_offers` and its 28 assertions were appended to the per-harness list the headline total was not recomputed. The eleven harnesses named here sum to 520. The current figure is 564 across twelve — see ADR-018.)*

---

## Amendment (2026-11-13): the public share link is a capability, not a job id

`GET /jobs/{id}/public-tracking` was added without authentication, keyed on the job id alone. That reopened exactly the leak this ADR closed: every partner a job is *offered* to receives its id, so an offered partner who never accepted could read the pickup address and coordinates through the share endpoint instead of the offer. It also named the partner from `get_latest_assignment`, i.e. whoever was asked most recently, not whoever accepted.

The endpoint now requires `?t=`, an HMAC-SHA256 of the job id (key `SHARE_LINK_SECRET`, falling back to the Supabase secret key), released only to the owner in `GET /jobs/{id}` on the same gate as `start_code`. A wrong or missing token is the same 404 as a missing job. The partner shown is `get_responsible_assignment`. Stateless rather than a stored token column: nothing to migrate in the viva window, constant-time to verify, and rotating the key revokes every link at once. What it does not do is revoke one link; a per-link revocation would need the column.

Follow-up the same week: once a job is completed or cancelled the link answers status only, and 24 h after it ended it is a 404, so a forwarded link does not keep saying where a car was. The endpoint is rate limited at 60/min per caller (Redis fixed window, fails open because it is read-only), which also makes brute-forcing a 128-bit token pointless twice over.


# ADR-018: The Stored Partner Rating is Maintained by the Service and Recomputed From Source — the Trigger That Was Meant To Do It Could Never Have Fired Correctly

**Status:** Accepted
**Date:** 2026-09-29

## Decision

Ratings are written through `POST /api/v1/jobs/{job_id}/ratings`, one row per side per job, with the direction (`rated_by`) taken from the verified token and never from the body.

`partners.rating_avg` and `partners.rating_count` are maintained by `rating_service.submit_rating`, in the same transaction as the rating insert, by **recomputing both values from the `ratings` table** — not by incrementing them. The recompute resolves "which partner does this job's rating belong to" by importing `job_repository.RESPONSIBLE_ASSIGNMENT_STATUSES`, the same tuple ADR-012 defined for that question everywhere else. The partner row is locked `FOR UPDATE` before the insert when, and only when, there is an aggregate to update.

The Postgres trigger `trg_update_partner_rating` and its function `update_partner_rating()` are **dropped** (`db/migrations/004_drop_rating_trigger.sql`); the block in `db/schema.sql` is replaced by a pointer to this ADR.

Two core principles are deliberately departed from here, both flagged in the code and argued below: **principle 1** (derived data is never stored) and **principle 7** (concurrency-sensitive mutations take the locking read).

## Context

ADR-009's matching score has four weighted inputs. `rating_score` is one of them at `W_RATING = 0.2`, and it reads exactly these two columns, Bayesian-smoothed against `PRIOR_MEAN = 3.5` with `PRIOR_WEIGHT = 5.0`, falling back to `UNRATED_PARTNER_RATING_SCORE = 0.7` when `rating_count` is zero.

Nothing in the system could write those columns. `rating_count` was therefore zero for every partner, permanently, so every candidate scored an identical 0.7 on that dimension and ranking was decided entirely by distance, load and skill. A fifth of the dispatch algorithm was a constant, and nothing anywhere said so — not a log line, not a test, not a comment. That is the reason this task was pulled ahead of the rest of the backlog: the gap was not in the ratings feature, it was in the engine.

A trigger existed in `schema.sql` and looked like the answer, which is most of why the gap went unnoticed.

## Rationale

**The trigger's resolution rule was impossible, not merely fragile.** It found the rated partner through `job_assignments.status = 'accepted'`. But `TERMINAL_ASSIGNMENT_STATUS` in `job_service` maps `"completed" → "completed"`: the act that makes a job rateable is the same act that moves its assignment out of `'accepted'`. The subquery was guaranteed to be empty at the only moment the trigger could legally fire. Its `UPDATE` matched zero rows and reported success — no error, no warning, no row count anyone reads. A trigger that silently does nothing is worse than a missing trigger, because the missing one gets noticed.

This is measured, not reasoned. A probe inserted ratings against a genuinely completed job with the trigger still installed and the columns did not move; and the live harness's `--reverted` arm is a faithful port of the trigger's own predicate, which fails every aggregate assertion with `('0.0', 0)`.

**It was also a second copy of ADR-012's rule, written in a different language.** `RESPONSIBLE_ASSIGNMENT_STATUSES = ("accepted", "completed", "cancelled")` is the single definition of whose job a job is. The trigger restated a narrower version of it in PL/pgSQL and drifted the instant the lifecycle grew a terminal assignment status — which it did, in the same task that made completion possible. The service version *imports* the tuple, so the next status added to it is picked up without anyone having to remember that an aggregate depends on it. The bug was not the predicate being wrong; it was the predicate being duplicated at all.

**Service rather than trigger, as a general matter.** The transaction boundary, the lock ordering, the structured log line that reports the new aggregate, and the seam the tests substitute at all live in Python. A trigger is invisible to the layering contract, cannot be unit tested alongside the rule it implements, and fires inside a transaction it did not open and does not know the shape of.

**Recompute, not increment.** Two arguments, and the weaker one is the one usually given first. The *primary* argument is self-healing: a recompute-from-source is correct after any event that changes the underlying rows — a rating deleted for abuse, a mis-set assignment repaired later, a job backfilled — with no backfill step and no reconciliation job. This is measured: §10 of the harness deletes one rating directly in Postgres, and the next rating written brings the aggregate to `('4.0', 2)`, matching the rows that actually exist. An incremental writer would report three ratings forever, and nothing would ever contradict it. The *secondary* argument is arithmetic: `rating_avg` is `NUMERIC(2, 1)`, so a recompute's error is bounded by a single rounding (±0.05) no matter how many ratings accumulate, whereas a read-modify-write reads back the rounded value and folds it forward as if it were exact, compounding. The cost is one aggregate query per rating submitted — on a human-paced path, not the dispatch path.

**The principle-1 exception, on the record.** `rating_avg` is stored derived data, which principle 1 exists to prevent. It is stored because `get_eligible_partners` reads it inside the dispatch SQL, for every candidate, on every job creation; an aggregate subquery there lands in the one code path that already holds a pooled connection for 1198 ms against 15 shared session-mode Supavisor connections. The contrast with `active_job_count`, which is computed live and must be, is the useful part: that value changes *without any write to the partner row* — some other job the partner never touched reaching a terminal status changes it — so there is no invalidation event to hang a column on. `rating_avg` has exactly one writer and exactly one invalidation event: a `ratings` row. One writer, one event, one place to get it wrong. That is the test to apply to any future candidate for this exception, and `active_job_count` still fails it.

**The partners row is locked; the jobs row deliberately is not.** Two owners rating two *different* jobs of the same mechanic share no job row, so nothing serialises them: both would recompute against a snapshot taken before the other's insert was visible, both would write the same count, and one rating would vanish from the aggregate while remaining in the table. The partner row is the only thing the two racers have in common, so that is where the lock goes, before the insert; under READ COMMITTED the recompute runs as a later statement and takes a fresh snapshot that includes whichever insert committed first. Same mechanism and same reasoning as the accept-time capacity check (ADR-015). Lock ordering `jobs → partners → job_assignments` is preserved by vacuity — this path takes the partners lock and no other. The partner→owner direction takes no lock, because there is no aggregate on that side; `UNIQUE (job_id, rated_by)` is the whole of its concurrency control and is sufficient.

**The principle-7 deviation.** The jobs row is read with `get_job_by_id`, not `get_job_by_id_for_update`. `'completed'` is terminal, so a read that sees it cannot stop being true, and a read that sees anything else yields a 409 that was truthful at the instant it was taken. Locking would place a write lock on the jobs row of every finished job for the duration of a rating and buy nothing. It is pinned by `test_jobs_row_is_read_without_a_lock`, which replaces `get_job_by_id_for_update` with a function that raises, so reintroducing the lock fails a test that names this ADR in its message.

**Duplicate submissions are refused by the constraint, not by a pre-check.** A `SELECT` before the `INSERT` lets two concurrent submits both past the check, and the second then fails at the database as a 500. Catching `IntegrityError` on `ratings_job_id_rated_by_key` turns the real race into the 409 it actually is — which is the case that matters, because the way this happens in the field is one person tapping submit twice on a bad connection.

## Alternatives considered

**Fix the trigger's subquery and keep it.** Widening `= 'accepted'` to the three responsible statuses would have worked, and this was the closest call by a distance. Rejected because it repairs the symptom and preserves the cause: two copies of one rule, one of them in a language the test suite cannot reach, with no import to hold them in step. The next terminal assignment status would break it again, silently, in exactly the same way.

**Store nothing and compute the aggregate inside the dispatch query.** The principle-1-pure option, and genuinely the more correct design. Rejected on the measured cost of the dispatch path above. Recorded deliberately: if the connection ceiling stops being the binding constraint — transaction-mode pooling, a read replica, a larger connection budget — this is the version to come back to, and the only thing standing in its way is a number that is expected to change.

**A background recompute over all partners on a schedule.** Rejected twice over: background workers are explicitly out of scope for this phase, and it would trade an exact number available for free at write time against a staleness window nobody asked for.

**Add `rating_avg` / `rating_count` to `users` for symmetry.** Rejected as building columns nothing reads — which is principle 1 in its plainest form. Recorded as a stated gap below instead.

**Treat a repeat submission as idempotent and return 200.** Rejected. A rating is a judgement, not a state to converge on: accepting the second one either overwrites the first without saying so or discards the second without saying so, and both are indistinguishable from a working submit button to the person pressing it.

## Consequence

ADR-009's rating dimension is live for the first time, so dispatch ranking now genuinely varies by reputation. Any dispatch ranking *produced by the application* before 2026-09-29 was computed with `rating_score` pinned at 0.7 for every candidate. The evaluation write-up must say so rather than comparing results across that line as though one algorithm produced both.

**Corrected 2026-09-30 — this consequence originally read "including the load-test figures", and that clause was false.** `tests/load/seed_dispatch_load.py` sets `rating_avg` and `rating_count` with a direct `UPDATE`, precisely because no endpoint existed to set them; its own comment says so. The load harness was therefore the one place in the system where this dimension *did* work, and it worked by bypassing the writer that was broken. Every matching-accuracy figure in `docs/load-test-dispatch-concurrency.md` §4 and §8.1 is a rating-live figure. Production was the rating-blind system; the harness never was. The distinction is not cosmetic: it means a plain re-run of the load test after this fix measures no change, and the question "what was this dimension worth" needed a controlled experiment instead of a re-run. That experiment was run on 2026-09-30 and is §4.2 of the load-test report — the rating-blind arm diverges from a pure-nearest baseline on **0.0 %** of decisions against **70.0 %** with real ratings, i.e. with this dimension dead the weighted engine was not merely degraded but provably identical to the naive baseline ADR-009 exists to beat, for every candidate set in which load and skill are constant.

**A stated gap.** The partner→owner direction is stored and returned but aggregated nowhere: `users` has no rating columns and nothing in dispatch reads an owner's reputation, so there is no truthful number to compute yet. The rows are kept because they are the evidence a later feature would be built from. This is recorded here rather than as a TODO in code, because a TODO would suggest someone is expected to remove it.

**A dormant schema asymmetry, named so it is not rediscovered as a hole.** `ratings.job_id` is nullable while `UNIQUE (job_id, rated_by)` treats NULLs as distinct, so unlimited job-less ratings per side could coexist. It is inert: the only writer is this endpoint, and it always supplies `job_id` from the path. Left unmigrated rather than fixed, because a `NOT NULL` migration on a live table is a larger change than the risk it removes.

**The principle-7 deviation above stays in this ADR** rather than getting one of its own, per the rule that a consequence of an existing decision extends that decision — the locking half of it belongs to ADR-015, which this cross-references.

**A bug in my own code, found by this task's own harness, kept in the record because the class of it generalises.** Both `except` blocks in `submit_rating` logged `str(job.id)` *after* `await db.rollback()`. `Session.rollback()` expires every object in the identity map unconditionally — unlike `commit()`, which `AsyncSessionLocal` opts out of with `expire_on_commit=False`. Reading an attribute off an expired object emits a lazy `SELECT`, and on an `AsyncSession` an implicit lazy load is not a slow query, it is a `MissingGreenlet`. The failure handler therefore raised out of itself, the `ConflictError` was never constructed, and a duplicate rating would have been served as a 500 instead of a 409 — a defect that exists only in the branch least likely to be tried by hand, and that no amount of happy-path testing can surface. Fixed by binding `job_uuid` and `job_status` out of the ORM object before the transaction opens. The rule is general and worth applying to every `except` block in this codebase that logs an ORM attribute after a rollback.

**Evidence.** 43 unit tests in `tests/unit/test_rating_service.py`. Failed-first was done by reverting exactly one line — `job_uuid` back to `job.id` in the `IntegrityError` handler — giving 1 failed, 42 passed, and failing with `sqlalchemy.exc.MissingGreenlet`, the same exception class the live run produced. The stub that makes that reproducible without an event loop, `ExpirableJob`, raises `MissingGreenlet` from `__getattr__` once `expire()` has been called, and `FakeSession.rollback()` calls it — so the test models the actual SQLAlchemy behaviour rather than asserting on a message. One test pins the exact repository call sequence (`get_job_by_id`, `get_responsible_assignment`, `lock_partner`, `create_rating_row`, `recompute`); one asserts the partner→owner direction never touches the partner aggregate; and one pair asserts that the same data fault — a completed job with no responsible assignment — is tolerated for an owner (stored, logged, no aggregate) and refused for a partner (403), which is the asymmetry the two roles' evidence actually justifies.

Live: **44 of 44** assertions in `tests/integration/check_ratings.py`, against real Postgres and real Supabase tokens, in QA phone namespace `+91900000099`. The control (`--reverted`) substitutes a faithful port of the dropped trigger's predicate for `recompute_partner_rating` and scores **38 of 44**, where the six failures are all and only the aggregate assertions and every one of them reads `('0.0', 0)` — precisely the behaviour that was live in this database until migration 004. The three decisive lines of the real arm: `('0.0', 0) → ('5.0', 1)` on the first rating, `('4.5', 2)` after a second, and `('4.0', 2)` after one rating is deleted directly in SQL, which is the self-healing property an incremental writer cannot produce.

Full regression: **248 unit tests** and **564 live assertions** across twelve harnesses, every harness exiting 0, database returned to baseline — 8 tables at documented counts, `ratings` at 0, trigger and function both absent.

---

# ADR-019: Notifications are written in the transaction that caused them, and address the party that did not act

**Status:** Accepted

**Date:** 2026-10-01

## Decision

In-app notifications, six parts, in the order they matter:

1. **A notification is written inside the same transaction as the status change that caused it.** No savepoint, no separate transaction, no best-effort `try/except: pass`. The repository stages the row with `db.add()` and deliberately does not flush, so the `INSERT` rides the caller's existing flush and commit. If the notification cannot be written, the status change does not happen either.
2. **The recipient is the party that did not act.** The owner cancels → the partners holding open assignments are told. A partner accepts, moves or cancels → the owner is told. The actor is never notified of their own action.
3. **`requested` and `matching` are silent.** Both are written to `job_status_history`, neither produces a notification.
4. **Message text contains no names, no phone numbers, no coordinates, no addresses, no prices and nothing copied from a request body.** Every message is one of eight fixed strings keyed by event.
5. **`event` is the contract; `message` is prose.** Clients branch on `event`, which is a closed vocabulary owned by one module-level table in `app/services/notification_service.py`. `message` may be reworded at any time.
6. **The feed is offset-paginated, ordered `sent_at DESC, id DESC`, and marking read is idempotent.** A second mark-read is `200` with `updated: 0`, not `409`. A notification belonging to another account returns `404 NOTIFICATION_NOT_FOUND` — the same status and the same code as one that never existed.

Four seams write notifications: the dispatch offer (`job_offered`, to the partner), the accept (`job_accepted`, to the owner), every partner-driven lifecycle transition, and the owner's cancellation. Nothing else notifies, and nothing is delivered anywhere — `channel` is `'in_app'` and the client polls.

## Context

The feature as specified is "job status change alerts", and the `notifications` table had existed since the original schema with zero rows and no writer. That combination made almost every decision here free to take and expensive to defer, which is why this ADR is longer than the feature is large.

The hard part is not the four read endpoints. It is that the writer is called from inside four other services' transactions, each of which already had a correctness story — ADR-015's row locks, principle 4's history rows, ADR-017's contact-release rules — and a notification is a *second* effect that has to fit inside each of those stories without weakening any of them.

## Rationale

**Same transaction (1).** The alternative everyone reaches for is to notify after the commit, so that a notification failure cannot fail the user's request. That trade is wrong here, and the reason is specific rather than aesthetic: the system has no retry, no outbox and no worker. A notification dropped after commit is dropped permanently and silently — the owner's job moves to `completed` and their feed never says so, and nothing anywhere records that a message was owed. Inside the transaction, the only possible failure is one that also rolls the status change back, which leaves the system in a state the client can see and retry. Given two choices, "the status change and the notification are both absent" is recoverable and "the status change happened and the notification is gone" is not.

This also makes the notification inherit, for free, every guarantee the surrounding transaction already bought: the `jobs` row lock from ADR-015 means two racing transitions cannot both notify, and the history row and the notification are either both present or both absent, so the feed can never disagree with `job_status_history`.

**The non-actor rule (2).** Stated as "notify the other party" rather than "notify the owner" because the two are indistinguishable in five of the six events and differ in exactly one. A partner accepting, progressing or cancelling all notify the owner; only the owner's own cancellation notifies the partner. So the naive version — the owner is the one who cares about their job — is right 5/6 of the time and wrong in the single case where a mechanic is driving to a job that no longer exists. That ratio is the reason the rule is written as a function of `actor_role` and the reason the live control run attacks precisely that branch (see Evidence).

**Silence on `requested` and `matching` (3).** Both statuses are written during `POST /jobs`, synchronously, before the response is returned. Notifying on them would mean the owner's feed gains two rows describing the request the client is still rendering the response to — a notification is for something that happened while you were not looking. Principle 4 is about the audit trail, not about mail, and this is where the two deliberately diverge.

**No PII in message text (4).** This is the one rule in the list that is a privacy decision rather than a correctness one. ADR-017 settled that contact details follow the assignment, not the role, and `GET /jobs/{id}` enforces that at read time. A notification message is a *stored string in a different table that nothing re-gates*. Anything baked into it at write time sits permanently outside ADR-017's gate and would still be sitting there if those rules were tightened. The safe version of a feature like that is one with nothing in it to leak, so the messages carry no identity at all and the client joins on `job_id` for anything it wants to display — through the endpoint that does the gating.

**`event` over `message` (5), and no CHECK constraint on it.** Exactly the split the error envelope already makes: `code` is what clients branch on, `message` is for humans (`app/schemas/common.py`). A client cannot pick an icon or a deep-link target by matching English, and matching English breaks the first time the wording improves. The column is left unconstrained in the database on the reasoning recorded in migration 005: the vocabulary grows with every feature that notifies, a CHECK means a migration per new kind, and the predictable result of that friction is somebody reusing an almost-right existing value — which corrupts the column's meaning far worse than an unconstrained string does. The vocabulary's integrity is enforced where it is cheap: one writer, one table, asserted by unit test and by a live assertion that no unknown value reached the column.

**Offset pagination and the tie-break (6).** Offset, not cursor, because the feed is small, bounded by one account's activity, and the client needs `total` for a "4 of 12" affordance that a cursor does not give. `sent_at DESC` alone is not a stable sort, and the instability is not theoretical: `now()` is transaction-start time, so an owner cancelling a job with two open offers writes two notifications whose `sent_at` are identical to the microsecond. Under an unstable sort, offset pagination does not merely reorder — page 1 and page 2 can show the same row twice and omit another entirely. `id DESC` is the tie-break; the live harness manufactures the tie in SQL and asserts the pages are disjoint and complete.

**`updated: 0` rather than 409 (6).** The client's intent — "this should be read" — holds whether or not the row was already read, so a retry of a request that succeeded is not a conflict. Returning 409 would make an idempotent retry, which is the normal consequence of a dropped response on a phone network, look like a failure the UI has to explain. The response reports what changed (`updated`) and the resulting badge, so a client that cares can tell the difference without being told it did something wrong.

**404, not 403, for somebody else's notification (6).** Principle 6, applied unchanged. The live harness asserts that marking another account's notification read and marking a random UUID read are indistinguishable: same status, same code.

## Alternatives considered

**Notify after commit, in a `try/except` that swallows.** Rejected for the reason above: with no outbox and no worker, every failure is silent and permanent. This becomes the right answer the day a delivery worker exists, because then "failed to notify" is a retryable state rather than a lost message — and the `channel` column already carries `'push'` and `'sms'` so that worker has somewhere to land.

**A `SAVEPOINT` around the notification write.** This is the sophisticated version of the same mistake. It would let the status change commit while the notification rolled back, which is exactly the unrecoverable half of the trade, and it adds a round trip to every status change to buy it.

**Notify both parties on every event.** Tempting because it deletes the `actor_role` parameter. Rejected because it makes every actor's feed a log of their own button presses, and because it does not actually simplify: the owner's cancellation would still need the partner list from the assignments, so the branch stays and only the rule gets vaguer.

**A CHECK constraint on `event`.** Covered in Rationale and migration 005. Rejected for the friction it creates, with the vocabulary enforced in the application instead.

**Cursor pagination.** Rejected: no `total`, and a cursor is for feeds that grow faster than they are read. This one does not.

**A `Literal` type for `event` in the response schema.** Rejected for the same reason as the CHECK — a schema change would gate every new notification kind — and recorded as a comment on `NotificationBase` so the omission reads as a decision rather than an oversight.

## Consequence

**Migration 005 made the table writable: five changes to a table with no rows.** `channel` gained `'in_app'` (its CHECK permitted only `'push'` and `'sms'`, neither of which exists anywhere in the system — writing `'push'` for a row nothing pushes is ADR-018's dropped-trigger defect again, a stored value asserting a behaviour that does not happen). `recipient_type`, `recipient_id` and `channel` became `NOT NULL`, because both CHECKs pass on `NULL` and the table as shipped would have accepted a notification addressed to nobody — a row invisible to every query the endpoints can issue, written and stored and never delivered or reported. A composite index on `(recipient_type, recipient_id, sent_at DESC)` serves both the filter and the ordering, on what will be the fastest-growing table in the schema. A partial index on the same pair `WHERE is_read IS NOT TRUE` serves the badge, which is the most frequent read in the feature and shrinks as users read their mail. And the `event` column was added, immediately `NOT NULL` — only safe because the table is empty; against rows there would have been no honest value to backfill, since an event kind cannot be recovered from prose.

**Migration 006 added `ON DELETE CASCADE` to `notifications.job_id`, and how it was found is the part worth keeping.** Not by reading the schema. The FK as originally written had no `ON DELETE` clause, which means `NO ACTION`, which means a job with notifications attached cannot be deleted at all. Nine of the thirteen `check_*.py` harnesses create jobs and delete them again in `purge()`, so the hour notifications started being written, every one of those deletes began failing — *inside cleanup*, which runs before the first assertion and again in `finally`. A purge that raises leaves its own rows behind, so each harness then failed at its next start, having run no checks at all. Fifteen jobs, forty-three notifications, seven partners and six users were stranded across five namespaces before the cause was clear. The new harness passed 79/79 throughout, because it was written knowing the FK had no cascade and deletes notifications before jobs; only the harnesses that could not have known broke. The generalisable shape: **adding a child table is a change to the parent's delete path, and it surfaces somewhere other than the new feature's tests.**

The cascade is also the right answer on the merits, not merely the convenient one. The schema already splits the five children of `jobs` consistently — `job_assignments` and `job_status_history` cascade, `ratings` (evidence feeding the score, ADR-018) and `payments` (money) do not — and notifications are on the first side: a notification stores no fact not already recoverable from the job and its history, and every row deep-links to `job_id`, so one outliving its job is not an orphaned record but an unrenderable one. The privacy argument settles it: per decision 4 above, a message is text about a job sitting outside that job's access gate, so if a job were ever removed, leaving its notifications would leave feed entries referring to a job whose access rules no longer exist to consult. Nothing in production deletes a job — cancellation is a status — so this constraint governs test cleanup and whatever retention job eventually exists, which is exactly why it was cheap now. Recorded here rather than in its own ADR, per the rule that a consequence of a decision extends that decision.

**A second `MissingGreenlet` of the class ADR-018 recorded, in code this task touched.** `dispatch_service._transition` logged `job_id=str(job.id)` in its `except` block *after* `await db.rollback()`. Same mechanism as the rating one: rollback expires every object in the identity map unconditionally, the attribute read emits a lazy `SELECT`, and on an `AsyncSession` that is a `MissingGreenlet` raised out of the error handler — so a mapped 409 would have been served as a 500. Fixed by binding `job_id` before the `try`. The rule ADR-018 stated has now caught its second instance, which is the argument for it being a rule rather than an anecdote.

**The unit suite's test doubles had silently stopped resembling the rows they stand for.** Adding the writer broke 18 existing tests across four files: `FakeJob` in `test_job_lifecycle.py` had no `user_id`, and `FakeSession` in four files had no `add()`. Both are honest gaps rather than production defects — the real `Job` has the column and the real `Session` has the method — but the 18 failures were worth more than the fix, because the newly-added `session.added` list is an assertion target that did not exist before. Two test classes now use it: `TestTheOwnerIsToldWhatThePartnerDid` (6 tests) and `TestThePartnerIsToldTheJobIsOff` (6 tests). They are deliberately *not* in `test_notification_service.py`: that file proves the recipient *rule*, these prove the *wiring* at each seam, and a rule that is correct and never invoked is the failure mode neither file alone would catch. `TestThePartnerIsToldTheJobIsOff` lives in the cancellation file because that is the only seam in the system where a partner is the recipient — a bug that always addressed the owner would pass every other test in the suite and fail only there.

**Stated gaps, so none is rediscovered as a hole.** There is no delivery: nothing pushes, nothing sends SMS, and `channel` is always `'in_app'`, which is why no row claims a delivery that did not happen. There is no real-time transport — the client polls, so a notification's latency is the client's poll interval, and WebSockets/SSE remain unbuilt. There is still no offer-expiry mechanism (deferred before this task and unchanged by it), so `job_offered` has no deadline and no countdown should be rendered against it. `job_no_match_found` is defined and wired but is the one event of the eight this task's live harness does not exercise, because producing it requires a job no partner is eligible for, which is `check_dispatch_flow.py`'s territory. And nothing marks a notification read automatically — opening the feed does not clear the badge; the client must call the endpoint.

**Evidence.** 40 unit tests in `tests/unit/test_notification_service.py` covering the recipient rule, the silent statuses, the event vocabulary and the message text, plus the 12 wiring tests described above, in the files whose seams they test.

Live: **79 of 79** assertions in `tests/integration/check_notifications.py`, against real Postgres and real Supabase tokens, in QA phone namespace `+91900000095`. The control (`--reverted`) removes the actor check from `recipients_for` so it always answers `("user",)` — the plausible wrong version, right for the accept, right for every lifecycle step, right for a partner's cancellation — and scores **71 of 79**. All eight failures are the owner's-cancellation branch and the one downstream assertion that reads the owner's whole feed: the mechanic holding the cancelled job is never told, and the owner receives a notification about the button they just pressed. A control that deleted the routes would have failed everything and proved only that the routes exist.

The decisive live assertions are the ones no unit test can reach, because each needs two accounts' feeds read after one event: an offer notifies the partner while the owner's feed stays empty (the only live proof that `requested` and `matching` are silent, asserted against the two `job_status_history` rows that *were* written); the accept notifies the owner and not the accepting partner; three lifecycle steps add exactly three owner rows, newest first, one per non-silent history row; four rows forced to share a `sent_at` in SQL page disjointly and completely; another account's notification and a random UUID are both `404 NOTIFICATION_NOT_FOUND`; and no message among the 11 the run writes contains a name, a phone number, an address, a digit at all, or the free-text cancellation reason the owner typed.

Full regression: **307 unit tests** and **646 live assertions** across thirteen harnesses, every harness exiting 0, database returned to the documented baseline (`users` 1, `vehicles` 1, `jobs` 2, `job_status_history` 2, everything else 0). One harness, `check_dispatch_capacity.py`, failed once mid-regression on a transport stall — a Redis `TimeoutError` and `asyncpg.ConnectionDoesNotExistError` in the same second — and passed 49/49 on re-run; its leftover rows are what prompted the fail-fast precondition now at the top of `check_notifications.py`, which refuses to start if the shared QA owner already has notifications and says which harness's mess to clear, rather than reporting eighteen mystery assertion failures about feed lengths.

---

# ADR-020: An admin is a row in one of our own tables, and there is deliberately no way to claim one

**Status:** Accepted; parts 2 and 5 superseded by ADR-029 (2026-11-14), which adds the one-time provisioning token this ADR named as the correct alternative

**Date:** 2026-10-01

## Decision

Admin identity, five parts:

1. **An admin is a row in `admins` with a Supabase `sub` in `admins.auth_user_id`.** Not a role claim on the JWT, not a flag on `users`. `resolve_identity` resolves it by the same mechanism as the other two roles — an indexed lookup on our own column (ADR-010, ADR-011) — and `Role` is now `Literal["user", "partner", "admin"]`.
2. **There is no admin link-auth endpoint.** Provisioning is `UPDATE admins SET auth_user_id = '<sub>' WHERE email = 'ops@sahayak.in';` run by whoever already holds database access. The absence is the security property, not an unfinished edge.
3. **More than one local row for one `sub` is an `InternalError`, not a precedence rule.** The pre-existing user+partner case plus the two the third table adds all answer 500.
4. **All three places an account gets bound to a local row check all three tables.** `register_user`, `link_user_auth`, `link_partner_auth`. These checks are the only thing preventing the state in (3), because no UNIQUE index spans two tables.
5. **`require_admin` is the entire authorization boundary for the analytics routes,** and `admins.role` (`'ops'` vs `'super_admin'`) is not consulted.

## Context

The admin analytics endpoints read across every partner, every job and every offer in the system — including the matching-strategy comparison data the evaluation rests on. They are the first routes in the API with no owner to scope them to, so they are also the first that need a third role. `admins` had existed since the original schema with two seeded rows, an `email`, a `role` column, and nothing in the codebase that read it.

## Rationale

**Why a local column and not a role claim (1).** Supabase can carry arbitrary `app_metadata` into the token, and reading `claims["app_metadata"]["role"] == "admin"` would have cost one lookup less than the column does. Rejected on three grounds. It makes granting fleet-wide read access *an edit in the Supabase dashboard* — invisible to this repository, absent from code review, and impossible to express as a migration, so the answer to "who can read every customer's jobs, and since when" would live in a web console's audit log rather than in the schema. It splits the identity model: users and partners resolve to one of our rows, and a third role that resolves to a string in a token means `Identity.local_id` has no meaning for one of the three values of `Identity.role`. And it leaves `admins` unread forever — a table in the schema that nothing consults is a table that drifts until someone discovers it is decorative.

**Why no link-auth endpoint (2), which is the decision this ADR exists for.** The obvious move was to copy `link_partner_auth`. Reading it first is what stopped that: **neither existing link-auth endpoint matches the token against the target row.** `link_user_auth` and `link_partner_auth` check that the row exists, that its `auth_user_id` is `NULL`, and that the calling account owns nothing else. No phone claim is compared to `users.phone` or `partners.phone`. Their entire authority is the premise *an unlinked profile is unclaimed*.

For a profile that premise is a defensible trade. A `partners` row before link-auth is inert — unverified, off-shift, bound to nothing — so the worst case is a stranger claiming an un-onboarded mechanic's empty profile, which surfaces immediately because the real mechanic then cannot link and calls ops. For a **privilege grant** the same premise is not a trade, it is a hole: any logged-in customer who learned an `admins` row's UUID would acquire read access to every job, every partner and the divergence data, and the only thing standing in the way would be the secrecy of a UUID — a value that appears in no response but does exist in the database, in backups, and in any log line that ever touches that row.

**Why matching the email claim was also rejected.** The natural repair is to require `claims.email == admins.email` before linking. It fails for a reason specific to this stack: whether that claim is *verified* depends on Supabase's "Confirm email" project setting, which this code cannot read and cannot assert. An authorization check whose correctness lives in a dashboard toggle is not a check — it is the same objection as (1), arriving by a different route. It is also the claim this project exercises least: auth is phone-OTP throughout, and `TokenClaims.email` is `Optional` precisely because most tokens here do not carry one.

So there is no endpoint. Provisioning an admin requires database access, which is the privilege level appropriate to granting fleet-wide read access, and it leaves a statement someone can review rather than a self-service call someone can make.

**Why ambiguity is a 500 and not a precedence rule (3).** Both tie-breaks are worse than the fault. Preferring the admin row hands admin to whoever created the second row — the escalation this whole ADR is about, arrived at by a sort order. Preferring the user row silently demotes a real admin, who then sees 403s on routes that worked yesterday and no reason why. A 500 with `auth_identity_ambiguous` logged at ERROR, naming both matched ids, is loud, is fixable from the log line alone, and fails closed.

**Why the three binding guards are load-bearing and the database cannot help (4).** `users.auth_user_id`, `partners.auth_user_id` and `admins.auth_user_id` are three separate UNIQUE indexes, and **each one guards only its own table**. Nothing at the database level stops a `sub` that is already an admin's from also appearing in `users`. The consequence is not a duplicate row to clean up later: it is the state in (3), which that account then receives *on every request it ever makes*, because the failure is in identity resolution and so precedes every route. The constraint cannot catch this; only these checks can. All three binding sites were found by audit rather than assumption — partner registration binds nothing, so there are exactly three.

**Why `admins.role` is not checked (5).** It grades admins against each other, and no endpoint yet distinguishes `'ops'` from `'super_admin'`. Checking it would be a check nothing could fail, which is worse than no check: it reads like a privilege boundary while enforcing nothing, and the first endpoint that genuinely needs the distinction would inherit the appearance of already having it.

## Alternatives considered

**`is_admin` boolean on `users`.** Collapses the privilege grant into a profile row, which makes the cross-table ambiguity problem vanish — along with the distinction between a person who uses the platform and a person who can read everyone else's data. It also discards two seeded rows and an `email`/`role` schema that already models exactly this.

**A cross-table trigger or EXCLUDE constraint enforcing one local row per `sub`.** This is the honest fix for (4) — it would put the guarantee where the guarantees belong. Rejected for now because it needs a trigger on each of three tables each querying the other two, it converts a clean 409 into a constraint violation the service must then re-map, and the failure is already prevented by three checks that produce a better error. Recorded here as the thing to build if a fourth identity table ever appears, because three application checks scale as *n(n−1)* and the next one would make six.

**An admin link-auth endpoint gated on a shared secret or a one-time provisioning token.** Correct in principle and genuinely more usable than a SQL statement. Rejected as scope: it needs a token table, an expiry, and a way to issue one, which is more machinery than two pilot admins justify — and the SQL statement is not a placeholder for it, it is the right answer at two admins.

## Consequence

**Every authenticated request now costs a third indexed lookup**, against a table with two rows that will almost always miss. That is the standing price of the local-row identity model, and it is paid on the hot path of every endpoint in the API. Accepted rather than optimised, because the alternative being avoided is reading a role off a claim; if it ever matters, the repair is to collapse the three lookups into one `UNION ALL`, not to move the answer into the token.

**An unlinked admin can never reach the `IDENTITY_NOT_LINKED` branch**, which is load-bearing for the honesty of its message. That message names the two link-auth endpoints, and `_find_unlinked_profile` searches by phone — `admins` has no phone column, so an admin row cannot surface there and the API cannot advertise a route that does not exist. The return type is narrowed to `Optional[Literal["user", "partner"]]` to say so in the signature, and `TestNoAdminLinkPath` pins it, because "be helpful and look admins up too" is the obvious change and it would be wrong.

**Migration 007 is three non-comment lines and a long comment**, and the comment is where the no-endpoint decision is written down at the point someone would act on it. It was applied three times — twice to prove idempotency, once after the comment was rewritten when the design reversed — and `db/schema.sql` carries the same note on the column. The migrations README's Log table was backfilled in the same pass: 004, 005 and 006 had shipped unrecorded, and its "Applying" section still described `psql`, which does not exist on this machine. It now describes `backend/tools/apply_migration.py`, written for this migration and reusable — one transaction per file, so a mid-file failure leaves nothing half-applied, and credentials masked to a character count rather than printed.

**Evidence.** 17 unit tests in `tests/unit/test_admin_identity.py`. They are unit tests on purpose: two of the three behaviours under test are states the database cannot be driven into through the API, so a harness going through the endpoints can only observe the guard working and never show what the guard is for.

Each of the four guards was reverted in turn and the suite re-run, restoring in a `finally`: baseline **17 passed** → ambiguity check reverted **5 failed** → registration guard reverted **1 failed** → both link guards reverted **2 failed** → `require_admin` reverted **3 failed** → restored **17 passed**. Every guard broke exactly the tests that name it and nothing else. Full unit suite **324 passed** (307 before this task).

---

# ADR-021: An analytics number is either defensible or absent — the reports carry their own caveats instead of being read alongside them

**Status:** Accepted

**Date:** 2026-10-03

## Decision

The three analytics reports never substitute a number they cannot support, and every limit on a number they do report travels **in the response**, as a `notes[]` array of `{code, detail}` with a fixed code vocabulary. Nine applications of that rule:

1. **`eta_accuracy` is `null`**, with `ETA_ACCURACY_NOT_COMPUTABLE` stating that no code path has ever written an arrival estimate and citing the count from the requested window ("0 of 8 offers carry one"). `work_started` is reported next to it as the observable half, named for the transition it actually measures and carrying `WORK_STARTED_IS_NOT_ARRIVAL`.
2. **A `no_match_found` caused by our own outage leaves *both* sides of the no-match rate**, not just the numerator; `rate_including_outages` is published beside it so the exclusion is auditable rather than invisible, and `OUTAGE_JOBS_EXCLUDED_FROM_NO_MATCH_RATE` says which jobs moved and why.
3. **Two acceptance rates, always both.** `acceptance_rate_of_answered` and `acceptance_rate_of_all`, with `UNANSWERED_OFFERS_HAVE_NO_EXPIRY` naming the count that differs between them.
4. **An offer's outcome is read from `accepted_at` / `responded_at`, never from `job_assignments.status`.**
5. **Every number in `/matching` is restricted to `assignment_rank = 1`,** declared by `FIRST_OFFERS_ONLY`.
6. **A score component that did not vary cannot be the driver of anything** — it is listed in `constant_components`, excluded from `driver`, and explained by `CONSTANT_COMPONENTS_CANNOT_ATTRIBUTE`. `ATTRIBUTION_IS_GROUP_MEANS_NOT_COUNTERFACTUAL` states what `driver` is not.
7. **Percentiles over a thin sample are labelled**, not withheld: `SAMPLE_TOO_SMALL_FOR_PERCENTILES` names the observation count and says the mean is usable and p50/p95 are not.
8. **An inverted window is `400 INVALID_DATE_RANGE`**, not a report of zeros. Equal bounds are allowed.
9. **The `partners` block ignores the window** and says so with `PARTNER_ROSTER_IS_CURRENT_NOT_HISTORICAL` whenever a window was supplied.

## Context

These three endpoints produce the numbers that go into the final evaluation document and get defended in a viva: pilot conversion, dispatch latency, offer acceptance, the no-match rate, and above all the divergence rate — how often weighted scoring picked somebody other than the nearest eligible partner, which is the claim the whole matching design exists to support.

That makes the failure mode here different from the rest of the API. A route that returns the wrong job is a bug someone notices. A report that returns `eta_accuracy: 0.0` because nothing ever wrote an estimate is a *finding*, and it is the kind of finding that gets copied into a document, quoted in a presentation, and only questioned by whoever is asking the hardest question in the room.

## Rationale

**Why the caveats are in the response and not in the documentation.** A caveat in `HANDOFF-frontend-contract.md` or in this ADR protects a reader who went looking for it. The person who will misquote these numbers is the person who did not. Putting `notes[]` in the payload means the limit arrives attached to the number, in the same JSON, at the same moment — a dashboard can render it, and a screenshot of the response contains its own disclaimer. The `code` is there so a frontend can branch; the `detail` is there because the sentence a human needs is longer than any code.

**Why `eta_accuracy` is null rather than omitted or zero (1).** Three options, and the two rejected ones both lie. Reporting `0.0` claims a measurement of perfect accuracy. Omitting the field claims the metric was never part of the design — but it was, `job_assignments.estimated_arrival_min` is in the schema, and the gap is that no code path populates it. `null` plus a note is the only answer that distinguishes *we measured and got nothing* from *we did not measure*, and the note names which half is missing: **the estimate side, not the actual side**. That matters, because "we cannot measure ETA accuracy" sounds like a tracking failure and the truth is that the system never promises an ETA in the first place.

**Why an outage leaves the denominator too (2).** This is the decision most likely to be challenged, because excluding unfavourable data from a rate is exactly what a dishonest report does. The distinction is that the no-match rate answers *how often did we fail to find a partner for a job* — and a job whose dispatch never executed, because Redis was unreachable, produced no evidence either way. Leaving it in the numerator overstates the supply problem; moving it to the denominator only (counting it as a success) understates it. Both are wrong in a specific direction, and no honest third option exists other than removing the job from the question. `rate_including_outages` is published so the choice is checkable: a reader who disagrees can see both numbers and the count that separates them. ADR-016 is why the two causes share a status at all and why the history note is the only thing that distinguishes them.

**Why both acceptance rates ship together (3).** There is no offer timeout in the system — deferred deliberately, see ADR-012 — so an unanswered offer is still open and will stay open forever. `accepted / answered` is the real measure of partner willingness. `accepted / all` treats every unopened offer as a refusal and is therefore a floor, not a measurement. Publishing one and not the other invites the reader to treat whichever they got as *the* acceptance rate; publishing both, with the gap named, makes the open offers visible as the thing they are.

**Why the offer classification reads timestamps and not status (4).** `job_assignments.status` is rewritten when the job ends: completing a job moves its accepted assignment to `'completed'`, and cancelling a job moves its still-open offer off `'offered'`. Classifying outcomes by that column therefore *loses history in proportion to how much work actually got finished* — the more successful the pilot, the lower the measured acceptance rate. `accepted_at` and `responded_at` are append-only facts about what the partner did, and they survive everything that happens to the job afterwards. The live harness has a job in each trap for this reason (§6), and the reverted control run swaps in the status-based query to show the partition breaking: 5 accepted becomes 3, 2 unanswered becomes 1, and the three outcomes stop summing to the number of offers.

**Why divergence is rank-1 only (5).** `was_baseline_choice` is written on every assignment, so including later offers would roughly double the sample. It would also change the question halfway through it. On a first offer the flag means *this partner was also the nearest eligible one*. On a rank-2 offer, made after the nearest partner declined, it means *also the nearest of those still eligible* — a baseline computed over a smaller candidate set that no longer contains the partner the weighted strategy would most plausibly have been compared against. One definition per sample; the larger sample is the wrong sample.

**Why constant components are excluded from `driver` (6).** `skill_score` is constant **by construction**: skill is a hard filter applied before scoring (ADR-009), so every candidate that reaches the ranking matches, and `skill_score()` takes no arguments and returns 1.0. `rating_score` is constant for any window in which no partner was rated, because an unrated partner takes a fixed prior. A mean-difference attribution run over those columns will still produce a number, and that number will be noise with a confident name on it. The report names them as constants instead, and `driver` is chosen only among components that actually varied. The companion admission is that even for the varying components, `driver` is a difference of *group means* — diverged picks versus agreed picks — and not a per-job comparison against the specific partner who was passed over. The stronger version is not computable from what is stored: `score_components` is written for the partner who received the offer and never for the runner-up, so there is no row to subtract. That is written down as the thing recording the baseline candidate's components at dispatch time would fix.

**Why thin samples are labelled rather than suppressed (7).** Withholding p50 and p95 under a threshold would be defensible, and was rejected for being unhelpful in the only situation this project is ever in: nine jobs, or ninety. The pilot's whole dataset is a thin sample. Labelling keeps the number available to someone who understands what it is, and tells the reader who does not that the mean is the figure to quote.

**Why an inverted window is refused (8).** An inverted range has an honest answer — no jobs match — and returning zeros would be defensible. Refused anyway, for the reason this whole ADR exists: a report full of zeros reads as a finding about the pilot. A `400` names the mistake at the point it was made. Equal bounds are a different thing and are allowed: the window is half-open, so `from == to` is an empty range someone asked for deliberately, and its zeros mean what they say.

**Why the roster is current and says so (9).** `partners` holds no history — `is_available` is a current flag, `rating_avg` a running aggregate — so there is no honest way to report the roster as it stood during a past window. Rather than silently applying the window to the job blocks and not the partner block, the response admits the asymmetry whenever a window was supplied. The note is absent on an unwindowed request, because then there is nothing to warn about.

## Alternatives considered

**A single `caveats: string[]`.** Simpler, and unusable by a frontend that wants to render the ETA refusal differently from a thin-sample warning. The `code`/`detail` split costs one field and makes the vocabulary a contract rather than prose.

**Computing `eta_accuracy` against `work_started` as a proxy.** This is the tempting one: there is a real timestamp for work starting, so a number could be produced. It would be a measurement of *our own two timestamps agreeing with each other*, presented under a name that claims the system's promises to customers were accurate. The field name would be doing the lying, which is harder to catch than a wrong number.

**Suppressing the whole `no_match` block when any outage falls in the window.** Honest, and it discards the genuine no-match data in the same window for no reason. Excluding the specific jobs and publishing both rates keeps everything and hides nothing.

**Leaving all of this to the frontend.** The caveats are judgments about what the data can support, and they are made by the code that knows which queries ran and over what. Shipping raw numbers and expecting the consumer to reconstruct the limits guarantees that whoever consumes them second does not.

## Consequence

**`notes[]` is now part of the response contract** for all three routes, and the nine codes are a vocabulary the frontend can switch on — documented in `HANDOFF-frontend-contract.md` §14. Codes can be added; the existing nine should not change meaning, because a dashboard that renders a specific caveat for `OUTAGE_JOBS_EXCLUDED_FROM_NO_MATCH_RATE` is relying on what it means.

**Every analytics read is logged at INFO** with the admin's own id, the endpoint, the window and the note codes emitted. These three routes are the only ones in the system that return data about every partner and every customer at once, and "nothing was modified" is not an answer to "who looked".

**Evidence.** 47 unit tests in `tests/unit/test_admin_analytics_service.py` and 99 live assertions in `tests/integration/check_admin_analytics.py`, which drives nine jobs through the real endpoints — offered, declined, re-offered, accepted, completed, cancelled, unmatched — and then asks the reports to describe what happened. Two of those nine exist only to catch (4), and one is an injected Redis outage that makes the shipped failure path write its own `Dispatch unavailable:` note rather than seeding that row with SQL, which is what proves the string the evaluation query matches on is the string the failure path emits.

The divergence in (5)–(6) is arranged rather than hoped for: one partner 0.99 km from the pickup holding a live job, another 2.12 km away and free, so weighted scoring must pick the further one. The harness asserts `was_baseline_choice = false`, that `load_score` is the sole eligible component, and that `driver == "load_score"` and not `distance_score` — the component that was overridden is not the component that paid for it. Reverted control (`--reverted`, swapping the status-based offer classification back in) fails 5 of 99, all in the two sections that depend on the classification, and nothing else.

Full regression after this task: **371 unit/api tests** and **745 live assertions across fourteen harnesses** (646 across thirteen before it), database verified back to baseline.

## Implementation note: raw SQL parameters must be explicitly cast, because the driver is asyncpg

Worth recording where someone will search for it, because it cost two shipping-blocker bugs and it will recur in the next feature that writes a windowed query.

Nine of the twelve analytics queries — every one taking the window — were unexecutable when first written, failing with `asyncpg.exceptions.AmbiguousParameterError: could not determine data type of parameter $1`. The cause is protocol-level: **asyncpg uses the extended query protocol, so every statement is PREPAREd before any value is bound**, and Postgres must infer each parameter's type from the SQL text alone. A bare `:from_ts IS NULL` carries no type information, so the statement is refused — on the unbounded call *and* on a call with both timestamps supplied, because the value never gets a chance to help. `CAST(:from_ts AS timestamptz) IS NULL` resolves it.

This is specifically an asyncpg property. psycopg2 interpolates client-side and never sees the problem, which means the identical SQL pasted into a psql session, or run through the psycopg2 connection every integration harness in this repo uses to verify its own results, works fine. Checking a query by hand through that path proves nothing about whether the app can run it.

The second bug was blunter: `partner_supply` filtered on `p.is_verified`, a boolean that has never existed on `partners` — verification is `verification_status`, a four-value enum, and `'rejected'` and `'suspended'` are both not-verified without being pending, which a boolean could not have carried. A third, latent, was found while fixing it: `sum(p.rating_count)` returns `NULL` on an empty `partners` table while the schema types the field `int`, so a fresh database would have produced a Pydantic validation error; now `COALESCE(..., 0)`.

**All three endpoints returned 500 on every call while the 47 unit tests were green**, and that is the part worth keeping. The unit fixture monkeypatches every function in `analytics_repository`, which is the right design for testing the service's arithmetic and its refusal to invent numbers, and it makes those tests *structurally incapable* of noticing that no query in the module could execute. Same class of lesson as the escaped-exception-before-cleanup bug in `check_dispatch_capacity.py`: a suite that passes while telling you nothing about the thing you care about. The repair was not more unit tests — it was a 50-line throwaway that ran all twelve queries against the live schema, which surfaced all ten failures in one pass and was deleted once both causes were fixed.

## Amendment (2026-11-28): the admin screen no longer lists the notes

**Decision.** The web admin console stops rendering the `notes` array (the "How to read these figures" panel with codes such as `ETA_ACCURACY_NOT_COMPUTABLE`). Product owner's call after mentor review: the panel read as debug output to operations staff, who are its only audience.

**What still holds.** The backend contract is unchanged: every analytics response still carries `notes`, and the "defensible or absent" rule still applies to the numbers themselves. A figure that cannot be computed is still shown as "—" with a plain-language hint (e.g. "Arrival-time accuracy — Not tracked yet"), never as 0. Chart captions were rewritten in plain language but keep the facts that matter (outages counted apart from real shortages; a 0% skip rate means "always the closest partner").

**What is lost.** The long-form reasoning per figure is no longer on screen. Anyone who needs it reads the API response or this ADR. If a future audience (analysts rather than ops staff) needs it back, `NotesList` still exists in `web/src/features/admin/viz/primitives.tsx` and can be rendered behind a "Details" toggle.


# ADR-022: A payment is marked paid by the side that received the money, never by the payer

**Date:** 2026-11-13 · **Status:** Accepted

**Context.** The first cut of `/payments` (commit 1041d82) let any caller with access to the job confirm a payment, and the owner web page called confirm the moment the owner tapped "Pay via UPI" or "Paid cash". It also took `amount` from the request body. Together that meant an owner could open a Rs 1 order for a Rs 899 job and mark it paid without paying anything. There is no payment gateway, so the server has no independent evidence that money moved.

**Decision.**
1. `POST /payments/{id}/confirm` is allowed to the assigned partner (`get_responsible_assignment`) and admins only. The owner gets 403. Without a gateway webhook, the payee is the only party whose word that money arrived is worth recording.
2. The amount is never a request field. It is `price_final`, else `price_estimate`; a job with neither is refused (409 `INVALID_PAYMENT_AMOUNT`) instead of billed a made-up Rs 499 default. Principle 5 (never trust identity from the body) applied to money.
3. `GET /payments/job/{id}` is read-only and answers 404 `PAYMENT_NOT_FOUND` when none exists. It used to insert a pending row on read.
4. Admin is `identity.role == "admin"` (ADR-020); the first cut checked for `ops`/`super_admin`, which no identity ever carries, so admins were locked out.

**Consequences.** Settlement is a partner action on the completed-job screen (web `ActiveJobPage`, mobile `PartnerJobDoneScreen`). A dishonest partner could still mark an unpaid bill paid, but that only harms the partner. When a real gateway arrives, its webhook becomes a third confirmer and this rule stays as it is.


# ADR-023: A request that finds nobody keeps searching, wider, for ten minutes — driven by the owner's app, not a worker

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** Dispatch searched a fixed 10 km once. A job with nobody in that circle went to `no_match_found` within a second, which tells a driver stranded at night that help does not exist, when a mechanic 15 km out or one finishing a job two minutes away would have taken it. NEXT-STEPS item 11 specifies 10 → 20 → 35 km over 10 minutes.

**Decision.**
1. **Tiers by job age**, in `app/utils/scoring.py`: 10 km for the first 2 min, 20 km to 5 min, 35 km to 10 min (`SEARCH_TIERS`, `SEARCH_WINDOW_S`). The first tier is the old `MAX_RADIUS_M`, so an initial dispatch is byte-for-byte what it was.
2. **No worker.** The module docstring of `dispatch_service` explains why there is no background scheduler, and that still holds. Escalation is `POST /jobs/{id}/retry-search`, which the owner's searching screen calls every 15 s while the job is `no_match_found`. The server, not the client, picks the radius from `requested_at`, so a client cannot ask for a wider circle early or keep searching after the window. If nobody is watching, nobody is searched for, which is correct: the request belongs to a person who may already have called someone else.
3. **Same locking shape as `_offer_next`:** search with no lock (Redis is a network call), then `get_job_by_id_for_update` and re-check `no_match_found` before writing, so an owner's cancel during the search always wins (ADR-015).
4. **On a hit**, `no_match_found → matching` with history note `Search widened to N km` and a new offer at the next rank, in one transaction. Partners already asked (any state) are skipped. A rejection inside the window re-offers within the current tier, not back inside 10 km.
5. **Scoring** normalises distance to the circle actually searched, so a 30 km candidate from a 35 km search does not tie every other escalated candidate at a distance score of 0.

**Amended 2026-11-17 by ADR-032:** point 2 is reversed. The dispatch worker widens the search on its own timer, so the search no longer stops when nobody is watching.

**Consequences.** `no_match_found` is no longer always final within the window; analytics read current status, so a rescued job counts as matched, and its history still shows the miss. The endpoint is limited to 12 calls/min per job. When a worker is eventually added, it calls `retry_search` on a timer and this ADR's rules stay as they are.


# ADR-024: Staff actions are written to an append-only audit log in the same transaction as the action

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** Staff could approve or reject partners and nothing else, and nothing recorded who did it. The back office now adds a live jobs board with staff cancellation and owner suspension. Each of those changes someone's job or account, and "who did this, and why" has to have an answer that cannot be edited afterwards.

**Decision.**
1. **`admin_audit_log`** (alembic/0004): admin, action, target type and id, reason, details JSON, time. `admin_id` is `ON DELETE SET NULL`, so removing a staff account keeps their history.
2. **Append-only at the database.** A trigger raises on UPDATE or DELETE. Convention alone would let a later endpoint "correct" a row; the trigger makes that a deliberate migration instead. (The QA harness disables it inside its own cleanup transaction only.)
3. **Same transaction as the action**, the principle-4 pairing applied to staff: staff cancel writes the job, the assignments, the history row, the notifications and the audit row in one commit. A partner verification change does the same. No audit row for an action that rolled back; no action without one.
4. **No-op writes are not audited.** Re-suspending a suspended owner changes nothing and records nothing.
5. **Staff cancel follows owner cancel's rules** (ADR-013): row lock first, refuse completed/cancelled, close open assignments as `cancelled` (never `rejected`, which would charge the partner), and a new `job_cancelled_by_support` notification to **both** owner and partners, since neither acted. The reason is required.
6. **Suspension is enforced in `resolve_identity`**, the one function every authenticated request passes through, as 403 `ACCOUNT_SUSPENDED`. Partners already have `verification_status = 'suspended'`, which removes them from dispatch; that path now writes audit rows too.

**Consequences.** Staff contact details for owners and partners are visible on the board by design: the board exists so support can phone a stranded driver. Only `require_admin` routes serve it. Not built yet: staff roles (ops/finance/support) and an admin invite flow, so every admin can still do everything.


# ADR-025: Deleting an owner account anonymises the row instead of removing it

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** An owner must be able to delete their account and to get a copy of their data (NEXT-STEPS G10; India's DPDP Act 2023 points the same way). A hard `DELETE FROM users` would either fail on foreign keys or cascade into jobs, payments and ratings that belong to partners' earnings and to the payment record as much as to the owner.

**Decision.**
1. `DELETE /users/me` **anonymises in one transaction**: name becomes `Deleted user`, phone becomes `del` + 12 hex of the id (unique, 15 chars, never dialable), email, `auth_user_id` and `phone_verified` are cleared, `deleted_at` is set (alembic/0005). Vehicles and the owner's notifications are deleted. On their jobs, `pickup_address_text`, `issue_description` and `vehicle_id` are cleared; the job, its price, payments, timeline and `vehicle_number` snapshot stay. Rating **scores** stay (they are in a partner's average, ADR-018); the owner's rating **comments** are erased.
2. **Refused while a request is live** (409 `ACCOUNT_HAS_ACTIVE_JOB`): someone may be driving to them.
3. **Login removal is best-effort, after the commit.** The Supabase account is deleted with the server's secret key; if that fails, nothing is lost, because no table holds the `auth_user_id` any more and the anonymised phone no longer matches for re-linking, so the old token resolves to `USER_NOT_REGISTERED`.
4. `GET /users/me/export` returns profile, vehicles, jobs (with timeline, payments, ratings) and notifications as JSON. Partner contact details are left out: they are the partner's data, not the owner's.
5. A deleted row reads as 404 on every `/users/me` route.

**Consequences.** Pickup **coordinates** remain on past jobs (the column is NOT NULL and dispatch analytics read it); the address text that would make them easy to read does not. A lawyer should confirm retention under R3. Partner self-deletion is not built: partners have payout obligations (payments C) that need deciding first.


# ADR-026: Push notifications are a copy of the in-app row, sent through Expo after the transaction commits

**Date:** 2026-11-14 · **Status:** Accepted (server side); device wiring pending

**Context.** Partners miss offers and owners miss "partner on the way" when the app is closed (NEXT-STEPS G2). The in-app feed already writes exactly the right rows in the right transactions (ADR-019).

**Decision.**
1. **The feed row stays the source of truth.** Every row goes through `notification_service._write_notification`, which also *stages* a push in the session (`push_service.stage`). A SQLAlchemy `after_commit` listener hands the staged pushes to a background task; `after_rollback` drops them. A status change that rolls back never reaches a phone, and the HTTP call to Expo never sits inside a transaction or a row lock (the reason ADR-015 keeps Redis out of locks applies here too).
2. **Expo Push API**, not raw FCM/APNs: one HTTPS endpoint for both platforms, and the server needs no Google or Apple credentials (those live in the Expo/EAS project). Optional `EXPO_ACCESS_TOKEN`; `PUSH_ENABLED=false` turns sending off.
3. **Token registry** `device_push_tokens` (alembic/0006): `POST /devices/push-token` (owner or partner; a token moves to whoever signed in on the device last), `DELETE /devices/push-token` on sign-out (only your own; otherwise a no-op). Tokens Expo reports as `DeviceNotRegistered` are pruned. Tokens are never logged.
4. **Same text as the feed.** ADR-019 keeps names and numbers out of messages, so a lock-screen preview reveals nothing ADR-017 withholds.
5. **Best-effort.** A failed push is logged and the feed still has the row.

**Consequences / not done.** Amended 2026-11-14: the mobile app now registers on sign-in and session restore and unregisters on logout (`mobile/src/services/push.ts`, lazy-imported from `authStore`). It no-ops without an EAS project id, on simulators and when permission is denied. Delivery still needs `eas init` and FCM/APNs credentials on the Expo account. Delivery receipts (Expo's second "getReceipts" step) are not polled.


**Amendment 2026-11-14 (N1): deliveries are awaited, not abandoned.** Each delivery borrows one pooled connection for its token lookup after the request has returned. `check_dispatch_capacity` read the pool while such a delivery was in flight and reported "1 still checked out" intermittently; it was never a leak (the connection returns in well under a second). `push_service.drain()` waits for in-flight deliveries; the app calls it on shutdown so a deploy does not drop pushes already committed to, and the harness calls it before reading the pool, then allows a bounded wait so only a connection that never returns fails the check. Deliveries are still unbounded in number; with a pool of 3+2 a large burst of pushes competes with requests for connections. Not changed here: bound it with a semaphore or a queue before real push volume.

**Amendment 2026-11-14 (2): deliveries are bounded.** `push_service.deliver` takes a per-loop semaphore (`MAX_CONCURRENT = 1`), so at most one delivery holds a pooled connection and requests keep the rest. The backlog is capped at `MAX_PENDING = 500` tasks; beyond that a commit logs `push_dropped` and sends nothing (the in-app row still exists, ADR-019). Trade-off: a burst is delivered serially, so the last push in a 500-deep backlog can be seconds late. Unit tests: `test_deliveries_run_one_at_a_time`, `test_backlog_beyond_cap_is_dropped`.

---

# ADR-027: A dispute is an owner report on a completed job; a refund is recorded, not executed

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** Payments Phase 3 E needs "report a problem" and a staff queue. There is no payment gateway (ADR-022), so the server cannot send money back.

**Decision.**
1. `job_disputes` (alembic/0007). The owner opens one with `POST /jobs/{id}/disputes` (`require_user`, own job only, else 404). Only a `completed` job is disputable (409 `JOB_NOT_DISPUTABLE`); before that the owner cancels.
2. One open dispute per job, enforced by a partial unique index, so a double tap is 409 `DISPUTE_ALREADY_OPEN` from the constraint rather than a SELECT race.
3. Staff resolve with `PATCH /admin/disputes/{id}` (`resolved` | `rejected` | `refunded`, note required). The dispute row is locked; a second resolver gets 409 `DISPUTE_ALREADY_CLOSED`. The resolution, the audit row (target_type `dispute`, ADR-024) and for a refund the payment's `paid` → `refunded` change commit in one transaction. A refund with no paid payment is 409 `INVALID_PAYMENT_STATE`.
4. **A refund is a record.** Staff return the money outside the app; this marks that they did. When a gateway arrives, the refund call goes inside this transaction boundary.
5. Receipts (Phase 3 D): `GET /payments/{id}/receipt`, same access rule as reading the payment, only for `paid`/`refunded`. `is_tax_invoice` is false: there is no GSTIN on record, so no tax line is invented.

**Not done.** Owner is not notified of the resolution; no web/mobile UI for disputes or receipts yet; partner payouts (C) wait on the money-holding decision.

---

# ADR-028: A service's base price is a column staff can change; the job keeps the price it was created with

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** The base price of each service was a constant in `job_service.SERVICE_BASE_PRICES`. Changing a price meant a code change and a deploy, and the admin backlog asked for a pricing editor. Three places read the constant: `POST /jobs` (writes `jobs.price_estimate`), `GET /services` and the partner's service list.

**Decision.**
1. `services.base_price numeric(10,2)`, nullable, `CHECK (> 0)` (alembic/0008), backfilled from the constant only where NULL so a re-run never undoes a staff edit.
2. **One reader.** `job_service.base_price_for(service)` returns the column when set and the constant otherwise. All three call sites use it, so the price an owner is shown and the estimate stored on their job cannot differ. The constant stays as the fallback for a NULL column, which also keeps the previous backend working against the new schema during a deploy.
3. **Only the price is editable.** `PATCH /admin/services/{code}/price` (admin, body `{base_price, reason}`). Names and codes stay migration-only: a code is part of the client contract and of partner coverage rows.
4. **A change never reprices an existing job.** `price_estimate` is copied onto the job at creation; the edit touches only the catalogue row. The final-price cap (`PRICE_FINAL_OUT_OF_RANGE`) is computed from the job's own estimate, so it is unaffected too.
5. **Audited in the same transaction** (ADR-024): action `service_price_changed`, target_type `service`. A service has an integer id, so `admin_audit_log.target_id` becomes nullable and `details` carries `{service_code, from, to}`. The service row is read `FOR UPDATE`, so two concurrent edits serialise and each audit row records the price it really replaced. Setting the same price writes nothing.
6. Bounds: greater than 0, at most 50000 (the absolute final-price cap), two decimals. Enforced by the request schema and, for the lower bound, by the database.

**Not done.** No scheduled or time-limited prices, no distance or surge component, no per-city price. Service create, rename and retire are still migrations. Categories are not editable.


---

# ADR-029: Staff join by a one-time invite bound to a verified phone number; roles gate writes, not reads

**Date:** 2026-11-14 · **Status:** Accepted. Supersedes ADR-020 part 2 ("there is no admin link-auth endpoint") and part 5 ("`admins.role` is not consulted"). The rest of ADR-020 stands.

**Context.** Adding a staff member meant an `UPDATE admins` by someone with database access. ADR-020 chose that on purpose: neither link-auth endpoint of the time tied the caller to the row being claimed, and an unverifiable email claim was not a fix. It named the correct alternative and declined it as scope: a one-time provisioning token. The admin backlog now needs staff accounts with roles (support, ops, finance), which is that scope.

**Decision.**
1. **Invite.** A super admin calls `POST /admin/invites {name, phone, role}`. The server generates a 256-bit random token, stores only its SHA-256 (`admin_invites.token_hash`, alembic/0009) and returns the token once. It expires after 72 hours. A new invite for a number revokes the open one; a partial unique index allows one open invite per number.
2. **Accept.** `POST /admin/invites/accept {token}` takes token claims, not an identity (the invitee has no local row yet). It succeeds only if the token is known, unused, unrevoked and unexpired **and the session's verified phone claim equals the invite's phone** (`same_number`, exact digits, as link-auth has done since 2026-10-07). The token alone is not enough, and owning the number alone is not enough. Unlike the email claim ADR-020 rejected, the phone claim is proved by the OTP that created the session.
3. **One answer for every failure.** Unknown, used, revoked, expired and wrong-number all return 404 `INVITE_INVALID` with the same message, so the endpoint cannot be used to probe which tokens exist. The reason is in the server log.
4. **ADR-020 part 4 is kept.** An account that already resolves to a user, partner or admin row gets 409 `AUTH_ALREADY_LINKED`. A staff member uses a number that is not an owner or partner account.
5. **Roles gate writes.** `admins.role` is one of `super_admin`, `ops`, `support`, `finance`, carried on `Identity.admin_role` from our own row, never from a claim. `STAFF_WRITE_ROLES` in `app/utils/auth.py` is the whole policy: staff management `super_admin`; job cancel and reassign `super_admin, ops, support`; partner verification and owner suspension `super_admin, ops`; dispute resolution all four; recording a refund and changing prices `super_admin, finance`. Every staff role can read everything through `require_admin`. `require_staff(area)` resolves the area when the route is declared, so a typo is an import error, not an open or closed door.
6. **Switching access off.** `PATCH /admin/staff/{id} {role?, disabled?, reason}`. A disabled admin gets 403 `ACCOUNT_SUSPENDED` at identity resolution; the row and its audit history stay.
7. **There is always a working super admin, without counting.** Nobody may change their own account (409 `CANNOT_MODIFY_SELF`), and the actor must still be an active super admin once the super-admin rows are locked (in id order, so two super admins removing each other serialise instead of deadlocking; the second is refused with 403). The target is never the actor, so the actor remains.
8. Every one of these writes records its audit row in the same transaction (ADR-024, target_type `admin`). The audit row for an invite holds the role and the last four digits of the number, not the token.

**Consequences.** The first super admin is still provisioned by SQL; that is the bootstrap, not a gap. Existing `ops` rows keep every ability they had before today. The two abilities added today, changing prices and recording refunds, need `finance` or `super_admin`. Refund gating is checked in `dispute_service` as well as at the route, because the resolution arrives in the body.

**Not done.** No rate limit on accept (a 256-bit token makes guessing irrelevant, but a limit would reduce log noise). The invite code is delivered by the inviter out of band; the server sends no SMS. No per-role restriction on reads. Roles are a fixed list in code and a CHECK constraint, not editable.

---

# ADR-030: Staff can take a job from its partner; the release commits before the next offer is sought

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** Offers do not expire, and an accepted job has no "the partner went silent" exit except cancelling the owner's request. Support needed a way to move a job without making the owner start again.

**Decision.**
1. `POST /admin/jobs/{id}/reassign {reason}` (roles: `super_admin, ops, support`). Allowed while the job is `matching` with an unanswered offer, `assigned` or `partner_en_route`, and only if an assignment is open; otherwise 409 `JOB_NOT_REASSIGNABLE`. `in_progress` is excluded: the start code has been used and a half-done repair is not handed over from a console.
2. **Step one, one transaction under the job row lock:** every open assignment becomes `cancelled` (never `rejected`: the partner did not decline, and the acceptance-rate dimension must not count it against them); a job that had an accepted partner returns to `matching` with a history row "Reassigned by support: ..." (principle 4); notifications; the audit row.
3. **Step two, after that commit:** the ordinary `_offer_next`. It excludes every partner who has ever had an assignment row for the job, so the released partner is not re-offered, and it ends in `no_match_found` with the usual owner notification when nobody is left. This is the same ordering a partner's own decline uses: the release is durable before a search that touches Redis begins, so an outage cannot leave the old partner holding a job that support took away.
4. A failed step two does not fail the request or undo step one. The job is correctly `matching` with nobody on it, and `GET /admin/alerts` reports it as stuck after 12 minutes.
5. Two new notification events that are not status changes: `job_reassigned_by_support` (released partner) and `job_reassigning` (owner, only if they had been told a partner was coming). No names or numbers in either (ADR-019).
6. Staff do not choose the next partner. Picking by hand would bypass the scoring this project exists to evaluate and would need its own capacity and distance checks.

**Amendment 2026-11-14, found by a live test before this shipped: "responsible" and "may see contact details" had to be redefined.** Reassign creates a state the code had assumed impossible: a `cancelled` assignment on a job that is still running. Three faults followed, each shown failing in `check_admin_ops.py` section 2c before the fix:

1. `get_responsible_assignment` ordered by `accepted_at DESC`. A withdrawn offer is `cancelled` with a NULL `accepted_at`, and Postgres sorts NULL first in descending order, so it outranked the partner who accepted afterwards. That partner got 403 on their own job and the released partner could move it to `partner_en_route`. Now: `accepted` or `completed` rows always count; a `cancelled` row counts only if it had been accepted **and** the job itself is over; live rows outrank cancelled ones; NULLs sort last.
2. `GET /jobs/{id}` released contact details on any latest assignment in a "responsible" status, which included `cancelled`. After a reassign the owner still saw the released partner's name and number, and that partner still saw the owner's. Now both directions require that the partner *took the job* (same definition as 1).
3. Two faults in the same lines that predate reassign and are fixed with it: a partner holding only an **offer** was given the owner's name, number and pickup point by `GET /jobs/{id}` (ADR-017 withheld them from the offers list but not from this read), and the owner lost their **own** pickup point and name in the response while an offer was pending, because one flag answered both "may see the owner's details" and "may see the partner's". They are now two flags.

Consequence for callers: a partner whose offer was cancelled before they accepted now gets 403 (not 409) if they try to act on that job, and `current_assignment.partner_*` is null for them.

**Not done.** No "reassign to this partner" option. The released partner's app learns of it from the notification and its next poll; there is no push-specific handling.

---

# ADR-031: The mobile map is MapLibre with OpenFreeMap tiles, not Google Maps

**Date:** 2026-11-14 · **Status:** Accepted

**Context.** The Android map used `react-native-maps`, which renders through the Google Maps SDK. That SDK needs an API key, and Google issues none without a billing account and a card. The team chose not to attach a payment method. The key that was once committed (R2) was the only alternative, and it is public in git history.

**Decision.**
1. `mobile/src/components/map/RealMap.tsx` renders with `@maplibre/maplibre-react-native` (v11), the open-source fork of the Mapbox GL native engine, through its Expo config plugin.
2. Tiles and style come from OpenFreeMap (`https://tiles.openfreemap.org/styles/liberty`): OpenStreetMap data, no key, no account, no billing. The URL is one constant, `MAP_STYLE_URL`.
3. The props of `RealMap` are unchanged, so the two screens that use it did not change. The draggable owner pin is a `ViewAnnotation` (it supports dragging); the partner is a `Marker`; the radar circle and the route are GeoJSON layers. The circle math lives in `map/geo.ts` and is unit-tested.
4. OpenStreetMap attribution stays visible, as the ODbL requires. `react-native-maps` and the `GOOGLE_MAPS_API_KEY` wiring are removed.

**Rejected.** Google Maps with the old key (public, billed to whoever owns it). Leaflet inside a WebView (reuses `RealMap.web.tsx` but pans and zooms poorly on low-end phones). The `tile.openstreetmap.org` servers (their tile usage policy forbids apps relying on them).

**Consequences.** OpenFreeMap is a donation-funded service with no SLA. If it becomes unreliable, the fallback is MapTiler's free tier (an account, no card) by changing `MAP_STYLE_URL` and adding its key. Routing is unchanged: `useRoute` still draws a straight connector unless `EXPO_PUBLIC_ROUTING_URL` is set.

**Not done.** Not yet seen on a physical device: dragging the pin, the icon rendering inside `ViewAnnotation`, and camera padding against the bottom sheet need one device session (R5). The web preview (`RealMap.web.tsx`) still loads `tile.openstreetmap.org`; acceptable for local development only.


# ADR-032: A dispatch worker times out unanswered offers and keeps searching for jobs that found nobody

**Date:** 2026-11-17 · **Status:** Accepted · **Amends:** ADR-023 point 2

**Context.** Two dispatch steps depended on someone's app being open. An offer nobody answered sat forever: dispatch offers one partner at a time, so the owner waited until they gave up and cancelled. And the ADR-023 search widening ran only while the owner's searching screen called `retry-search`. Closing or backgrounding the app (to phone someone, or because the battery died) stopped the search. iOS suspends JavaScript timers in the background, so this was the normal case, not an edge case. The system design page (`docs/system-design.html` §7) lists both as the only two red failure modes.

**Decision.**
1. **Offer TTL of 60 s** (`OFFER_TTL_S` in `app/utils/scoring.py`). Long enough to reach the phone after a push, short enough that the ten-minute window still gets through several partners one at a time.
2. **The existing `timed_out` assignment status**, already in the CHECK constraint and already counted as a decided offer in the acceptance statistics. No migration. `responded_at` is set to when the offer closed.
3. **`dispatch_service.expire_offer`**: lock the job, re-read the offer, and time it out only if it is still `offered`, its job is still `matching` and it is older than the TTL. Commit that, then `_offer_next` (the rejection path): skip everyone already asked, and if nobody is left, move the job to `no_match_found`, from where point 4 can still rescue it. The job's status does not change on a timeout, so no history row is written; the assignment row is the record, as for a rejection.
4. **`dispatch_service.widen_search_for_job`**: the ADR-023 widening with no owner check. `retry_search` (owner route) and the worker share `_widen_search`, so the rules in ADR-023 points 1, 3, 4 and 5 are unchanged.
5. **`app/services/dispatch_worker.py`** runs `sweep_once` every `DISPATCH_WORKER_INTERVAL_S` (15 s) as an asyncio task in the FastAPI lifespan of each API process: offers first, then searches, so a timeout that ends in `no_match_found` is widened in the same sweep. One session per item: a failure is logged as `dispatch_worker_item_failed` and the sweep moves on. `DISPATCH_WORKER_ENABLED=false` turns it off.
6. **No leader election.** Every item is re-checked under the job's row lock before any write, so overlapping sweeps from several processes, an owner's poll and a partner's answer all queue on the lock, and the loser does nothing. Overlap costs a repeated read and search. With more than about three processes, a Postgres advisory lock around `sweep_once` is the upgrade; it changes nothing about correctness.
7. **`respond_to_assignment` re-reads the offer after taking the job lock.** Before this ADR, nothing closed an offer while leaving its job in `matching`, so checking the offer's status before the lock was enough. The worker's timeout is exactly such a write. Without the re-read, a partner who taps accept while the worker is timing out their offer passes every check and accepts an offer already passed to someone else. After the lock, the refreshed row says `timed_out`, and the answer is the same 409 ASSIGNMENT_ALREADY_ANSWERED a late tap gets.

**Amendment to ADR-023 point 2.** "If nobody is watching, nobody is searched for" is reversed. The argument for it was that the owner may already have arranged other help. That is still possible, but the owner can cancel at any time, the window is capped at ten minutes, and push (ADR-026) now reaches a closed app. A stranded owner whose phone was in their pocket losing the search was the worse failure. The `retry-search` route stays, with the same rate limit, for the searching screen's live status.

**Expiry is a write, not a clock check.** An offer is answerable until the worker writes `timed_out`, so an accept can land up to one interval (15 s) after the TTL. Nothing compares clocks on the read or answer paths; the partner offer list and `respond` stay consistent with each other.

**Rejected.** A separate worker service or a queue (Celery, RQ): a second deployable unit and a broker, for two indexed reads every 15 s (ADR-006). `pg_cron`: puts dispatch logic in the database, out of reach of the service layer and its tests. Per-offer timers in memory: lost on restart, and they duplicate across processes.

**Tests.** `tests/unit/test_dispatch_worker.py` (18). `tests/integration/check_dispatch_worker.py` (28 checks, range 81x): a sweep times out a stale offer and re-offers; a young offer is left alone; the last timeout leads to `no_match_found`; a sweep widens to 20 km and reaches a partner 15 km out with no owner call; accept against timeout over 6 staggered trials ends with exactly one winner each time (both orderings seen); and a deterministic run where the timeout commits while the accept waits on the job lock. Control: with the re-read in point 7 removed, that last section fails (HTTP 200 on a timed-out offer, job `assigned`).

**Not done.** Jobs left in `requested` by a crash between creation and dispatch are not swept: `dispatch_job` relies on being the only writer of `requested`, and making it sweep-safe is its own change. The partner is not told that an offer timed out (it leaves their list). (`expires_at` is now on the offer payload and both clients count down from it; HANDOFF §21.)

**Related fix (2026-11-17).** `job_status_history.changed_at` was written as `now()`, the transaction start, so a transition that waited on the job lock (for example a cancel behind an accept) sorted before the one it waited for. `create_status_history_row` now writes `clock_timestamp()`, the time of the write. No migration: the column default is untouched and every history row goes through that function. This makes principle 4's timeline trustworthy under the lock waits this ADR adds.

# ADR-033: Fuel delivery is withdrawn, past fuel jobs deleted

**Date:** 2026-11-17 · **Status:** Accepted.

**Context.** Delivering fuel to a roadside in India needs a PESO licence and an approved dispenser; it is not something Sahayak can lawfully offer everywhere. The team decided to remove the service rather than hide it.

**Decision.** `alembic/0010_remove_fuel_delivery.sql` deletes the `fuel_delivery` service, the `fuel` category, every job on that service (with its ratings and payments; assignments, history, notifications and disputes cascade) and the partner links, then recomputes `rating_avg`/`rating_count` for partners who were responsible for those jobs using the ADR-018 rule. Applied to production on 2026-11-17: one job, one partner link. Every client list, seed and landing-page mention was removed.

**Consequences.** This deletes data, which the project otherwise avoids (ADR-025 anonymises instead). It was the team's explicit choice; the job had no money owed. Re-adding fuel later is a new service row, not a revert.

# ADR-034: One login may hold an owner and a partner profile; the client picks which acts

**Date:** 2026-11-17 · **Status:** Accepted. Amends ADR-011 and ADR-020 (the "an auth id is in at most one table" rule) for the user+partner pair only.

**Context.** Partners and owners are almost all on phones, and the team ships one app with two profiles. A mechanic also owns a vehicle, and an owner may sign up to earn as a partner. Under ADR-011 the second profile was refused at link/registration time, because two rows for one auth id made `resolve_identity` answer every request with a 500.

**Decision.**
1. One auth id may own one `users` row **and** one `partners` row. An `admins` row is never combinable: user+admin, partner+admin and all three remain an InternalError, and both link endpoints and owner registration still refuse when an admin row exists.
2. The acting profile is chosen per request with the `X-Sahayak-Profile: user|partner` header. The header only chooses **among rows the verified token already owns**; it can never select a profile that does not exist or claim admin, so it cannot widen access. Without the header, the owner profile acts (old clients keep working).
3. `GET /auth/me` adds `profiles`, the list of profiles the login owns, so a client can offer a switch.
4. Suspension stays per profile: a suspended owner (ADR-024) can still act as a partner, whose own standing is `verification_status`. Recorded as a known consequence, not an oversight; ops suspending a person rather than a profile is a future control.

**Consequences.** Every authenticated request still does the same three lookups. Clients must send the header on every call once the user switches; the mobile and web clients keep the choice in local storage next to the session.

---

# ADR-035: "Coming soon" services record owner interest; they are not bookable

**Date.** 2026-11-18. **Status.** Accepted.

**Context.** `docs/FUTURE-ROADMAP.md` lists services that are planned but not built: scheduled service, doorstep repair, pick-up & drop, and business (B2B) accounts. The team wants owners to see them now and wants to know which one to build first. A "beta" label or a booking form would claim something that does not exist, and a "notify me" button that saves nothing would mislead the owner.

**Decision.**
1. The owner home on web and mobile shows the four services as "Coming soon" cards. A card has no price, slot or booking action.
2. "Notify me" calls `POST /api/v1/feature-interest {feature}` (owners only, `require_user`). One row per (owner, feature) in `feature_interest` (`alembic/0011`), insert with `ON CONFLICT DO NOTHING`, so a second tap is a no-op and not a 500. `GET /api/v1/feature-interest/me` returns the owner's list so the card can show "We will tell you".
3. The allowed features are a closed list, enforced three times: the request schema (`Literal`), the service constant, and a CHECK constraint. A unit test keeps the three in step.
4. Nothing sends a notification yet. The table is demand data. Telling owners at launch is a separate piece of work.
5. Partners and B2B clients are out of scope: there is no partner card and no B2B panel. "For business" is an owner-side card only, as a signal of interest.

**Consequences.** Adding a feature means a new migration (the CHECK constraint) plus both clients' `COMING_SOON` lists. Rows go when the user row goes (`ON DELETE CASCADE`). Admin counts per feature are not exposed yet. Read them with SQL until an admin panel needs them.

**Amendment (2026-11-18, same day).** `alembic/0012` changes three things:
- **Partners can register interest too.** The table gains `partner_id`, and exactly one of `user_id`/`partner_id` is set (CHECK).
- **Each side has its own list.** Owners: `scheduled`, `doorstep`, `pickup-drop`. Partners: `financing`, `certification`, `custody-tier`. The CHECK ties each feature to its side.
- **The "business" card is withdrawn.** B2B stays in `docs/FUTURE-ROADMAP.md` only, until it has its own panel. That supersedes point 5 above.

The endpoints now take `get_current_identity` instead of `require_user`. The side comes from the verified role. A feature from the other side's list is a 400 `INVALID_FEATURE` (a new registry code), and admins get a 403. Clients key the cached list by side, because one login can hold both profiles (ADR-034).

---

# ADR-036: Abandoned jobs are closed by the worker or dropped from the live view

**Date.** 2026-11-20. **Status.** Accepted. Closes ADR-032's "Not done" item on jobs left in `requested`.

**Context.** Nothing cancelled a job on a clock. Two kinds sat on the admin board and in the stuck-jobs alert forever: jobs left in `requested` (two from 2026-09-15, raised before dispatch was wired) and `no_match_found` jobs whose ten-minute search had ended. The team asked whether jobs auto-cancel. They did not.

**Decision.**
1. **`requested` for `ORPHAN_REQUESTED_S` (5 min) → cancelled by the dispatch worker.** `dispatch_job` runs inside the request that creates the job, in milliseconds, so a job still `requested` after five minutes means that process died between the two steps. Nothing else will ever move it, and the owner's app shows "searching". The worker's third work list reads the candidates without a lock; `dispatch_service.expire_orphaned_request` locks the job, re-checks status and age, then writes the cancel (`cancellation_reason = "Expired: the search never started"`), its history row and the owner's notification in one commit. The five-minute margin is what makes this safe against `dispatch_job`, which reads without a lock.
2. **A new actor, `"system"`, and event `job_expired`** ("Your request could not be started. Please request help again."). It goes to the owner only. Reusing `job_cancelled_by_partner` (what `actor_role=None` resolved to) would tell an owner that a partner who never existed cancelled.
3. **`no_match_found` is not rewritten.** It is an outcome the analytics count (ADR-021). Rewriting it to `cancelled` would move ended searches out of the no-match rate. Both clients already show it as ended once the window closes. Instead, the admin "live" board and the stuck-jobs alert ignore a `no_match_found` job raised more than `NO_MATCH_LIVE_FOR_S` (1 h) ago. Filtering the board on `no_match_found` still shows all of them.
4. **Jobs that have a partner (`assigned`, `partner_en_route`, `in_progress`) are never auto-cancelled.** A real person may be on the road. They stay in the alert for staff to act on.

**Rejected.** A new terminal status `expired`: a schema change, plus a new branch in every client and every analytics query, for a case that happens after a crash.

**Tests.** `tests/unit/test_abandoned_jobs.py` (7); `test_every_message_is_reachable` failed until `job_expired` was registered. Applied to production on 2026-11-20 to `1cadc5c7` and `fb907e38` through the same function.

---

# ADR-037: Client crash reports go to the server log; uptime is a scheduled GitHub check

**Date.** 2026-11-20. **Status.** Accepted.

**Context.** Mobile had no crash reporting. Web's error boundary could post to `VITE_ERROR_REPORT_URL`, but it was unset, so in practice nothing reported. Sentry and a hosted uptime monitor each need an account the team does not have yet.

**Decision.**
1. **`POST /api/v1/client-errors`**: unauthenticated (a crash can come before sign-in or from a broken session), 10 per minute per address (`rate_limit.check`), every field length-capped, unknown fields refused (422), `platform` one of web/android/ios. Each report becomes one `client_error` ERROR log line, with the path cut at `?` and `#` because a query string can carry a share token. Nothing is stored. No user id, phone or token is accepted.
2. Mobile reports from the root error boundary and from React Native's global handler (`src/services/errorReport.ts`), at most once per message every 30 s. Web reports there by default; `VITE_ERROR_REPORT_URL` still overrides. The web body now matches the schema (it used camelCase and an `at` field, which the endpoint would refuse), and a failed send no longer becomes an unhandled rejection.
3. **Uptime**: `.github/workflows/uptime.yml` checks `/health` every 10 minutes (and `WEB_URL` if set). It fails unless the database reports connected. A failed run is the alert (GitHub's Actions email). It also keeps Render's free instance awake.

**Rejected.** Storing reports in Postgres: a public write path into the production database, for data the logs already hold. Sentry now: needs an account. Swapping it in later is a client-only change.

**Consequences.** Reports are only as durable as Render's log retention. Scheduled GitHub runs can be delayed under load and stop after 60 days without repository activity.

---

# ADR-038: Partner documents live in a private bucket; staff review them, and verification waits on them

**Date.** 2026-11-20. **Status.** Accepted. Closes G4.

**Context.** Partners were verified on a phone call. `partner_documents` had existed since the first schema but nothing wrote to it. A towing partner could only be enabled by inserting a `partner_equipment` row by hand. On 2026-11-20 the team settled the three open questions: (1) yes to a private Supabase Storage bucket; (2) every partner uploads a driving licence and a government photo ID, and a towing partner also uploads the tow vehicle's RC and a photo of the tow equipment; (3) files are kept while the account exists and deleted 90 days after rejection or removal; only ops and super admin may open them, and every view is audited.

**Decision.**
1. **Storage.** Bucket `partner-documents`: private, 5 MB per file, JPEG/PNG/WebP/PDF only (created 2026-11-20). Only the backend holds a key (`SUPABASE_SECRET_KEY`, `app/utils/storage.py`). Upload is three steps: `POST /partners/me/documents` creates an unconfirmed row and returns a signed upload URL for exactly one object, `{partner_id}/{document_id}.{ext}` (no user text in the path). The client PUTs the file to that URL. `POST .../{id}/confirm` checks the object exists before the row counts. `file_url` holds the object path and stays NULL until confirmation.
2. **One document per type.** A confirmed upload replaces the earlier one of its type: the old row and file are deleted, enforced by a partial unique index. This is how a rejected document is re-sent.
3. **The partner never gets a file back**, only status and the rejection reason. Staff get a 60-second signed URL from `GET /admin/partners/{id}/documents/{doc}/view`, behind the new `documents` staff area (super_admin, ops). Each view writes `partner_document_viewed` to the audit log in the same commit. `PATCH .../documents/{doc}` approves or rejects (a reason is required, and the partner sees it), with an optional expiry date. It is audited.
4. **Verification gate.** `PATCH /admin/partners/{id}/verify` to `verified` returns 409 `PARTNER_DOCUMENTS_INCOMPLETE` unless every required document is approved. Partners verified before this ADR keep their status, because the gate applies only to the transition.
5. **Towing.** "Needs tow documents" means the partner offers a service with `requires_vehicle_equipment`. When both tow documents are approved, the partner gets one verified `partner_equipment` row (`tow_vehicle`, with the RC number the partner typed, normalised). That row is what dispatch already checks (ADR-009). A rejected tow document sets it back to rejected.
6. **Retention.** Rejecting a partner sets `retain_until = now + 90 days` on their documents, and verifying again clears it. An hourly loop beside the dispatch worker (`document_retention.py`) deletes files and then rows past `retain_until`, plus uploads started and never confirmed after a day. It also marks approved documents past their expiry date `expired`.

**Rejected.** Client uploads with a Supabase user session and storage RLS: it would make the bucket's policy the access control, outside the service layer and its tests. Base64 through the API: it puts 5 MB bodies on the dispatch process.

**Not done.** An expired document does not un-verify the partner; staff see it on the review dialog. No reminder before expiry. Partner account deletion does not exist yet (G10). When it is built, it must set `retain_until`.

**Tests.** `tests/unit/test_partner_documents.py` (11), `test_admin_partner_verification.py` (+2). `tests/integration/check_partner_documents.py` (33, range 85x) runs against the real bucket: refusals, signed upload, replacement deleting the old file, role gate (support and finance get 403), the exact bytes served by the view link, public read refused, the verification gate, tow equipment, and the sweep deleting files. `check_admin_ops` and `check_admin_partners` now seed approved documents before verifying, and assert the 409 without them.

**Amendment (2026-11-21): expiry reminders.** The hourly sweep now tells the partner. Each document it marks `expired` sends that partner `document_expired`. A partner with an approved document expiring within 14 days gets `document_expiring`, at most once every 20 days. Both are in-app plus push, with `job_id` null. An expired document still does not un-verify the partner. Test: `test_partner_documents.py::test_sweep_tells_partners_whose_document_lapsed_and_those_about_to`.

### Amendment 2, 2026-11-25: an expired document takes the partner off duty

Marking a document `expired` used to change nothing else, so a partner whose licence lapsed kept receiving offers. Now the daily retention sweep (`sweep_retention`) acts on what it marks:
- A lapsed **base** document (driving_licence, photo_id) switches the partner off duty (`is_available = false`).
- A lapsed **towing** document (vehicle RC, equipment photo) sets their tow equipment back to `pending`. They stay on duty for other work, but dispatch no longer offers them towing (ADR-020).
- `PATCH /partners/{id}/availability {is_available:true}` is refused with 409 `PARTNER_DOCUMENTS_INCOMPLETE` while a required document is expired, naming it. Going off duty is always allowed.
- The `document_expired` notification now says so.

**Why not suspend the partner.** Suspension is a staff decision with an audit trail (ADR-042). An expiry is a date that passed, so the partner should be able to fix it alone by uploading a new document. **Tests.** Two unit tests (shown failing first); live `check_partner_documents.py` section 7 (sweep turns duty off, 409 on going back on, off duty still allowed). The harness now also deletes the expiry notices it creates. Four were left from earlier runs and were removed.

---

# ADR-039: A final price above the estimate needs the owner's approval before completion

**Date.** 2026-11-21. **Status.** Accepted. Research: `docs/research/2026-11-21-roadside-app-failures.md` F1.

**Context.** The most common roadside complaint in India is the bill that grows once the driver is stranded. Sahayak showed an estimate (ADR-028), but the partner typed the final price alone at completion, bounded only by `PRICE_FINAL_OUT_OF_RANGE` (5x the estimate, floor ₹5,000, cap ₹50,000). An owner learned the price after the work, when "no" is no longer a choice.

**Decision.**
1. Up to **estimate + 10%** (rounded to paise) needs no approval. Above that, the partner asks in the app: `POST /jobs/{id}/price-revisions {amount, reason}` while the job is `assigned`, `partner_en_route` or `in_progress`. The owner answers with `POST /jobs/{id}/price-revisions/{rid}/decision {approve}`. Both take the job row lock.
2. Completion (`POST /jobs/{id}/status` to `completed`) checks, under the lock it already holds, that `price_final` is at most `max(estimate + 10%, highest approved revision)`; otherwise **409 `PRICE_APPROVAL_REQUIRED`**. A job with no estimate (legacy rows; every live service has a price) needs approval for any price. A revision still pending at completion is marked `withdrawn` in the same transaction.
3. One pending revision per job (partial unique index; 409 `PRICE_REVISION_PENDING`). A revision inside the free margin is refused (400 `PRICE_REVISION_NOT_NEEDED`), and one above the hard ceiling gets the existing 400 `PRICE_FINAL_OUT_OF_RANGE`. Answered revisions and finished jobs: 409 `PRICE_REVISION_CLOSED`.
4. Both sides are notified (`price_revision_requested` to the owner, `price_revision_approved|rejected` to the partner), with no amount in the text.
5. `GET /jobs/{id}/safeguards` returns `price_allowed_max`, `price_ceiling`, `pending_revision` and the history, for the owner, the assigned partner and staff.

**Rejected.** An owner OTP at completion: complaint sites describe technicians asking for the end-of-job code before finishing, so it moves pressure onto the owner without giving them a choice. Approval after completion: the same problem.

**Consequences.** A rejection leaves the partner two moves: complete at the agreed price, or cancel. A partner who keeps cancelling after work started shows up in ADR-043's flags.

**Tests.** `tests/unit/test_job_safeguards.py` (margin rounding, gate above/below/at the approved amount, no-estimate case, proposal refusals, unique-index mapping, owner-only decision, closed revision).

---

# ADR-040: The start code is refused when the partner's fresh GPS fix is over 1 km from the pickup

**Date.** 2026-11-21. **Status.** Accepted. Extends the start code (migration 008). Research F2.

**Context.** The start code proves the owner handed it over, not that the partner was standing there. A code read out over the phone starts a job from anywhere; that is how "marked started, never came" and remote cash deals look. Ride-hailing start PINs exist for the same reason; Heetch also checks the pickup zone.

**Decision.** After the code matches, `start_job` reads the partner's position from Redis. If it is **under 10 minutes old and more than 1,000 m** from the pickup (haversine), **409 `PARTNER_NOT_AT_PICKUP`**, nothing written. If there is no fix or it is stale, the start goes ahead and the `in_progress` history row carries the note *"Start location not verified (no recent GPS fix)"*.

**Why allow a missing fix.** GPS fails in basements and parking structures, which are a real share of breakdowns (FUTURE-ROADMAP §2.2). Refusing would leave a partner standing at the car unable to start. The note makes the exception visible, and ADR-043 flags repeats.

**Why 1 km.** Phone GPS in a city is often 50 to 300 m off, and a highway pin can be a few hundred metres from where the car stopped. 1 km refuses "from home" and passes "at the vehicle".

**Tests.** `test_job_safeguards.py`: far fresh fix refused; 220 m allowed with no note; no fix and a stale fix allowed with the note; haversine sanity. `test_job_start_code.py` stubs the check.

---

# ADR-041: Once a partner is overdue, the owner can ask for another without starting again

**Date.** 2026-11-21. **Status.** Accepted. Builds on ADR-030 (staff reassign). Research F3.

**Context.** Waiting hours for a partner who never arrives is the commonest review on Trustpilot pages for US roadside apps. After acceptance, a Sahayak owner could only cancel and send a new request, losing their place and repeating the search.

**Decision.** `POST /jobs/{id}/request-new-partner` (owner only, 404 for anyone else) while the job is `assigned` or `partner_en_route`. It is allowed from **accepted_at + max(2 x ETA, ETA + 20 min, 30 min)** (ETA defaults to 30 when unknown). Before that: 409 `PARTNER_NOT_OVERDUE`, nothing written. After work starts: 409 `JOB_NOT_REASSIGNABLE`. The same two steps as ADR-030: (1) under the job lock, every open assignment becomes `cancelled`, the job returns to `matching` with the history note *"Owner asked for another partner: overdue (ETA n min, from status)"*, the released partner gets `job_reassigned_by_owner`, the owner gets `job_reassigning_by_owner`, commit; (2) the ordinary re-dispatch, which never re-offers a partner who had the job. `GET /jobs/{id}/safeguards` returns `new_partner_available_at` and `can_request_new_partner` so the app shows the button only when it works.

**Rejected.** Counting the release as the partner's `rejected`: that metric is the partner's answer to an offer (ADR-012). Lateness is counted by ADR-043 from the history note instead.

**Tests.** `test_job_safeguards.py`: overdue arithmetic, early 409 with no writes, in-progress 409, release + history + notification + re-dispatch, stranger 404.

---

# ADR-042: Towing jobs need a pickup and a drop photo before they can complete

**Date.** 2026-11-21. **Status.** Accepted. Reuses the private bucket from ADR-038. Research F4.

**Context.** Tow damage disputes turn on timestamped photos taken before the vehicle moved; towers commonly answer "it was already damaged". Sahayak had none.

**Decision.** Photos live in the existing private bucket under `jobs/{job_id}/{photo_id}.{ext}` (JPEG, PNG, WebP; 5 MB; 12 per job), table `job_photos` (`stage` = `pickup` or `drop`). Upload is the ADR-038 three-step: `POST /jobs/{id}/photos {stage, content_type}` returns a signed URL, the app PUTs the file, `POST .../{photo_id}/confirm` checks the object exists. Only the assigned partner uploads, while the job is `partner_en_route` or `in_progress`. For a service with `requires_vehicle_equipment`, completion returns **409 `JOB_PHOTOS_REQUIRED`** until both stages have a confirmed photo. `GET /jobs/{id}/photos/{photo_id}/url` gives a 60-second link to the owner, the assigned partner, or staff (super_admin, ops, support); staff views write `job_photo_viewed` to the audit log.

**Not done.** No retention sweep for job photos yet; they are kept with the job. Non-towing services do not require photos.

**Tests.** `test_job_safeguards.py`: each missing stage refused, both present passes, path shape.

---

# ADR-043: Off-app payment is reportable, and staff are flagged on the patterns it leaves

**Date.** 2026-11-21. **Status.** Accepted. Extends ADR-027 and the admin alerts. Research F5.

**Context.** Drivers on ride-hailing apps ask customers to cancel and pay cash to skip commission. On Sahayak that ends as a **cancelled** job, and ADR-027 only allowed reports on completed jobs, so the one report that mattered could not be made.

**Decision.**
1. New dispute reason `off_app_payment` (migration 0014). A cancelled job is reportable when a partner had accepted it, for `off_app_payment`, `partner_behaviour`, `damage` or `other` (not `overcharged` or `service_not_done`, which need a bill). A cancelled job nobody accepted stays 409 `JOB_NOT_DISPUTABLE`.
2. `GET /admin/alerts` gains four computed alerts over 30 days, each with `partner_ids`: `PARTNER_CANCELS_AFTER_START` (critical, 2 or more partner cancellations after `in_progress`), `PARTNER_STARTS_WITHOUT_GPS` (3 or more unverified starts, ADR-040), `PARTNER_OFTEN_LATE` (2 or more owner swaps, ADR-041), and `OFF_APP_PAYMENT_REPORTS` (critical, any open report). One occurrence is life; a repeat is a pattern. Nothing is stored and nobody is blocked automatically: staff review.

**Rejected.** Masked calling as the fix: it needs a telephony contract (G7) and does not stop a partner asking in person.

**Tests.** `test_job_safeguards.py`: threshold boundaries, each flag, report allowed and refused on cancelled jobs.

---

# ADR-044: With no signal, the app resends the same request for three minutes, and does not queue it beyond that

**Date.** 2026-11-21. **Status.** Accepted. Closes G11 in a bounded form.

**Context.** Highways and basements lose signal. A request that fails to send leaves the driver retyping it, or tapping again and creating a second job.

**Decision.** In `OwnerHelpFlowScreen`, a send that gets **no HTTP response** (offline, DNS, timeout) is resent every 5 s for up to 3 minutes, with the **same idempotency key**, so the backend (migration 009) never creates it twice even if an earlier attempt arrived and only its answer was lost. The screen shows "No signal. Sending again automatically" with a Stop button. A response with an error (4xx/5xx) is never retried. When the window closes the owner is told nothing was requested, and to call 112. Code: `mobile/src/features/jobs/sendRetry.ts`.

**Rejected.** A persistent queue that sends after the app is closed or restarted: a request delivered ten minutes after the owner gave up and phoned someone else sends a partner to nobody, and the partner is the one who pays for it. SMS fallback: needs a gateway contract.

**Tests.** `mobile/tests/send-retry.test.ts` (5): what counts as no signal, resend until success, no retry after a server answer, the window, Stop.

---

# ADR-045: Partners can delete their own account, and a login is deleted only when no profile still uses it

**Date.** 2026-11-21. **Status.** Accepted. Extends ADR-025 (owner deletion) to partners.

**Context.** Google Play requires an in-app way to delete any account an app lets people create, plus a web page that explains it. Owners have had deletion since ADR-025; partners had none. Separately, ADR-034 lets one phone number hold an owner and a partner profile on the same Supabase login, and owner deletion deleted that login outright. The partner profile was then locked out (bug, found in this review).

**Decision.**
1. `DELETE /api/v1/partners/me`. Refused with 409 `ACCOUNT_HAS_ACTIVE_JOB` while the partner holds an open offer or an accepted assignment on a job that is assigned, en route or in progress. Otherwise, in one transaction, the row is anonymised exactly like an owner's: name "Deleted partner", phone `del` + 12 hex characters of the id, `auth_user_id` null, off duty, `verification_status = suspended` with the note "Account deleted by the partner", `deleted_at` set (migration 0015). Services, equipment, documents, feature interest, the partner's notifications and push tokens are deleted. The free text of ratings the partner wrote is erased; the scores stay.
2. Kept: jobs, assignments, the scores owners gave, payments, disputes and tow photos. The owner on the other side keeps their history, and an open report still needs its evidence.
3. After commit, best-effort: document files are deleted from the private bucket, the live position is removed from Redis, and the login is deleted through `auth_service.delete_login_if_unused`.
4. **A Supabase login is deleted only when no owner, partner or staff row still points at it.** This applies to owner deletion too, which fixes the bug.
5. Staff cannot change the verification of a deleted partner (409 `PARTNER_ACCOUNT_DELETED`).
6. Web: `/delete-account` explains the steps for both roles, what is kept and why, and an email route for people who cannot sign in.

**Rejected.** Removing the row: jobs, payments and disputes reference it, and deleting it would rewrite the owners' history. Refusing deletion while a dispute is open: Play requires deletion to be available, and the job, photos and report stay anyway. Keeping identity documents after deletion "for fraud": a re-registered number goes through document verification again, which covers the risk, and keeping ID scans of a person who asked to leave conflicts with the DPDP purpose rule.

**Residual risk.** A suspended partner can delete and register again with the same number. They start as `pending` and need approved documents and a staff decision before any offer, so the gate is the same as for any new partner.

**Tests.** `tests/unit/test_partner_account_deletion.py` (10, including the shared-login regression that failed on the old code). Live: `tests/integration/check_partner_deletion.py` (23), range `+91900000082x`.

**Amendment (2026-11-21): partner data export.** Owners already had `GET /users/me/export`; partners now get `GET /partners/me/export` (partner role only, so an owner identity gets 403). It returns the profile, services, equipment, documents (type, status, reference, expiry; **never the storage path**), every assignment with the job's status, service and final price, payments and ratings only where the partner accepted the job (an offer they never took shows neither), price requests, tow photos taken, and notifications. It holds **no owner personal data**: no owner name, number or address, because the partner's right of access covers the partner's data, not the owner's (same reasoning as ADR-017). Matching-score internals are left out. The download sits next to "Delete partner account" on mobile and web, so a partner can keep a copy before deleting. Tests: 2 unit in `test_partner_export_and_staff_alerts.py`; live section 2a of `check_partner_deletion.py` (now 32 checks).

---

# ADR-046: Browser security headers on every API response; API docs off in production

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** Production served `/docs` and `/openapi.json` to anyone and sent no security headers.

**Decision.** `SecurityHeadersMiddleware` adds `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` to every response, plus `Strict-Transport-Security: max-age=31536000` when the request arrived over HTTPS (`X-Forwarded-Proto` on Render). The setting `API_DOCS_ENABLED` (default true for local work) turns off `/docs`, `/redoc` and `/openapi.json`; production sets it to false.

**Rejected.** A Content-Security-Policy on the API: JSON responses do not need one and a strict policy breaks the Swagger page. Hiding the docs is not security by itself; every route still checks identity. It only stops handing out the full route map.

**Tests.** Two in `test_partner_account_deletion.py` (headers on HTTP, HSTS only behind HTTPS).

---

# ADR-047: Critical admin alerts are pushed to a staff webhook

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** `GET /admin/alerts` (stuck jobs, no partner on duty, and so on) only helps if someone has the board open. At night, or with a small team, a job can sit stuck for an hour with nobody looking.

**Decision.** The dispatch worker loop (ADR-032) calls `staff_alert_service.check()` after each sweep, at most once a minute. It computes the same alerts as `/admin/alerts` (one source of truth, `admin_ops_service.get_alerts`) and posts each **critical** alert to `STAFF_ALERT_WEBHOOK_URL` as `{"text": ..., "content": ...}`, which Slack, Google Chat and Discord incoming webhooks all accept. Warnings are not sent; they stay on the board.

- **Once per alert, not once per minute.** A Redis `SET NX EX` on `staff_alert:sent:{code}` (expires after `STAFF_ALERT_REPEAT_MIN`, default 60) means one message per alert per hour, and only one process sends it when several workers run.
- **A failed post is retried.** The key is deleted when the webhook does not answer 2xx, so the next tick tries again.
- **"Cleared" is sent** when a critical alert goes away, so staff know they can stop looking.
- **No personal data in the message.** Only the alert code, the count and the board's message; job and partner ids are left out, because webhook messages land in a third-party chat tool.
- **Off by default.** A blank URL turns the whole check off; a failure inside it is logged (`staff_alert_check_failed`) and never stops dispatch.

**Rejected.** Email: needs an SMTP provider and is slower to be seen. Push to staff phones: staff have no app. SMS: a provider decision (G7). A separate cron service: one more thing to deploy, while the worker loop is already running every few seconds.

**Residual risk.** If the worker itself is down, no alert is sent; the external uptime monitor (ADR-037) covers that. A webhook URL is a secret: anyone holding it can post to the channel, so keep it in Render's env vars only.

**Tests.** 5 unit in `test_partner_export_and_staff_alerts.py` (sent once, warnings never, cleared, retry after failure, no ids in the text, off without a URL and rate-limited); live section 2b of `check_partner_deletion.py` runs the check against the real tables with the post stubbed.


---

# ADR-048: Zone supply gaps on the staff board

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** `/admin/alerts` said *that* jobs were finding nobody, not *where*. Staff recruiting partners need the area.

**Decision.** `admin_ops_service.zone_alert` groups the last 24 hours of job pickups (bookings excluded, ADR-050) into grid cells of 0.05° (about 5.5 km). For each cell it counts requests and `no_match_found` jobs, and asks Redis how many on-duty partners are within the dispatch radius (`MAX_RADIUS_M`) of the cell centre (`GEOSEARCH`, at most 50 cells looked up). The alert `ZONE_SUPPLY_GAP` lists up to 20 cells, worst first, as `zones: [{latitude, longitude, requests, no_match, partners_nearby}]`. It is **critical** when any cell has 2 or more no-match jobs, otherwise a warning. With nobody on duty at all, the existing `NO_PARTNERS_ON_DUTY` alert already says it, and the zone alert is skipped. The web board shows each zone with a Google Maps link. Being critical, it also reaches the staff webhook (ADR-047), which carries counts only.

**Rejected.** H3 or geohash libraries: one more dependency for a grid the size of a city. PostGIS clustering (`ST_ClusterDBSCAN`): heavier, and its clusters move from run to run, so staff could not compare two days.

**Residual risk.** A cell's centre can sit on one edge of a city, so partners just outside the radius count as "none nearby". A Redis outage makes `partners_nearby` unknown (logged as `zone_coverage_unavailable`); the zones are still listed.

**Tests.** 6 unit in `test_zone_supply.py`; live section 1a of `check_admin_ops.py` (asyncpg path, `/admin/alerts` 200).

---

# ADR-049: Partner location during an accepted job uses an Android foreground service

**Date.** 2026-11-21. **Status.** Accepted. **Not yet run on a device.**

**Context.** A partner on the way to a job usually opens Google Maps for directions. Our app goes to the background and `watchPositionAsync` stops, so the owner's map freezes.

**Decision.** `mobile/src/features/partner/jobLocationTracking.ts` uses `Location.startLocationUpdatesAsync` with an Android **foreground service** (persistent notification "Sharing your location for this job"). It starts only while the app is open, when a job is `assigned`, `partner_en_route` or `in_progress`, and stops when the job ends, when no job is active, and at sign-out. Fixes are sent at most once every 20 s, or sooner after 75 m of movement (never closer than 5 s). If the service cannot start, it falls back to the old foreground watch, and the screen shows which mode is on.

**Why this scope.** Under Android rules, a location foreground service started while the app is visible counts as *while-in-use* access. So the app does **not** ask for `ACCESS_BACKGROUND_LOCATION` (`isAndroidBackgroundLocationEnabled: false`) and needs no background-location declaration on Play. It does need the Play Console **foreground service declaration** for `FOREGROUND_SERVICE_LOCATION`, with a short video of the job flow. On iOS the background indicator is shown while sharing.

**Rejected.** Always-on background location for on-duty partners: far more battery and privacy cost, Play's strictest review, and dispatch only needs fresh positions of partners who open the app (ADR-032 stale-location rule). A third-party SDK (for example Transistorsoft): a paid licence for what Expo's module does.

**Residual risk.** OEM battery savers (Xiaomi, Oppo, Vivo) may still kill the service. This needs a real-phone test before launch. The APK must be rebuilt, because `expo-task-manager` is native.

**Tests.** 8 in `mobile/tests/job-location-tracking.test.ts` (throttle, start, fallback, stop).

---

# ADR-050: Scheduled jobs (book a two-hour slot)

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** A routine service ("battery check tomorrow morning") does not need someone right now. Treating it as an emergency ties up a partner and fails at night.

**Decision.** An owner can book a two-hour slot in India time:
- **Window.** Slots run 08:00 to 20:00, start at least 2 hours ahead, and are at most 7 days ahead.
- **Limit.** At most 3 upcoming bookings per owner (`409 TOO_MANY_SCHEDULED_JOBS`).
- **Booking.** `GET /jobs/schedule-slots` lists the slots. `POST /jobs` takes `scheduled_for` (`400 SLOT_NOT_AVAILABLE` if it is not one of them). The job is created in a new status, **`scheduled`**, with `scheduled_for` and `slot_end` (alembic/0016), and nothing is dispatched.
- **Release.** The dispatch worker releases a booking **45 minutes before the slot**. Under the row lock it becomes `requested` with `requested_at = now`, so the offer timeout, search window and analytics clocks start then, and normal matching runs.
- **Missed slot.** If the slot has already passed (the worker was down), the job is cancelled with a reason instead of being dispatched.
- **Move and cancel.** `PATCH /jobs/{id}/schedule` moves a booking while it is still `scheduled` (`409 JOB_NOT_SCHEDULED` after release). Cancelling is free.
- **Partners.** Offers show the slot.
- **Clocks and counts.** The stuck-job alert and the late-partner safeguard start counting at the slot, not at acceptance. Bookings are left out of no-match rates and zone demand (ADR-048).

**Rejected.** A separate `bookings` table: two lifecycles for one job, with history split. Dispatching at booking time and holding the partner: no partner can promise a slot days ahead. Any-minute times: a two-hour window is what the owner can plan around and what a partner can keep.

**Residual risk.** Release depends on the worker running. A missed slot is cancelled and the owner is told, which is honest but poor service, so the uptime monitor (ADR-037) matters more now. Slots ignore partner supply, so a booked time can still find nobody.

**Tests.** 10 unit in `test_scheduled_jobs.py`; live `check_scheduled_jobs.py` (26, range `+91900000083x`). The harness found a real bug: `update_job_fields` refused the slot columns.

---

# ADR-051: Sahayak Care memberships, granted by staff, no payments yet

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** Roadside cover in India is sold as a yearly plan: CPP Road Assist at ₹699 or ₹999 a year, Yamaha at ₹975 for 5 years, and bank cards that bundle about 4 call-outs a year. The product wants the same, but payments (G3) are not live, so nothing can be charged.

**Decision.** Build the entitlement now and add billing later.
- **Tables (alembic/0017).** `care_plans` holds a code, name, number of call-outs and term in days. One plan is seeded: "Sahayak Care", 4 call-outs over 365 days. There is **no price column** until billing exists. `care_memberships` holds the owner, the plan, `callouts_allowed` (copied from the plan when granted), start and end, who granted it and why, and who revoked it and why. `jobs.care_membership_id` records the membership a job used.
- **Used call-outs are counted, never stored** (principle 1): linked jobs that are open or completed. A cancelled or `no_match_found` job gives its call-out back with no bookkeeping.
- **Concurrency.** `create_job` locks the membership row (`FOR UPDATE`) before counting, inside the job's own transaction, so two jobs raised at once cannot both take the last call-out.
- **Staff only, audited.** `POST /admin/users/{id}/care` grants (reason required) and `POST /admin/users/{id}/care/revoke` ends it. The role area `care` is super admin and ops, and the audit actions are `care_granted` and `care_revoked`. Only one membership can be in force at a time (`409 CARE_ALREADY_ACTIVE`, `409 CARE_NOT_ACTIVE`, `400 CARE_PLAN_NOT_FOUND`). Revoking ends it now; jobs already raised stay covered.
- **Owner.** `GET /users/me/care` returns the membership in force (or null), the plans, and `pricing_note`. Jobs carry `care_covered`, shown to the owner only. The data export lists memberships.
- **The honest part.** Covered **does not change the price yet**. Every client shows the server's `pricing_note` next to the card. Non-members see nothing, because there is nothing to buy.

**Rejected.** A stored `callouts_used` counter: it drifts on every cancel path. Letting owners subscribe themselves: there is no payment to take. Counting only completed jobs: then two open jobs could both see a call-out as "left".

**Residual risk.** When billing arrives (G3), the price of a covered job must be decided: zero, a cap, or "call-out free, parts paid". That product decision is open. Until then staff can grant memberships freely, but every grant is in the audit log.

**Tests.** 15 unit in `test_care.py`. Live `check_care.py` (26, range `+91900000079x`). Its lock check was shown failing with the lock removed (25/26: the second session took the same call-out) and passing with it.

---

# ADR-052: Translation groundwork with i18next, English only

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** Hindi and other Indian languages are on the roadmap. Hard-coded strings would mean touching every screen later.

**Decision.** Both clients use **i18next + react-i18next**. Expo's localization guide lists react-i18next, and web and mobile then share one library and one key format.
- **Setup.** Each client has `src/i18n/index.ts`, which initialises on import, synchronously and in English only, and `src/i18n/locales/en.json`.
- **Typed keys.** Keys are typed through `CustomTypeOptions`, so a missing key fails `tsc`.
- **Imports.** Components import `useTranslation` from the local module, so tests and screens never meet an uninitialised instance.
- **Errors.** `bookingError(code)` maps booking error codes to words.
- **Scope.** There is **no visible change**. The booking flow (the "when" step, the slot picker, move and cancel) and Sahayak Care are extracted. Other screens move over the next time they are touched.
- **Guard.** A test fails if a screen uses a missing key or the catalogue holds an unused one.

**Not yet.**
- Device-language detection: `expo-localization` is native and needs a rebuild.
- Hindi copy: it needs a translator, not machine output.
- Month and plural formatting: before a language with other plural rules ships, check `Intl.PluralRules` on a real Android phone (Hermes) and add `@formatjs/intl-pluralrules` if it is missing.

**Rejected.** A home-made `t()` table: the same work today, and no plurals, interpolation or tooling later (Crowdin and other tools read i18next JSON). react-intl: ICU syntax is heavier for translators, and its React Native setup is less simple than react-i18next's.

**Tests.** `mobile/tests/i18n.test.ts` and `web/tests/components/i18n.test.ts` (initialised, no missing or unused keys, error mapping).

---

# ADR-053: A partner sees only their overall rating, never the owner's written review

**Date.** 2026-11-21. **Status.** Accepted. Supersedes the partner reviews list (`GET /partners/me/reviews`).

**Context.** The partner app listed each owner's stars and comment, with the owner's first name, as soon as it was written. A mechanic who has just left a job could read a bad review within seconds and knows where that owner lives. The product owner flagged this as a safety risk.

**Decision.**
- `GET /partners/me/reviews` is removed, along with its service, repository query and schemas.
- `GET /jobs/{id}/ratings` returns to each party **only the rating it wrote**. Staff see every rating.
- The partner keeps `rating_avg` and `rating_count` on their profile. An average over many jobs cannot be traced back to one owner on one evening.
- The partner data export lists only the ratings the partner wrote (`by: "you"`).
- Both clients drop the reviews screen and dialog. The partner home shows the plain average and "N ratings".

**Rejected.** Showing comments after a delay or in batches: a small partner with three jobs a week could still match a comment to an owner. Hiding the comment but showing per-job stars: same problem.

**Residual risk.** A partner with very few ratings can still infer something from the average moving after one job. Hiding the average below a minimum count (for example 5) is a possible follow-up.

**Tests.** `test_rating_service.py` (including `test_a_partner_never_reads_the_owners_rating_of_them`), `test_partner_export_and_staff_alerts.py`; live `check_ratings.py` section 8 and `check_partner_deletion.py`.

### Amendment, 2026-11-25: no average until five ratings

One or two ratings make a noisy average ("2.0" after one bad night). `GET /partners/me/stats` now returns `rating_avg: null` until `rating_count >= 5`, plus `rating_avg_shown_from: 5`, so clients can say "Average shows after 5 ratings (3 so far)". The stored average on `partners` is unchanged, and dispatch scoring still reads it (ADR-002). This only changes what the partner is shown. **Tests.** `test_a_partner_sees_no_average_until_five_ratings`; web `partner.service.test.ts`.

---

# ADR-054: Clearing notifications, auto-read on open, and a lighter panel

**Date.** 2026-11-21. **Status.** Accepted. Extends ADR-019.

**Context.** Owners and partners could not remove anything from the notification panel. Items stayed unread until tapped one by one. On a low-end Android phone the panel stuttered opening and closing: it animated scale, x, y and opacity together over a full list, and it fetched the list only when opened, so rows replaced the skeleton mid-animation.

**Decision.**
- **Soft dismiss.** `notifications.dismissed_at` (alembic/0018). `POST /notifications/{id}/dismiss` and `POST /notifications/clear-all` set it, and also mark the row read. The recipient filter used by every read path (list, count, badge) excludes dismissed rows, so the three cannot disagree. Rows are kept as the record of what was sent (support, disputes). Dismissing twice is a 200 with `updated: 0`. Someone else's id is a 404, as with mark-read (principle 6).
- **Auto-read.** Opening the panel marks everything read after 800 ms. Rows that were unread keep a "new" highlight until the panel closes.
- **Mobile panel.** It slides in from the right with one native-driver timing on `translateX`, honouring reduced motion. There is one close path. The list query stays warm (fetched on mount, `staleTime` 30 s, refetched when the badge rises), so opening shows rows at once. Rows are memoised. Each row has a clear button (48 dp), and the header has "Clear all" with a confirm.
- **Web dropdown.** Same behaviour. Escape closes it. A refetch that was already in flight cannot bring back a row that was just cleared; the race was found by the new test.

**Rejected.** Hard delete: it loses the record. Swipe-to-dismiss: it needs react-native-reanimated, which the app does not ship; a visible button is also easier to find and accessible.

**Tests.** 6 unit in `test_notification_dismiss.py`; live `check_notifications.py` section 14b (87 checks); mobile `notification-panel.test.ts`; web `NotificationsDropdown.test.tsx`.

---

# ADR-055: Owner photos of the problem

**Date.** 2026-11-21. **Status.** Accepted. Extends ADR-042.

**Context.** A photo tells the mechanic what to bring: a flat tyre or a bent rim, a dead battery or a smoking engine. Drive Fixit lets the owner attach two photos to a request, and the product owner asked for the same.

**Decision.**
- **Reuse ADR-042.** `job_photos` gets a third stage, `issue`. A `user_id` uploader column is added and `partner_id` becomes nullable. A CHECK enforces exactly one uploader per stage (alembic/0019). Same private bucket, path and 60-second view links.
- **Routes.** `POST /jobs/{id}/issue-photos` (owner, 201 ticket) and `POST /jobs/{id}/issue-photos/{photo_id}/confirm`.
- **Limits.** At most 3 photos per request. Uploads are allowed while the job is `scheduled`, `requested`, `matching`, `assigned` or `partner_en_route`. Unfinished uploads count toward a cap of 6, so a client cannot mint upload URLs forever.
- **Who sees them.** The owner, the partner who **accepted** the job, and staff (support, ops and super admin; each view is audited). An offered partner never sees them, because a photo can show a plate, a face or a home (follows ADR-017). They appear in `GET /jobs/{id}/safeguards` `photos[]` with `stage: "issue"`.
- **Client.** Photos stay on the phone until the request exists, then upload one at a time. A failed photo never fails the request; the owner is told.
- **Retention.** The hourly sweep (beside ADR-038's) deletes every job photo 90 days after the job ends, unless a dispute on it is open. Unconfirmed uploads are deleted after a day. Files are deleted before rows, so a storage failure retries next hour. This closes a gap: tow photos (ADR-042) had no retention either.

**Rejected.** A separate table and bucket: two copies of the same upload, confirm and view code. Showing photos with the offer: better for the partner's decision, but it releases owner data before acceptance.

**Tests.** 12 unit in `test_job_safeguards.py` (statuses, 404 for another owner, limits, a partner's tow photo cannot be confirmed as the owner's, an offered partner gets 404, retention order and retry). Live `check_job_lifecycle.py` (97 checks) uploads a real file to the bucket. It checks that an unassigned partner gets 404 and the assigned partner downloads the same bytes, that a new photo is refused once work starts, and that the run deletes its files.

---

# ADR-056: Car wash, booking only

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** The product owner asked for car washing that owners schedule. A wash is never an emergency, so it should not tie up a roadside partner "now".

**Decision.**
- New category `washing` with three services (alembic/0020): `exterior_wash` ₹299, `interior_exterior_wash` ₹549 and `deep_clean` ₹999. These are **placeholder prices** chosen by engineering; the product owner has not set them yet. Staff can change them (ADR-028).
- `services.booking_only` (default false). `POST /jobs` refuses a booking-only service without `scheduled_for`: 400 `BOOKING_REQUIRED`. Booking otherwise follows ADR-050 (two-hour slots, released to dispatch near the slot).
- Partners add washing from the existing Services picker. No new partner flow is needed, because it reads the catalogue.
- Mobile has a Home "Book a car wash" strip that opens the booking flow with wash preselected. Wash tiles are hidden in the urgent flow. The catalogue response carries `booking_only`.

**Not done.** Web still hardcodes its service lists, so web owners cannot book a wash yet. There are no wash-specific fields (water and power at the site, vehicle size).

**Tests.** Unit `test_a_booking_only_service_is_refused_without_a_slot`; live `check_job_lifecycle.py` section 7c.

---

# ADR-057: The owner's live location, shared with the accepted partner

**Date.** 2026-11-21. **Status.** Accepted. Extends ADR-017 and ADR-049.

**Context.** The partner saw only the pickup pin. Owners often walk to a safer spot or a landmark, so the product owner asked for live location on both sides, as in ride-hailing apps.

**Decision.**
- `PUT /jobs/{id}/owner-location` (owner only) stores the fix in Redis at `job:{id}:owner_location`, with a TTL of 120 s (principle 2, never Postgres). It is allowed only while the job is `assigned`, `partner_en_route` or `in_progress`; otherwise 409 `JOB_NOT_ACTIVE`.
- `GET /jobs/{id}/owner-location`: owner or **accepted** partner. An offered or other partner gets 404 (ADR-017). Once the job ends it returns `sharing: false`, even if the key is still warm.
- Mobile owner app: while the tracking screen is open and the job is active, it sends a fix at most every 15 s, foreground only, using the permission already granted. It shows "Your live location is shared with your partner". The partner map shows the owner's live pin instead of the pickup when there is a fresh fix, with "Owner live · updated N s ago".

**Rejected.** Background owner location: a background permission and Play review for little gain, because an owner waiting for help keeps the app open.

**Tests.** 3 unit tests in `test_job_contact.py`; live checks in `check_job_lifecycle.py` (another partner gets 404; a partner cannot write).

---

# ADR-058: In-app chat between the owner and the accepted partner (no masked calling)

**Date.** 2026-11-21. **Status.** Accepted.

**Context.** Masked calling (Exotel and similar) costs money per minute. The product owner chose in-app messages only, because they cost nothing per use. The partner app's "message" button used to open SMS to the owner's real number.

**Decision.**
- New table `job_messages` (alembic/0021, RLS on, cascade on job delete). Each body is 1 to 500 characters, trimmed.
- `GET /jobs/{id}/messages` and `POST /jobs/{id}/messages`: owner or accepted partner, anyone else gets 404. Sending is allowed only on an active job (409 `JOB_NOT_ACTIVE`); afterwards the thread stays readable (`can_send: false`) for disputes.
- Each message notifies the other side with the `new_message` event. The notification text never contains the message body. A burst from the same sender within 2 minutes notifies only once.
- Clients poll every 4 s while the chat is open and every 15 s while it is closed, with an unread dot. There are quick replies ("On my way", "I have reached", and so on). The partner's SMS button is replaced by the in-app chat.

**Rejected.** WebSockets or Supabase Realtime: polling is enough at this scale and works through the same auth and envelope. Masked calling: cost, per the product owner.

**Residual risk.** No moderation or report button inside the chat yet; disputes (ADR-043) can cite the thread. The 4 s poll costs one request per open chat every 4 s.

**Tests.** 2 unit tests in `test_job_contact.py`; live checks in `check_job_lifecycle.py` (order, mine flags, one notification each, 404 for another partner, blank message refused); mobile `job-contact.test.ts`.

### Amendment, 2026-11-25: reporting a chat message, and staff review

This closes the residual risk above. Either party can report a message from the other side: `POST /jobs/{id}/messages/{message_id}/report {reason}`, with reason one of abusive, harassment, asked_off_app_payment, spam or other. The report is stored on the message row (alembic/0023: `reported_at`, `reported_by`, `report_reason`, `report_reviewed_at`, `report_reviewed_by`, `report_outcome`, plus a partial index on open reports). The rules:
- Reporting your own message, or a message id from another job, is 404 `MESSAGE_NOT_FOUND`. A non-party gets 404 `JOB_NOT_FOUND` (Principle 6).
- Reporting again is idempotent: the first reason is kept.
- Reporting is allowed after the job ends, because abuse is often reported later.

Staff with the `jobs` role review it:
- `GET /admin/message-reports?open=` lists reports, each with the whole thread for context.
- `POST /admin/message-reports/{id}/review {outcome: dismissed|action_taken, note}` closes a report. It is audited as `message_report_{outcome}`, with the job as target. A second review is 409 `MESSAGE_REPORT_CLOSED`.
- The ops board raises `REPORTED_MESSAGES` while any report is open.

The other side is never told who reported. **Why a column, not a table.** A message is reported once and reviewed once. A separate table would buy multi-reporter history, which a two-party chat cannot have. **Tests.** 2 unit tests; live `check_job_lifecycle.py` (10 checks: stored, idempotent, own message 404, other partner 404, bad reason 422, queue with thread, alert, audited review, second review refused).

---

# ADR-059: Partners request new skills; staff approve them before owners see them

**Date.** 2026-11-22. **Status.** Accepted.

**Context.** Mechanics have skills the catalogue lacks (car AC repair, denting). Letting them type a skill that goes live straight away would break dispatch, which matches only catalogue services. It would also show owners a service nobody has priced or checked. The product owner chose: staff approve first, then owners see it.

**Decision.**
- New table `service_requests` (alembic/0022, RLS on). A partner sends a name (3 to 60 characters) and an optional note (up to 300). There are at most 3 waiting per partner, and the same name cannot wait twice (409 `TOO_MANY_SERVICE_REQUESTS`). Routes: `POST /partners/me/service-requests` and `GET /partners/me/service-requests`.
- Staff with the `partners` write role (super_admin, ops) review with `GET /admin/service-requests?status=` and `POST /admin/service-requests/{id}/decision`. There are three outcomes:
  - **New service:** code (lower_snake_case), owner-facing name, category (mechanical, towing or washing), base price, and booking_only. 409 `SERVICE_CODE_TAKEN` if the code exists.
  - **Existing service:** `existing_code`, for a request that duplicates one already offered.
  - **Reject:** the reason is shown to the partner.
- Approval creates or reuses the service, links the requesting partner, writes an audit row (`service_request_approved` / `_rejected`, target the partner) and notifies the partner, all in one transaction. A decided request is 409 `SERVICE_REQUEST_CLOSED`.
- Owners see a new service through `GET /services` as soon as it is approved. The mobile owner flow now groups an unknown code by its category instead of hiding it.

**Rejected.** Free-text skills shown on the partner profile only: owners could not book them, so they would be decoration. Instant self-service with later review: owners could book an unpriced, unchecked service in the meantime.

**Residual risk.** A new service has one partner at first, so most requests for it will end in "no partner found" until others add it. Prices set at approval follow ADR-028 afterwards (finance can change them).

**Tests.** 7 unit tests in `test_service_requests.py`; live `check_service_requests.py` (17 checks, real tables, cleanup to baseline); web `SkillRequestsPanel.test.tsx`; mobile `skill-requests.test.ts`.

**Also in this change.** The partner's map pill showed "On the way to pickup" after the job was cancelled. It now reads the job status first (`activeJobPill`, test shown failing before the fix). Web owners can book a car wash: choosing a booking-only service switches to "Book a time" and disables "now".

### Amendment, 2026-11-25: other partners in the trade are told about a new skill

A new service starts with one partner, so most requests for it end in "no partner found" (the residual risk above). When staff approve a request as a **new** service, verified partners in that trade get one `service_available` notification. "In that trade" means the category is their primary category, or they offer any service in it. The requester and anyone who already offers the service are excluded, and the list is capped at 500. Mapping a request onto an existing service prompts nobody. The audit row records `prompted_partners`.

**Deviation from the brief ("nearby mechanics").** A partner's location lives only in Redis, and only while they are on duty (Principle 2). So "nearby" could only mean "on duty near the requester right now", which would miss most of the trade. Trade membership is the reachable proxy. **Tests.** Unit `test_a_new_service_prompts_others_in_the_trade_but_mapping_onto_an_old_one_does_not`. Live `check_service_requests.py` runs the real query under asyncpg but notifies only its own QA partners, so a run never prompts real mechanics. It checks that a verified peer is prompted once, and that the requester and an unverified partner are not.

---

# ADR-060: The owner sees a live ETA from the partner's latest fix

**Date.** 2026-11-25. **Status.** Accepted.

**Context.** The owner saw the ETA the dispatch engine quoted when the offer was made. Ten minutes later it was still "about 15 min", even with the partner around the corner or stuck in traffic.

**Decision.** `GET /jobs/{id}/partner-location` adds two fields, `distance_km` and `live_eta_min`. They are computed in `app/utils/eta.py` from the partner's Redis fix and the pickup point:
- Road distance is straight-line distance × 1.35 (`ROAD_FACTOR`).
- Time assumes 22 km/h, a city average (`CITY_SPEED_KMPH`).
- Within 150 m of the pickup the ETA is 0, shown as "Arriving now".
- Both fields are null when the fix is older than 3 minutes or missing, or the job is not assigned / partner_en_route. Clients then fall back to the offer-time figure. A stale fix gives no number rather than a wrong one.

The mobile owner screen and the web tracking page show "About 7 min · 2.3 km".

**Rejected.** A routing API (OSRM, Google Directions): it costs money or needs hosting (ADR-031 keeps the public OSRM demo out), and it would add a network call to a 5-second poll. Storing the ETA would break Principle 1, since it is derived from data that changes every 20 s.

**Residual risk.** The road factor and speed are national averages. Hills, one-way roads and rush hour will be off by minutes. The wording ("About") says so.

**Tests.** 4 unit tests in `test_live_eta.py`; live `check_scheduled_jobs.py` section 5b (fresh fix gives km and minutes, a 10-minute-old fix gives none, within 150 m gives 0); web `JobContact.test.tsx` (`arrivalText`).

**Also in this batch (client-only, no API change).**
- **Web parity for chat and the owner's live spot (ADR-057 / ADR-058).** The web owner page has chat and a "Share my live location" toggle using the browser's geolocation every 15 s, on request only. The web partner page has chat and a "Directions" link to the owner's live spot.
- **Vehicle service history (mobile).** Tap a vehicle in My garage to see its completed jobs, built from the owner's job list, which already carries `vehicle_id`.
- **Family share prompt (mobile).** It appears once per job when a partner is assigned, and shares the same tracking link as SafetyActions.

---

# ADR-061: A booking can repeat every week

**Date.** 2026-11-25. **Status.** Accepted.

**Context.** Car wash customers book the same slot every week. Booking again by hand each time is the main reason a weekly wash gets skipped.

**Decision.**
- **New columns.** `jobs.repeat_weekly` (boolean) and `jobs.repeat_of` (the first booking of the series), in alembic/0024. A CHECK constraint requires a slot when `repeat_weekly` is true.
- **Booking.** `POST /jobs` takes `repeat_weekly: true` with `scheduled_for`. Without a slot it is 400 `BOOKING_REQUIRED`. Any bookable service may repeat, not only car wash.
- **The next week is booked at release, not up front.** When the worker releases a repeating booking to matching (ADR-050), the same transaction books the same slot seven days later, under the job's row lock. The next occurrence copies the vehicle, place, service, price and notes, gets its own start code, and gets a timeline row reading "Repeats weekly: booked for …".
  - The row lock means one release books exactly one next week. A second release finds the job no longer `scheduled` and does nothing.
  - A missed slot (the worker was down) still books the next week.
  - If the worker was down for more than a week, the next slot skips ahead to the first week whose release is still in the future.
- **Stopping.** `PATCH /jobs/{id}/repeat {repeat_weekly}` turns repeating on or off while a booking is `scheduled`, and is 409 `JOB_NOT_SCHEDULED` afterwards. It is owner only: a partner gets 403, a different owner 404. Cancelling a booking before its release also ends the series, because nothing releases it.
- **Wash questions (mobile).** For a car wash the booking asks three questions:
  - Is there a water tap at the spot?
  - Is there a power socket nearby?
  - What size is the car? (four-wheelers only)

  The answers go into the job notes as one line ("Wash details: Water tap at the spot: No · …"), which the washer already reads on the offer. Unanswered questions are left out.

**Why book only one week ahead.** ADR-050 limits bookings to 7 days ahead and 3 upcoming per owner. Booking a series up front would break both, and would leave many future rows to move when the owner changes plans. Booking one week at a time keeps a series at exactly one upcoming row.

**Rejected.**
- A cron rule ("every Sunday 10:00") evaluated separately: a second scheduler, and a second place where bookings come from.
- New structured wash columns: the partner offer already shows notes, and the answers do not change dispatch.

**Residual risk.**
- The price is copied, so a series keeps the old price after finance changes it (ADR-028).
- A Care call-out is taken for each occurrence, the same as for any job (ADR-051).

**Tests.** 3 unit tests in `test_scheduled_jobs.py`; live `check_scheduled_jobs.py` section 6b (11 checks: 400 without a slot, the series flag, exactly one next week with the same slot, notes and its own code, timeline row, a second release books nothing, stopping 200, 409 once released, 403 for a partner); mobile `wash-details.test.ts`.

---

# ADR-062: Sahayak Fleet: a fleet is a membership beside the job, and the manager approves the price

**Date.** 2026-12-01. **Status.** Accepted. Off by default (`FLEET_ENABLED=false`).

**Context.** A delivery fleet owns scooters and pays for repairs, but the rider is the one at the roadside. The existing product has one person who asks, waits and pays. A fleet needs the bill decided by someone who is not there, and a record of how long each scooter was stopped.

**Decision.**
- **Side tables, not a new user type.** alembic/0025 adds `fleets` and `fleet_members` (one row per owner login, role `manager` or `rider`, at most one `vehicle_id`) and `fleet_jobs`. Nothing is added to `jobs`. A rider signs in and asks for help exactly as before.
- **The server decides which job is a fleet job.** `create_job` writes `fleet_jobs` in the same transaction when the job's vehicle is the member's fleet vehicle. The client never sends a fleet id. The rider's other vehicles, and scheduled bookings, stay private.
- **The manager decides the price, and only the manager.** The existing price request (ADR-039) is reused. On a fleet job:
  - there is no free 10%: the limit without approval is the estimate itself, because the payer cannot see the work;
  - the rider gets 403 `FLEET_MANAGER_DECIDES`; a manager of another fleet gets 404.
- **Nobody is stranded.** If the fleet has no working manager (left, deleted, suspended), the job behaves like an ordinary one and the rider approves. Proof stops being required too.
- **Proof setting is copied to the job** at creation, so changing the fleet setting never changes a job already running.
- **What a manager sees.** Name, phone, the typed address, price, timeline and proof of fleet-vehicle jobs only. Never GPS coordinates, the start code or the share link.
- **Join code.** 8 characters without look-alikes, shown only to managers, replaceable, 10 tries a minute per user. The last manager cannot leave while others remain (409 `FLEET_LAST_MANAGER`); the fleet row is locked for every membership change.
- **The report states what it is** (ADR-021): middle and slowest times with their counts, "—" when there is nothing to measure, and a note that unreported breakdowns are not counted.
- **Switch.** With `FLEET_ENABLED=false` no fleet table is read, so the code runs on a database without 0025.

**Rejected.**
- `jobs.fleet_id`: a nullable column on the hottest table, and a job that changes meaning when someone leaves.
- A separate fleet login role: a third identity kind in every auth check (ADR-034 already has two profiles per login).
- Keeping the 10% margin: a mechanic could add it to every fleet bill and nobody who pays would see it.

**Residual risk.** A manager sees a rider's phone number and where the scooter stopped; the join screen says so. The fleet's own mechanics, monthly invoices and several fleets per login are not built.

**Tests.** `tests/unit/test_fleet_proof.py`; live `check_fleet.py`; web `Fleet.test.tsx`. Mutation run with ADR-063: 21 of 21 deliberate faults caught, after one ("another fleet's manager may approve") was first missed and a check was added.

---

# ADR-063: Sahayak Proof: a live code from the rider's phone, inside the mechanic's photo

**Date.** 2026-12-01. **Status.** Accepted. Off by default (`FLEET_PROOF_ENABLED=false`; needs `FLEET_ENABLED`).

**Context.** A before/after photo proves little: it can be from last month, from another scooter, or from the gallery. A start code (ADR-040) shows the two people met, not that this picture was taken then.

**Decision.**
- **The code.** The rider's page shows a QR (`SHK1.` + random token) that changes every 30 seconds. Only its SHA-256 is stored, with job, stage and expiry. The mechanic photographs the scooter and that screen in one frame, once before the work and once after.
- **The check is on the server.** It reads the QR from the pixels and answers with one code: `ACCEPTED`, `BAD_IMAGE`, `NO_CODE`, `MANY_CODES`, `UNKNOWN_CODE`, `WRONG_JOB`, `WRONG_STAGE`, `USED_CODE`, `EXPIRED_CODE` or `TOO_CLOSE` (the QR fills over half the picture). Refusals are kept and shown to the manager.
- **Time.** A code lives 30 seconds plus 45 seconds to send. The arrival time is taken after the whole body has arrived, so a slow upload cannot hold a code open.
- **Single use.** A conditional UPDATE under the job's row lock: of several photos with one code, exactly one wins.
- **Warnings are not refusals.** A picture that looks like a screenshot, or like a photo used before in the fleet (64-bit difference hash, distance 4 or less, or the same file), is accepted but waits for the manager. An automatic refusal there would stop honest mechanics on a guess.
- **The gate.** A fleet job with proof required cannot be completed until both photos count and none waits for review: 409 `PROOF_REQUIRED`. Photos by a replaced mechanic do not count.
- **The way out.** The manager can continue without proof, with a reason. That job is marked NOT PROVEN for ever. A dead phone must not trap a rider.
- **Privacy.** Photos are re-encoded (no EXIF, no GPS), stored in the existing private `job_photos` (stages `before`, `after`), and follow its 90-day deletion. 5 MB and 25 megapixel caps, one decode at a time.

**What it proves.** The mechanic's camera saw the rider's phone, for this job and this step, about when the server recorded it. **What it does not prove:** that rider and mechanic are not working together, that a live video of the code was not shown on another screen, that the number plate matches, or that a hidden part was fixed.

**Rejected.**
- Photo time and GPS from EXIF: the sender can edit them.
- The code on the mechanic's phone: the person being checked would hold the check.
- AI that says "repaired": not testable to the standard of a bill.
- A code signed offline by the rider's phone: the key would sit on the phone, and single use needs the server anyway.

**Residual risk.** Reading a QR off a phone screen in sunlight, at night or through a cracked glass is not measured yet; do not switch proof on before the phone test passes. The rider needs data. Mechanics use the website for these photos; the mobile app has no proof screen. zxing-cpp, Pillow and numpy add memory to a small server, also not measured.

**Tests.** As ADR-062. A full job (price request, refused photo, accepted photo, manager review, completion, report) was also driven in a browser against a local database.

---

# ADR-064: The API is the only way to the data: public table access is closed

**Date.** 2026-12-01. **Status.** Accepted; **not applied to production yet** (alembic/0026).

**Context.** Found during the release check for ADR-062. Supabase serves every `public` table at `/rest/v1` to anyone holding the publishable key, and that key is inside the web and mobile apps. Twenty tables (`users`, `jobs`, `partners`, `payments`, `partner_documents`, `admins` among them) had row security off and full grants to `anon` and `authenticated`. A read of one `id` per table with that key answered 200. The same grants include write, so a stranger could have edited jobs or added an admin row. Only tables made since alembic/0014 had row security on. No rule of the service layer (principles 5 and 6, ADR-017, ADR-024) applied on that path.

**Decision.** alembic/0026 turns row security on for every table of ours with no policy, revokes all table and sequence rights from `anon` and `authenticated`, and changes the default so new tables start closed. Nothing legitimate uses that path: no client calls `/rest/v1`, the backend connects as the table owner with BYPASSRLS, and the harnesses use the service role.

**Rejected.** Writing a policy per table: a second copy of the access rules, outside the services and their tests. Hiding the key: it is public by design.

**Residual risk.** Anyone could have read or changed data before this is applied, and Postgres keeps no log of it. Default grants made by `supabase_admin` stay; tables created in the Supabase dashboard must be checked.

**Tests.** New live harness `check_data_exposure.py` (reads only, `limit=0`). On production before the change: 7 of 79 pass, which is the failing half of the proof. On local Postgres: `anon` could read before, could not after, could not read a newly created table, the migration ran twice, `check_fleet` still 119/119. After applying: run `check_data_exposure.py` and the full live regression.

---

# ADR-065: One vehicle's history is read from what already exists, and a manager sees only the fleet's part of it

**Date.** 2026-12-03. **Status.** Accepted; needs alembic/0027 applied before deploy (ADR-066 adds the vehicle columns this reads).

**Context.** The market calls (NEXT-STEPS section 10) said the recurring pain is "whose fault is it" and "was this repair real", per vehicle. Every fact was already stored (jobs, assignments, proof attempts, towing photos), but only per job.

**Decision.**
- `GET /vehicles/{id}/history` (owner) and `GET /fleets/me/vehicles/{id}/history` (manager): repairs and hand-overs (ADR-067), newest first, merged from two queries each limited to `limit+1`, with a `next_before` cursor.
- Nothing is stored: proof state is computed with the same `proof_service.state_of` the fleet board uses (CLAUDE.md principle 1).
- **Scope.** The owner sees their own jobs on their own vehicle. A manager sees a vehicle only while it is a current member's fleet vehicle, and then only `fleet_jobs` rows of that fleet: what the rider did before joining, or on another vehicle, stays private (ADR-062). Anything else is the same 404 `VEHICLE_NOT_FOUND` as a missing id (principle 6).
- Photos are returned as ids; the existing 60-second link endpoint serves them, so its access rule and audit stay the only ones.

**Rejected.** A `vehicle_events` table written on every job change: a second copy that can drift. Letting a manager see all jobs of the vehicle: the rider owns the vehicle record and did not agree to that.

**Residual risk.** Items with exactly the same timestamp across a page boundary could be skipped by the cursor (microsecond timestamps make this unlikely). A removed rider's vehicle disappears from the manager's view at once, including past fleet records.

**Tests.** `test_vehicle_history_handover.py` (merge and cursor), `check_vehicle_history.py` sections 2, 3, 6, 7 (scope, paging, proven photos, the 404s).

---

# ADR-066: Service due is computed from three numbers the owner types; the odometer only goes up

**Date.** 2026-12-03. **Status.** Accepted; alembic/0027.

**Decision.**
- `vehicles` gains `odometer_km`, `service_interval_km` (500 to 20,000) and `last_service_km`, all optional, with a CHECK that the last service is not past the odometer.
- `next_service_km = last_service_km + service_interval_km`; `service_due = odometer_km >= next_service_km`; `null` when any number is missing. Computed in the response, never stored.
- The odometer never goes down: 400 `ODOMETER_WENT_DOWN`. The row is locked (`SELECT ... FOR UPDATE`) when a service number is edited, so two edits at once cannot leave the lower reading.
- Setting an interval for the first time with no last service counts from the current reading, so the badge starts at "not due" and not "overdue since 0 km".
- A hand-over reading (ADR-067) raises the odometer if it is higher, never lowers it.

**Rejected.** Reminders by push or SMS now (later, once the numbers are used). Reading the odometer from a photo (not reliable enough to block anything on).

**Residual risk.** The numbers are typed by the owner; a wrong high reading cannot be corrected down without support. The vehicle model now selects these columns: **deploying this code before alembic/0027 breaks every vehicle query.**

**Tests.** Unit: the rules and ranges. Live: section 1 of `check_vehicle_history.py`, including the two-edits race; a mutation that removes the check is caught.

---

# ADR-067: Rental hand-over uses Proof's live code on a vehicle instead of a job

**Date.** 2026-12-03. **Status.** Accepted; off unless `FLEET_ENABLED` and `FLEET_PROOF_ENABLED`; alembic/0027.

**Context.** Rental owners and riders fight over damage and deposits; today the owner is both the photographer and the judge.

**Decision.**
- A manager starts a hand-over (`out` or `in`) for a rider in the fleet; the vehicle is that rider's fleet vehicle, and its number is copied in. One open hand-over per rider (partial unique index): 409 `HANDOVER_ALREADY_OPEN`. Not to yourself (403); no fleet vehicle: 409 `HANDOVER_NO_VEHICLE`.
- Only the rider's own login gets the code (`SHH1.` prefix, so a job code can never pass), with Proof's timings: 30 s plus 45 s, SHA-256 only, single use.
- The manager sends the photo; the server reads it with Proof's reader and answers `ACCEPTED`, `NO_CODE`, `MANY_CODES`, `UNKNOWN_CODE`, `WRONG_HANDOVER`, `USED_CODE`, `EXPIRED_CODE`, `TOO_CLOSE` or `BAD_IMAGE`. A refusal is a 200 and counts a try (20 at most). The first accepted photo closes the hand-over under the row lock, so of two photos at once exactly one wins.
- Screenshot-like and reused photos are accepted with a warning, as in ADR-063.
- Photos are re-encoded (no EXIF), stored privately, and deleted 90 days after the hand-over; the record and the photo's SHA-256 stay.

**What it proves.** The rider's phone was in front of the manager's camera, for this hand-over, at that time. **Not:** that a scratch is new, or that the two did not work together.

**Rejected.** The rider taking the photo: the person who might be blamed would hold the camera alone. A separate attempts table: tries and the final photo are enough for a dispute; refusals are logged.

**Residual risk.** Same as ADR-063: QR reading off phone screens in real light is not measured yet. The rider needs data. No notification tells the rider a hand-over has started; the app must poll `GET /fleets/me/handovers?open_only=true`.

**Tests.** Unit: the verdicts, prefix, open-check, switches. Live: sections 4 to 7 of `check_vehicle_history.py` (74/74 on a local Postgres with alembic/0025 and 0027 each run twice). Mutations: removing the rider check and the manager scope were caught; removing the single-use UPDATE was not, because the row lock and the done state already stop a second photo (it stays as defence in depth).

# ADR-068: A rented vehicle is a rental record beside the renter's own vehicle row; the renter's own check is evidence, not proof

**Date.** 2026-12-10. **Status.** Accepted; off unless `RENTALS_ENABLED`; alembic/0028.

**Context.** The mobile app is for individual owners (B2C). Many of them ride a rented bike or scooter, usually from a shop that does not use Sahayak. When it breaks down, the renter asks for help like anyone else, but three things go wrong: the shop hears nothing, the renter pays the mechanic and has to claim it back from memory, and at return the shop and the renter argue about whether a scratch or a flat tyre was already there. The fleet hand-over (ADR-067) solves the last one only when the shop is on Sahayak and runs the check itself.

**Decision.**
- **A rental is its own row (`rentals`), pointing at a vehicle the renter added through the normal vehicles API.** The vehicles table, its API and job creation are unchanged, so breakdown help on a rented bike is the same request as on any other bike. The vehicle number is copied in (like `jobs.vehicle_number`), so deleting the vehicle after the rental keeps the record.
- **One active rental per person** (partial unique index): 409 `RENTAL_ALREADY_ACTIVE`. A person rides one rented vehicle at a time; a second active one is far more likely a forgotten "End rental".
- **The shop is not an account.** Name (required) and phone (optional, Indian mobile) are stored only for the renter's own Call and WhatsApp buttons. Nobody else can read them.
- **Pick-up and return checks.** Each has four photos (front, back, left, right), a fixed checklist of eight items (tyres, brakes, lights, horn, mirrors, indicators, body, seat), each `ok` or `problem`, plus optional fuel/battery %, odometer and a note. Photos go to the server as raw bytes, not to a signed upload URL, because the server must re-encode them (no EXIF, so no hidden GPS), hash them and stamp the time it received them. That server time is the evidence. A side can be retaken until the check is submitted; submitting needs all four sides; after that the check never changes (409 `RENTAL_CHECK_LOCKED`). Checks only while the rental is active (409 `RENTAL_NOT_ACTIVE`). A return odometer below the pick-up one is 400 `ODOMETER_WENT_DOWN` (reused from ADR-066). A return photo identical to a pick-up photo is kept with a warning.
- **The comparison is computed on read, never stored** (CLAUDE.md principle 1): an item `ok` at pick-up and `problem` at return is a *new problem*; kilometres driven is return minus pick-up odometer.
- **Bills are derived, reimbursement is stored.** A rental's bills are the renter's completed jobs on that vehicle number from the start to the end (no upper bound while the rental is active). Only "the shop paid me back" is stored (`rental_reimbursements`), and only the renter marks it, because the renter is the one who received the money: the same rule as ADR-022 (a payment is marked by the side that received it). It can still be marked after the rental ends, since shops pay back later.
- **Telling the shop is the renter's own message.** The app opens WhatsApp or the share sheet with the existing live tracking link (ADR-013). No server SMS.
- **Lock order** for every change: `rentals` row, then `rental_checks` row. Ending a rental and submitting a check at the same time cannot both half-succeed.
- **Retention.** Check photos are deleted 90 days after the rental ends, like hand-over and job photos (ADR-055, ADR-067); the record and each photo's SHA-256 stay.
- **Switch.** `RENTALS_ENABLED` (default off): 404 `RENTALS_DISABLED`. The app hides the Rented tile when the server answers 404, so a new app works against an old server.
- **A shop on Sahayak** uses the fleet path instead (join code, ADR-062; hand-over, ADR-067). The Rented screen links to it rather than duplicating it.

**What it proves.** The photos came through this login, unchanged, at the server time shown, and the check was locked after that. **Not:** that the shop saw or agreed to them, that the photos show the right vehicle (no plate is read), or that a camera was used: the app opens only the camera, but a modified client could send any image. It is the renter's own record, better than memory in an argument, weaker than the two-phone hand-over.

**Rejected.**
- A `vehicles.is_rented` column: it changes every vehicle read (the model selects every column, so it would need the migration before the deploy everywhere), and a rental has a start and an end while a vehicle does not.
- Signed direct uploads (ADR-042 style): the server would never see the bytes, so it could not strip GPS or vouch for the time.
- An SMS to the shop from the server: needs a paid gateway and, in India, sender registration on the operators' DLT platform; and the renter's own WhatsApp is what a shop actually answers.
- Payments or deposits in the app: the same reason as every other payment decision (no gateway yet).
- Push reminders before the return time: needs a scheduler entry per rental; the countdown on screen is enough for now.

**Residual risk.** Not tested on a real phone yet. The checklist items are fixed in code; a car renter sees "seat" and "mirrors" too. Account deletion during an active rental removes the rental (cascade) and its photos are then orphaned in storage until the hourly sweep cannot find them; acceptable for a first version, noted for the deletion task.

**Clock.** `starts_at` comes from the database default and `ended_at` from `clock_timestamp()`, never from the app server, because bills compare them with `jobs.requested_at` (also database time); the two clocks were measured about 0.6 s apart, which was enough to drop a job booked just after the start. A duplicate-start race is recognised by the constraint name `uq_rentals_active`; any other integrity error is a 422, not "already active".

**Amendment 2026-12-11: odometer photo, photos shown in the app.** A fifth photo slot, `odometer` (alembic/0029 widens the side column and its CHECK). It is required only when a reading is typed: a number with no photo behind it is just a claim, while a scooter renter who types nothing is not blocked. `missing_sides` still lists only the four body sides, so the rule lives in one place, `submit_check`. The app now shows a check photo inside the app instead of opening the signed storage link in a browser: the user never sees a storage host, and nothing leaves the app. The image itself still loads from the signed link.

**Tests.** Unit: `test_rentals.py` (57: phone, odometer photo, return time, checklist, comparison, odometer, overdue, the error mapping). Live: `check_rentals.py` (71/71, four runs in a row; 73/73 on production after alembic/0029, twice, local Postgres with alembic/0028 run twice): switch, start, both checks, bills, change, comparison, races (two ends, three starts, submit against retake, no orphan file), after end, vehicle deleted, retention, RLS and privileges, cascade. It found three bugs the unit suite could not: a `jobs.created_at` column that does not exist, an ORM read after rollback, and the clock difference above. Mobile: `rentals.test.ts` (12) and `components/rented.test.tsx` (21).
