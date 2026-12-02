# UI plan: Fleet and Proof on mobile, plus web polish

**For:** the frontend teammate. **Written:** 2 December 2026. **Backend:** done and live behind switches (ADR-062, ADR-063). Every endpoint, field and error code is in [HANDOFF-frontend-contract.md](../HANDOFF-frontend-contract.md) section 32. What the product does: [PRODUCT-GUIDE.md](PRODUCT-GUIDE.md) sections 9 and 10.

**Rule zero:** the backend decides everything (who is a manager, which job is a fleet job, whether a photo counts). The app only shows what the API says. Never compute these on the phone.

## 0. Priorities if time is short

| Order | Task | Why |
|---|---|---|
| 1 | **M3** mechanic proof photo in the app | Today mechanics must open the website for these photos |
| 2 | **M2** rider live code in the app | The rider is already in the app while waiting |
| 3 | **W1** demo polish on the web | The final demo runs on the web |
| 4 | **M1, M4** fleet join and price wording | Smaller |
| 5 | **M5** manager screens in the app | The web manager screen already works; big job |

The demo **does not need** any mobile task. Do W1 first if the demo is in less than 3 days.

## 1. Mobile tasks (Expo app, `mobile/`)

**Status 2026-12-02:** M1 to M4 are built (`FleetModal.tsx`, `RiderProofCard.tsx`, `PartnerProofCard.tsx`, the two safeguards files; tests in `mobile/tests/components/fleet-proof.test.tsx`). Not yet tried on a real phone. M5 is not built. W2's `rounded-control` sweep and W3's staff proof panel (dispute detail) are done; the 375 px / 1280 px check and the real-phone QR test are still open.

Common to all: hide everything when `GET /fleets/me` returns `enabled: false`. Add the new error codes to the message map. Follow `docs/DESIGN-SYSTEM.md`. Minimum touch target 48 px. English text plus the Hindi line already used on the web.

### M1. Join a fleet (owner Account tab)

- **Where:** `src/features/account/screens/AccountTab.tsx`, a "Fleet" row like the web `FleetLink.tsx`.
- **Screen:** code box (accept small letters, spaces and a dash), vehicle picker from the owner's vehicles, "Join fleet". Text under it: *"Your manager will see breakdowns of this vehicle only: your name, phone, the address you type, the price and the photos."*
- **After joining:** "You ride for {fleet}", change vehicle (`PUT /fleets/me/vehicle`), "Leave fleet" with a confirm.
- **Errors:** `FLEET_CODE_INVALID` "No fleet has this code"; `FLEET_ALREADY_MEMBER`; `FLEET_FULL`; `VEHICLE_NOT_FOUND`.
- **Start a fleet:** manager-only actions are fine on the web; a link "Manage your fleet on the website" is enough here.
- **Done when:** join, change vehicle and leave work against the API; tests for each error message.

### M2. Rider's live code (owner job screen)

