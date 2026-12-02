# Start here: Sahayak Fleet + Sahayak Proof

**Date:** 30 November 2026. One-page summary of all the startup and competition research.
**Status:** proposal, with a **working competition prototype** in [prototype/proof](../prototype/proof/README.md) (run on a laptop only, not yet on real phones). **Update, 1 Dec:** Fleet and Proof are now built in the real product, switched off. See [PRODUCT-GUIDE](PRODUCT-GUIDE.md).

**Nobody can guarantee top 5.** We have not seen the college marking sheet or the other 149 projects.

## 1. The decision in short

| Question | Answer |
|---|---|
| Who do we sell to? | Small city fleets, about 20-200 vehicles (cab, rental, delivery, staff transport) |
| What is the product? | **Sahayak Fleet**: breakdown and accident control room |
| What is the USP? | **Sahayak Proof**: "One photo. Two phones. No fake repair." |
| Why not consumers? | Mentor's feedback, and similar student apps are common |
| Why not insurers first? | The one government tender we read (2020) asked for 10 years of experience. Other insurers may differ |
| Why not a speed box? | Needs hardware, and it is built to reject the insurer's own customer |
| When do we build the full fleet product? | Only if **3 of 10** owners agree to a paid pilot |

A small Proof **prototype** for the competition can be built before that. The full fleet product should wait.

