"""Reading the live code out of a photo, and the two warnings (ADR-063).

Pillow + zxing-cpp + numpy only; OpenCV does not fit comfortably beside the API
in 512 MB. Synchronous and CPU-bound: call it in a thread, one at a time.
Nothing here looks for a vehicle or a number plate. A person still looks.
"""
import base64
import hashlib
import io
from dataclasses import dataclass

import numpy as np
import zxingcpp
from PIL import Image, ImageFilter, ImageOps

MAX_PIXELS = 25_000_000
MIN_SIDE = 200
READ_SIDE = 2000
STORE_SIDE = 1600


class BadImage(Exception):
    pass


@dataclass
class Found:
    text: str
    share: float              # QR width as a share of the photo's longer side
    box: list                 # four (x, y) corners


@dataclass
class Photo:
    jpeg: bytes               # re-encoded: no EXIF, so no hidden GPS position
    sha256: str
    codes: list
    digital: bool             # looks like a screenshot, not a camera photo
    fingerprint: str


def load(data: bytes) -> Image.Image:
    """Decode to RGB. The header is checked before any pixel is."""
    try:
        im = Image.open(io.BytesIO(data))
        w, h = im.size
        if im.format not in ("JPEG", "PNG", "WEBP", "MPO"):
            raise BadImage("not an image")
        if w * h > MAX_PIXELS or min(w, h) < MIN_SIDE:
            raise BadImage("bad size")
        im.draft("RGB", (READ_SIDE, READ_SIDE))
        im = ImageOps.exif_transpose(im).convert("RGB")
    except BadImage:
        raise
    except Exception as exc:  # noqa: BLE001 - Pillow raises many kinds for a broken file
        raise BadImage("not an image") from exc
    im.thumbnail((READ_SIDE, READ_SIDE), Image.Resampling.LANCZOS)
    if min(im.size) < 100:
        raise BadImage("bad size")
    return im


def find_codes(im: Image.Image, prefix: str) -> list[Found]:
    """Every QR in the photo that looks like ours. Tries harder only when it finds none."""
    gray = im.convert("L")
    w, h = gray.size
    tries = (
        lambda: (gray, 1.0),
        lambda: (ImageOps.autocontrast(gray, cutoff=2), 1.0),
        lambda: (ImageOps.equalize(gray), 1.0),
        lambda: (gray.filter(ImageFilter.UnsharpMask(radius=3, percent=150, threshold=0)), 1.0),
        lambda: (gray.resize((w * 2, h * 2), Image.Resampling.BICUBIC), 2.0) if max(w, h) <= 1300 else None,
        lambda: (gray.resize((max(1, w // 2), max(1, h // 2)), Image.Resampling.BOX), 0.5),
    )
    for attempt in tries:
        got = attempt()
        if got is None:
            continue
        g, k = got
        hits = []
        for b in zxingcpp.read_barcodes(np.asarray(g), formats=zxingcpp.BarcodeFormat.QRCode):
            if not b.text.startswith(prefix):
                continue
            p = b.position
            box = [(c.x / k, c.y / k) for c in (p.top_left, p.top_right, p.bottom_right, p.bottom_left)]
            side = max(float(np.hypot(box[i][0] - box[(i + 1) % 4][0], box[i][1] - box[(i + 1) % 4][1]))
                       for i in range(4))
            hits.append(Found(b.text, side / max(w, h), box))
        if hits:
            return hits
    return []


def looks_digital(im: Image.Image, box) -> bool:
    """A camera never sees perfectly flat black and white; a screenshot or a
    pasted code does. Easy to beat by adding blur, so it only asks the manager to look."""
    n = 210
    tl, tr, br, bl = box
    quad = im.convert("L").transform(
        (n, n), Image.Transform.QUAD, (*tl, *bl, *br, *tr), Image.Resampling.BILINEAR)
    g = np.asarray(quad)[8:-8, 8:-8]
    dark, light = g[g < 90], g[g > 165]
    if min(dark.size, light.size) < .15 * g.size:
        return False
    d, w = np.percentile(dark, [25, 50, 75]), np.percentile(light, [25, 50, 75])
    return bool(d[1] <= 8 and w[1] >= 247 and d[2] - d[0] <= 5 and w[2] - w[0] <= 5)


def fingerprint(im: Image.Image, boxes) -> str:
    """A 64-bit difference hash, with our own QR greyed out so it never matches itself.
    Empty for a nearly blank picture: those all look alike."""
    g = np.array(im.convert("L"), dtype=np.uint8)
    for b in boxes:
        c = np.array(b)
        pad = (c.max(0) - c.min(0)) * .2
        x0, y0 = np.maximum(0, c.min(0) - pad).astype(int)
        x1, y1 = (c.max(0) + pad).astype(int)
        g[y0:y1, x0:x1] = 128
    small = np.asarray(Image.fromarray(g).resize((9, 8), Image.Resampling.BOX), dtype=np.int16)
    if small.std() < 6:
        return ""
    return np.packbits((small[:, 1:] > small[:, :-1]).ravel()).tobytes().hex()


def distance(a: str, b: str) -> int:
    return bin(int(a, 16) ^ int(b, 16)).count("1")


def analyse(data: bytes, prefix: str) -> Photo:
    im = load(data)
    codes = find_codes(im, prefix)
    boxes = [c.box for c in codes]
    digital = any(looks_digital(im, b) for b in boxes)
    fp = fingerprint(im, boxes)
    im.thumbnail((STORE_SIDE, STORE_SIDE), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=85)
    jpeg = buf.getvalue()
    return Photo(jpeg=jpeg, sha256=hashlib.sha256(jpeg).hexdigest(), codes=codes, digital=digital, fingerprint=fp)


def qr_data_uri(text: str, size: int = 720) -> str:
    m = np.asarray(zxingcpp.write_barcode(zxingcpp.BarcodeFormat.QRCode, text, quiet_zone=2, ec_level=4))
    k = max(1, size // m.shape[0])          # whole pixels per square
    img = Image.fromarray(m).resize((m.shape[1] * k, m.shape[0] * k), Image.Resampling.NEAREST)
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
