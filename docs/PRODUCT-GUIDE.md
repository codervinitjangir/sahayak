# Sahayak: everything in the platform

**Date:** 1 December 2026. Checked against the code, the routes and the decision log (ADR-001 to ADR-064), not written from memory. Where a number is measured, the source is named. Section 16 lists what is **not** built or **not** tested. Read it before any presentation.

## 1. The product in one minute

A vehicle stops on the road. The owner asks for help. Sahayak finds the **best** available partner (not only the nearest), tracks the job live, controls the price, and keeps a record of every step.

| Layer | What it is | State on 1 Dec 2026 |
|---|---|---|
| **Sahayak** | Roadside help: owner app, partner app, staff console | Built; on production |
| **Sahayak Fleet** | For delivery fleets: the manager sees every stopped scooter and approves every price | Built this week on a branch; **switched off**, not deployed |
| **Sahayak Proof** | The mechanic's photo must contain a live code from the rider's phone | Built this week on a branch; **switched off**, not tested on real phones |

**One sentence for judges:** "Every stopped scooter: timed, approved, proven."

## 2. Who uses it

| Person | Where | What they do |
|---|---|---|
| **Owner** (driver) | Mobile app, website | Ask for help, track, approve price, pay, rate |
| **Partner** (mechanic, tow, washer) | Mobile app, website | Get offers, accept, travel, start, complete, earn |
| **Staff** | Website, `/admin` | Verify partners, watch jobs, handle reports, prices, refunds |
| **Fleet rider** | Website (an owner login) | Ask for help as usual; show the live code |
| **Fleet manager** | Website (an owner login) | See the fleet's breakdowns, approve prices, check photos, read the report |
| **Anyone with a share link** | Website `/track/...` | Follow one trip, no login; the link dies 24 hours after the job ends |

One phone number can hold both an owner and a partner profile, with a switch (ADR-034).

## 3. Services and base prices

These are in the production database now. Finance staff can change prices; a job keeps the price it was created with (ADR-028).

| Trade | Service | Base price | Note |
|---|---|---|---|
| Towing | Flatbed towing | ₹1,499 | Needs verified tow equipment |
| Towing | Wheel-lift towing | ₹1,199 | Needs verified tow equipment |
| Mechanical | Battery jumpstart | ₹499 | |
| Mechanical | Flat tyre support | ₹399 | |
| Mechanical | On-site minor repair | ₹599 | |
| Car wash | Exterior wash | ₹299 | Booking only |
| Car wash | Interior + exterior wash | ₹549 | Booking only |
| Car wash | Deep clean | ₹999 | Booking only |

- Fuel delivery was removed for legal and safety reasons (ADR-033).
- Partners can ask for a new skill; it reaches owners only after staff approve it (ADR-059).
- "Coming soon" cards (doorstep repair, pick-up and drop) only record interest; they cannot be booked (ADR-035).

## 4. What an owner can do

**Ask for help.** Phone OTP sign-in, vehicles, pin on the map plus landmark, price shown before sending, up to 3 photos of the problem. If there is no signal, the mobile app resends the same request for 3 minutes without creating it twice (ADR-044).

**Wait.** Live status, partner's name and rating, live ETA from the partner's position (ADR-060). The search widens: 10 km for 2 minutes, 20 km to 5 minutes, 35 km to 10 minutes (ADR-023).

**Stay safe.**
- A 4-digit **start code**, said face to face. Work cannot start without it.
- Share the trip by link, SOS, call 112.
- **Chat** with the partner; messages can be reported (ADR-058).
- Share own live location; it lives 2 minutes in Redis and is never stored (ADR-057).

**Control the price.** A final price more than **10%** above the estimate needs the owner's approval (ADR-039). On a fleet job the manager approves *any* rise.

**When things go wrong.**
- Partner late: ask for another one without starting again (ADR-041).
- Report a problem: overcharged, not done, behaviour, damage, asked to pay outside the app, other (ADR-027, ADR-043).
- Cancel, with a recorded reason.

**After the job.** Pay (cash or UPI; only the *partner* can mark it paid, ADR-022), receipt, rating.

**Book ahead.** Two-hour slots between 08:00 and 20:00 India time, from 2 hours to 7 days ahead, at most 3 upcoming (ADR-050). A booking can repeat every week (ADR-061). Matching starts 45 minutes before the slot.

