"""How well can we catch a job photo that was already used?

Two checkers are measured:
  phash : 64-bit DCT perceptual hash, plus a check against the flipped photo
  orb   : ORB feature points matched and fitted with one homography (RANSAC)

Run:  python reuse_test.py FOLDER [FOLDER ...]     (folders of .jpg / .png)
Pairs folder (optional, the honest hard case):  --pairs DIR
  DIR holds <name>_a.jpg and <name>_b.jpg: two DIFFERENT real photos of the same
  vehicle. Both being flagged as "reused" is a false alarm.

Needs: numpy, opencv-python. Nothing is uploaded.
"""
import argparse
import hashlib
import itertools
import os

import cv2
import numpy as np

rng = np.random.default_rng(7)
W = 800


def load(p):
    im = cv2.imdecode(np.fromfile(p, np.uint8), cv2.IMREAD_COLOR)
    if im is None:
        return None
    h, w = im.shape[:2]
    s = W / max(h, w)
    return cv2.resize(im, (round(w * s), round(h * s)), interpolation=cv2.INTER_AREA)


def phash(im):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    d = cv2.dct(np.float32(cv2.resize(g, (32, 32), interpolation=cv2.INTER_AREA)))[:8, :8].ravel()
    return d > np.median(d[1:])


def pdist(a, b):
    return min(int((phash(a) != phash(b)).sum()), int((phash(a) != phash(cv2.flip(b, 1))).sum()))


orb = cv2.ORB_create(1000)
bf = cv2.BFMatcher(cv2.NORM_HAMMING)


def feats(im):
    return orb.detectAndCompute(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), None)


def inliers(fa, fb):
    (ka, da), (kb, db) = fa, fb
    if da is None or db is None or len(da) < 10 or len(db) < 10:
        return 0
    good = [m[0] for m in bf.knnMatch(da, db, k=2) if len(m) == 2 and m[0].distance < 0.75 * m[1].distance]
    if len(good) < 8:
        return 0
    s = np.float32([ka[m.queryIdx].pt for m in good]).reshape(-1, 1, 2)
    t = np.float32([kb[m.trainIdx].pt for m in good]).reshape(-1, 1, 2)
    H, mask = cv2.findHomography(s, t, cv2.RANSAC, 4.0)
    return 0 if mask is None else int(mask.sum())


def orb_score(a, b):
    fb = feats(b)
    return max(inliers(feats(a), fb), inliers(feats(cv2.flip(a, 1)), fb))


def jpg(im, q):
    return cv2.imdecode(cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, q])[1], 1)


def crop(im, f):
    h, w = im.shape[:2]
    y, x = int(h * f * rng.random()), int(w * f * rng.random())
    return im[y:y + int(h * (1 - f)), x:x + int(w * (1 - f))].copy()


def rot(im, a):
    h, w = im.shape[:2]
    return cv2.warpAffine(im, cv2.getRotationMatrix2D((w / 2, h / 2), a, 1.15), (w, h), borderMode=cv2.BORDER_REFLECT)


def whatsapp(im):
    return jpg(cv2.resize(im, None, fx=.6, fy=.6, interpolation=cv2.INTER_AREA), 45)


