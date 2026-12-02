# Final demo and pitch: Sahayak Fleet + Proof

**For:** the final presentation, where judges pick the top 10. **Written:** 2 December 2026.
Judges will ask five things: **Is it good? Does it help a real person? Is it needed? Will it work (chalega)? Is it really built?** Every section below answers one of them. Facts are taken from [PRODUCT-GUIDE](PRODUCT-GUIDE.md) and [TOP-5-PLAN](TOP-5-PLAN-2026-11-30.md), where the sources are linked.

## 1. The one line

> **"Every stopped scooter: timed, approved, proven."**
> Sahayak finds the right mechanic for a stopped vehicle. For delivery fleets, the manager approves every rupee, and the mechanic's photo must contain a live code from the rider's phone. **One photo. Two phones. No fake repair.**

## 2. Seven-minute script

| Time | Say | Show |
|---|---|---|
| 0:00-0:40 | **Need.** "A delivery rider's scooter stops. The rider loses the day's earnings. The fleet owner gets a bill later: ₹450 for 'new tube'. Was a tube changed? Was the mechanic even there? Nobody can check." | Title slide, one photo of a stopped scooter |
| 0:40-1:10 | **Who.** "Small delivery and rental fleets, 20 to 200 scooters. They pay, but are never at the roadside." | One slide |
| 1:10-2:40 | **Live demo 1, the job.** Rider asks for help. The best mechanic is offered the job (not only the nearest). The manager sees it live. The mechanic asks ₹450; only the manager can approve. | Three screens: rider phone, mechanic phone, manager laptop |
| 2:40-4:10 | **Live demo 2, cheat us.** Hand the mechanic phone to a judge. "Try to get paid without doing the work." Old photo: refused. Photo with no code: refused. A code from a minute ago: refused. Same photo twice: refused. A screenshot: sent to the manager. Each answer gives the reason. | Mechanic phone, refusal messages |
| 4:10-4:50 | **Report.** "Every breakdown timed: accept, start, fixed. Total cost, scooters that stop again, proven and not proven." | Report tab, CSV download |
| 4:50-5:40 | **Engineering.** One slide: the 4-part matching score, row locks with 0 deadlocks under load, 67 recorded decisions, 2,500+ automated checks. "And this week our own release check found a database hole, before anyone else did. We fixed it and wrote a test that proves it is closed." | Architecture slide |
| 5:40-6:20 | **Chalega?** Who pays, how much, first customer plan (section 5). | One slide |
| 6:20-7:00 | **Honest limits** (section 7), then "Thank you." | One slide |

**Rule:** practise this 10 times with a timer. If the demo breaks, keep talking and switch to the backup video at once.

## 3. Demo setup (do it the day before)

| # | Item |
|---|---|
| 1 | Two Android phones (rider, mechanic), one laptop (manager), all charged, brightness full, Do Not Disturb on |
| 2 | Mobile data on **both** phones, plus a hotspot as backup. College Wi-Fi often blocks things |
| 3 | Production: `FLEET_ENABLED=true` and, only if the phone test passed, `FLEET_PROOF_ENABLED=true` on Render |
| 4 | Open `/health` on the live API 10 minutes before (the free server sleeps and needs about a minute to wake) |
| 5 | Prepared accounts: one manager, one rider with a scooter in the fleet, one **verified** mechanic who is on duty near the demo spot |
| 6 | One old photo and one screenshot saved on the mechanic phone for the "cheat us" part |
| 7 | **Backup video** of the whole flow, recorded on the real phones, on the laptop and a USB stick |
| 8 | Printed one-page summary for each judge |

**Checked on 3 December 2026 (the day before the demo)**

| Item | State |
|---|---|
| Live API `/health` | 200, database connected, answers in under 1 s once awake |
| API docs page `/docs` | 404, so it is hidden as it should be |
| Website `yoursahayak.pages.dev` | 200 on `/`, `/login`, `/fleet` |
| Production database | Migrations up to 0027; all 24 live test scripts passed (1,327 of 1,327) and removed their test data |
| Accounts in production | 2 owners (numbers ending 0001 and 0901), 1 **verified** mechanic (ending 0902), **no fleet yet** |
| Mechanic | **Off duty** right now. Turn on duty near the demo spot before starting, or no one gets the offer |
| Fleet | Create the demo fleet once `FLEET_ENABLED=true` is on Render: manager on 0001, add the rider 0901 with a scooter |
| Not checkable from outside | Render switches. Sign in as the manager and open Fleet: if it says not available, the switch is off |
| Mobile | The fleet and Proof screens are on the website; the APK on the phones must be the latest build (see `mobile/BUILD-APK.md`) |
| Newest features (history, service due, hand-over) | Server only; the screens are Adarsh's next work |

**If Proof is not switched on** (phone test failed): show Fleet live, and show Proof from the video plus the refusal list. Say honestly: "Proof is built and tested in software; real-light testing is in progress."

## 4. Answers to "how does it help, and is it needed?"

**Who it helps, and how**

| Person | Today | With Sahayak |
|---|---|---|
| **Rider** | Waits, calls around, sometimes pays from own pocket | One button, live ETA, the manager approves the price, so the rider is not caught in the middle |
| **Fleet manager** | A bill with no proof, no times | Live view, approves before work, photo proof, a monthly report |
| **Honest mechanic** | Doubted, paid late | A clear price agreed first, proof that protects them in a dispute |