**Sahayak Care.** A membership with 4 call-outs in 365 days, granted by staff. There is **no billing**; covered jobs still cost the normal price for now (ADR-051).

**Privacy.** Download all my data, delete my account.

## 5. What a partner can do

- **Join:** sign up, choose services, upload driving licence and photo ID (tow partners also RC and equipment photo). Staff must approve before work starts (ADR-038). Expired documents turn the partner off duty.
- **Work:** duty switch, offers with a **60-second** countdown (ADR-032), accept or decline, at most **2 jobs at once**.
- **Before accepting:** an offer shows no owner phone, name or exact location (ADR-017).
- **Travel:** navigation hand-off; on Android the position is shared only during an accepted job (ADR-049).
- **Start:** owner's code, refused if the phone's fresh GPS is over 1 km from the pickup (ADR-040).
- **During:** ask for a higher price; towing needs a pickup and a drop photo (ADR-042); fleet jobs may need Proof photos.
- **After:** mark paid, earnings, own average rating (shown from 5 ratings; never the written reviews, ADR-053).
- **Privacy:** export data, delete account (ADR-045).

## 6. What staff can do

Pages at `/admin`: Overview, Dispatch, Matching, Jobs, Reports, Partners, Owners, Pricing, Staff, Audit, plus reported messages and skill requests.

| Area | Who may change it |
|---|---|
| Staff accounts and invites | super admin |
| Jobs: cancel, reassign | super admin, ops, support |
| Partner verification and documents | super admin, ops |
| Suspend or reinstate owners | super admin, ops |
| Reports (disputes) | super admin, ops, support, finance |
| Refund decisions | super admin, finance (recorded, not executed) |
| Base prices | super admin, finance |
| Care memberships | super admin, ops |

- **Alerts:** stuck jobs, high no-match rate, too few partners on duty, areas with demand and no partner (ADR-048), and partners with risky patterns such as cancelling after the work started (ADR-043). Critical ones can go to Slack, Google Chat or Discord without personal data (ADR-047).
- **Every staff action is in an append-only audit log,** in the same transaction (ADR-024).
- **Staff join by a one-time invite** (72 hours) tied to a verified phone (ADR-029).
- **Analytics must be honest:** too little data shows a note instead of a number (ADR-021).

## 7. How the best partner is chosen

1. **Who could:** on duty, verified, has the skill (and equipment for towing), inside the search circle, has room for a job.
2. **Who should:** a score from 0 to 1.

| Part | Weight | Meaning |
|---|---|---|
| Distance | 0.4 | Nearer is better; zero at the edge of the circle |
| Load | 0.2 | Fewer active jobs is better |
| Skill | 0.2 | Exact skill match |
| Rating | 0.2 | Smoothed, so one 5-star review does not beat fifty good ones (prior 3.5, weight 5; ADR-009) |

3. **Offer one at a time:** 60 seconds, then the next. A background worker does this even if the owner closes the app (ADR-032).

**Measured (30 Sep 2026, 60 jobs per arm, test fixture):** with ratings working, **70%** of first offers differ from "nearest only"; with ratings off it is 0%. This shows the engine behaves differently from nearest. It does **not** show that customers get better repairs.

## 8. The life of a job

```
scheduled → requested → matching → assigned → partner_en_route → in_progress → completed
                           ↓            (cancelled is possible until the end)
                     no_match_found (keeps searching for 10 minutes)
```

- Every change writes a history row in the same transaction. Nothing changes silently.
- A **job** is the request; an **assignment** is one attempt with one partner (ADR-004).
- A job never started within 5 minutes is closed by the system and the owner is told (ADR-036). Jobs that have a partner are never auto-cancelled.

## 9. Sahayak Fleet (new, ADR-062)

**The problem.** The fleet pays, the rider is at the roadside, and the bill arrives with no record of time or work.

| Step | What happens |
|---|---|
| 1 | Manager opens Account → Fleet and starts a fleet; gets an 8-character code |
| 2 | Rider types the code and picks **one** vehicle that belongs to the fleet |
| 3 | Rider asks for help as usual. The **server** recognises the fleet vehicle |
| 4 | Manager sees the breakdown live: rider, place typed, problem, mechanic, times |
| 5 | Mechanic wants more than the estimate → only the **manager** can approve |
| 6 | The report: breakdowns, time to accept, start and fix, cost, scooters that stop again, proven and not proven |

