# Sahayak Proof: competition prototype

**"One photo. Two phones. No fake repair."**

A small separate app that shows the idea working. It does **not** touch the Sahayak product, its database or its users. Why we are building it: [PRODUCT-GUIDE](../../docs/PRODUCT-GUIDE.md) sections 9 and 10.

## Run it

```powershell
cd "C:\Users\LENOVO\Desktop\Our Goool\Sahayak\prototype\proof"
```
```powershell
& "C:\Program Files\Python312\python.exe" app.py
```

1. The terminal prints a **manager link**. Open it on the laptop. The part after `#` is the manager key; do not show it to judges.
2. Put both phones on the **same Wi-Fi** as the laptop (or connect everything to one phone's hotspot). If Windows asks, allow **private networks**.
3. Create a breakdown. Scan the two codes: one with the driver's phone, one with the mechanic's.

No internet is needed, only the shared Wi-Fi. College Wi-Fi often blocks phones from reaching a laptop, so **bring a hotspot**.

New machine: `pip install -r requirements.txt`.

## The flow
Mechanic sends a price → manager approves → **before photo** with the driver's live code → work → **after photo** with a new code → driver confirms → bill closes → file is sealed.

## What is checked

| Cheat | What happens |
|---|---|
| Old photo, forwarded photo, same photo again | Refused: code used or too old (30 s on screen + 45 s to upload) |
| Code from another job, an earlier step, or made up | Refused |
| No code in the photo | Refused |
| Only the code, very close | Refused when the QR is over half the photo |
| Screenshot of the driver's screen, or a code pasted on a picture | Accepted with a **warning**; the bill cannot close until the manager looks |
| Picture that looks like one from another job | Same: warning, manager looks |
| Bill above the approved price | Refused |
| Bill before the photos or the driver's yes | Refused |
| Two people using one code at the same moment | Only one wins |
| Any change to the closed file, the database steps or the stored photos | Found on the "Check a file" page |
| Signal lost, phone broken | Manager can continue; the file says **NOT FULLY PROVEN** for ever |

## Cheat-us demo for judges
Give a judge the mechanic's phone. They can try: **Choose an old photo**; photograph a screenshot; use a code from a minute ago; send the bill ₹800 too high. Every try appears on the manager's screen with the reason.

For drills, mark each try **Honest** or **Cheat**. The score counts only marked tries. Use **Download CSV** to keep the record. Never call drills real breakdowns.

## Honest limits
- **Driver and mechanic together can cheat** by sharing the screen on a video call.
- **The computer does not check that a vehicle is in the photo**, or that the number plate is right. The manager looks.
- The screenshot warning is easy to beat by adding blur. The reuse warning will sometimes fire for an honest photo, for example the same parked car in many drills.
- A photo cannot prove a hidden repair.
- The driver's phone needs a connection to the laptop. Offline codes are not built.
- The seal uses a key on the laptop. Someone with that key could make a new file. Keep your own copy of the seal.
- Plain HTTP on local Wi-Fi: good for a demo, **not** for the public internet. Links work for anyone who has them.
- **Not tested on real phones or over real Wi-Fi, in sunlight, rain or at night.** All test photos are computer-made.

## Tests
`python -m pytest -q`: every test is one cheat, or one thing an honest person must still be able to do.

## Files
`engine.py` rules, money, seal. `vision.py` reading the QR and the warnings. `app.py` web server. `static/` screens (driver and mechanic in English and Hindi). `data/` photos, database and keys: private, ignored by git. Delete `data/` after a demo.

Before any of this enters the real product it needs an ADR, a migration and the full regression run (CLAUDE.md testing bar), because it touches money and the job flow.
