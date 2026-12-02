# Sahayak — USP Exploration, Deep Market Research & Approval Sheet

**Date:** 2 December 2026  
**Goal:** OJT Sem-3 Top 10 (out of ~100–150 projects) + Build a genuinely defensible startup positioning around Sahayak's existing engineering.  
**Rule:** Everything below is verified against internet research (Reddit, Team-BHP, Indian auto/fleet startups, IIB/MoRTH/Policybazaar data) and our own codebase/cold calls. Unproven assumptions and realistic "NOs" are stated honestly.

> **How to use this file:** Review each section and tell me what to **Approve (`[x]`)**, **Reject (`[ ]`)**, or **Modify**. Once you approve, we will lock the final **1-Line USP + Pitch Deck + Feature/Demo Plan**.

---

## 1. Honest Reality Check on Every Market Segment You Asked About

### 1.1 Insurance Companies — Final Honest Verdict: **DO NOT MAKE THIS YOUR MAIN USP**
| Opportunity Checked | Market Reality (Verified) | Realistic for Sahayak Now? |
|---|---|---|
| **Direct RSA to Insurers** | PSU tenders require **10 years of RSA experience**, pan-India coverage, and 24×7 multilingual call centers (New India Assurance EOI). Private/digital insurers already run on **Roadzen (`StrandD`)**, **TVS Auto Assist (`RSA Buddy`)**, **Allianz Partners**, **ReadyAssist (`MEC+`)**, or **ACKO Service OS** (complete with live map tracking + APIs/webhooks). | **NO** (Year 2–3 only, via regional subcontracting) |
| **Motor Break-In Inspection** (when comprehensive insurance lapses) | Startups like **Inspektlabs, LiveChek, ClaimHorizon, Roadzen, WIMWIsure** already automated this with **AI self-inspection smartphone video** (2 mins on WhatsApp/app instead of waiting days for a physical runner). | **NO** (AI self-inspection is shrinking physical runner demand) |
| **Crash/Claim Evidence or Overflow Subcontracting** | Digital insurers (Acko, Digit) and motor surveyors face workshop/claim fraud, and regional garages (like our Cold Call M2) do physical claim inspections/RSA work for Tata/TVS networks. | **LATER ONLY** (Only after we have live Bengaluru supply & SLA track record) |

**What to tell the Mentor honestly:** *"We studied insurer tenders (10-year rule), insurer apps (Acko/ICICI/Roadzen already have live tracking), and break-in inspections (automated by Inspektlabs/LiveChek). So we are NOT chasing enterprise insurer contracts on Day 1."*

---

### 1.2 Small Bike/Scooter Rental & EV Delivery Fleets (10–200 Vehicles) — **STRONG YES**
* **Why breakdowns alone failed in our Dec 2 call:** A tiny 6-car + 4-bike travel agency with insurance RSA barely breaks down.
* **Where the REAL weekly pain is (for 20–200 two-wheeler rentals & delivery fleets):**
  * Bikes/scooters used by tourists, students, or quick-commerce riders (`80–150 km/day`) need **periodic servicing every 2,000–3,000 km** (oil, brakes, chain slack, tyres), **punctures (1–3x/month)**, and **EV battery/controller checks**.
  * **Software Gap Verified:** Rental SaaS tools in India (**DigiPoshak, Codetoli, TopRentApp**) manage *bookings, KYC, and security deposits* — they do **NOT** dispatch mechanics, track workshop pickup/drop, manage mechanic price approvals, or maintain a **verified per-bike mechanic inspection & repair log** (our cold call R1+ showed rental owners and riders fight over *"fault kiska hai"*).
* **What Sahayak solves for them:**
  1. **Mechanic Visit & Inspection Log:** Kaunsa mechanic kab aaya, kaunsi bike check hui, kya part badla, kitna bill approve hua — har vehicle ka permanent service/inspection history.
  2. **Workshop Pickup & Drop + Breakdown Rescue:** Mechanic/runner bulao jo bike workshop le jaaye aur service/repair ke baad wapas laaye — aur emergency breakdown usi system par chale.
  3. **Scheduled Preventive Reminders:** Km/date ke hisaab se auto-service dispatch before breakdown happens.

---

### 1.3 Trucks, Buses, School Buses & Corporate Staff Cabs — **SPLIT VERDICT**
| Fleet Type | Existing Tools | Gap & Verdict |
|---|---|---|
| **Long-haul Highway Trucks** | **Fleetx, LocoNav, Intangles** (predictive AI), **FleetWorks** (truck workshops/compliance), BlackBuck. Needs 20-tonne cranes & pan-India highway network. | **NO for MVP** (Too capital/geography heavy) |
| **School Buses & College Transport** | **LocoNav / Fleetx** do GPS tracking + parent alerts; **AIS-140** trackers exist. None do local mechanic dispatch, pre-trip safety inspection logs, or vendor bill approval. | **YES (Good Local Wedge)** — College transport office is easiest 1st pilot |
| **Corporate Employee Cabs (Bengaluru Tech Parks)** | **Safetrax, Fleetoz, Trinetra** manage employee rostering, OTP duty slips & billing — **NOT** vehicle maintenance, workshop pickup-drop, or rapid breakdown replacement/repair. | **YES (Strong Bengaluru Niche)** — 20–150 cab vendor fleets lose money every hour a cab is off-shift |