- The rider's other vehicles stay private. The manager never sees GPS, the start code or the share link.
- If the fleet has no working manager, the job acts like an ordinary one, so no rider is stranded.
- Up to 500 members; the last manager cannot leave while others remain.
- History downloads as CSV.

## 10. Sahayak Proof (new, ADR-063)

**The idea: "One photo. Two phones. No fake repair."** The rider's phone shows a QR that changes every **30 seconds**. The mechanic's photo must contain the scooter **and** that screen: once before, once after.

| Cheat | What the server answers |
|---|---|
| Photo without the code | No live code found |
| Old photo | Too old |
| Same code again | Already used |
| Code of another job, or of the other step | Wrong job / wrong step |
| Home-made QR | Not made by Sahayak |
| Only the QR, no scooter | Too close (QR over half the picture) |
| Screenshot, or a picture used before | Accepted with a warning; the **manager decides** |

- A fleet job with Proof cannot be completed until both photos count. If photos are impossible, the manager can continue with a reason, and the job stays **NOT PROVEN** for ever.
- Location data inside photos is removed; photos are deleted 90 days after the job.

**Say this honestly.** It proves: the mechanic's camera saw the rider's phone, for this job and this step, about then. It does **not** prove that rider and mechanic are not working together, that a hidden part was fixed, or that the number plate matches. A live video call showing the code is also not stopped.

**Related folder:** [prototype/proof](../prototype/proof/README.md) is the earlier laptop-only prototype. The product version is the one described here.

## 11. Rented vehicle (new, ADR-068)

**The problem.** A renter's bike breaks down; the shop is not on Sahayak, nobody recorded its state at pick-up, and the repair bill is the renter's word against the shop's.

| Step | What happens |
|---|---|
| 1 | Home → **Rented a vehicle?** → pick the vehicle, type the shop's name and number, the return time |
| 2 | Pick-up check: four photos with the camera (plus an odometer photo when a reading is typed), eight items OK or Problem, fuel, odometer; then it locks. Photos open inside the app |
| 3 | Breakdown → **Get breakdown help** opens the normal request with this vehicle picked |
| 4 | **Tell the rental shop**: WhatsApp with the live tracking link, from the renter's own phone |
| 5 | Bills on that vehicle during the rental are listed; the renter marks each one "paid back" |
| 6 | Return check, then a comparison: new problems since pick-up, km driven; then **End rental** |

- A shop that is on Sahayak gives a code instead, which uses the fleet path (section 9).
- It is the renter's own record, not the shop's agreement. Off unless `RENTALS_ENABLED`.

## 12. Notifications

In-app list for everyone, plus phone push through Expo after the transaction commits (ADR-026). Events cover: offer, accepted, on the way, started, completed, cancelled, reassigned, no match, price request and answer, booking starting, new message, skill approved, document expiring, and three for fleet managers (breakdown, price, photo to check). Message text is never put in a notification. **Push has not been proven on a real device.**

## 13. Privacy and safety

| Rule | How |
|---|---|
| Identity comes only from the verified login token | Supabase phone OTP; the server checks the JWT |
| Hide existence | 404 "not found" both when missing and when it belongs to someone else |
| Contact release | Owner's details reach a partner only after they **accept** |
| Documents and photos | Private bucket; 60-second links; staff document views audited |
| Deletion | Rejected documents 90 days; job photos 90 days after the job; account deletion anonymises the row (ADR-025) |
| Live position | Redis only, never saved in the database |
| **Open hole** | Until alembic/0026 is applied, the public key can read and write 20 production tables directly (ADR-064). Fix ready and tested locally, **not applied** |
| API | Security headers, rate limits, API docs hidden in production |

Legal pages exist (`/terms`, `/privacy`, `/delete-account`). They are written from product behaviour and **not reviewed by a lawyer**. See [DPDP-READINESS](DPDP-READINESS.md).

## 14. How it is built

