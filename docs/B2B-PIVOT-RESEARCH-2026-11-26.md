# Sahayak — B2B Pivot & Crash-Data Device: Honest Research Report

**Date:** 26 November 2026
**Trigger:** OCT head-mentor viva feedback (26 Nov 2026)
**Question:** Should Sahayak move from B2C roadside assistance (RSA) to B2B (insurers, then fleets and rentals)? And is a crash/speed recording device for insurers a real startup?
**Method:** Desk research only. I read in full **one** insurer tender (New India Assurance, 2020) and a few company pages. Everything else (filings, regulations, court rulings, press) was read as **search summaries, not the original documents**. Team-BHP was searched. Reddit blocks our search tool, a Play Store review search returned nothing useful, GitHub got one weak search, Quora returned nothing, and Wikipedia was not studied. **No customer or insurer has been interviewed for this report yet.** Every conclusion below is a hypothesis until step 1 of the 90-day plan is done.

> **How to read this.** Each claim is marked as one of:
> **[Verified]**: read in a primary document (tender, filing, regulation, judgment).
> **[Reported]**: from press or a company's own marketing; probably true but not independently checked.
> **[My judgment]**: my reasoning or opinion, not a fact.
> **[Unknown]**: I looked and could not find it.

---

> **Newer, for the college competition:** [TOP-5-PLAN-2026-11-30.md](TOP-5-PLAN-2026-11-30.md) adds Sahayak Proof (a one-time QR inside the repair photo), test results and the demo plan.

## CORRECTIONS (30 November 2026): read this first

The 26 November version contained mistakes. They are fixed below; do not quote the old wording.

1. **"No competitor publishes arrival times" was wrong.** ReadyAssist publishes under 60 minutes in city limits, OnRoads targets 29 minutes, Global Assure advertised 30 minutes in select cities, RoadResQ360 says 30-40. A guaranteed arrival time is **not** a USP. I had not checked it.
2. **"Incumbents admit their weak spots" was overstated.** That was one Crossroads blog post, not TVS, Allianz or the others.
3. **"Most connected cars have SOS" was unsupported.** No source gave a share.
4. **Maruti's "free RSA during warranty"** was not confirmed; its page names no free period.
5. **The 10-year rule is from one government insurer's 2020 tender.** Private and digital insurers may differ. A 2024 New India listing exists that I have not read.
6. **OnRoads' fleet plan covers privately registered cars only.** It excludes taxis, goods vehicles, two- and three-wheelers, so it does not compete for those fleets.
7. **The evidence pack's GPS trace does not exist today.** Live location is in Redis only; no location history is stored. It would have to be built.
8. **The interview notes must be confirmed before use.** I presented them as evidence after reading only part of them. They read like product text (they cite our own code names) and I cannot tell whether these conversations happened. **Do not cite them in a viva unless the team can name who was interviewed and when.**

## FINAL DECISION (30 November 2026): what to build

**Product: Sahayak Fleet.** A breakdown and accident control room for small commercial fleets (about 20-200 vehicles) in one city.

**USP: "Your own mechanics. No approval, no work. No proof, no closed bill."**

The fleet brings the mechanics it already trusts; Sahayak adds live dispatch, price approval and proof. Our open partner network is only the backup.

### Why this one
- **It answers the mentor's objection.** We do not need to onboard a city of mechanics before the first sale.
- **Much of it is built.** The server already refuses a final price over estimate +10% without approval (ADR-039), refuses a start code when the partner's fresh GPS fix is over 1 km from the pickup (ADR-040), handles no-shows (ADR-041) and forces before/after photos on tows (ADR-042).
- **It leaves room for the mentor's accident idea** without hardware (accident mode, below).

### Nearest rivals (from their own web pages; "not shown" is not proof of absence)

| | Live breakdown | Fleet's own mechanics | Approval before work | Proof of work |
|---|---|---|---|---|
| FleetWorks (trucks) | Yes | Not stated | **Yes** | Repair photos; no OTP shown |
| Indicosmic (insurers, OEMs, dealers) | Yes | **Yes, for the client** | Not shown | Provider GPS only |
| AutoRef (bill audit) | Not shown | Any garage's bills | Estimate check | Bill photos |
| Fleetx work orders | Not shown | Not shown | Not shown | Not shown |
| Battwheels (EV) | Yes | Not shown | Not shown | Events logged |
| ReadyAssist, OnRoads | Yes | Own network | Not shown | Not shown |
| **Sahayak Fleet** | Built | **To build** | Partly built | Partly built |

**Honest limit:** every single piece exists somewhere. The combination, for small city fleets, is the wedge. It is **not a moat**; FleetWorks could copy it. Long-term strength would be the repair and price history we collect.

### Build order
1. **Fleet account:** company, manager and driver roles, company vehicles.
2. **Own mechanics:** manager adds mechanics by phone. Jobs go to them first, then the Sahayak network if nobody accepts. A mechanic must be able to work from a link, without installing an app. They need a separate "trusted by this fleet" status, because today partners cannot be verified without approved documents.
3. **Manager approval:** send price approvals to the manager, approve *before* work starts, and require photos on every fleet job, not only tows.
4. **Report:** a PDF per job and a monthly cost-per-vehicle report.
5. **Accident mode (a button, not automatic detection):** guided photos, time and place, driver documents, manager alert, tow request, sealed PDF (file hash stored). Photos are deleted 90 days after the job today, so accident files need a longer, stated retention period.

**Do not build now:** hardware, automatic crash detection, insurer APIs, free-if-late guarantees, EV charging, trucks on highways.