**Need: facts you may say** (sources in TOP-5-PLAN section 3)
- In 2023, **5,636 people died** in crashes **with a parked vehicle** (MoRTH). Say: *"the data does not say how many of these were breakdowns."*
- Photo proof is cheated even at national scale: the rural ministry warned on 8 July 2025 about old and reused photos in MGNREGA attendance.
- Bengaluru, July 2026: two puncture-shop men were **arrested** (not convicted) for allegedly scattering nails to get business.
- **Do not say** a market size in crores. The reports disagree badly. Say you are building a bottom-up number from fleets you talk to.
- **Not found:** any independent number for fake repair bills in Indian fleets. That is the main thing we still have to prove.

## 5. "Chalega?" (will it work as a business)

- **Who pays:** the fleet, a fixed amount **per scooter per month**. The rider pays nothing extra. Mechanics are paid per job as today.
- **Price:** not decided. Ask fleet owners: "Would you pay ₹X per scooter per month for this?" Do **not** quote a price as fact before that.
- **First customers:** small local rental or delivery fleets in Bengaluru, and the college transport office (easiest to reach). Not Yulu or Zepto first: they have their own hubs.
- **Why someone would switch:** one fake ₹400 bill a month on a 50-scooter fleet is larger than a small fee. *This is an argument, not a measured fact.*
- **Rivals:**
  - Battwheels and Bijliride send their own technicians. We are the neutral record that works with any mechanic.
  - Vashix verifies photos, but has no repair job, price approval or changing code.
- **Gate:** build further only if 3 of 10 fleet owners agree to a paid pilot. Say this; it shows discipline.

## 6. "Is it really built?" (proof for judges)

| Claim | Evidence to show |
|---|---|
| Working product | Live API on Render, production database, real sign-in by phone OTP |
| Real engineering | 855 unit tests, 24 live test scripts with 1,327 checks run on the real database (3 December 2026), plus 231 web and 149 mobile tests |
| Tests catch mistakes | 21 of 21 deliberate faults caught |
| Concurrency | Two mechanics accepting at once, one code in two photos: exactly one wins; 0 deadlocks in load runs |
| Measured, not claimed | Matching differs from nearest-only in 70% of first offers (controlled test); one server handles 2 new jobs per second cleanly, and we say that number, not a bigger one |
| Security | Found and closed a database hole ourselves, with a test that went from 7 of 79 to 94 of 94 (now 100 of 100) |
| Decisions | 67 written decision records (ADRs) |
| Newest (3 December) | Vehicle history, service-due reminder, rental hand-out/return photo with a live QR (ADR-065 to 067). **Server only:** the screens are Adarsh's next work, so show these only if his UI is ready; otherwise one slide |

Open the GitHub repo and the test output if a judge asks. Keep a screenshot ready.

## 7. Honest limits (say them before they ask)

1. **Rider and mechanic cheating together** is not stopped. The manager's approval and the "scooters that stop again" report make it harder.
2. **A photo cannot prove a hidden repair.** It proves the mechanic was there with the rider's phone, for this job, at that time.
3. **No paying customer yet.** No fleet has signed. The pilot is the next step.
4. **Proof needs mobile data** on the rider's phone. If there is none, the manager can continue and the job is marked NOT PROVEN.
5. **Mobile app screens** for fleet are planned ([UI-PLAN](UI-PLAN-FLEET-PROOF.md)); today mechanics use the website for proof photos.

Judges trust a team that knows its own limits. Saying these early scores more than hiding them.

## 8. Twelve likely questions

| Question | Short answer |
|---|---|
| Why not just use the nearest mechanic? | Nearest ignores skill, workload and rating. We measured a difference in 70% of first offers |
| Why is the code on the rider's phone, not the mechanic's? | The person being checked must not hold the check |
| Why not AI to check the repair? | A wrong AI guess could block an honest mechanic's pay. A code is right or wrong |
| What if the rider's phone is dead? | The manager continues; the record says NOT PROVEN for ever. Nobody is stranded |
| Can a screenshot be sent on WhatsApp? | The code changes every 30 s and works once; screenshot-like photos go to the manager |
| What is stored? | Only a SHA-256 of each code; photos without location data, deleted after 90 days |
| How is this different from Vashix / Battwheels? | Section 5 |
| Who pays? | The fleet, per scooter per month; price set after owner interviews |
| How many users? | Honest: no real customers yet; the pilot is next |
| What was hardest? | Two people acting at the same moment; every case is settled under a database row lock and tested with real races |
| What if Render goes down? | Free hosting sleeps; a paid plan is needed before real users. Uptime is checked every 10 minutes |
| What would you build next? | Mobile screens, the fleet's own mechanics first, a monthly invoice, Hindi and Kannada |

## 9. Slides (8 only)

1. Title and one line
2. The problem: a stopped scooter and a bill nobody can check
3. Who: fleets 20-200 scooters
4. Live demo (no slide content, just "Live")
5. How Proof works: one picture with the phone in the frame
6. Engineering and evidence (section 6 table)
7. Business: who pays, rivals, the 3-of-10 gate
8. Honest limits and next steps

## 10. Still needed from the team

- [ ] The **real phone test** (20 photos in different light). Its number is the strongest slide.
- [ ] Talks with at least **3 fleet owners**, with names and dates. Even "no" is useful.
- [ ] The marking sheet, if the college shares it.
- [ ] Backup video.
- [ ] Decide who speaks which part; practise the hand-over.
