"""Live check: rented vehicles (ADR-068).

    RENTALS_ENABLED=true python tests/integration/check_rentals.py

Needs alembic/0028. Real database through the real app; identity by
dependency_overrides, storage held in memory, rate limits off. Jobs are written
by SQL (dispatch is not under test here). Rows are scoped by the phones
+919000000780 to +919000000784 and removed at the end.
"""
import asyncio
import io
import sys
import uuid
from pathlib import Path

for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass
sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import httpx  # noqa: E402
import numpy as np  # noqa: E402
import psycopg2  # noqa: E402
import psycopg2.extras  # noqa: E402
from fastapi import Request  # noqa: E402
from PIL import Image  # noqa: E402

from app.config.database import AsyncSessionLocal, engine  # noqa: E402
from app.config.settings import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas.rental import CHECK_ITEMS  # noqa: E402
from app.services import rental_service  # noqa: E402
from app.services.auth_service import Identity  # noqa: E402
from app.utils import auth, rate_limit, storage  # noqa: E402

S = get_settings()
if not S.RENTALS_ENABLED:
    sys.exit("Set RENTALS_ENABLED=true")
PHONES = [f"+91900000078{i}" for i in range(5)]
conn = psycopg2.connect(S.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://"))
conn.autocommit = True
_results: list[bool] = []
ALL_OK = {k: "ok" for k in CHECK_ITEMS}
SIDES = ("front", "back", "left", "right")


def check(label, ok, detail=""):
    _results.append(bool(ok))
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}" + (f"  - {detail}" if not ok else ""))


def section(t):
    print(f"\n{t}\n" + "-" * len(t))


def rows(sql, params=None):
    q = conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor)
    q.execute(sql, {k: str(v) if isinstance(v, uuid.UUID) else v for k, v in (params or {}).items()})
    return q.fetchall() if q.description else []


def one(sql, params=None):
    r = rows(sql, params)
    return r[0] if r else None


def cleanup():
    us = "SELECT id FROM users WHERE phone = ANY(%(p)s)"
    js = f"SELECT id FROM jobs WHERE user_id IN ({us})"
    for sql in (
        f"DELETE FROM rentals WHERE user_id IN ({us})",       # cascades to checks, photos, reimbursements
        f"DELETE FROM payments WHERE job_id IN ({js})",
        f"DELETE FROM job_status_history WHERE job_id IN ({js})",
        f"DELETE FROM jobs WHERE id IN ({js})",
        f"DELETE FROM vehicles WHERE user_id IN ({us})",
        f"DELETE FROM users WHERE id IN ({us})",
    ):
        rows(sql, {"p": PHONES})


TABLES = ("users", "vehicles", "jobs", "payments", "rentals", "rental_checks", "rental_check_photos",
          "rental_reimbursements")


def counts():
    return {t: one(f"SELECT count(*) n FROM {t}")["n"] for t in TABLES}


# --- seams -------------------------------------------------------------------------

WHO: dict[str, Identity] = {}
STORE: dict[str, bytes] = {}


async def fake_identity(request: Request):
    return WHO[request.headers["x-test-who"]]


async def _up(path, data, ct):
    STORE[path] = data


async def _del(paths):
    for p in paths:
        STORE.pop(p, None)


async def _view(path):
    return "https://example.test/" + path


async def _nothing(*a, **k):
    return None

app.dependency_overrides[auth.get_current_identity] = fake_identity
storage.upload, storage.delete_objects, storage.signed_view_url = _up, _del, _view
rate_limit.check = _nothing


def photo(seed=1, exif_make=None, size=(900, 700)):
    rng = np.random.default_rng(seed)
    im = Image.fromarray(rng.integers(40, 210, (7, 9, 3), dtype=np.uint8)).resize(size, Image.Resampling.BICUBIC)
    buf = io.BytesIO()
    kw = {"quality": 88}
    if exif_make:
        ex = Image.Exif()
        ex[0x010F] = exif_make
        kw["exif"] = ex.tobytes()
    im.save(buf, "JPEG", **kw)
    return buf.getvalue()


