"""SIMULATION. Can the server read a one-time QR shown on the driver's phone,
when that phone is only a small part of the mechanic's photo?

Each trial pastes a QR (on a white phone screen) into a 1600 px wide photo at a chosen
size, then adds tilt, perspective, blur, noise, glare and JPEG compression.
A pass means the decoded text is EXACTLY the code the server issued.
Run: python qr_in_photo_test.py BACKGROUND_FOLDER [...]
"""
import os
import secrets
import sys

import cv2
import numpy as np

rng = np.random.default_rng(5)
enc, dec = cv2.QRCodeEncoder_create(), cv2.QRCodeDetector()
N = 60


def make(code):
    q = enc.encode(code)
    q = cv2.resize(q, (400, 400), interpolation=cv2.INTER_NEAREST)
    return np.full((520, 520), 255, np.uint8), q


def scene(bg, code, frac, blur, noise, glare, tilt):
    card, q = make(code)
    card[60:460, 60:460] = q
    h, w = bg.shape[:2]
    s = int(w * frac * 1.3)
    x, y = rng.integers(0, w - s), rng.integers(0, h - s)
    j = lambda: rng.uniform(-tilt, tilt) * s
    src = np.float32([[0, 0], [520, 0], [520, 520], [0, 520]])
    dst = np.float32([[x + j(), y + j()], [x + s + j(), y + j()], [x + s + j(), y + s + j()], [x + j(), y + s + j()]])
    M = cv2.getPerspectiveTransform(src, dst)
    o = bg.copy()
    layer = cv2.warpPerspective(cv2.cvtColor(card, cv2.COLOR_GRAY2BGR), M, (w, h), flags=cv2.INTER_AREA)
    mask = cv2.warpPerspective(np.full((520, 520), 255, np.uint8), M, (w, h))
    o[mask > 127] = layer[mask > 127]
    f = o.astype(np.float32)
    if glare:
        yy, xx = np.mgrid[:h, :w]
        f += glare * np.exp(-((xx - x - s * .7) ** 2 + (yy - y - s * .3) ** 2) / (2 * (s * .3) ** 2))[..., None]
    f = np.clip(f + rng.normal(0, noise, f.shape), 0, 255).astype(np.uint8)
    if blur:
        f = cv2.GaussianBlur(f, (0, 0), blur)
    return cv2.imdecode(cv2.imencode(".jpg", f, [cv2.IMWRITE_JPEG_QUALITY, 60])[1], 1)


def read(im):
    for z in (1, 2):
        try:
            t = dec.detectAndDecode(im if z == 1 else cv2.resize(im, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC))[0]
        except cv2.error:
            t = ""
        if t:
            return t
    return ""


bgs = []
for f in sys.argv[1:]:
    for r, _, fs in os.walk(f):
        for n in fs:
            if n.lower().endswith((".jpg", ".jpeg")):
                im = cv2.imdecode(np.fromfile(os.path.join(r, n), np.uint8), 1)
                if im is not None and min(im.shape[:2]) >= 600:
                    bgs.append(cv2.resize(im, (1600, 1200), interpolation=cv2.INTER_AREA))
print(f"{len(bgs)} backgrounds, {N} trials per cell\n")
LEVELS = {"Good (steady, slight tilt)": (.6, 4, 0, .03), "Average (soft, tilted, some glare)": (1.2, 8, 60, .08),
          "Bad (blurred, strong glare)": (2.2, 14, 130, .12)}
SIZES = (.06, .10, .15, .25)
print("| Photo quality | " + " | ".join(f"QR is {int(s * 100)}% of width" for s in SIZES) + " |")
print("|---" * (len(SIZES) + 1) + "|")
wrong = 0
for k, (b, n, g, t) in LEVELS.items():
    row = []
    for s in SIZES:
        ok = 0
        for _ in range(N):
            code = "SHY" + secrets.token_hex(5).upper()
            got = read(scene(bgs[rng.integers(len(bgs))], code, s, b, n, g, t))
            ok += got == code
            wrong += bool(got) and got != code
        row.append(f"{100 * ok / N:.0f}%")
    print(f"| {k} | " + " | ".join(row) + " |")
print(f"\nRead as a wrong code: {wrong}")