### Test before coding
Show a clickable mock-up to 10 fleet owners. Build only if **at least 3 agree to a paid pilot**. Ask: how many breakdowns last month, who paid, was the bill ever wrong, would they approve repairs on a phone? I found **no independent data** on fake or inflated repair bills in Indian fleets, so this pain is an assumption until they confirm it. If they say bills are not a problem, this USP is wrong.

---

## 0. One-page summary

| Idea | Possible? | Verdict |
|---|---|---|
| Sell RSA **directly to insurers** | **Not now** | Insurer tenders want 10 years' RSA experience, a pan-India footprint and call centres. You also have to quote a price per policy that stays fixed for up to 3 years. The way in is as a regional service provider under the incumbents. |
| Sell RSA to **fleets / rentals in one city** | **Yes** | The most realistic first paying B2B customer. Sell control of repair cost and proof (see Final Decision), not arrival time. |
| RSA for **cars that insurers and OEMs exclude** (cars over 5 years old, used cars) via used-car platforms and dealers | **Possible, worth testing** | Insurers usually refuse RSA on cars over 5 years old, and OEM cover ends with the warranty. Used-car platforms (Cars24 CARE+, Spinny) already bundle RSA, so someone is buying it. |
| **EV fleets** and EV-specific RSA | **Possible, strong tailwind** | Quick-commerce EV fleets run into the tens of thousands (Yulu ~45k, Zypp ~20k). A government plan for EV RSA hubs on expressways has been reported. |
| **Build our own crash/speed recorder hardware** | **No** | It already exists: built-in car connectivity, JioMotive OBD (~₹5k), Netradyne, Intangles, Cambridge Mobile Telematics. It's also hardware-heavy and needs certification. |
| Use speed data so insurers can **deny claims** ("110 in a 100 zone = no cover") | **No** | Overspeeding is not a standard exclusion in Indian motor policies. Courts require the breach to have *caused* the loss. Third-party claims must be paid regardless. |
| **Phone-based crash detection** → automatic dispatch + **claim evidence pack** | **Yes** | This joins our dispatch network to the insurer story with no hardware. Its job is faster help and faster, cleaner claims, not denials. |

**What to tell the mentor:**
"Yes to B2B. Fleets first, because they can buy today. We reach insurers through the existing RSA companies until we have a track record. Crash data comes through the phone and is used for fast help and faster claims, not for denying claims."

---

## 1. The mentor's claims, checked one by one