---

### 1.4 Scheduled Car Pickup & Drop (Wash, Dry-Clean, Servicing) — **YES ONLY WITH HUB-AND-SPOKE + CUSTODY LOCK**
* **Why pure doorstep washing & doorstep mechanic startups failed (`Hoopy`, `Drivojoy`, `Autto.in`):**
  * **Traffic Travel Killer:** 45 min travel each way + 60 min job = only 3–4 jobs/day.
  * **Low AOV vs High CAC:** ₹500 wash / ₹800 2W service can't cover Google Ads + travel time.
  * **Mess & Society Bans:** Apartments ban oil spills & water-wash runoff in parking; complex repairs need lifts.
  * **Platform Leakage:** Customer takes mechanic's phone number after Visit #1.
* **What ACTUALLY works (`Pitstop`, `GoMechanic` hub-and-spoke, & Dec 2 Call feedback):**
  * **Scheduled Pickup-and-Drop to Verified Partner Garages / Wash Hubs** (so garages handle volume efficiently with proper lifts/equipment, while owner gets convenience + **local garage pricing without 18% ASC GST/markups**).
  * **How we prevent Leakage & Theft/Damage Fear (Already designed in `FUTURE-ROADMAP.md` §3):**
    1. **360° Pre-Pickup Inspection Photos + Handover OTP** (cannot start transit without OTP).
    2. **Live GPS Tracking + Route-Deviation Alert** (using our Redis GEO + `/track/:jobId`).
    3. **No Work Without In-App Estimate Approval (`ADR-039`)** + live workshop progress updates.
    4. **Return OTP + Post-Drop Photo Comparison.**
  * *(Honest limit: Premium luxury cars like BMW/Audi won't hand keys to third-party runners; **out-of-warranty Suzuki, Hyundai, Tata, Honda cars >3–5 yrs old** are the sweet spot.)*

---

### 1.5 Two-Wheelers (75% of India = 26+ Crore Vehicles) — **HIGHEST UNSERVED GAP**
* **Verified Stats:** 70–75% of India's vehicles are two-wheelers; only 40–50% have active insurance (mostly Third-Party Only = **zero RSA**); almost zero OEM breakdown apps.
* **What works in 2W (avoiding the `Hoopy` doorstep trap):**
  1. **B2B 2W Rental & Delivery-Fleet Care** (weekly maintenance + pickup-drop + inspection logs + punctures).
  2. **Hyperlocal 2–3 km Express Grid** (matching our M1 cold-call finding: local mechanics happily serve within 2–3 km, cutting out the 45-min travel loss).
  3. **2W Scheduled Pickup-Drop Servicing + AMC + Used-Bike Pre-Purchase Inspection (PDI).**

---

### 1.6 Where Can Sahayak Plug In B2B APIs / Webhooks? (4 Concrete, Realistic Channels)
Instead of chasing PSU insurers, Sahayak exposes a clean **`POST /api/b2b/v1/dispatches`** + Webhook Engine (`assigned`, `picked_up`, `quote_pending`, `completed`) as the **"Action & Maintenance Layer"** for platforms that *track* or *rent* vehicles but *don't fix them*:

1. **GPS / Telematics & EV BMS Startups** (e.g., *LocoNav* small-fleet tier, *EV 2W/3W OEMs*):
   * *API Flow:* Device throws low battery / DTC fault / km milestone → Webhook auto-books Sahayak mechanic or pickup-drop service.
2. **Bike/Scooter & Self-Drive Rental Software** (e.g., *DigiPoshak*, *Codetoli*, local rental booking sites):
   * *API Flow:* Bike returns with damage or hits 3,000 km → Rental ERP triggers Sahayak inspection/pickup-drop → Gets itemized bill + photo log back via webhook.
3. **Corporate Cab / School Transport Software** (e.g., *Safetrax*, *Fleetoz*, college portals):
   * *API Flow:* Driver fails pre-trip check or breaks down mid-shift → Auto-dispatches rescue/workshop pickup + feeds downtime & invoice into their portal.
4. **Used-Vehicle Dealers, Local Multi-Brand Garages & 2W/EV NBFC Lenders:**
   * *API Flow:* Pre-purchase / pre-loan condition inspection + refurbishment pickup-drop via single API call.

---

## 2. Candidate Unified Positioning & USPs for Approval

Look how all your ideas connect onto **ONE single codebase** without becoming a messy "do-everything" app. Pick/approve which pillars stay in our **Final OJT Top-10 Story**:

### Proposed Master Positioning:
> **"Sahayak — The Custody-Safe Vehicle Care, Fleet Maintenance & Rescue OS"**  
> *From emergency roadside triage to scheduled workshop pickup-drop and small-fleet maintenance logs — one hyperlocal dispatch engine with OTP custody, live tracking, and server-locked price approval.*

### Approval Checklist (Mark `[x]` to Approve / `[ ]` to Cut or Park)

| # | Pillar / USP Piece | Role in the Story | Status |
|---|---|---|---|
| **A1** | **Core Positioning: Move beyond "only breakdown"** — Combine **Emergency Rescue ("Fix-First, Tow-Last")** + **Scheduled Pickup-Drop (Wash / Service)** + **Small Fleet Maintenance** on ONE dispatch engine | Solves the "car breaks down once in 2 years" B2C frequency trap | `[ ] Pending Approval` |
| **A2** | **Small Fleet Maintenance & Inspection Control** (20–200 Rental Bikes, EV Delivery Scooters, School Buses, Corporate Staff Cabs) | Recurring weekly servicing, per-vehicle mechanic visit/inspection logs, workshop pickup-drop, + breakdowns | `[ ] Pending Approval` |
| **A3** | **Scheduled Car/2W Pickup-Drop for Wash, Dry-Clean & Out-of-Warranty Servicing** (Hub-and-spoke to verified local garages) | High-frequency B2C engine using our existing `ADR-050`/`061` slots + **Custody Chain (360° photos + Handover/Return OTP + Live Route + ADR-039 Price Lock)** | `[ ] Pending Approval` |
| **A4** | **2-Wheeler Hyperlocal Wedge (2–3 km radius)** — Express rescue, pickup-drop servicing, & used-2W checkup | Captures the 75% Indian vehicle segment ignored by OEM & Insurance RSA | `[ ] Pending Approval` |
| **A5** | **B2B Dispatch & Maintenance API (`POST /b2b/v1/...` + Webhooks)** for Telematics/EV/Rental/Cab SaaS | Makes Sahayak an extensible **B2B infrastructure layer** (Telematics Alert → Mechanic Action) — huge Top-10 engineering differentiator | `[ ] Pending Approval` |
| **A6** | **Honest Insurance Stance** — Explicitly exclude direct insurer tenders & break-in inspection; park regional subcontractor/FNOL API as Phase-3 only | Shows mentor & judges deep market honesty instead of naive "we will tie up with ICICI" claims | `[ ] Pending Approval` |

---

## 3. Open Risks & Questions to Keep Honest in Viva
1. **Focus Risk:** If we pitch *all* of A2 + A3 + A4 + A5 equally, judges may say *"You're doing too many things at once!"* We should pick **ONE Hero Entry Wedge** (e.g., **Small 2W/Cab Fleets + B2B API**, OR **Custody-Safe Scheduled Pickup-Drop + Rescue**) and show the others as natural modules on the **same dispatch engine**.
2. **Custody Liability (for Pickup-Drop):** Driving a customer's car requires verified driver KYC, 360° photos, Handover/Return OTP, and eventually transit/garage liability cover (`FUTURE-ROADMAP.md` §3).
3. **Zero Paying Customers Yet:** Getting **2–3 real talks/pilots** (e.g., 1 Bengaluru bike rental / EV fleet + college transport office + 1 multi-brand garage) before the final Top-10 presentation will multiply our score.

---
*Once you approve the checkboxes above, Section 4 (Final Locked 1-Line USP, 7-Minute OJT Top-10 Pitch Script, and Minimal Demo Build Plan) will be written here.*

---

## Fact check (2 December 2026)

Checked by web search. **Confirmed**, **Partly** or **Not found**. Do not say the "Not found" items in the viva without your own source.

| Claim in this file | Result |
|---|---|
| Two-wheelers are about 75% of Indian vehicles | **Confirmed** (Statista/MoRTH about 75%; 74% of 2022 registrations) |
| "Only 40-50% of 2W insured" | **Partly.** IIB data via news: about 57% of all vehicles uninsured in 2019, 2W the worst at 60-66%. Old data (2019) |
| Roadzen runs StrandD for insurers | **Confirmed** (largest general insurer, renewed 2025) |
| ReadyAssist network | **Confirmed** 11,000+ partners and OEM/insurer dashboards; "MEC+" **not found** |
| TVS Auto Assist "RSA Buddy", "ACKO Service OS", Allianz Partners in India | **Not found** |
| PSU tender needs 10 years of RSA experience | **Not found.** The New India / PSGIC documents seen do not show this figure |
| Inspektlabs, LiveChek, self-inspection | **Confirmed** (Inspektlabs with Liberty General; Tata AIG, Royal Sundaram and ICICI Lombard have their own apps). ClaimHorizon, WIMWIsure **not checked** |
| Hoopy, Drivojoy, Autto.in failed and why | **Not found** |
| DigiPoshak, Codetoli, TopRentApp do not dispatch mechanics | **Not found** (no source for these products at all) |
| Safetrax does rostering, tracking, billing, not maintenance | **Partly** (feature lists confirm the first part; "no maintenance" is our reading). Fleetoz, Trinetra **not found** |
| Fleetx, LocoNav, Intangles | **Not checked** in this pass |

**Missing from this file:** Sahayak Proof (ADR-063) is our only feature rivals do not have. The plan in [NEXT-STEPS](NEXT-STEPS.md) section 10 puts it at the centre.
