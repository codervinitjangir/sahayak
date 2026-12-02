# One-week plan: Sahayak for delivery scooter fleets

**1 to 8 December 2026** (assumes the presentation is on 8 December: confirm). **Update, 1 Dec evening:** pieces 1 to 5 are built on branch `feat/fleet-proof`, switched off and not deployed. Real-phone test not done. See [PRODUCT-GUIDE](PRODUCT-GUIDE.md) and [RELEASE-FLEET-PROOF](RELEASE-FLEET-PROOF.md).

## 1. The decision
**Customer:** small rental or delivery scooter fleets (about 20-200 scooters), not Yulu or Zepto first. They are big, have their own hubs and locked parts, and will not sign in a week.

**Pitch:** "**Every stopped scooter: timed, approved, proven.**"

This joins the target note (who) with Sahayak Proof (why us). The fleet's own technicians can later be the mechanics, which also answers "who knows EVs?".

## 2. The target note, checked

| Note says | What I found | Use it? |
|---|---|---|
| Hub gets 40-50 scooters a day, 14 mechanics, about 10 of 100-150 ready | Correct ([ThePrint, 15 Oct 2026](https://theprint.in/ground-reports/rental-e-scooters-were-meant-for-office-goers-gig-workers-now-bring-up-to-90-of-business/3070852/), read) | **Yes**: "one Yulu hub in South Delhi" |
| Rider waits 2-3 hours | One rider's quote in the same article | Yes, as "one rider said" |
| Rider pushes the scooter to the hub | Not in that article | No, unless riders tell us |
| Battery swaps cost 1.5 hours a day | Not in that article; other sources not checked | No |
| **Nobody sends a mechanic to the spot** | **Wrong.** [Battwheels](https://battwheelsgarages.in/services) (read) repairs on the spot, lists Bengaluru, a 2-hour fleet response and monthly reports. ThePrint says Bijliride advertises 24-hour roadside help | **Never say it** |
| Vecrep sends an alert only | Search summaries also show garage checks and priority servicing | Say "we found no on-spot mechanic" |
| Nobody measures it | We found no published numbers; Battwheels reports to its clients | Say "we found none published" |
| Start code refused beyond 1 km | Only with a fresh GPS fix; otherwise skipped and noted | Say it with that limit; Proof covers the gap |
| EV-skilled matching, 3-wheelers, report per city, pay per breakdown | **Not in our product.** Vehicles are two or four wheelers, no EV skill, no city field, no company billing | Not in the pitch as built |
| "We prove uptime" | We can time reported breakdowns, not whole-fleet uptime | Say "we time every breakdown" |

**Why not just Battwheels?** It is a repair company with its own technicians. We would be the neutral record: any mechanic, price approved first, proof in the photo. This is our argument, not yet tested with a customer.

## 3. What we build (in the real product, on the web)

| # | Piece | Must / cut |
|---|---|---|
| 1 | **Fleet:** manager creates a fleet, riders join with a code. A fleet member is a normal owner login with a membership, so sign-in is not touched | Must |
| 2 | **Manager screen:** live breakdowns and history of the fleet only | Must |
| 3 | **Breakdown report:** count, time to accept, time to arrive, time to fixed, repeat scooters, cost. Shows sample size; no invented savings | Must |
| 4 | **Manager approves the price** on fleet jobs | Must |
| 5 | **Proof:** rider's live code inside the mechanic's before and after photos, with manager "continue without proof" | Must, **only if real phones pass the test** |
| 6 | Sealed file for each fleet job | Cut first |
| 7 | Own mechanics first in dispatch | Cut (touches the matching engine) |
| 8 | EV skill, 3-wheelers, billing, accident mode, voice, mobile app screens | Not this week |

Web, not the app: phones only open a link, so no APK rebuild. Mechanics on the app are outside this demo.

## 4. Day by day

| Day | Building | Team (no coding) |
|---|---|---|
| **Tue 1** | Agree this plan. Run the prototype on 2 real phones | 20 photos: sun, shade, night. **Below 16 of 20 read: fix Proof before anything else** |
| **Wed 2** | Pieces 1 and 2, server: migration, ADR, tests | Talk to 5 delivery riders. Ask for the marking sheet |
| **Thu 3** | Piece 3, and manager screen | 5 more riders, 2 fleet or hub managers |
| **Fri 4** | Piece 4, then **full regression** (it touches money) | Write down every answer, with name and date if they agree |
| **Sat 5** | Piece 5 in the product | Find a safe place and 2 scooters for drills |
| **Sun 6** | Fixes, full regression, deploy. **Feature freeze 8 PM** | 30 drills: 20 honest, 10 cheating |
| **Mon 7** | Only bug fixes. Slides with real numbers. Record the backup video | Practise the demo 15 times; 3 people play nasty judges |
| **Tue 8** | Nothing. Wake the server, check phones and hotspot | Present |

**If we slip:** Friday night without piece 4, drop 5 from the product and demo Proof from the prototype. Sunday night, anything not passing tests is switched off.

## 5. Rules
- One branch, one PR, reviewed by the team before merging. **No production database change without a yes from the team.**
- No new ideas after Wednesday.
- Drill and demo data is always labelled as such.
- Two people know how to run the demo; the laptop prototype is the offline backup.

## 6. Rider questions (3 minutes, do not lead them)
1. Is the scooter yours or rented? From whom?
2. When did it last stop on the road? What happened next?
3. How long until you were riding again? Any orders lost?
4. Who fixed it, who decided the price, who paid, how much?
5. Did anyone come to you? Who do you call?
6. Would you hold your phone beside the scooter for a photo, if it meant the company pays?

Fleet manager: how many stops a week? Where do you write them down? Ever paid for a repair that was not done? May we run 10 scooters for two weeks?

**Stop sign:** if managers say "we already know our downtime and trust our bills", tell the judges that and show what you changed.

## 7. Not known
Presentation date and marking sheet; any fleet's breakdown rate; whether on-spot repair is possible for locked EVs; whether the 12 older interviews happened; Yulu and Bijliride rider rules (their pages did not load).
