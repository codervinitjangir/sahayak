"""Everything that looks at pixels: reading the live QR and the reuse warning."""
import base64
import io
from dataclasses import dataclass

import cv2
import numpy as np
from PIL import Image

try:
    import zxingcpp
except ImportError:  # OpenCV alone still works, it just reads fewer hard photos
    zxingcpp = None

MAX_PIXELS = 60_000_000
PHASH_LIMIT = 8
ORB_LIMIT = 25


class BadImage(Exception):
    pass


@dataclass
class Found:
    text: str
    share: float  # QR width as a share of the photo's longer side
    box: list  # four (x, y) corners in the pixels of the image that was searched


def load(data: bytes) -> np.ndarray:
    """Decode to BGR, longer side at most 2400 px. Header is checked before pixels are."""
    try:
        with Image.open(io.BytesIO(data)) as im:
            w, h, fmt = *im.size, im.format
    except Exception as e:
        raise BadImage("not an image") from e
    if fmt not in ("JPEG", "PNG", "WEBP", "MPO"):
        raise BadImage("not an image")
    if w * h > MAX_PIXELS or min(w, h) < 200:
        raise BadImage("bad size")
    img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
    if img is None:
        raise BadImage("not an image")
    s = 2400 / max(img.shape[:2])
    return cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA) if s < 1 else img


def _scan(img):
    out = []
    if zxingcpp is not None:
        for b in zxingcpp.read_barcodes(img, formats=zxingcpp.BarcodeFormat.QRCode):
            p = b.position
            out.append((b.text, [(c.x, c.y) for c in (p.top_left, p.top_right, p.bottom_right, p.bottom_left)]))
    if not out:
        try:
            ok, texts, pts, _ = cv2.QRCodeDetector().detectAndDecodeMulti(img)
        except cv2.error:
            ok = False
        if ok:
            out = [(t, [tuple(map(float, c)) for c in q]) for t, q in zip(texts, pts) if t]
    return out


def find_codes(img, prefix: str) -> list[Found]:
    """Every QR in the photo that looks like ours. Tries harder only when it finds none."""
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    long = max(img.shape[:2])
    tries = [
        lambda: (gray, 1.0),
        lambda: (cv2.createCLAHE(3.0, (8, 8)).apply(gray), 1.0),
        lambda: (cv2.resize(gray, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC), 2.0),
        lambda: (cv2.addWeighted(gray, 2.2, cv2.GaussianBlur(gray, (0, 0), 3), -1.2, 0), 1.0),
        lambda: (cv2.resize(gray, None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA), 0.5),
    ]
    for t in tries:
        g, k = t()
        hits = []
        for text, box in _scan(g):
            if text.startswith(prefix):
                box = [(x / k, y / k) for x, y in box]
                side = max(np.hypot(box[i][0] - box[(i + 1) % 4][0], box[i][1] - box[(i + 1) % 4][1]) for i in range(4))
                hits.append(Found(text, float(side) / long, box))
        if hits:
            return hits
    return []


def looks_digital(img, box) -> bool:
    """A camera never sees pure flat black and white. A screenshot or a pasted QR does.
    Easy to beat by adding blur, so it only asks the manager to look."""
    c = np.float32(box)
    n = 210
    M = cv2.getPerspectiveTransform(c, np.float32([[0, 0], [n, 0], [n, n], [0, n]]))
    g = cv2.cvtColor(cv2.warpPerspective(img, M, (n, n), flags=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    g = g[8:-8, 8:-8]
    dark, light = g[g < 90], g[g > 165]
    if min(dark.size, light.size) < .15 * g.size:
        return False
    d, w = np.percentile(dark, [25, 50, 75]), np.percentile(light, [25, 50, 75])
    return bool(d[1] <= 8 and w[1] >= 247 and d[2] - d[0] <= 5 and w[2] - w[0] <= 5)


def fingerprint(img, boxes):
    """Perceptual hash + ORB points, with our own QR greyed out so it never matches itself."""
    img = img.copy()
    for b in boxes:
        c = np.array(b, np.float32)
        c = (c - c.mean(0)) * 1.4 + c.mean(0)
        cv2.fillConvexPoly(img, c.astype(np.int32), (128, 128, 128))
    s = 800 / max(img.shape[:2])
    g = cv2.cvtColor(cv2.resize(img, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
    d = cv2.dct(np.float32(cv2.resize(g, (32, 32), interpolation=cv2.INTER_AREA)))[:8, :8].ravel()
    ph = np.packbits(d > np.median(d[1:])).tobytes()
    kp, de = cv2.ORB_create(800).detectAndCompute(g, None)
    pts = np.float32([k.pt for k in kp]).tobytes() if kp else b""
    return ph, pts, (de.tobytes() if de is not None else b""), float(g.std())


def similar(a, b) -> bool:
    """True when two fingerprints look like the same picture. A warning, never a verdict."""
    pa, ka, da, sa = a
    pb, kb, db, sb = b
    if min(sa, sb) >= 12:  # nearly blank photos all hash alike
        if bin(int.from_bytes(pa, "big") ^ int.from_bytes(pb, "big")).count("1") <= PHASH_LIMIT:
            return True
    da, db = np.frombuffer(da, np.uint8).reshape(-1, 32), np.frombuffer(db, np.uint8).reshape(-1, 32)
    if len(da) < 10 or len(db) < 10:
        return False
    ka, kb = np.frombuffer(ka, np.float32).reshape(-1, 2), np.frombuffer(kb, np.float32).reshape(-1, 2)
    good = [m[0] for m in cv2.BFMatcher(cv2.NORM_HAMMING).knnMatch(da, db, k=2)
            if len(m) == 2 and m[0].distance < .75 * m[1].distance]
    if len(good) < 8:
        return False
    H, mask = cv2.findHomography(np.float32([ka[m.queryIdx] for m in good]), np.float32([kb[m.trainIdx] for m in good]),
                                 cv2.RANSAC, 4.0)
    return mask is not None and int(mask.sum()) >= ORB_LIMIT


def qr_png(text: str, size: int = 720) -> bytes:
    p = cv2.QRCodeEncoder_Params()
    p.correction_level = cv2.QRCodeEncoder_CORRECT_LEVEL_M
    q = cv2.QRCodeEncoder_create(p).encode(text)
    q = cv2.copyMakeBorder(q, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=255)  # the encoder already adds 2; the page adds more white
    k = max(1, size // q.shape[0])  # whole pixels per square, so every square is the same size
    q = cv2.resize(q, None, fx=k, fy=k, interpolation=cv2.INTER_NEAREST)
    return cv2.imencode(".png", q)[1].tobytes()


def qr_data_uri(text: str) -> str:
    return "data:image/png;base64," + base64.b64encode(qr_png(text)).decode()
