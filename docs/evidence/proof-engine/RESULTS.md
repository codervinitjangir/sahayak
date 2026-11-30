# Proof engine: test results (30 November 2026)

Three small tests, run before building anything. **All are laptop experiments. None used real breakdown photos or real jobs.** Seeds are fixed, so reruns give the same tables on the same images (except the random QR codes).

## 1. Live QR in the photo (`qr_in_photo_test.py`): strong result
Idea: the driver's phone shows a one-time QR. It must be visible inside the mechanic's photo. The server reads it.

Simulated, 60 trials per cell, 1600 px photo, JPEG 60, 43 background images:

| Photo quality | QR is 6% of width | 10% | 15% | 25% |
|---|---|---|---|---|
| Good (steady, slight tilt) | 97% | 100% | 100% | 100% |
| Average (soft, tilted, some glare) | 65% | 100% | 100% | 98% |
| Bad (blurred, strong glare) | 0% | 87% | 100% | 100% |

Read as a wrong code: **0 of 720**.

**Meaning:** tell the user "make the phone at least 15% of the photo width". **Not tested:** real phones, sunlight, rain, cracked screens, night, screen flicker.

## 2. Was this photo used before? (`reuse_test.py`): useful, but not a proof on its own
11 simulated cheats per image (re-save, WhatsApp-size, crop, rotate, mirror, fake stamp, screenshot, simulated photo of a screen).

| Images | Exact file hash | Perceptual hash (≤ 8) | ORB points (≥ 25) | Either |
|---|---|---|---|---|
| All 65 images | 67/715 (9%) | 360/715 (50%) | 556/715 (78%) | **635/715 (89%)** |
| 36 detailed images (≥ 900 points) | 36/396 (9%) | 200/396 (51%) | 396/396 (100%) | **396/396 (100%)** |

False alarms, unrelated pairs: 6 of 2,080 (all images) and 2 of 630 (detailed images). Of the 2, one is really the same artwork cropped (a correct catch) and one is a true false alarm (brick texture against a logo). I did not examine the other 4 by eye.

**Do not quote "100%" in a presentation.** Why it is too kind:
- The images are wallpapers, sample images and our web assets, not breakdown photos. Smooth photos (a plain car door, night) are where it fails: that is why 89% becomes 100% after removing smooth images.
- The "photo of a screen" is simulated.
- The hard case is **not tested**: an honest "before" and "after" photo of the same engine from the same angle may look reused. Take 30 such pairs and run `--pairs DIR` first.
- Thresholds were not tuned on separate data.

Main lessons that will hold: an exact file hash alone catches almost nothing (9%), and the common perceptual hash alone catches about half.

## 3. Nail spots from job data (`hotspot_sim.py`): works only with extra punctures at one spot
Simulation with invented inputs. 20 x 20 km city, 300 m cells, weekly check.

| City punctures/week | False-alarm weeks | +3 punctures caught | +5 | +8 | +12 |
|---|---|---|---|---|---|
| 20 | 0/400 | 98% | 100% | 100% | 100% |
| 100 | 9/400 | 71% | 98% | 100% | 100% |
| 500 | 12/400 | 16% | 72% | 94% | 100% |
| 2000 | 6/400 | 1% | 20% | 66% | 89% |

**Meaning:** the maths is fine, but "extra" means extra punctures **reported to us**. A small app would see only a few of a spot's victims, and the test assumes the normal rate of each cell is known. So this is a future slide, not a feature to build now.

## Run again
```
python qr_in_photo_test.py FOLDER_OF_PHOTOS
python reuse_test.py FOLDER_OF_PHOTOS --pairs FOLDER_OF_PAIRS
python hotspot_sim.py
```
Needs numpy, scipy, opencv-python.