## 2. Why we need something stronger
A plain "find a mechanic" app probably will not stand out. Similar student projects: [VHelp](https://kscst.org.in/spp/49_series/49s_spp/Exhibition_Synopsis/377_49S_BE_1361.pdf) (in Karnataka's own student programme), [Mechanic Setu](https://peerlist.io/mannavlakha/project/mechanic-setu), [FixMyRide](https://www.fueler.io/stranger/fixmyride), [SpotMech](https://www.github.com/minhajputhiyara/spotmech). (Search summaries.)

## 3. How Sahayak Proof works
1. The mechanic sends a price. The manager approves it. **No approval, no work.**
2. The driver's phone shows a QR that changes every 30 seconds.
3. The mechanic takes a photo with **that QR and the vehicle in the same frame**.
4. The server reads the QR. Old, used or missing code: the photo is refused.
5. After the work, a second photo with a new QR.
6. The bill closes and the file is sealed with a SHA-256 hash. **No proof, no closed bill.**
7. If the QR will not scan, the manager decides and the job is marked "not proven". **A stranded driver is never blocked.**

**Why it is good:** easy to show (give a judge the phone: "get a fake repair paid"), no hardware, no AI guess, and it covers a gap in our current app, where the location check is skipped if the mechanic's GPS is old or missing.

### Built today and not built

| Built | Not built |
|---|---|
| Start code; location check (ADR-040); owner approval for a final price above estimate +10% (ADR-039); tow pickup and drop photos (ADR-042); late partner swap (ADR-041); step history | **In the prototype only:** one-time QR, reading it from photos, reuse warning, seal, approval before work. **Nowhere yet:** fleet accounts; own mechanics; accident mode; reports; codes without internet |

The [mock-up](sahayak-fleet/sahayak-fleet-demo.html) is a simulation, and it does not include the QR; the [prototype](../prototype/proof/README.md) does.

## 4. What we tested
Details and limits: [RESULTS.md](evidence/proof-engine/RESULTS.md).

| Test | Result | Verdict |
|---|---|---|
| Read the QR inside a photo (simulated) | 100% when the QR is 15% of photo width; 0 wrong reads in 720 | Build |
| Catch reused photos | 89% on easy images | Warning only, never auto-reject |
| Find nail-gang spots from jobs (simulated) | Works only if several extra punctures at one spot are reported to us | Not now |

**No real phones, breakdown photos or users were tested. Never quote "100%" without saying "simulated".**

## 5. India facts we may quote

| Fact | Say this with it | Source |
|---|---|---|
| 5,636 people died in 2023 in crashes with parked vehicles | "The data does not say how many had broken down" | [MoRTH, Table 1.5](https://morth.gov.in/backend/documents/uploaded/Road-Accident-in-India-2023-Publications.pdf) |
| July 2025: rural ministry's letter listed old photos used instead of live ones for worker attendance | "Not roadside repair, but the same cheat" | [Down To Earth](https://www.downtoearth.org.in/governance/rural-ministry-backtracks-on-digital-first-attendance-system-for-mgnregs-workers-after-misuse-and-manipulation-instances) |
| 22 May 2026: Supreme Court upheld the rule that electronic-evidence certificates must state the hash | "Our file is not court-approved" | [LiveLaw](https://www.livelaw.in/top-stories/supreme-court-rejects-challenge-to-s634-bsa-mandating-hash-value-disclosure-for-electronic-evidence-535950) |
| July 2026: Bengaluru police arrested two puncture-shop men over nails on the road | "Accused, not convicted" | [Siasat](https://www.siasat.com/jalahalli-police-arrest-two-for-scattering-nails-on-road-3515891/) |

## 6. Weak points: say them before judges do
- **No single part is unique.** [Vashix](https://vashix.com/) verifies photos; [SafeQod](https://www.taqt.com/products/safeqod) uses changing QR codes; [FleetWorks](https://fleetworks.in/) has approval before work.
- **Say "we have not found", never "first in the world".** Only one search each for products and patents.
- **It can be beaten** if the driver and mechanic cheat together, or by a prepared photo editor. A photo cannot prove a hidden repair.
- **Not a moat.** A rival could copy it.
- **Fake bills in Indian fleets are unproven.** We found no independent numbers.
- **Zero real users.** This is the biggest gap.
- **Mechanics may refuse** the extra steps. We must measure it.
- **Driver with no internet** is the hardest technical part and is not solved yet.

## 7. Next 4 weeks

| When | Do | Target |
|---|---|---|
| Days 1-3 | Get the marking sheet and dates; meet the college transport office | 1 meeting |
| Days 1-7 | Owner talks with the [script](sahayak-fleet/OWNER-INTERVIEW-SCRIPT.md) | 10 talks, names and dates kept |
| Week 2 | Test the Proof prototype on real phones: sunlight, night, rain, cracked screen | 200 photos, 90% read within 2 tries |
| Week 3 | Campus drills: 20 honest, 10 cheating | Catch rate, false refusals, seconds added |
| Week 4 | Real breakdowns or workshop visits | 3-5 real jobs |
| Last week | Freeze code, practise, record an offline video | Demo practised 20 times |

Drills are drills: never call them real breakdowns. The dates must move to fit the real competition date.

## 8. Open questions for the team
- [ ] Do we confirm Sahayak Proof as the USP?
- [ ] College marking sheet, rounds and dates?
- [ ] Did the 12 interviews in `docs/interview-notes/` really happen? **Do not cite them** until we can give names and dates.
- [ ] Did the college apply to KSCST's student programme? The [official last date](https://www.kscst.org.in/spp/50_series/50S_SPP_Poster_Proposal_Format_Guidelines/02_SPP_50_Series_Guidelines_for_submission_of_project_proposals.pdf) was 30 November 2026, 5 PM. Ask if it is extended.
- [ ] A lawyer's view on the accident file and the hash certificate?

## 9. All files

| File | What is in it |
|---|---|
| [TOP-5-PLAN-2026-11-30.md](TOP-5-PLAN-2026-11-30.md) | Full plan: idea scores, rivals, judge criteria, 5-minute demo, build steps, hard questions |
| [prototype/proof/README.md](../prototype/proof/README.md) | The working prototype: how to run, demo, limits |
| [RESULTS.md](evidence/proof-engine/RESULTS.md) | Test results; the 3 test scripts are in the same folder |
| [B2B-PIVOT-RESEARCH-2026-11-26.md](B2B-PIVOT-RESEARCH-2026-11-26.md) | Insurers, fleets, speed box, law, rivals, corrections |
| [OWNER-INTERVIEW-SCRIPT.md](sahayak-fleet/OWNER-INTERVIEW-SCRIPT.md) | Interview questions and score sheet |
| [sahayak-fleet-demo.html](sahayak-fleet/sahayak-fleet-demo.html) | Clickable mock-up |
| [2026-11-21-competitors.md](research/2026-11-21-competitors.md) | Competitors |
| [2026-11-21-roadside-app-failures.md](research/2026-11-21-roadside-app-failures.md) | Why similar apps failed |
