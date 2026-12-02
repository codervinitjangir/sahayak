# UI plan, part 2: vehicle history, rental handover, service due, mobile manager

**For:** Adarsh (web + mobile). **Written:** 2 December 2026. **Why:** [NEXT-STEPS.md](NEXT-STEPS.md) section 10. **Part 1** (backend, ADR, tests, production switches) is done by the rest of the team; this file is part 2.

**Rule zero (same as before):** the backend decides who may see a vehicle, whether a job is proven and whether service is due. The app only shows what the API says.

**API status:** the shapes below are the **planned** contract. Build against mocks now. When part 1 lands, the final shapes go into `HANDOFF-frontend-contract.md` (new section) and `tests/fixtures/backend-routes.json` is re-exported for both apps. If a final shape differs from this file, the HANDOFF section wins.

## 0. Order

| Order | Task | Needs part 1? | Size |
|---|---|---|---|
| 1 | **U1** Vehicle history (web + mobile) | Item 1 backend (comes first) | Medium |
| 2 | **U3** Service due (web + mobile) | Item 3 backend | Small |
| 3 | **U4** Mobile manager screens (old UI-PLAN M5) | No, endpoints are live | Large |
| 4 | **U2** Rental handover | Item 2 backend, **only after** the 10.4 call gate says yes | Medium |

Also still open from [UI-PLAN-FLEET-PROOF](UI-PLAN-FLEET-PROOF.md): the 375 px / 1280 px check of every fleet page, and the real-phone QR test with the team.

## U1. Vehicle history

**What:** one page per vehicle listing everything that happened to it, newest first.

**Planned API**
- Owner: `GET /vehicles/{id}/history?limit=20&before=<iso>`
- Fleet manager: `GET /fleets/me/vehicles/{id}/history` (member vehicles only; 404 otherwise)

```json
{
  "vehicle": {"id": "…", "vehicle_number": "KA01AB1234", "make": "Honda", "model": "Activa",
              "odometer_km": 18250, "service_interval_km": 3000, "service_due": false},
  "items": [
    {"kind": "repair", "job_id": "…", "service_name": "Puncture", "status": "completed",
     "created_at": "…", "completed_at": "…", "partner_name": "Ravi (Ravi Auto Works)",
     "final_price": 450, "price_approved_by": "fleet_manager",
     "proof": {"state": "proven", "photos": [{"stage": "before", "url": "…"}, {"stage": "after", "url": "…"}]}},
    {"kind": "handover_out", "handover_id": "…", "at": "…", "rider_name": "Arun",
     "proof": {"state": "proven", "photos": [{"stage": "handover_out", "url": "…"}]}}
  ],
  "next_before": "2026-11-20T10:00:00Z"
}
```

`proof.state` is `proven`, `not_proven` (manager continued without photos) or `not_required`. `kind` is `repair`, `handover_out` or `handover_in` (the last two come with U2; show them only if present).

**Web:** from the fleet manager's People tab and job detail, a "History" link per vehicle; a page `/owner/fleet/vehicles/:id`. Also a "History" button on the owner's vehicles page (`OwnerVehiclesPage.tsx`) for their own vehicle.
**Mobile:** owner vehicle screen gets a "History" row; a simple list screen.
**Each row:** date, what (service name or "Handed out" / "Returned"), who, price, and a badge: green "Proven", amber "Not proven", none for not required. Tap opens the photos full size.
**Empty:** "No repairs or hand-overs yet."
**Done when:** list, paging ("Load more" with `next_before`), the three badge states and the empty state have tests with a mocked API.

## U2. Rental handover (check-out and check-in)

**Only after the call gate** (NEXT-STEPS 10.4). Same idea as Proof: the rental owner's photo must contain the rider's live code, so neither side can fake the vehicle's condition.

**Planned API**
- Manager starts: `POST /fleets/me/handovers` `{vehicle_id, member_id, direction: "out" | "in"}` returns `{handover_id, state: "waiting_for_code"}`
- Rider sees open ones: `GET /fleets/me/handovers/open`
- Rider's code: `POST /handovers/{id}/code` returns `{qr, refresh_in}`, exactly like the job Proof code
- Manager's photo: `POST /fleets/me/handovers/{id}/photo` raw JPEG bytes, answer `{accepted, attempt, handover}` like job Proof
- Errors (planned): `HANDOVER_NOT_OPEN`, `HANDOVER_ALREADY_DONE`, plus the existing `PROOF_PHOTO_TOO_LARGE`, `PROOF_TOO_MANY_TRIES`

**Mobile, rider:** reuse `RiderProofCard` (keep-awake, refresh, remove code at once on failure). Text: "Show this to the owner. Hold your phone beside the scooter."
**Mobile + web, manager:** "Hand out" and "Take back" buttons per member. Camera only, never gallery (same rules as `PartnerProofCard`). After "Take back", show the out and in photos side by side.
**Done when:** both directions work against mocks; refused and accepted answers tested.

## U3. Service due

**Planned API**
- `PATCH /vehicles/{id}` accepts `odometer_km` (whole number, can only go up) and `service_interval_km` (500 to 20000, or null to switch off). Error `ODOMETER_WENT_DOWN`.
- `service_due` comes back on the vehicle (in U1's answer, the vehicle list and `/fleets/me/members`).

**Web + mobile:** two optional fields on the vehicle edit form, with the hint "Service every … km". A "Service due" badge on the vehicle card and in the manager's People list. No reminders or push in this task.
**Done when:** form validation and the badge are tested.

## U4. Mobile manager screens (was M5)

Copy the web `FleetPage.tsx` tabs: Live, History, Report, People, and the job detail with price approval, photo review and "continue without proof" (reason required). Endpoints are live: `/fleets/me/jobs`, `/fleets/me/jobs/{id}`, `/fleets/me/report?days=7|30|90`, `/fleets/me/members`. `fleet_*` notifications have no `job_id`: open the fleet screen. Add the U1 "History" link per person once U1 is done.

## How to work

- Branch from `main`, for example `feat/vehicle-history-ui`.
- Mock the API the way `web/tests/components/Fleet.test.tsx` and `mobile/tests/components/fleet-proof.test.tsx` do.
- Follow `docs/DESIGN-SYSTEM.md`; touch targets 48 px; multi-line boxes use `rounded-card`, not `rounded-control`.
- When a part 1 endpoint lands, switch from mocks and re-run both test suites.

## Do not

- Do not compute `service_due`, proof state or who may see a vehicle on the phone.
- Do not allow gallery photos for handover or proof, or keep a QR on screen after a failed refresh.
- Do not show a manager the rider's GPS coordinates or start code.
- Do not put photo or message content into notifications.