async def main():
    cleanup()
    base = counts()
    svc_id = one("SELECT id FROM services ORDER BY id LIMIT 1")["id"]

    def user(n, name):
        uid = one("INSERT INTO users(id,name,phone) VALUES (gen_random_uuid(),%(n)s,%(p)s) RETURNING id",
                  {"n": name, "p": PHONES[n]})["id"]
        WHO[name] = Identity(role="user", local_id=uuid.UUID(str(uid)), auth_user_id=str(uuid.uuid4()))
        return str(uid)

    def vehicle(uid, number):
        return str(one("INSERT INTO vehicles(id,user_id,vehicle_type,make,model,vehicle_number) VALUES "
                       "(gen_random_uuid(),%(u)s,'two_wheeler','Honda','Activa',%(n)s) RETURNING id",
                       {"u": uid, "n": number})["id"])

    def job(uid, vid, number, *, status="completed", price=350, ago="0 minutes", paid=False):
        jid = one("INSERT INTO jobs(id,user_id,vehicle_id,vehicle_number,service_id,pickup_location,status,"
                  "price_final,requested_at,completed_at) VALUES (gen_random_uuid(),%(u)s,%(v)s,%(n)s,%(s)s,"
                  "ST_SetSRID(ST_MakePoint(77.59,12.97),4326)::geography,%(st)s,%(pr)s,"
                  "now() - CAST(%(ago)s AS interval), now()) RETURNING id",
                  {"u": uid, "v": vid, "n": number, "s": svc_id, "st": status, "pr": price, "ago": ago})["id"]
        if paid:
            rows("INSERT INTO payments(id,job_id,amount,status) VALUES (gen_random_uuid(),%(j)s,%(a)s,'paid')",
                 {"j": jid, "a": price})
        return str(jid)

    ids = {n: user(i, n) for i, n in enumerate(("renter", "stranger", "racer"))}
    rv = vehicle(ids["renter"], "KA01RN0001")
    other_v = vehicle(ids["renter"], "KA01RN0002")
    sv = vehicle(ids["stranger"], "KA01RN0003")
    racer_v = vehicle(ids["racer"], "KA01RN0004")
    spare_v = vehicle(ids["renter"], "KA01RN0005")   # no jobs, so it can be deleted in section 9

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=60) as http:
        async def c(who, method, path, json=None, content=None):
            headers = {"x-test-who": who}
            if content is not None:
                headers["content-type"] = "image/jpeg"
            r = await http.request(method, "/api/v1" + path, json=json, content=content, headers=headers)
            body = r.json() if r.content else {}
            return r.status_code, body.get("data"), (body.get("error") or {}).get("code")

        async def send(who, rid, stage, side, data):
            return await c(who, "POST", f"/rentals/{rid}/checks/{stage}/photos/{side}", content=data)

        section("1. Switch")
        S.RENTALS_ENABLED = False
        st, d, e = await c("renter", "GET", "/rentals/active")
        check("switch off: GET /rentals/active is 404 RENTALS_DISABLED", st == 404 and e == "RENTALS_DISABLED", (st, e))
        st, d, e = await c("renter", "POST", "/rentals", {"vehicle_id": rv, "shop_name": "Ravi Rentals"})
        check("switch off: starting one is 404 too", st == 404 and e == "RENTALS_DISABLED", (st, e))
        S.RENTALS_ENABLED = True
        st, d, e = await c("renter", "GET", "/rentals/active")
        check("switch on, nothing rented: 200 with rental null", st == 200 and d == {"rental": None}, (st, d, e))

        section("2. Start")
        st, d, e = await c("renter", "POST", "/rentals", {"vehicle_id": sv, "shop_name": "Ravi Rentals"})
        check("someone else's vehicle: 404 VEHICLE_NOT_FOUND", st == 404 and e == "VEHICLE_NOT_FOUND", (st, e))
        st, d, e = await c("renter", "POST", "/rentals", {"vehicle_id": rv, "shop_name": "Ravi Rentals",
                                                           "return_by": "2020-01-01T10:00:00+05:30"})
        check("a return time in the past: 422", st == 422, (st, e))
        st, d, e = await c("renter", "POST", "/rentals", {"vehicle_id": rv, "shop_name": "Ravi Rentals",
                                                           "shop_phone": "12345"})
        check("a shop phone that is not an Indian mobile: 422", st == 422, (st, e))
        st, d, e = await c("renter", "POST", "/rentals", {"vehicle_id": rv, "shop_name": "Ravi Rentals",
                                                           "user_id": ids["stranger"]})
        check("a user_id in the body is refused, not ignored (422)", st == 422, (st, e))
        before = job(ids["renter"], rv, "KA01RN0001", ago="2 hours", paid=True)
        st, r, e = await c("renter", "POST", "/rentals", {"vehicle_id": rv, "shop_name": " Ravi  Rentals ",
                                                           "shop_phone": "98765 43210"})
        check("start: 201, active, number copied, name tidied, phone in one format",
              st == 201 and r["state"] == "active" and r["vehicle_number"] == "KA01RN0001"
              and r["shop_name"] == "Ravi Rentals" and r["shop_phone"] == "+919876543210", (st, r, e))
        rid = r["id"]
        check("a new rental: no checks, no bills, the checklist items listed",
              r["checks"] == {"pickup": None, "return": None} and r["bills"] == [] and r["check_items"] == list(CHECK_ITEMS),
              r)
        st, d, e = await c("renter", "POST", "/rentals", {"vehicle_id": other_v, "shop_name": "Another"})
        check("a second active rental: 409 RENTAL_ALREADY_ACTIVE", st == 409 and e == "RENTAL_ALREADY_ACTIVE", (st, e))
        st, d, e = await c("renter", "GET", "/rentals/active")
        check("GET /rentals/active returns it", st == 200 and d["rental"]["id"] == rid, (st, e))
        for path in (f"/rentals/{rid}", f"/rentals/{rid}/checks/pickup/photos/front/url"):
            st, d, e = await c("stranger", "GET", path)
            check(f"a stranger gets 404 RENTAL_NOT_FOUND on GET {path.split(rid)[1] or '/'}",
                  st == 404 and e == "RENTAL_NOT_FOUND", (st, e))
        st, d, e = await send("stranger", rid, "pickup", "front", photo())
        check("a stranger cannot add a photo (404)", st == 404 and e == "RENTAL_NOT_FOUND", (st, e))

        section("3. Pick-up check")
        st, d, e = await send("renter", rid, "pickup", "front", b"this is not a jpeg")
        check("an unreadable file: 422 RENTAL_BAD_PHOTO, nothing stored", st == 422 and e == "RENTAL_BAD_PHOTO"
              and not STORE, (st, e))
        st, d, e = await send("renter", rid, "pickup", "front", b"\xff" * (rental_service.PHOTO_MAX_BYTES + 1))
        check("over 5 MB: 413 PROOF_PHOTO_TOO_LARGE", st == 413 and e == "PROOF_PHOTO_TOO_LARGE", (st, e))
        st, d, e = await send("renter", rid, "sideways", "front", photo())
        check("an unknown stage: 422", st == 422, (st, e))
        st, d, e = await c("renter", "POST", f"/rentals/{rid}/checks/pickup/submit", {"items": ALL_OK})
        check("submit with no photos: 409 RENTAL_CHECK_INCOMPLETE", st == 409 and e == "RENTAL_CHECK_INCOMPLETE", (st, e))
        st, r, e = await send("renter", rid, "pickup", "front", photo(1, exif_make="SecretPhoneMaker"))
        pk = r["checks"]["pickup"] if r else None
        check("first photo: the check opens, one side in, three missing",
              st == 200 and pk["state"] == "open" and [p["side"] for p in pk["photos"]] == ["front"]
              and pk["missing_sides"] == ["back", "left", "right"], (st, e))
        stored = [v for k, v in STORE.items() if k.startswith(f"rentals/{rid}/pickup/front-")]
        check("the stored file is a re-encoded JPEG without the phone's EXIF",
              len(stored) == 1 and stored[0][:2] == b"\xff\xd8" and b"SecretPhoneMaker" not in stored[0])
        row = one("SELECT p.photo_sha256, p.taken_at FROM rental_check_photos p JOIN rental_checks c ON c.id=p.check_id "
                  "WHERE c.rental_id=%(r)s AND p.side='front'", {"r": rid})
        import hashlib
        check("its SHA-256 is of the stored bytes; taken_at is the server's time",
              row and row["photo_sha256"] == hashlib.sha256(stored[0]).hexdigest() and row["taken_at"] is not None)
        old_key = next(k for k in STORE if k.startswith(f"rentals/{rid}/pickup/front-"))
        st, r, e = await send("renter", rid, "pickup", "front", photo(2))
        check("retake: still one front photo, the old file deleted, the hash changed",
              st == 200 and old_key not in STORE and len([k for k in STORE if "/pickup/front-" in k]) == 1
              and one("SELECT count(*) n FROM rental_check_photos p JOIN rental_checks c ON c.id=p.check_id "
                      "WHERE c.rental_id=%(r)s", {"r": rid})["n"] == 1, (st, e))
        for i, side in enumerate(SIDES[1:], start=3):
            st, r, e = await send("renter", rid, "pickup", side, photo(i))
        check("all four sides in", st == 200 and r["checks"]["pickup"]["missing_sides"] == [], (st, e))
        bad_items = dict(ALL_OK)
        bad_items.pop("horn")
        st, d, e = await c("renter", "POST", f"/rentals/{rid}/checks/pickup/submit", {"items": bad_items})
        check("a checklist missing an item: 422", st == 422, (st, e))
        st, d, e = await c("renter", "POST", f"/rentals/{rid}/checks/pickup/submit",
                           {"items": ALL_OK, "odometer_km": 12000})
        check("a typed reading without the odometer photo: 409 naming it",
              st == 409 and e == "RENTAL_CHECK_INCOMPLETE", (st, e))
        st, r, e = await send("renter", rid, "pickup", "odometer", photo(7))
        check("odometer photo kept, never counted as a missing side",
              st == 200 and r["checks"]["pickup"]["missing_sides"] == []
              and [p["side"] for p in r["checks"]["pickup"]["photos"]][-1] == "odometer", (st, e))
        st, r, e = await c("renter", "POST", f"/rentals/{rid}/checks/pickup/submit",
                           {"items": {**ALL_OK, "seat": "problem"}, "level_pct": 80, "odometer_km": 12000,
                            "note": "  seat torn   at back "})
        pk = r["checks"]["pickup"] if r else {}
        check("submit: done, readings and tidied note kept",
              st == 200 and pk["state"] == "done" and pk["done_at"] and pk["odometer_km"] == 12000
              and pk["level_pct"] == 80 and pk["note"] == "seat torn at back" and pk["items"]["seat"] == "problem",
              (st, e, pk))
        st, d, e = await c("renter", "POST", f"/rentals/{rid}/checks/pickup/submit", {"items": ALL_OK})
        check("submitting again: 409 RENTAL_CHECK_LOCKED", st == 409 and e == "RENTAL_CHECK_LOCKED", (st, e))
        n_store = len(STORE)
        st, d, e = await send("renter", rid, "pickup", "left", photo(9))
        check("a photo after submit: 409 RENTAL_CHECK_LOCKED and the upload is thrown away",
              st == 409 and e == "RENTAL_CHECK_LOCKED" and len(STORE) == n_store, (st, e, len(STORE), n_store))
        st, d, e = await c("renter", "GET", f"/rentals/{rid}/checks/pickup/photos/left/url")
        check("the renter gets a 60-second link", st == 200 and d["expires_in"] == storage.VIEW_URL_TTL_S
              and d["url"].startswith("https://example.test/rentals/"), (st, d, e))
        st, d, e = await c("renter", "GET", f"/rentals/{rid}/checks/return/photos/left/url")
        check("no return photo yet: 404 RENTAL_PHOTO_NOT_FOUND", st == 404 and e == "RENTAL_PHOTO_NOT_FOUND", (st, e))

        section("4. Bills")
        paid_bill = job(ids["renter"], rv, "KA01RN0001", price=350, paid=True)
        open_bill = job(ids["renter"], None, "KA01RN0001", price=500)        # matched on the number
        job(ids["renter"], other_v, "KA01RN0002", price=999)                  # another vehicle
        job(ids["renter"], rv, "KA01RN0001", status="cancelled", price=111)   # not completed
        st, r, e = await c("renter", "GET", f"/rentals/{rid}")
        bill_ids = {b["job_id"] for b in r["bills"]}
        check("bills: only this vehicle's completed jobs during the rental (by id or by number)",
              st == 200 and bill_ids == {paid_bill, open_bill} and before not in bill_ids, (st, bill_ids))
        check("totals: 850 billed, 850 not paid back; paid flag from the payment",
              float(r["bills_total"]) == 850 and float(r["not_reimbursed_total"]) == 850
              and {b["job_id"]: b["paid"] for b in r["bills"]} == {paid_bill: True, open_bill: False}, r)
        st, r, e = await c("renter", "PUT", f"/rentals/{rid}/bills/{paid_bill}/reimbursed", {"reimbursed": True})
        check("mark paid back: 500 still owed", st == 200 and float(r["not_reimbursed_total"]) == 500
              and any(b["job_id"] == paid_bill and b["reimbursed_at"] for b in r["bills"]), (st, e))
        st, r, e = await c("renter", "PUT", f"/rentals/{rid}/bills/{paid_bill}/reimbursed", {"reimbursed": True})
        check("marking twice is harmless", st == 200 and float(r["not_reimbursed_total"]) == 500, (st, e))
        st, d, e = await c("renter", "PUT", f"/rentals/{rid}/bills/{before}/reimbursed", {"reimbursed": True})
        check("a job from before the rental: 404 RENTAL_BILL_NOT_FOUND", st == 404 and e == "RENTAL_BILL_NOT_FOUND", (st, e))
        st, d, e = await c("stranger", "PUT", f"/rentals/{rid}/bills/{open_bill}/reimbursed", {"reimbursed": True})
        check("a stranger cannot mark it (404)", st == 404 and e == "RENTAL_NOT_FOUND", (st, e))

        section("5. Change the rental")
        st, r, e = await c("renter", "PATCH", f"/rentals/{rid}", {"return_by": "2020-01-01T10:00:00+05:30"})
        check("a return time before the start: 422", st == 422, (st, e))
        st, r, e = await c("renter", "PATCH", f"/rentals/{rid}", {"shop_phone": None, "shop_name": "Ravi Bikes"})
        check("clear the phone and rename the shop", st == 200 and r["shop_phone"] is None
              and r["shop_name"] == "Ravi Bikes", (st, e))
        rows("UPDATE rentals SET starts_at = starts_at - interval '1 hour', return_by = starts_at - interval '30 minutes' "
             "WHERE id=%(r)s", {"r": rid})
        st, r, e = await c("renter", "GET", f"/rentals/{rid}")
        check("past the return time: overdue is true (derived, not stored)", st == 200 and r["overdue"] is True, (st, e))

        section("6. Return check and comparison")
        pick_bytes = photo(2)
        st, r, e = await send("renter", rid, "return", "front", pick_bytes)
        rt = r["checks"]["return"] if r else {}
        check("a return photo identical to the pick-up one gets a warning",
              st == 200 and rt["photos"][0]["warnings"] == [rental_service.WARN_SAME_AS_PICKUP], (st, e, rt))
        for i, side in enumerate(SIDES, start=20):
            st, r, e = await send("renter", rid, "return", side, photo(i))
        st, r, e = await send("renter", rid, "return", "odometer", photo(27))
        check("retaking with a new photo clears the warning", st == 200
              and all(p["warnings"] == [] for p in r["checks"]["return"]["photos"]), (st, e))
        st, d, e = await c("renter", "POST", f"/rentals/{rid}/checks/return/submit",
                           {"items": ALL_OK, "odometer_km": 11999})
        check("return odometer below pick-up: 400 ODOMETER_WENT_DOWN", st == 400 and e == "ODOMETER_WENT_DOWN", (st, e))
        st, r, e = await c("renter", "POST", f"/rentals/{rid}/checks/return/submit",
                           {"items": {**ALL_OK, "brakes": "problem"}, "odometer_km": 12085, "level_pct": 35})
        cmp_ = r["comparison"] if r else None
        check("comparison: brakes new, seat fixed, 85 km, level -45",
              st == 200 and cmp_ == {"new_problems": ["brakes"], "fixed": ["seat"], "km_driven": 85, "level_change": -45},
              (st, e, cmp_))
        st, d, e = await send("renter", rid, "pickup", "front", photo(50))
        check("pick-up can no longer change after the return check (409)", st == 409 and e == "RENTAL_CHECK_LOCKED", (st, e))

        section("7. Races")
        # Two "End rental" taps at once: one wins, the other sees it ended.
        res = await asyncio.gather(*(c("renter", "POST", f"/rentals/{rid}/end") for _ in range(2)))
        sts = sorted(x[0] for x in res)
        check("two ends at once: one 200, one 409 RENTAL_NOT_ACTIVE",
              sts == [200, 409] and any(x[2] == "RENTAL_NOT_ACTIVE" for x in res), res)
        res = await asyncio.gather(*(c("racer", "POST", "/rentals", {"vehicle_id": racer_v, "shop_name": f"Shop {i}"})
                                     for i in range(3)))
        sts = sorted(x[0] for x in res)
        check("three starts at once: exactly one 201, the rest 409 RENTAL_ALREADY_ACTIVE",
              sts == [201, 409, 409] and all(x[2] == "RENTAL_ALREADY_ACTIVE" for x in res if x[0] == 409), res)
        check("and only one active row exists",
              one("SELECT count(*) n FROM rentals WHERE user_id=%(u)s AND state='active'", {"u": ids["racer"]})["n"] == 1)
        rr = next(x[1]["id"] for x in res if x[0] == 201)
        for i, side in enumerate(SIDES, start=60):
            await send("racer", rr, "pickup", side, photo(i))
        res = await asyncio.gather(
            c("racer", "POST", f"/rentals/{rr}/checks/pickup/submit", {"items": ALL_OK}),
            send("racer", rr, "pickup", "front", photo(70)))
        sub, ph = res
        final = one("SELECT c.state, (SELECT count(*) FROM rental_check_photos p WHERE p.check_id=c.id) n "
                    "FROM rental_checks c WHERE c.rental_id=%(r)s AND c.stage='pickup'", {"r": rr})
        check("submit racing a retake: the submit wins or the retake lands first; never a photo after done",
              sub[0] == 200 and ph[0] in (200, 409) and final["state"] == "done" and final["n"] == 4, (sub, ph, final))
        live = {k for k in STORE if k.startswith(f"rentals/{rr}/pickup/")}
        kept = {r["photo_path"] for r in rows("SELECT p.photo_path FROM rental_check_photos p JOIN rental_checks c "
                                                "ON c.id=p.check_id WHERE c.rental_id=%(r)s", {"r": rr})}
        check("storage holds exactly the four kept files (no orphan from the losing upload)", live == kept, (live, kept))

        section("8. After the end")
        st, r, e = await c("renter", "GET", f"/rentals/{rid}")
        check("ended: state, ended_at, not overdue", st == 200 and r["state"] == "ended" and r["ended_at"]
              and r["overdue"] is False, (st, e))
        st, d, e = await send("renter", rid, "return", "front", photo(80))
        check("photos after the end: 409 RENTAL_NOT_ACTIVE", st == 409 and e == "RENTAL_NOT_ACTIVE", (st, e))
        st, d, e = await c("renter", "PATCH", f"/rentals/{rid}", {"shop_name": "Late change"})
        check("changing after the end: 409 RENTAL_NOT_ACTIVE", st == 409 and e == "RENTAL_NOT_ACTIVE", (st, e))
        late = job(ids["renter"], rv, "KA01RN0001", price=77)
        st, r, e = await c("renter", "PUT", f"/rentals/{rid}/bills/{open_bill}/reimbursed", {"reimbursed": True})
        check("the shop pays back later: allowed after the end; nothing owed",
              st == 200 and float(r["not_reimbursed_total"]) == 0, (st, e))
        check("a job after the end is not a bill of this rental", late not in {b["job_id"] for b in r["bills"]})
        st, r, e = await c("renter", "PUT", f"/rentals/{rid}/bills/{open_bill}/reimbursed", {"reimbursed": False})
        check("undo the mark", st == 200 and float(r["not_reimbursed_total"]) == 500, (st, e))
        st, d, e = await c("renter", "GET", "/rentals/active")
        check("no active rental now", st == 200 and d["rental"] is None, (st, d))
        st, r2, e = await c("renter", "POST", "/rentals", {"vehicle_id": spare_v, "shop_name": "Next Shop"})
        check("a new rental can start after the end", st == 201, (st, e))
        st, lst, e = await c("renter", "GET", "/rentals?limit=10")
        check("history lists both, newest first", st == 200 and [x["id"] for x in lst] == [r2["id"], rid], (st, lst))
        st, lst, e = await c("stranger", "GET", "/rentals")
        check("a stranger's list is empty", st == 200 and lst == [], (st, lst))

        section("9. The vehicle row goes away")
        rows("DELETE FROM vehicles WHERE id=%(v)s", {"v": spare_v})
        st, r, e = await c("renter", "GET", f"/rentals/{r2['id']}")
        check("deleting the vehicle keeps the rental (vehicle_id null, number kept)",
              st == 200 and r["vehicle_id"] is None and r["vehicle_number"] == "KA01RN0005", (st, e, r))
        st, r, e = await c("renter", "POST", f"/rentals/{r2['id']}/end")
        check("and it can still be ended", st == 200 and r["state"] == "ended", (st, e))

        section("10. Retention")
        rows("UPDATE rentals SET ended_at = ended_at - interval '91 days', starts_at = starts_at - interval '91 days', "
             "return_by = NULL WHERE id=%(r)s", {"r": rid})
        async with AsyncSessionLocal() as db:
            n = await rental_service.sweep_photo_retention(db)
        left = rows("SELECT p.photo_path, p.photo_deleted_at, p.photo_sha256 FROM rental_check_photos p "
                    "JOIN rental_checks c ON c.id=p.check_id WHERE c.rental_id=%(r)s", {"r": rid})
        check("91 days after the end: 10 photos (8 sides, 2 odometer) deleted, rows and hashes kept",
              n == 10 and len(left) == 10 and all(x["photo_path"] is None and x["photo_deleted_at"] and x["photo_sha256"]
                                                 for x in left)
              and not any(k.startswith(f"rentals/{rid}/") for k in STORE), (n, len(left)))
        check("the racer's active rental kept its photos",
              len([k for k in STORE if k.startswith(f"rentals/{rr}/")]) == 4)
        st, d, e = await c("renter", "GET", f"/rentals/{rid}/checks/pickup/photos/left/url")
        check("after retention the link answers 404 RENTAL_PHOTO_NOT_FOUND",
              st == 404 and e == "RENTAL_PHOTO_NOT_FOUND", (st, e))
        st, r, e = await c("renter", "GET", f"/rentals/{rid}")
        check("the record still shows the sides, has_photo false",
              st == 200 and all(p["has_photo"] is False for p in r["checks"]["pickup"]["photos"]), (st, e))
        async with AsyncSessionLocal() as db:
            n2 = await rental_service.sweep_photo_retention(db)
        check("a second sweep finds nothing", n2 == 0, n2)

        section("11. Public keys cannot touch the tables (ADR-064)")
        for t in ("rentals", "rental_checks", "rental_check_photos", "rental_reimbursements"):
            bad = [(role, p) for role in ("anon", "authenticated") for p in ("SELECT", "INSERT", "UPDATE", "DELETE")
                   if one("SELECT has_table_privilege(%(r)s, %(t)s, %(p)s) ok", {"r": role, "t": t, "p": p})["ok"]]
            rls = one("SELECT relrowsecurity r FROM pg_class WHERE relname=%(t)s", {"t": t})["r"]
            check(f"{t}: RLS on, no privilege for anon/authenticated", rls and not bad, (rls, bad))

        section("12. A user's deletion takes the rentals with it")
        rows("DELETE FROM rentals WHERE user_id=%(u)s", {"u": ids["racer"]})   # jobs block a user delete; rentals cascade
        check("rental rows cascade to checks and photos",
              one("SELECT count(*) n FROM rental_checks c LEFT JOIN rentals r ON r.id=c.rental_id WHERE r.id IS NULL")["n"]
              == 0)

    await engine.dispose()
    section("13. Clean up")
    cleanup()
    check("database is back to where it was", counts() == base, (base, counts()))


try:
    asyncio.run(main())
finally:
    cleanup()
bad = _results.count(False)
print(f"\n{len(_results) - bad}/{len(_results)} checks passed")
sys.exit(1 if bad else 0)