- **Where:** the owner's active job view (`OwnerHelpFlowScreen.tsx`, next to `OwnerJobSafeguards`).
- **Show only when** `GET /jobs/{id}/proof` says `required: true` and `can_send_now: true`. Poll proof every 5 s while the job is live.
- **Code:** `POST /jobs/{id}/proof/code` returns `{stage, qr, refresh_in}`. `qr` is a PNG data URI: show it in `<Image>` at least 260 px wide, white background, no blur. Ask again after `refresh_in` seconds. **If the call fails, remove the old code at once** (an old code makes the mechanic's photo fail) and show *"No connection. Trying again."*
- **While the code shows:** keep the screen awake (add `expo-keep-awake`) and tell the rider to turn brightness up. Do not change the brightness from code.
- **Text:** "Show this to the mechanic. Hold your phone beside the scooter for the {before/after} photo." and *"It changes every 30 seconds. Never send a screenshot of it."*
- **States:** `proven` "Both photos are done. You can put your phone away."; `override_at` set "Your manager is continuing without photos."; before work starts, the after code is not open yet.
- **Done when:** the code refreshes, disappears on failure, and the screen stays on; component tests with a mocked API.

### M3. Mechanic's proof photo (partner Active Job)

- **Where:** `src/features/partner/screens/ActiveJobScreen.tsx`, a card above `PartnerJobSafeguards`.
- **Show when** proof `required` and `next_stage` is set. Label: "Fleet job: {fleet_name}", two steps with ticks (Before, After).
- **Camera:** `expo-image-picker` `launchCameraAsync` (already installed). **Camera only, never the gallery.** Quality about 0.8, longest side about 2000 px.
- **Send:** `POST /jobs/{id}/proof/photos/{stage}` with the **raw bytes**, `Content-Type: image/jpeg`, not JSON or base64. Send immediately: the code lives 30 s plus 45 s.
- **Answer:** `{accepted, attempt, proof}`. Refused is HTTP 200 with `accepted: false`; show `attempt.message` in red (e.g. "Too close. Step back so the vehicle is in the photo too.") and the button again. Accepted with `attempt.warnings` shows "Photo received. The fleet manager will look at it."
- **Errors:** 413 `PROOF_PHOTO_TOO_LARGE`, 409 `PROOF_TOO_MANY_TRIES` "Call the fleet manager", 409 `PROOF_NOT_OPEN`.
- **Complete:** 409 `PROOF_REQUIRED` on "Mark complete" shows the server message; do not hide the button.
- **Done when:** a real photo of a real phone screen is accepted on a test job; tests for refused, accepted and warning answers.
- **Needs a new APK build?** No new native module: image-picker is already in the build.

### M4. Price wording on fleet jobs

- `GET /jobs/{id}/safeguards` has `price_decided_by: "owner" | "fleet_manager"`.
- **Rider:** when `fleet_manager`, no Approve/Reject buttons; show "Your fleet manager decides this price." Estimate line: "anything above it needs your fleet manager's approval" (not "10%").
- **Partner:** button "Ask fleet manager to approve"; hint "You can charge up to ₹{estimate} without asking."
- **Files:** `src/components/ui/OwnerJobSafeguards.tsx`, `src/features/partner/components/PartnerJobSafeguards.tsx`. The web version is `web/src/components/JobSafeguards.tsx`.

### M5. Manager screens (optional, large)

Copy the web `FleetPage.tsx` tabs: Live, History, Report, People, and a job detail with price approval, photo review and "continue without proof" (reason required). Endpoints: `/fleets/me/jobs`, `/fleets/me/jobs/{id}`, `/fleets/me/report?days=7|30|90`, `/fleets/me/members`. Notifications `fleet_*` have no `job_id`: open the fleet screen.

## 2. Web tasks (`web/`)

### W1. Demo polish (do first)

- [x] Home page: one line under the hero for fleets, linking to `/owner/fleet` when signed in.
- [x] `/owner/fleet` empty state: a short "How it works" (3 steps with icons) instead of plain text.
- [x] Fleet report: a small bar or dot chart of "fixed in" times per day. Keep the counts beside it; show "—" when there is no data.
- [x] Proof photos in the manager view: a bigger preview (tap to open full size).
- [ ] Check every fleet page at 375 px and 1280 px wide; no sideways scrolling.
- [ ] Rider's QR: test on a real phone at full brightness. If it fails to scan, make it larger, not denser.

### W2. Known small issues

- Several old boxes use `rounded-control` (999 px) on text that wraps to two lines, which looks like a stretched pill. Fixed on the job pages; search for `rounded-control` on any `div` or `p` with more than one line and use `rounded-card`.
- The landing page and admin console do not mention Fleet at all.
- Hindi lines were never checked by a fluent reader.

### W3. Admin (optional)

Staff can open any job's proof through `GET /jobs/{id}/proof` (`viewer: "staff"`). A small "Proof" panel on the admin job detail would help support.

## 3. How to work

```powershell
cd web; npm test
```
```powershell
cd mobile; npm test
```

- Branch from `main` after PR #8 is merged, for example `feat/fleet-mobile`.
- Mock the API in tests the way `web/tests/components/Fleet.test.tsx` does.
- After any route change on the backend, re-export `tests/fixtures/backend-routes.json` for both apps.
- To try it locally, the backend needs `FLEET_ENABLED=true` and `FLEET_PROOF_ENABLED=true` in `backend/.env`.
- On a phone test, write down how many photos were accepted out of 20 and in what light. That number decides when Proof is switched on in production (needed: 16 of 20).

## 4. Do not

- Do not let the app decide fleet membership, price limits or proof results.
- Do not allow gallery photos for proof, or keep a QR on screen after a failed refresh.
- Do not show a manager GPS coordinates, the start code or the share link; the API does not send them, so do not add them.
- Do not put message or photo content into notifications.