def stamp(im):
    o = im.copy()
    h, w = o.shape[:2]
    cv2.rectangle(o, (0, h - h // 7), (w, h), (0, 0, 0), -1)
    cv2.putText(o, "30-11-2026 10:22  12.97N 77.59E", (10, h - h // 20), 0, w / 900, (255, 255, 255), 2)
    return o


def screenshot(im):
    h, w = im.shape[:2]
    o = np.full((int(h * 1.5), w, 3), 18, np.uint8)
    o[int(h * .2):int(h * .2) + h] = im
    return jpg(o, 80)


def photo_of_screen(im):
    """Simulated, not a real re-photograph: perspective, moire, glare, blur, bezel."""
    h, w = im.shape[:2]
    o = np.full((int(h * 1.25), int(w * 1.25), 3), 25, np.uint8)
    H, W2 = o.shape[:2]
    j = lambda: rng.uniform(-.05, .05)
    dst = np.float32([[W2 * (.1 + j()), H * (.1 + j())], [W2 * (.9 + j()), H * (.1 + j())],
                      [W2 * (.9 + j()), H * (.9 + j())], [W2 * (.1 + j()), H * (.9 + j())]])
    M = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), dst)
    cv2.warpPerspective(im, M, (W2, H), dst=o, borderMode=cv2.BORDER_TRANSPARENT)
    yy, xx = np.mgrid[:H, :W2]
    m = 1 + .08 * np.sin(xx * 1.9 + yy * .35)
    glare = 90 * np.exp(-(((xx - W2 * .7) / (W2 * .18)) ** 2 + ((yy - H * .3) / (H * .18)) ** 2))
    f = o.astype(np.float32) * m[..., None] * .85 + glare[..., None] + rng.normal(0, 6, o.shape)
    return jpg(cv2.GaussianBlur(np.clip(f, 0, 255).astype(np.uint8), (5, 5), 0), 60)


CHEATS = {
    "Same file, untouched": lambda i: i.copy(),
    "Re-saved (JPEG 30)": lambda i: jpg(i, 30),
    "WhatsApp-like (60% size, JPEG 45)": whatsapp,
    "Brighter +40%": lambda i: cv2.convertScaleAbs(i, alpha=1.25, beta=25),
    "Fake GPS/time stamp added": stamp,
    "Cropped 10%": lambda i: crop(i, .10),
    "Cropped 30%": lambda i: crop(i, .30),
    "Rotated 8 degrees": lambda i: rot(i, 8),
    "Mirrored": lambda i: cv2.flip(i, 1),
    "Screenshot with bars": screenshot,
    "Photo of a screen (simulated)": photo_of_screen,
}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folders", nargs="+")
    ap.add_argument("--pairs")
    ap.add_argument("--phash", type=int, default=8)
    ap.add_argument("--orb", type=int, default=25)
    ap.add_argument("--min-features", type=int, default=0, help="skip smooth photos with fewer ORB points")
    a = ap.parse_args()
    ims, names, hashes = [], [], []
    for f in a.folders:
        for r, _, fs in os.walk(f):
            for n in sorted(fs):
                if not n.lower().endswith((".jpg", ".jpeg", ".png")):
                    continue
                p = os.path.join(r, n)
                if os.path.getsize(p) < 20000:
                    continue
                im = load(p)
                if im is None or min(im.shape[:2]) < 200:
                    continue
                if len(orb.detect(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), None)) < a.min_features:
                    continue
                g = phash(im)
                if any((g != h).sum() <= 6 for h in hashes):  # same picture at another size
                    continue
                hashes.append(g)
                ims.append(im)
                names.append(p)
    n = len(ims)
    sha = [hashlib.sha256(i.tobytes()).hexdigest() for i in ims]
    print(f"{n} different photos; flag if phash distance <= {a.phash} or orb inliers >= {a.orb}\n")
    print("| Cheat | Exact file hash | phash | orb | either |\n|---|---|---|---|---|")
    tot = [0, 0, 0, 0]
    for k, fn in CHEATS.items():
        c = [0, 0, 0, 0]
        for im, s in zip(ims, sha):
            x = fn(im)
            e = hashlib.sha256(x.tobytes()).hexdigest() == s
            p, o = pdist(im, x) <= a.phash, orb_score(im, x) >= a.orb
            for q, v in enumerate((e, p, o, p or o)):
                c[q] += v
        tot = [t + v for t, v in zip(tot, c)]
        print(f"| {k} | " + " | ".join(f"{v}/{n}" for v in c) + " |")
    t = n * len(CHEATS)
    print("| **All** | " + " | ".join(f"**{v}/{t} ({100 * v / t:.0f}%)**" for v in tot) + " |")
    fp = [0, 0, 0]
    worst = 0
    pairs = list(itertools.combinations(range(n), 2))
    for i, j in pairs:
        p = pdist(ims[i], ims[j]) <= a.phash
        s = orb_score(ims[i], ims[j])
        worst = max(worst, s)
        o = s >= a.orb
        if p or o:
            print("false alarm, look by eye:", os.path.basename(names[i]), "|", os.path.basename(names[j]), "orb", s)
        for q, v in enumerate((p, o, p or o)):
            fp[q] += v
    print(f"\nFalse alarms on {len(pairs)} unrelated pairs: phash {fp[0]}, orb {fp[1]}, either {fp[2]} (highest orb score {worst})")
    if a.pairs:
        seen = fl = 0
        for f in sorted(os.listdir(a.pairs)):
            b, ext = os.path.splitext(f)
            q = os.path.join(a.pairs, b[:-2] + "_b" + ext)
            if b.endswith("_a") and os.path.exists(q):
                x, y = load(os.path.join(a.pairs, f)), load(q)
                d, s = pdist(x, y), orb_score(x, y)
                seen += 1
                fl += d <= a.phash or s >= a.orb
                print(b[:-2], "phash", d, "orb", s)
        print(f"Same vehicle, different real photo: {fl}/{seen} wrongly flagged")


main()