| Mentor said | Finding | Status |
|---|---|---|
| "B2C won't work, the market is already served" | Largely right. Incumbents cover insurers, OEMs and fleets (§2). Even ReadyAssist went the other way, B2B → B2C, raising $5M to build a consumer product. So B2C isn't automatically wrong, but it's the harder road for a team without money for marketing. | Mostly right |
| "NHAI already does this" | Partly wrong. NHAI 1033 is an **incident-management** line: ambulances, patrol vehicles and 20-tonne cranes to *clear* national highways. It does not fix your battery in a city, and I found no evidence that towing to a garage is free. The MoRTH SOP deploys vehicles by stretch length (two of each type per 111–160 km), not "every 50 km". | Partly wrong |
| "Every car has company support now" | Partly right. Hyundai, Tata, Maruti and Toyota offer RSA, **often tied to warranty or a fixed term** (Toyota: 5 years; Maruti's free period not confirmed). Hyundai sells post-warranty plans (₹1,495/yr). About 27% of new cars (Jan–Oct 2025) are connected cars. That leaves the existing fleet of older cars outside OEM cover. | Partly right |
| "Insurance companies are the main goal" | Right as an **end goal**, wrong as a **first customer** (§3). | Right goal, wrong order |
| "You don't have experience onboarding mechanics, so go B2B" | **This contradicts itself.** A fleet or insurer is buying exactly your mechanic and tow network. B2B doesn't remove the network-building work. It gives you predictable demand, which makes building it worth it. | Logically inconsistent |
| "Build a device that measures speed so insurers know if a claim is valid" | The *data* idea is sound. The *claim-denial* use is legally weak, and the hardware is already built by others (§6). | Reframe needed |

---

## 2. Market map: who already does RSA in India

### 2.1 Incumbent RSA providers (the companies insurers and OEMs outsource to)

| Company | What we know | Status |
|---|---|---|
| **TVS Auto Assist / myTVS** (TVS Automobile Solutions) | Group revenue ₹1,908.78 cr (FY25). 20+ OEMs, 15+ insurers and 15 financial institutions as partners. 2,200+ touchpoints. Commonly cited at 2000+ cities for RSA. Tata's paid RSA refers to "TVSAA". | [Reported] |
| **Allianz Partners / Allianz Assistance** (formerly Allianz Global Assistance) | 950+ cities. Hyundai's RSA partner (older articles). Sells a corporate fleet bulk programme. | [Reported] |
| **Roadzen** (NASDAQ: RDZN) | Runs the RSA programme for **India's largest general insurer** (first contract 2021, renewed for a second multi-year term in 2025) on its StrandD platform. Company-wide revenue was $55.0M in FY2026. One quarter (Q3 FY25) logged ~699k claims, RSA cases and inspections. | [Reported, company releases] |
| **Europ Assistance India** | OEM partnerships, e.g. Omega Seiki EVs (2021). | [Reported] |
| **Global Assure** | OEM and EV partnerships (One Moto 2022, Vegh EV two-wheelers). | [Reported] |
| **ReadyAssist** (Bengaluru) | Started B2B (OEMs, fleets), raised $5M pre-Series A to build B2C and EV support. Claims a 2W-to-HCV network. | [Reported] |
| **Crossroads Helpline** (Delhi, since 1999) | B2B to insurers and corporates; self-reports 15,000 assists/month. | [Reported, self-claim] |
| **OnRoads India** | Fleet product: one toll-free number, 1,200+ partners, 400+ cities, monthly invoicing, 29-minute arrival target. **Fleet plan is private cars only.** | [Reported, self-claim] |
| **Maruti Suzuki Road Service** | Maruti runs its own, through dealer quick-response teams. | [Reported] |

**Takeaway [My judgment]:** the "national network + call centre" layer is taken by large, well-funded players. The likely weak spot is the **last mile**: actual arrival time, Tier-2/3 towns and long highway gaps. One RSA company's blog (Crossroads) calls a one-hour pan-India SLA "often unrealistic" and mentions "100+ km service gaps".

### 2.2 Public infrastructure
- **NHAI 1033:** since 2018, 24×7, ~15,000 calls/day, covers 1.46 lakh km of national highways, with an AI dispatch upgrade announced in 2026. [Reported]
- NHAI has asked wayside-amenity operators to prioritise repair and puncture shops on stretches with little roadside help. [Reported]
- **EV RSA and On-Road Services hubs:** a reported plan to start on the Delhi–Mumbai Expressway as public–private partnerships. No launch date or operator yet. [Reported, Jan 2026]

### 2.3 What customers actually experience
- **Consumer complaints:**
  - A Maruti owner waited ~4 hours for a tow in Mumbai and was bounced between helplines.
  - An Ola Electric buyer paid ₹2,999 for RSA that wasn't delivered.
  - Outlook Money ran a guide for "my RSA rider failed on the highway". [Reported]
- **Interview notes in our repo (UNCONFIRMED, see Corrections 8):**
  - The family at Hebbal: an insurer call centre "takes 45 minutes to process a ticket".
  - The quick-commerce courier: RSA at ₹800–1,200 is "more than my entire day's earnings".
  - The tow operator: aggregators pay him ₹700 of a ₹1,200 fare and hold it for 15–30 days.

**Takeaway [My judgment]:** RSA exists on paper for many vehicles, but the service quality gap is real. Arrival-time promises are already common, so a new entrant needs a different wedge (see Final Decision).

### 2.4 Market size
Reports disagree (one puts India at USD 1.95B in 2025 → 3.65B by 2033). Most are low-quality syndicated reports. **Do not quote a market size in the viva.** Build a bottom-up number instead (§9). [Unknown]

---

## 3. Insurers as customers: the honest picture

### 3.1 What an insurer tender actually asks for [Verified]
New India Assurance, *EOI for Empanelment of vendor for Roadside Assistance*, Tender NIACL/HO/MTD/ROADSIDE ASSISTANCE/2020:

- **Experience:** a self-certified experience certificate showing **10 years** in RSA and the number of companies served.
- **Financials:** income-tax returns for the last 3 years, proof of paid-up capital, GST registration with dues cleared, and a ₹25,000 earnest money deposit.
- **Infrastructure:** a toll-free number, IVR, a mobile app, number and locations of call centres, staff in English, Hindi and local languages, 24×7 service, the list of cities served, and details of the vehicle fleet.
- **Track record:** 3 years of call volumes, unanswered calls, successful assists, failures and their reasons, plus a satisfactory reference from a company already served.
- **Pricing:** **rate per policy per annum** for Basic and Gold covers, car and two-wheeler. **No price revision** during empanelment (1 year + up to 2 years' extension).
- **Scale:** 19.4 lakh private-car and 39.2 lakh two-wheeler package policies (FY 2018-19).
- **Basic cover:** phone support, minor on-site repair, keys, flat tyre, jump-start, fuel delivery, towing up to 25 km for breakdowns, and towing after accidents.
- **Gold cover adds:** wrong fuelling, taxi up to 50 km, medical assistance, and accommodation/ticketing.

### 3.2 What that means for us [My judgment]
1. **We could not have qualified for this tender.** The 10-year rule alone rules us out. Other insurers may differ.
2. **The economics are insurance-like.** A fixed per-policy price means the vendor carries the utilisation risk. If more customers call than expected, the vendor loses money. You need actuarial data (how often a policy triggers a call) that we don't have.
3. **The insurer is buying a pan-India promise**, not a great app. A Bengaluru-only network is worth nothing to them *directly*.

### 3.3 The way in that does work [My judgment]
- **Become an authorised service provider (ASP) or regional partner** for TVS Auto Assist, Allianz, Europ, Global Assure, ReadyAssist or Roadzen in Bengaluru (and later a few Karnataka highway corridors). Forum posters say insurer RSA is often subcontracted; I have not confirmed their partner terms. Our dispatch platform makes us a *better* subcontractor: measured arrival times, GPS proof of service, OTP-verified job start.
- After 12–24 months, use the **measured SLA data** to pitch a *digital-first insurer* (Acko, Digit, Zuno, Navi) on a *pilot in one city*. Digital insurers move faster than PSU insurers and run fewer paper tenders. [My judgment: needs verification by talking to one]
- What insurers would actually pay *us* for, beyond RSA: **faster first notice of loss (FNOL), photo and GPS evidence at the scene, and a clean tow to a network garage.** IRDAI's 2024 changes reportedly require the surveyor's report within 15 days and a decision within 7 days of that report. Faster, better evidence helps them meet those deadlines. [Reported; check the IRDAI Master Circular on Motor Insurance 2024 before quoting]

### 3.4 Insurer RSA limits that create gaps [Reported]
- RSA is sold **only with comprehensive cover**. It isn't available for third-party-only policies, which many older vehicles carry.
- **Most insurers won't give RSA to cars over ~5 years old.**
- Usually **~4 uses per year**, with towing caps of 25–50 km.
- Priced as an add-on (HDFC ERGO says "around 10% of the premium").

---

## 4. Fleets and rentals: the realistic first B2B customer

### 4.1 Why fleets [My judgment]
- A fleet manager can sign a contract **this month**. No 10-year rule, no PSU tender.
- Downtime has a visible cost: a vehicle earning nothing, a delivery missed, a driver idle.
- A city-bound fleet doesn't need pan-India coverage, which matches our single-city network.

### 4.2 Fleet segments, ranked for us

| Segment | Why it fits | Watch-outs | Rank |
|---|---|---|---|
| **EV two-wheeler delivery fleets** (Yulu ~45k EVs, Zypp ~20k, Motovolt, operators for Blinkit/Zepto/Swiggy) | Huge vehicle counts in a few cities. Battery-swap networks exist, but punctures, accidents and electrical faults still need people. | Big operators may run in-house service. Low price per incident. | **1** |
| **Cab / ride-hailing fleet operators** (owners of 20–500 cars) | Cars earn every hour, so downtime hurts. Often older cars, outside OEM and insurer RSA. | Price-sensitive. Fragmented. | **2** |
| **Self-drive rentals** (local operators, Zoomcar hosts) | Customer is stranded in an unfamiliar car, so reputation is at risk. | I found no public info on Zoomcar's vendors. [Unknown] | **3** |
| **Corporate staff transport / school buses** | Contracted fleets with safety obligations. | Needs bus/HCV capability. | **4** |
| **Long-haul trucks** | Biggest pain. One unsourced estimate puts industry downtime at ₹1,500–2,000 cr/day. | Needs pan-India coverage and heavy recovery. Not for us yet. | **Later** |

### 4.3 What the fleet product looks like [My judgment]
- One number / app / API for the whole fleet, plus **driver self-service** (drivers raise jobs themselves).
- Arrival time measured and reported per zone. No refund promise (see Final Decision).
- **Monthly invoice** and a **downtime report** per vehicle: breakdowns, causes, time to restore.
- A breakdown heatmap and "repeat-offender vehicle" list, so the fleet can fix the root cause.
- **Pricing models to test:** (a) per vehicle per month, (b) per incident, (c) a hybrid with a small retainer plus a per-incident fee. Start with (c): it limits our risk while we learn real usage rates.

### 4.4 Competition for fleets
OnRoads, ReadyAssist, Allianz's corporate programme, myTVS's EV-fleet offering, Battwheels (mobile EV service), and Force Motors' free 3-year RSA on its CVs. [Reported] Several publish arrival targets. OnRoads' fleet plan is private cars only.

---

## 5. Other B2B channels worth testing (beyond what the mentor named)

1. **Used-car platforms and dealers.** Cars24 CARE+ bundles extended warranty, servicing, **24×7 RSA** (towing up to 40 km) and buyback. Spinny listings show RSA bundles too. [Reported] These cars are often **older than the ~5-year insurer cut-off**, which is exactly where insurer RSA stops. Neither names its RSA vendor publicly. [Unknown] Local multi-brand used-car dealers in Bengaluru are a smaller, reachable version of this.
2. **Vehicle-loan lenders (NBFCs).** They have a reason to keep the financed vehicle running, especially for commercial vehicles and EVs. myTVS lists 15 financial institutions as partners, so this channel exists. [Reported] Whether NBFCs bundle RSA in loans, I couldn't confirm. [Unknown]
3. **EV makers without their own network** (new two- and three-wheeler brands). Small brands outsource RSA (Vegh → Global Assure, Omega Seiki → Europ). [Reported] A new brand entering Karnataka may need a strong *regional* partner.
4. **Corporate employee benefit.** Companies buy RSA for employees' personal cars (Allianz sells a "corporate bulk buying" programme). [Reported] Bengaluru tech parks are a dense, single-city target.
5. **Highway EV RSA hubs (public–private).** Not ready to bid. But if tenders appear for southern expressways (e.g. Bengaluru–Mysuru, Bengaluru–Chennai), a local operator with EV capability is the natural subcontractor. Watch the MoRTH/NHAI tender pages. [My judgment]

---

## 6. The crash / speed recording device

### 6.1 It already exists, at every level

| Layer | Who | Status |
|---|---|---|
| Built-in car "black boxes" (event data recorders, EDRs) | Standard in the US and EU. In India, MoRTH notification S.O. 5723(E) (Oct 2026) ties EDR requirements to **AIS-192 from October 2029** for new cars. Reports disagree whether fitting is compulsory or only standardised *if fitted*. The AIS-192 draft **excludes** location, date/time and driver identity from the required data. | [Reported; check the gazette] |
| OEM connected cars | 27.4% of new cars (Jan–Oct 2025) are connected. Hyundai alone has sold 675k+ connected cars. Share with SOS or crash alerts: [Unknown]. | [Reported] |
| Aftermarket plug-in (OBD) device | **JioMotive**: 4G GPS OBD device with **accident alerts**, driving-behaviour data and anti-theft, ~₹5,000–5,800. | [Reported] |
| Fleet AI dashcams | **Netradyne** (US/Bengaluru, $90M Series D at $1.25B valuation, 2025) already runs insurer partner programmes (e.g. Cover Whale). | [Reported] |
| Vehicle health data | **Intangles** (Pune): $30M Series B (Oct 2025), 400k+ vehicles. | [Reported] |
| Phone-only crash detection for insurers | **Cambridge Mobile Telematics** ($350M strategic investment): smartphone crash detection and reconstruction, claims and fraud products. **Zendrive's technology went to Intuit/Credit Karma** (2024). | [Reported] |
| Usage-based insurance in India | IRDAI's 2022 add-on circular allowed pay-as-you-drive and pay-how-you-drive. Bajaj Allianz, ICICI Lombard and HDFC ERGO have usage-based or telematics products. Uptake is still small. | [Reported] |
| Commercial-vehicle trackers | Commercial vehicles already carry AIS-140 tracking devices with panic buttons. MoRTH proposed EDRs for haulage tractors from 2027. | [General knowledge / Reported draft] |

**Conclusion [My judgment]:** a student team building hardware would compete with Reliance Jio on price, Netradyne on AI, and car makers on built-in fitment, while carrying certification, inventory and installation costs. **Don't build hardware.**

### 6.2 Why "deny the claim because they were speeding" fails

1. **It's not an exclusion.** Standard Indian motor exclusions include drunk driving, no valid licence, use outside the policy's limitations or area, and racing. **Overspeeding is not on the standard list.** [Reported, multiple insurer and aggregator pages; confirm against the policy wording]
2. **Courts want the breach to be the cause.**
   - A J&K State Commission held that a claim can't be rejected for overloading without proving a link to the accident.
   - The *Ashok Kumar v. New India Assurance* principle: overloading means settlement on a "non-standard" basis (75%), **not** full rejection.
   - A route-permit lapse unrelated to the loss doesn't defeat the claim either.
   [Reported via LiveLaw / Lawbeat / Tribune; read the judgments before quoting]
3. **Third-party claims get paid anyway.** Under the Motor Vehicles Act the insurer pays the victim and may then *recover* from the owner ("pay and recover"). [General knowledge; verify]
4. **No one installs a device that works against them.** That creates adverse selection: only careful drivers opt in, so you learn little. The DPDP Act 2023 also requires informed consent for this kind of personal data. [My judgment / general knowledge]
5. **Evidence rules.** Electronic records offered in court need the certificate procedure (Section 63, Bharatiya Sakshya Adhiniyam 2023, which replaced Evidence Act s.65B). That's possible, but it means your data chain must be auditable. [General knowledge; verify]

**Who *does* want driving data:** fleets (safety coaching, lower premiums), insurers of commercial fleets (risk pricing, fraud detection), and drivers who get a *discount* (usage-based insurance). The value is **pricing and speed**, not denial. [My judgment]

### 6.3 The version that fits Sahayak: crash detection → dispatch → evidence pack
1. The **phone** (owner or fleet-driver app) detects a likely crash from accelerometer, GPS speed and sudden stop. No hardware.
2. The app asks "Are you OK?". If there's no answer, it alerts the emergency contact and **auto-creates a towing job** in our existing dispatch.
3. The app builds a **timestamped evidence pack**: location points (**not stored today, must be built**), scene photos taken by the arriving partner, and an OTP-verified handover.
4. **Sold to:** fleets (faster recovery plus incident records) and later their insurers (faster FNOL, cleaner surveys, fraud signals such as staged or padded claims).
5. **Honest limits:**
   - Phone crash detection produces false positives (a dropped phone, potholes).
   - It works only if the app is running, so background location matters. We already took that on for job location.
   - Insurers will want accuracy numbers before they rely on it.
   - Detection quality is a research problem. Big companies spent years on it. Start with "assisted" detection (the app prompts, the human confirms) rather than claiming automatic detection.

---

## 7. Interesting ideas (my own; untested hypotheses)

1. ~~Arrival-time guarantee as the product.~~ **Dropped:** rivals already advertise arrival times, and a refund promise is risky before we control supply.
2. **"Best subcontractor in Bengaluru."** Instead of fighting TVS/Allianz/Roadzen, sell to them. Our measured, GPS-proven service lifts *their* SLA numbers with insurers. Lowest sales effort, real revenue, and it builds the track record insurers ask for.
3. **Fill the over-5-years gap.** Insurers stop RSA around year 5 and OEMs at warranty end. Older cars break down more and are owned by people who also can't afford a tow. Sell to used-car dealers, cab-fleet owners and NBFCs, not to the owner directly.
4. **Delivery-rider RSA through the fleet operator.** The rider can't pay ₹800, but the fleet operator (Yulu, Zypp, local leasing companies) can pay a small amount per vehicle per month. Same service, different payer. Untested.
5. **EV-capable network as a moat.** Normal tow trucks and local mechanics are often not equipped for EVs (Crossroads says so too). A partner network certified for EV handling (flatbed only, high-voltage safety, a mobile charging partner such as Hopcharge or Charger on Wheels) is a real point of difference as fleets electrify.
6. **Breakdown data as a by-product.** Every job gives us cause, vehicle model, location and time. Over time that becomes a breakdown heatmap for fleets, wayside-repair gap data for NHAI-type planners, and reliability data for model and tyre makers. Don't pitch this first. It's a year-2 asset.
7. **Plug into trackers instead of building hardware.** Many fleets already have GPS/AIS-140 devices and fleet software (Fleetx, LocoNav, Intangles). An integration that turns "vehicle stopped unexpectedly + engine fault" into a Sahayak job beats building a device. [My judgment; check whether those platforms expose APIs]
8. **Software-only fallback.** If the network business stalls, the dispatch engine (radial auction, cascading, OTP start, audit trail) could be licensed to a regional RSA provider or tow association. This has lower margin and is probably a low willingness-to-pay market. It's a safety net, not plan A.

---

## 8. Risks and honest weak points

| Risk | Why it matters | Mitigation |
|---|---|---|
| **Network supply** | B2B buyers buy the network. If we can't keep partners online 24×7 in one city, nothing else matters. | Start with a few dense zones. Measure partner response rate weekly. Pay partners fast. |
| **Unit economics unknown** | No public data on RSA utilisation or per-policy rates. | Use hybrid pricing (retainer + per incident) until real usage data exists. |
| **Incumbent response** | TVS/Allianz could just recruit our partners. | Be their subcontractor first. Lock partners in with fast payouts and steady demand. |
| **Concentration** | One fleet customer = one point of failure. | Aim for 3–5 small fleets before one big one. |
| **Regulatory / data** | Location and crash data are personal data under the DPDP Act. | Consent screens, data minimisation, retention limits (we already do 90-day retention for partner documents). |
| **Founder bandwidth** | Students building network + sales + tech at once. | Pick one segment and one city. Say no to everything else for 6 months. |
| **GoMechanic lesson** | Aggregator + "growth at all costs" + inflated numbers = collapse. | Report real numbers only, including in the viva. |

---

## 9. 90-day validation plan (what would change my mind)

| # | Step | Success signal | If it fails |
|---|---|---|---|
| 1 | Interview **15 fleet operators** in Bengaluru (EV delivery, cab fleets, rentals). Ask: breakdowns per vehicle per month, current fix, cost of one hour of downtime, who pays today. | ≥3 of the first 10 agree to a paid pilot of Sahayak Fleet (see Final Decision). | Fleets don't feel the pain → revisit used-car/dealer channel (§5.1). |
| 2 | Contact **TVS Auto Assist, Allianz, Europ, Global Assure, ReadyAssist, Roadzen** about being a Bengaluru service provider. | ≥1 onboards us for overflow or a zone. | Learn their partner terms and pay per job. That still gives real unit economics. |
| 3 | Run the pilot: measure **arrival time, completion rate, cost per job, partner acceptance rate.** | Median arrival under 30 min in core zones; ≥90% completion. | Fix supply before selling more. |
| 4 | Build a **bottom-up market number**: fleets in Bengaluru × vehicles × breakdowns/vehicle/year × price per incident. | A defensible number from our own interview data. | Don't quote top-down reports. |
| 5 | Prototype **assisted crash detection** in the mobile app (prompt → confirm → auto-create tow job → evidence pack). | Works on a test drive and a staged drop test; false-positive rate measured. | Keep it as a manual "I've had an accident" button. That's still useful. |
| 6 | Pitch one **digital insurer** on the evidence pack, using pilot data. | They ask for a one-city pilot or an integration call. | Park insurers for 12 months; keep selling to fleets. |

---

## 10. What our existing build already covers for B2B

From the current Sahayak backend and apps:

- **Dispatch:** real-time radial offer dispatch with cascading and countdown (ADR-032), row-lock-safe job lifecycle.
- **Partners:** verified partners with documents (licence, photo ID, RC, equipment photos), plus checks for verified towing equipment.
- **Job proof:** OTP-verified job start, price-approval cap, tow photos, full status history with timestamps. **No stored GPS trail.** That's the raw material for SLA reports and evidence packs.
- **Ops and admin:** analytics and an audited document view.

**Missing for B2B [My judgment]:**
- Organisation accounts: a fleet with many vehicles and drivers.
- Contract pricing (retainer + per-job).
- Monthly invoicing.
- SLA / downtime report per fleet.
- A partner API or webhook for RSA companies that send us jobs.
- The crash-detection prompt.

Most of that sits on top of what exists; the dispatch engine itself doesn't need to change.

---

## 11. Viva prep: hard questions and honest answers

**Q: Why would an insurer pick you over TVS Auto Assist or Roadzen?**
A: They wouldn't, today. We start as a service provider *under* them in Bengaluru and earn a measured service record. Insurers are a 2–3 year goal.

**Q: You have no experience onboarding mechanics. How is B2B different?**
A: It isn't easier on supply. It's better on demand. The fleet brings its own mechanics first, so we do not need a full network before the first sale. Our network is the backup.

**Q: Isn't NHAI already solving this?**
A: NHAI 1033 clears highway incidents with ambulances, patrols and cranes. It doesn't send a mechanic to fix a car in the city, and it doesn't serve fleets with SLAs.

**Q: Why not build the crash device?**
A: Jio, Netradyne, Intangles, CMT and car makers already do. Car black boxes have an Indian standard from 2029. We use the phone for crash *response* and *evidence*, which is where our dispatch network adds value.

**Q: Can't speed data be used to reject claims?**
A: Overspeeding isn't a standard exclusion in Indian motor policies. Courts require the breach to have caused the loss, and third-party victims must be paid anyway. The data's value is faster, cleaner claims and fraud detection, not denials.

**Q: What's your market size?**
A: We're building it bottom-up from fleet interviews (fleets × vehicles × breakdowns × price), because the published reports disagree with each other.

**Q: What will you have proven in 90 days?**
A: Whether fleets will pay for repair approval and proof with their own mechanics, our real cost and time per job, and whether an incumbent will use us as a subcontractor.

---

## 12. Open questions I could not answer

- Real RSA **utilisation rates** (calls per 100 policies per year) and the **per-policy rates** incumbents receive. Only an insider will know.
- Which vendor serves Cars24/Spinny RSA, Zoomcar breakdowns, or whether NBFCs bundle RSA.
- Exact wording of S.O. 5723(E) on EDRs: compulsory or optional fitment.
- Exact current IRDAI motor claim timelines (7 vs 30 days after the survey report).
- Fleet breakdown frequency in India (per vehicle per month). No published survey found.
- Whether Fleetx, LocoNav or Intangles offer APIs that could trigger our jobs.

---

## Sources

**Insurer tender / channel**
- [New India Assurance RSA EOI 2020 (PDF)](https://www.newindia.co.in/cms/44e00764-48fe-44cb-b99d-ef688cdf9452/Expression%20of%20Interest-%20Roadside%20assistance.pdf?guest=true)
- [New India Assurance tender awards](https://www.newindia.co.in/tender-awards)
- [Roadzen: insurer RSA programme renewal](https://www.barchart.com/story/news/31477592/roadzen-selected-by-indias-largest-general-insurance-company-to-manage-its-roadside-assistance-program-for-a-second-consecutive-multi-year-term)
- [Roadzen FY2026 results](https://www.barchart.com/story/news/3032078/roadzen-delivers-best-quarter-in-company-history-with-q4-fy2026-revenue-of-16-1-million-up-42-year-over-year-record-full-year-revenue-of-55-0-million-up-24)
- [Roadzen Q3 FY2025 results](https://www.fintechfutures.com/press-releases/roadzen-reports-fiscal-third-quarter-and-first-nine-months-fy2025-financial-results)
- [HDFC ERGO: RSA cost and limits](https://www.hdfcergo.com/blogs/car-insurance/understand-roadside-assistance-cover-in-car-insurance)
- [Policybazaar: RSA add-on](https://www.policybazaar.com/motor-insurance/car-insurance/add-on-covers/car-roadside-assistance)
- [IRDAI 2024 claim timelines (Business Today)](https://www.businesstoday.in/personal-finance/insurance/story/irdai-new-claim-settlement-rules-insurers-to-settle-claims-within-7-days-surveyors-to-submit-reports-within-15-days-check-other-details-432968-2024-06-11)

**Incumbents and market**
- [Allianz/TVS city coverage (LinkedIn)](https://www.linkedin.com/pulse/roadside-assistance-social-cause-business-rakesh-sidana)
- [myTVS growth and partners](https://www.autocarpro.in/news/mytvs-targets-30-40-annual-growth-poised-to-turn-pbt-positive-129946)
- [ReadyAssist $5M (Inc42)](https://inc42.com/?p=368118)
- [Crossroads: pan-India B2B reality](https://crossroads-helpline.pages.dev/blog/pan-india-roadside-assistance-in-india-the-b2b-reality-nobody-talks-about)
- [OnRoads fleet RSA](https://www.onroadsindia.com/fleet)
- [Allianz corporate bulk programme](https://www.allianzassistance.in/blog/Is-there-corporate-bulk-buying-roadside-assistance-program.html)
- [Precedence Research RSA companies](https://www.precedenceresearch.com/vehicle-roadside-assistance-market)
- [Force Motors 3-year RSA (PDF)](https://www.forcemotors.com/wp-content/uploads/2025/10/Press-Release-Force-Motors-Introduces-Three-Year-Complimentary-Roadside-Assistance-Across-Its-Entire-Product-Range.pdf)
- [GoMechanic collapse (Inc42)](https://inc42.com/features/gomechanic-fake-numbers-growth-cheating-investors)

**OEM / public**
- [Hyundai RSA (within warranty)](https://www.hyundai.com/in/en/connect-to-service/road-side-assistance/with-in-warranty.html)
- [Hyundai post-warranty](https://www.hyundai.com/in/en/connect-to-service/road-side-assistance/post-warranty)
- [Tata EV RSA](https://ev.tatamotors.com/service/road-side-assistance.html)
- [Maruti RSA](https://marutisuzuki.com/service/roadside-assistance)
- [Toyota 5-year RSA](https://carwale.com/news/toyota-india-to-offer-5-years-of-complimentary-rsa-for-its-entire-range)
- [NHAI 1033 upgrade](https://newsonair.gov.in/nhai-to-upgrade-1033-national-highway-helpline-with-advanced-technology/)
- [MoRTH IMS SOP 2021 (PDF)](https://morth.gov.in/sites/default/files/comprehensive_compendium_circular/4130.10-09.02.2021%20SOP%20for%20IMS%20on%20NHs%20entrusted%20with%20State%20Govts_UTs_090221%20%281%29.pdf)
- [NHAI repair/puncture shops on corridors](https://www.autocarindia.com/industry/nhai-directs-setting-up-more-repair-puncture-services-on-highway-corridors-440047)
- [EV RSA hubs plan (NewsBytes)](https://www.newsbytesapp.com/news/auto/using-evs-on-indian-highways-might-soon-become-easier/story)
- [Connected-car share 2025](https://eauto.co.in/blogs/news/connected-car-features-now-a-dominant-factor-for-new-vehicle-buyers-in-india)
- [Hyundai connected-car sales](https://www.autocarpro.in/news/hyundai-india-surpasses-675000-connected-car-sales-since-2019-124593)

**Customer experience**
- [Maruti RSA complaint](https://www.consumercomplaints.in/maruti-suzuki-india-maruti-roadside-assistance-c1695689)
- [Ola Electric RSA complaint](https://www.consumercomplaints.in/ola-electric-mobility-pvt-ltd-non-delivery-of-roadside-assistance-service-refund-delay-beyond-promised-timeline-c3545054)
- [Outlook Money: RSA failed on highway](https://www.outlookmoney.com/insurance/motor-insurance-stranded-on-highway-and-roadside-assistance-failed-this-is-how-you-can-get-help)

**Fleets / EV / used cars**
- [Zypp 20M deliveries](https://www.autocarpro.in/news/zypp-electric-completes-20-million-deliveries-targets-100000-e-bike-fleet-by-fy26-end-123799)
- [Yulu festive quick-commerce](https://www.businesstoday.in/latest/corporate/story/inside-yulus-role-in-fuelling-indias-festive-quick-commerce-frenzy-498824-2025-10-17)
- [EV fleet operators & quick commerce (Outlook Business)](https://www.outlookbusiness.com/news/unit-economics-new-markets-green-miles-how-ev-fleet-operators-are-riding-the-quick-commerce-wave)
- [Battwheels mobile EV service](https://evreporter.com/scaling-electric-fleets-through-mobile-service-networks-battwheels-garages/)
- [Vegh + Global Assure EV RSA](https://www.autocarpro.in/news/vegh-automobiles-launches-24x7-roadside-assistance-for-electric-two-wheelers-117174)
- [Hopcharge mobile charging](https://www.autocarpro.in/Interview/hopcharge-aims-to-triple-its-mobile-ev-charging-fleet-116466)
- [Cars24 CARE+](https://www.cars24.com/article/rise-of-used-car-market-india-cars24-care-plus-warranty)
- [Spinny 3-year warranty](https://www.autocarindia.com/industry/spinny-launches-industry-first-3-year-warranty-for-used-cars-435837)
- [Truck downtime estimate (unsourced)](https://coda.io/@aryan-kota/raaho-dd/market-sizing-9)

**Telematics / crash data**
- [India EDR from 2029 (Cartoq)](https://www.cartoq.com/car-news/india-cars-black-box-edr-october-2029/)
- [AIS-192 draft (ICAT PDF)](https://icat.in/wp-content/uploads/2026/05/AIS_192_2b64f055-2310-4137-b633-0b65f11de19d.pdf)
- [MoRTH safety amendment summary](https://www.corpseed.com/law-update/morth-vehicle-safety-standards-amendment)
- [Haulage tractor EDR draft](https://www.tractorjunction.com/tractor-news/govt-makes-gps-and-data-recorders-mandatory-for-haulage-tractors)
- [IRDAI telematics opening (Ikigai Law)](https://www.ikigailaw.com/article/73/irdai-creates-opportunity-for-telematics-insurance)
- [JioMotive](https://beebom.com/jiomotive-launched-india)
- [Netradyne $90M at $1.25B](https://techcrunch.com/2025/01/17/netradyne-snags-90m-at-1-25b-valuation-to-expand-smart-dashcams-for-commercial-fleets)
- [Netradyne insurance programmes](https://www.netradyne.com/solutions/insurance)
- [Intangles $30M](https://builtin.com/articles/intangles-raises-30m-20251007)
- [CMT $350M](https://www.computerweekly.com/news/366640787/Cambridge-Mobile-Telematics-lands-350m-strategic-investment)
- [CMT crash reconstruction](https://www.fenderbender.com/articles/14321-insurers-can-use-phones-to-reconstruct-crashes)
- [Intuit acquires Zendrive tech](https://www.intuit.com/blog/innovative-thinking/intuit-to-acquire-technology-from-zendrive/)

**Law**
- [Overloading needs causal link (LiveLaw)](https://www.livelaw.in/amp/consumer-cases/insurance-claim-cant-be-rejected-solely-for-vehicle-overloading-without-proving-nexus-to-accident-jk-state-consumer-commission-544206)
- [Ashok Kumar 75% non-standard (Lawbeat)](https://lawbeat.in/news-updates/can-insurers-reject-claims-for-vehicle-overloading-punjab-state-commission-answers-1518239)
- [Route permit can't defeat claim (Tribune)](https://www.tribuneindia.com/news/chandigarh/insurance-company-cant-deny-motor-claim-over-route-permit-chandigarh-consumer-panel/)
- [Standard motor exclusions (Coverfox)](https://www.coverfox.com/car-insurance/car-insurance-exclusions)
- [Motor fraud split (Policybazaar)](https://www.policybazaar.com/motor-insurance/car-insurance/articles/fraud-car-claims-and-auto-insurance-fraud-in-india)

**Our own field research**
- `docs/interview-notes/owner_interviews.md`: 6 owner interviews as written in the file; **unconfirmed**
- `docs/interview-notes/mechanic_interviews.md`: 6 mechanic interviews as written in the file; **unconfirmed**

**Added 30 November 2026**
- [FleetWorks](https://fleetworks.in/)
- [Indicosmic RSA](https://indicosmic.com/services/roadside-assistance-solutions.php)
- [AutoRef](https://www.autoref.in/)
- [Fleetx work orders](https://www.fleetx.ai/work-order)
- [RoadResQ360](https://roadresq360.com/)
- [ReadyAssist plans](https://readyassist.in/roadside-assistance-subscription-plans.html)
- [Global Assure 30-minute service](https://www.carbike360.com/news/global-assure-launches-30-minute-roadside-assistance-in-selected-cities)
- [Team-BHP RSA experiences](https://www.team-bhp.com/forum/indian-car-scene/83760-24x7-road-side-assistance-your-experience.html)