| Part | Technology |
|---|---|
| Backend | FastAPI (async Python), SQLAlchemy, asyncpg |
| Database | PostgreSQL + PostGIS on Supabase; 26 tables now, 31 after the fleet migration |
| Live data | Redis GEO |
| Login | Supabase Auth, phone OTP |
| Website | React, Vite, Tailwind |
| Mobile | Expo / React Native, MapLibre map with OpenFreeMap tiles (no Google fee) |
| Proof photos | zxing-cpp reads the QR; Pillow and numpy process the picture |
| Hosting | Render (API), Supabase |

- **Layers:** `api` (thin) → `services` (rules, transactions) → `repositories` (SQL only).
- **126 API routes plus `/health`.** Every answer has the same envelope; errors use one shared list of codes.
- **Locks:** rows are locked in one order (job → partner → assignment). **0 deadlocks** in every load run.
- **Decisions:** 64 records in [ADR.md](adr/ADR.md). Frontend contract: [HANDOFF-frontend-contract.md](../HANDOFF-frontend-contract.md).

## 15. Tests (run on 1 December 2026)

| Test | Result |
|---|---|
| Backend unit | 821 passed |
| Live checks on the real database, fleet switched off | 23 scripts, all passed (1,147 checks) |
| Public-key access check on production (ADR-064) | **7 of 79**: fails until 0026 is applied |
| Fleet and Proof checks on a **local** database | 119 of 119 |
| Deliberate faults put into the fleet code | 21 of 21 caught (one was missed at first; a check was added) |
| Website | 225 passed. Two earlier full runs each had one slow-machine failure in an unrelated page; both pass alone |
| Mobile | 133 passed |
| Browser, whole fleet job on a local database | Passed; found and fixed 2 display mistakes |

**Load (measured 27 Sep 2026, one worker):** **2 new jobs per second without errors.** At 3 per second errors appear. The limit is database connections, not the matching. Do not quote 10 per second.

## 16. Words to use in the viva

- **Why not just nearest?** Nearest ignores skill, load and rating. We measured that our choice differs in 70% of first offers in a controlled test.
- **Why is the code on the rider's phone?** If it were on the mechanic's phone, the person being checked would hold the check.
- **Why not AI to verify the repair?** We cannot test it well enough to decide a bill. A code match is yes or no.
- **What if the phone is dead?** The manager continues without proof and the record says NOT PROVEN. A rider is never trapped.
- **What if they cheat together?** Proof does not stop that. We say so. The report shows repeated scooters and costs, which a manager can question.
- **What is stored?** Only a SHA-256 of each code, so a database leak shows no usable code.
- **What was hard?** Two people acting at once: two mechanics accepting, cancel against complete, one code in two photos. Each is settled under a row lock and tested by real races.

## 17. What is NOT there (be honest)

**Open security hole:** see section 13. Fix before anything else.

**Not tested**
- Fleet and Proof on **real phones** (sunlight, night, cracked glass). Target before switching Proof on: 16 of 20 photos accepted.
- Fleet and Proof on the production database and on Render's memory.
- Hindi lines were not checked by a fluent reader; the full app is English.
- Mobile push, Android foreground location and the latest mobile build on real devices.

**Not built**
- Fleet and Proof screens in the **mobile app** (website only; mechanics must use the website for these photos).
- Online payment, payouts, invoices, refunds (refund is a note), Care or fleet billing.
- The fleet's own mechanics first, monthly invoice, several fleets per login, sealed evidence file.
- Masked calling, voice, Hindi and Kannada, accident mode, EV or 3-wheeler skills.
- A staging environment.

**Not proven about the business**
- No fleet has paid or signed. There is no measured saving for any fleet.
- The 12 interviews are not confirmed. Do not cite them.
- Only test data is in production: 2 owners, 1 partner, 19 jobs, none of them customers.

## 18. Where to read more

| Topic | File |
|---|---|
| How to put Fleet and Proof live | [RELEASE-FLEET-PROOF.md](RELEASE-FLEET-PROOF.md) |
| Demo and pitch | [DEMO-AND-PITCH.md](DEMO-AND-PITCH.md) |
| Why this direction | [B2B-PIVOT-RESEARCH](B2B-PIVOT-RESEARCH-2026-11-26.md) |
| Deploy settings | [DEPLOYMENT.md](DEPLOYMENT.md) |
| Before real users | [LAUNCH-READINESS](LAUNCH-READINESS-2026-11-21.md) |
| Load test | [load-test-dispatch-concurrency.md](load-test-dispatch-concurrency.md) |
