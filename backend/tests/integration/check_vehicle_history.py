"""Live check: vehicle history (ADR-065), service due (ADR-066), rental hand-over (ADR-067).

    FLEET_ENABLED=true FLEET_PROOF_ENABLED=true python tests/integration/check_vehicle_history.py

Needs alembic/0025 and 0027. Real database through the real app; identity by
dependency_overrides, storage held in memory, dispatch off (partners are put on
jobs by SQL). Rows are scoped by the phones +919000000865 to +919000000869 and
removed at the end.
"""
import asyncio
import base64
import io
import sys
import uuid
from datetime import timedelta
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
from PIL import Image, ImageFilter  # noqa: E402

from app.config.database import AsyncSessionLocal, engine  # noqa: E402
from app.config.settings import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services import handover_service, job_service, proof_service  # noqa: E402
from app.services.auth_service import Identity  # noqa: E402
from app.utils import auth, proof_vision, rate_limit, storage  # noqa: E402

S = get_settings()
if not (S.FLEET_ENABLED and S.FLEET_PROOF_ENABLED):
    sys.exit("Set FLEET_ENABLED=true and FLEET_PROOF_ENABLED=true")
PHONES = [f"+91900000086{i}" for i in range(5, 10)]   # 861/862 belong to other harnesses
conn = psycopg2.connect(S.DATABASE_URL.replace("postgresql+asyncpg://", "postgresql://"))
conn.autocommit = True
_results: list[bool] = []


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
    ps = "SELECT id FROM partners WHERE phone = ANY(%(p)s)"
    fs = f"SELECT id FROM fleets WHERE created_by IN ({us})"
    for sql in (
        f"DELETE FROM notifications WHERE recipient_id IN ({us}) OR recipient_id IN ({ps}) OR job_id IN ({js})",
        f"DELETE FROM fleet_handover_codes WHERE handover_id IN (SELECT id FROM fleet_handovers WHERE fleet_id IN ({fs}))",
        f"DELETE FROM fleet_handovers WHERE fleet_id IN ({fs})",
        f"DELETE FROM fleet_proof_attempts WHERE job_id IN ({js})",
        f"DELETE FROM fleet_proof_codes WHERE job_id IN ({js})",
        f"DELETE FROM fleet_jobs WHERE job_id IN ({js})",
        f"DELETE FROM job_photos WHERE job_id IN ({js})",
        f"DELETE FROM job_price_revisions WHERE job_id IN ({js})",
        f"DELETE FROM job_status_history WHERE job_id IN ({js})",
        f"DELETE FROM job_assignments WHERE job_id IN ({js})",
        f"DELETE FROM jobs WHERE id IN ({js})",
        f"DELETE FROM fleet_members WHERE user_id IN ({us})",
        f"DELETE FROM fleets WHERE id IN ({fs})",
        f"DELETE FROM vehicles WHERE user_id IN ({us})",
        f"DELETE FROM users WHERE id IN ({us})",
        f"DELETE FROM partners WHERE id IN ({ps})",
    ):
        rows(sql, {"p": PHONES})


TABLES = ("users", "vehicles", "partners", "jobs", "job_photos", "notifications", "fleets", "fleet_members",
          "fleet_jobs", "fleet_proof_codes", "fleet_proof_attempts", "fleet_handovers", "fleet_handover_codes")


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
job_service._try_dispatch = _nothing


def scene(qr_text=None, *, share=0.22, seed=1, flat=False, size=(1200, 900)):
    """A camera-like photo: a textured scene and a slightly soft QR (same as check_fleet)."""
    rng = np.random.default_rng(seed)
    im = Image.fromarray(rng.integers(60, 190, (9, 12, 3), dtype=np.uint8)).resize(size, Image.Resampling.BICUBIC)
    if qr_text:
        png = proof_vision.qr_data_uri(qr_text).split(",")[1]
        qr = Image.open(io.BytesIO(base64.b64decode(png))).convert("RGB")
        side = int(max(size) * share)
        qr = qr.resize((side, side), Image.Resampling.NEAREST if flat else Image.Resampling.LANCZOS)
        if not flat:
            a = np.asarray(qr, dtype=float) * .72 + 34
            a += rng.normal(0, 7, a.shape)
            qr = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))
        off = 60 if share < .5 else 10
        im.paste(qr, (off, off))
    buf = io.BytesIO()
    im.save(buf, "PNG" if flat else "JPEG", **({} if flat else {"quality": 88}))
    return buf.getvalue()


def plant_job(job_id, stage):
    text = proof_service.PREFIX + uuid.uuid4().hex
    at = proof_service._now()
    rows("INSERT INTO fleet_proof_codes(job_id,stage,code_hash,issued_at,expires_at) VALUES (%(j)s,%(s)s,%(h)s,%(i)s,%(e)s)",
         {"j": job_id, "s": stage, "h": proof_service._hash(text), "i": at, "e": at + timedelta(seconds=75)})
    return text


def plant(handover_id, *, age=0):
    """A hand-over code whose text we know. The real one exists only inside the rider's QR."""
    text = handover_service.PREFIX + uuid.uuid4().hex
    at = proof_service._now() - timedelta(seconds=age)
    rows("INSERT INTO fleet_handover_codes(handover_id,code_hash,issued_at,expires_at) VALUES (%(h)s,%(c)s,%(i)s,%(e)s)",
         {"h": handover_id, "c": handover_service._hash(text), "i": at, "e": at + timedelta(seconds=75)})
    return text


async def main():
    cleanup()
    base = counts()
    sid = one("SELECT code FROM services WHERE booking_only IS NOT TRUE AND requires_vehicle_equipment IS NOT TRUE "
              "ORDER BY id LIMIT 1")["code"]
    cat = one("SELECT id FROM service_categories ORDER BY id LIMIT 1")["id"]

    def user(n, name):
        uid = one("INSERT INTO users(id,name,phone) VALUES (gen_random_uuid(),%(n)s,%(p)s) RETURNING id",
                  {"n": name, "p": PHONES[n]})["id"]
        WHO[name] = Identity(role="user", local_id=uuid.UUID(str(uid)), auth_user_id=str(uuid.uuid4()))
        return str(uid)

    def vehicle(uid, number):
        return str(one("INSERT INTO vehicles(id,user_id,vehicle_type,make,model,vehicle_number) VALUES "
                       "(gen_random_uuid(),%(u)s,'two_wheeler','Ola','S1',%(n)s) RETURNING id",
                       {"u": uid, "n": number})["id"])

    ids = {n: user(i, n) for i, n in enumerate(("boss", "rider", "rider2", "stranger"))}
    pid = one("INSERT INTO partners(id,name,phone,primary_category_id,verification_status,is_available) VALUES "
              "(gen_random_uuid(),'HV Mech',%(p)s,%(c)s,'verified',false) RETURNING id", {"p": PHONES[4], "c": cat})["id"]
    WHO["mech"] = Identity(role="partner", local_id=uuid.UUID(str(pid)), auth_user_id=str(uuid.uuid4()))
    rv, rv_own = vehicle(ids["rider"], "KA01HV0001"), vehicle(ids["rider"], "KA01HV0002")
    r2v, sv = vehicle(ids["rider2"], "KA01HV0003"), vehicle(ids["stranger"], "KA01HV0004")

    def assign(job, status="in_progress"):
        rows("INSERT INTO job_assignments(id,job_id,partner_id,status,accepted_at,offered_at) VALUES "
             "(gen_random_uuid(),%(j)s,%(p)s,'accepted',clock_timestamp(),now())", {"j": job, "p": pid})
        rows("UPDATE jobs SET status=%(s)s WHERE id=%(j)s", {"s": status, "j": job})
        rows("INSERT INTO job_status_history(id,job_id,status,changed_at) VALUES "
             "(gen_random_uuid(),%(j)s,%(s)s,clock_timestamp())", {"j": job, "s": status})

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://t", timeout=60) as http:
        async def c(who, method, path, json=None, content=None, headers=None):
            r = await http.request(method, "/api/v1" + path, json=json, content=content,
                                   headers={"x-test-who": who, **(headers or {})})
            body = r.json() if r.content else {}
            return r.status_code, body.get("data"), (body.get("error") or {}).get("code")

        async def done_job(who, vid):
            st, job, e = await c(who, "POST", "/jobs", {"vehicle_id": vid, "service_code": sid, "pickup_lat": 12.97,
                                                        "pickup_lng": 77.59, "pickup_address_text": "MG Road"})
            assert st == 201, (st, e)
            assign(job["id"])
            est = float(one("SELECT price_estimate p FROM jobs WHERE id=%(j)s", {"j": job["id"]})["p"])
            st, d, e = await c("mech", "POST", f"/jobs/{job['id']}/status", {"status": "completed", "price_final": est})
            return job["id"], st, e

        async def hphoto(who, h, data, **q):
            qs = "&".join(f"{k}={v}" for k, v in q.items())
            return await c(who, "POST", f"/fleets/me/handovers/{h}/photo" + (f"?{qs}" if qs else ""), content=data,
                           headers={"content-type": "image/jpeg"})

        section("1. Service due (ADR-066)")
        st, d, e = await c("rider", "GET", f"/vehicles/{rv}")
        check("a new vehicle: no numbers, service due unknown",
              st == 200 and d["odometer_km"] is None and d["service_due"] is None and d["next_service_km"] is None, (st, d))
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"odometer_km": 18250})
        check("odometer set", st == 200 and d["odometer_km"] == 18250, (st, d, e))
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"service_interval_km": 3000})
        check("first interval counts from the current reading: next at 21250, not due",
              st == 200 and d["last_service_km"] == 18250 and d["next_service_km"] == 21250 and d["service_due"] is False, d)
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"odometer_km": 18000})
        check("the odometer cannot go down (400 ODOMETER_WENT_DOWN)", st == 400 and e == "ODOMETER_WENT_DOWN", (st, e))
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"odometer_km": 21300})
        check("past the next service: due", st == 200 and d["service_due"] is True, d)
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"last_service_km": 21300})
        check("mark serviced: not due again", st == 200 and d["service_due"] is False and d["next_service_km"] == 24300, d)
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"last_service_km": 21301})
        check("a last service after the odometer is refused", st == 400 and e == "ODOMETER_WENT_DOWN", (st, e))
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"service_interval_km": 100})
        check("an interval under 500 km is 422", st == 422, (st, e))
        st, d, e = await c("stranger", "PATCH", f"/vehicles/{rv}", {"odometer_km": 99999})
        check("someone else's vehicle is 404", st == 404 and e == "VEHICLE_NOT_FOUND", (st, e))
        got = await asyncio.gather(c("rider", "PATCH", f"/vehicles/{rv}", {"odometer_km": 23000}),
                                   c("rider", "PATCH", f"/vehicles/{rv}", {"odometer_km": 22000}))
        final = one("SELECT odometer_km o FROM vehicles WHERE id=%(v)s", {"v": rv})["o"]
        check("two edits at once: the odometer never ends lower than the higher one",
              final == 23000 and sorted(x[0] for x in got) in ([200, 200], [200, 400]), (final, [x[0] for x in got]))
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"service_interval_km": None})
        check("null interval switches the reminder off", st == 200 and d["service_due"] is None, d)
        st, d, e = await c("rider", "PATCH", f"/vehicles/{rv}", {"service_interval_km": 3000})

        section("2. Fleet and history scope (ADR-065)")
        own_job, st, e = await done_job("rider", rv)
        check("a private job on the vehicle before joining any fleet", st == 200, (st, e))
        st, d, e = await c("boss", "POST", "/fleets", {"name": "History Riders"})
        code = d["fleet"]["join_code"]
        st, d, e = await c("boss", "PATCH", "/fleets/me", {"proof_required": False})
        st, d, e = await c("rider", "POST", "/fleets/join", {"code": code, "vehicle_id": rv})
        check("rider joins with the scooter", st == 200, (st, e))
        st, d, e = await c("rider2", "POST", "/fleets/join", {"code": code, "vehicle_id": r2v})
        fleet_job, st, e = await done_job("rider", rv)
        check("a fleet breakdown on it completes", st == 200, (st, e))
        other_job, st, e = await done_job("rider", rv_own)
        _, mem, _ = await c("boss", "GET", "/fleets/me/members")
        rider_m = next(x for x in mem if x["name"] == "rider")
        rider2_m = next(x for x in mem if x["name"] == "rider2")
        check("the members list gives the vehicle id and service due",
              rider_m["vehicle_id"] == rv and rider_m["odometer_km"] == 23000 and rider_m["service_due"] is False, rider_m)

        st, d, e = await c("rider", "GET", f"/vehicles/{rv}/history")
        jobs_seen = [i["job_id"] for i in d["items"] if i["kind"] == "repair"]
        check("the owner sees both jobs on this vehicle, newest first",
              st == 200 and d["viewer"] == "owner" and jobs_seen == [fleet_job, own_job], (st, jobs_seen, e))
        check("and not the job on their other vehicle", other_job not in jobs_seen)
        st, d, e = await c("boss", "GET", f"/fleets/me/vehicles/{rv}/history")
        jobs_seen = [i["job_id"] for i in d["items"] if i["kind"] == "repair"]
        check("the manager sees only the fleet breakdown, not the one from before joining",
              st == 200 and d["viewer"] == "manager" and jobs_seen == [fleet_job], (st, jobs_seen, e))
        check("history items carry price and partner", d["items"][0]["partner_name"] == "HV Mech"
              and d["items"][0]["price_final"] is not None and d["items"][0]["is_fleet_job"], d["items"][0])
        for vid, why in ((rv_own, "the rider's non-fleet vehicle"), (sv, "a stranger's vehicle"), (str(uuid.uuid4()), "a made-up id")):
            st, d, e = await c("boss", "GET", f"/fleets/me/vehicles/{vid}/history")
            check(f"manager: {why} is 404 VEHICLE_NOT_FOUND", st == 404 and e == "VEHICLE_NOT_FOUND", (st, e))
        st, d, e = await c("rider2", "GET", f"/fleets/me/vehicles/{rv}/history")
        check("a rider cannot read the manager's view (404)", st == 404 and e == "FLEET_NOT_FOUND", (st, e))
        st, d, e = await c("stranger", "GET", f"/vehicles/{rv}/history")
        check("a stranger cannot read the owner's view (404)", st == 404 and e == "VEHICLE_NOT_FOUND", (st, e))
        st, d, e = await c("rider", "GET", f"/vehicles/{rv}/history?limit=1")
        check("page of one has a cursor", st == 200 and len(d["items"]) == 1 and d["next_before"], d)
        st, d2, e = await c("rider", "GET", f"/vehicles/{rv}/history?limit=1&before={d['next_before'].replace('+', '%2B')}")
        check("the next page is the older job", st == 200 and d2["items"][0]["job_id"] == own_job, (st, d2, e))

        section("3. A proven fleet job shows its photos")
        st, d, e = await c("boss", "PATCH", "/fleets/me", {"proof_required": True})
        st, job, e = await c("rider", "POST", "/jobs", {"vehicle_id": rv, "service_code": sid, "pickup_lat": 12.97,
                                                         "pickup_lng": 77.59, "pickup_address_text": "MG Road"})
        pj = job["id"]
        assign(pj, "partner_en_route")
        st, d, e = await c("mech", "POST", f"/jobs/{pj}/proof/photos/before", content=scene(plant_job(pj, "before"), seed=11),
                           headers={"content-type": "image/jpeg"})
        rows("UPDATE jobs SET status='in_progress' WHERE id=%(j)s", {"j": pj})
        st, d, e = await c("mech", "POST", f"/jobs/{pj}/proof/photos/after", content=scene(plant_job(pj, "after"), seed=12),
                           headers={"content-type": "image/jpeg"})
        est = float(one("SELECT price_estimate p FROM jobs WHERE id=%(j)s", {"j": pj})["p"])
        st, d, e = await c("mech", "POST", f"/jobs/{pj}/status", {"status": "completed", "price_final": est})
        check("proof job completes", st == 200, (st, e))
        st, d, e = await c("boss", "GET", f"/fleets/me/vehicles/{rv}/history")
        top = d["items"][0]
        check("it is on top, proven, with a before and an after photo",
              top["job_id"] == pj and top["proof"] == "proven" and sorted(p["stage"] for p in top["photos"]) == ["after", "before"], top)
        st, u, e = await c("boss", "GET", f"/jobs/{pj}/photos/{top['photos'][0]['photo_id']}/url")
        check("the manager can open the photo with the existing link endpoint", st == 200 and u["url"], (st, e))

        section("4. Hand-over: who may start it (ADR-067)")
        st, h, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "out"})
        check("manager starts a hand-out to the rider", st == 201 and h["state"] == "open"
              and h["vehicle_number"] == "KA01HV0001" and h["viewer"] == "manager", (st, h, e))
        hid = h["id"]
        st, d, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "in"})
        check("a second open one for the same rider is 409", st == 409 and e == "HANDOVER_ALREADY_OPEN", (st, e))
        me_m = next(x for x in mem if x["is_me"])
        st, d, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": me_m["id"], "direction": "out"})
        check("not to yourself (403)", st == 403, (st, e))
        st, d, e = await c("rider", "POST", "/fleets/me/handovers", {"member_id": rider2_m["id"], "direction": "out"})
        check("a rider cannot start one (404)", st == 404, (st, e))
        await c("rider2", "PUT", "/fleets/me/vehicle", {"vehicle_id": None})
        st, d, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider2_m["id"], "direction": "out"})
        check("a rider with no fleet vehicle: 409 HANDOVER_NO_VEHICLE", st == 409 and e == "HANDOVER_NO_VEHICLE", (st, e))
        st, d, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": str(uuid.uuid4()), "direction": "out"})
        check("unknown member 404", st == 404 and e == "FLEET_MEMBER_NOT_FOUND", (st, e))
        got = await asyncio.gather(*[c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "in"})
                                     for _ in range(3)])
        check("three starts at once while one is open: all 409", [x[0] for x in got] == [409, 409, 409], [x[0] for x in got])
        st, d, e = await c("rider", "GET", "/fleets/me/handovers?open_only=true")
        check("the rider sees it open and is told to show a code",
              st == 200 and len(d["items"]) == 1 and d["items"][0]["can_show_code"], (st, d, e))
        st, d, e = await c("rider2", "GET", "/fleets/me/handovers")
        check("another rider does not see it", st == 200 and d["items"] == [], (st, d))

        section("5. Hand-over: the code and the photo")
        st, d, e = await c("boss", "POST", f"/fleets/me/handovers/{hid}/code")
        check("the manager cannot get the rider's code (404)", st == 404 and e == "HANDOVER_NOT_FOUND", (st, e))
        st, d, e = await c("rider2", "POST", f"/fleets/me/handovers/{hid}/code")
        check("another rider cannot either (404)", st == 404, (st, e))
        st, d, e = await c("rider", "POST", f"/fleets/me/handovers/{hid}/code")
        check("the rider gets a QR that refreshes in 30 s", st == 200 and d["qr"].startswith("data:image/png")
              and d["refresh_in"] == 30, (st, e))
        st, d, e = await hphoto("rider", hid, scene(plant(hid)))
        check("the rider cannot send the photo (404)", st == 404, (st, e))
        st, d, e = await hphoto("boss", hid, scene(None, seed=3))
        check("no code in the photo: refused with the reason, try counted",
              st == 200 and not d["accepted"] and d["result"] == "NO_CODE" and d["handover"]["tries"] == 1, (st, d, e))
        st, d, e = await hphoto("boss", hid, b"not a photo at all")
        check("not an image: BAD_IMAGE", st == 200 and d["result"] == "BAD_IMAGE", (st, d))
        st, d, e = await hphoto("boss", hid, scene(plant_job(pj, "after"), seed=4))
        check("a job proof code is not read as a hand-over code", st == 200 and d["result"] == "NO_CODE", (st, d))
        st, d, e = await hphoto("boss", hid, scene(plant(hid, age=200), seed=5))
        check("an old code: EXPIRED_CODE", st == 200 and d["result"] == "EXPIRED_CODE", (st, d))
        st, d, e = await hphoto("boss", hid, scene(plant(hid), share=0.7, seed=6))
        check("too close: TOO_CLOSE", st == 200 and d["result"] == "TOO_CLOSE", (st, d))
        fresh = plant(hid)
        pic = scene(fresh, seed=7)
        got = await asyncio.gather(hphoto("boss", hid, pic, odometer_km=23400), hphoto("boss", hid, pic, odometer_km=23400))
        acc = [x for x in got if x[0] == 200 and x[1]["accepted"]]
        others = [x for x in got if x not in acc]
        check("one photo sent twice at once: exactly one accepted",
              len(acc) == 1 and all(x[0] == 409 or (x[0] == 200 and not x[1]["accepted"]) for x in others),
              [(x[0], x[1] and x[1].get("result"), x[2]) for x in got])
        h = acc[0][1]["handover"] if acc else {}
        check("done, with the photo kept and the reading saved",
              h.get("state") == "done" and h.get("has_photo") and h.get("odometer_km") == 23400, h)
        check("the reading moved the vehicle's odometer up",
              one("SELECT odometer_km o FROM vehicles WHERE id=%(v)s", {"v": rv})["o"] == 23400)
        check("one file in storage for this hand-over", sum(k.startswith(f"handovers/{hid}/") for k in STORE) == 1,
              [k for k in STORE if "handovers" in k])
        st, d, e = await c("rider", "POST", f"/fleets/me/handovers/{hid}/code")
        check("after it is done: no more codes (409)", st == 409 and e == "HANDOVER_NOT_OPEN", (st, e))
        st, d, e = await c("boss", "POST", f"/fleets/me/handovers/{hid}/cancel")
        check("a done hand-over cannot be cancelled (409)", st == 409 and e == "HANDOVER_NOT_OPEN", (st, e))
        for who, ok in (("boss", True), ("rider", True), ("rider2", False), ("stranger", False)):
            st, d, e = await c(who, "GET", f"/fleets/me/handovers/{hid}/photo-url")
            check(f"photo link for {who}: {'yes' if ok else '404'}", (st == 200 and d["url"]) if ok else st == 404, (st, e))

        section("6. The return, warnings, and the history")
        st, h2, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "in"})
        h2id = h2["id"]
        st, d, e = await hphoto("boss", h2id, scene(fresh, seed=7))
        check("the hand-out's code cannot close the return", st == 200 and d["result"] == "WRONG_HANDOVER", (st, d))
        st, d, e = await hphoto("boss", h2id, scene(plant(h2id), seed=7))
        check("the same picture again is accepted but flagged as reused",
              st == 200 and d["accepted"] and any("another hand-over" in w for w in d["warnings"]), (st, d))
        st, h3, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "out"})
        st, d, e = await hphoto("boss", h3["id"], scene(plant(h3["id"]), flat=True, seed=21))
        check("a screenshot-like picture is flagged", st == 200 and d["accepted"]
              and proof_service.WARN_DIGITAL in d["warnings"], (st, d))
        st, h4, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "in"})
        st, d, e = await c("boss", "POST", f"/fleets/me/handovers/{h4['id']}/cancel")
        check("an open one can be cancelled", st == 200 and d["state"] == "cancelled", (st, d, e))
        st, d, e = await c("boss", "GET", f"/fleets/me/vehicles/{rv}/history")
        kinds = [i["kind"] for i in d["items"]]
        check("history: three hand-overs and the repairs, the cancelled one left out",
              kinds.count("handover_out") == 2 and kinds.count("handover_in") == 1 and kinds.count("repair") == 2, kinds)
        hand = next(i for i in d["items"] if i["handover_id"] == hid)
        check("a hand-over item: proven, has a photo, the reading and the rider",
              hand["proof"] == "proven" and hand["has_photo"] and hand["odometer_km"] == 23400 and hand["rider_name"] == "rider", hand)
        st, d, e = await c("rider", "GET", f"/vehicles/{rv}/history?limit=50")
        check("the owner's history has the hand-overs too", sum(i["kind"].startswith("handover") for i in d["items"]) == 3,
              [i["kind"] for i in d["items"]])

        section("7. Many tries, removal, retention, switches")
        st, h5, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider_m["id"], "direction": "out"})
        rows("UPDATE fleet_handovers SET tries=%(t)s WHERE id=%(h)s", {"t": handover_service.MAX_TRIES, "h": h5["id"]})
        st, d, e = await hphoto("boss", h5["id"], scene(None, seed=9))
        check("after 20 refused tries: 409 PROOF_TOO_MANY_TRIES", st == 409 and e == "PROOF_TOO_MANY_TRIES", (st, e))
        await c("boss", "DELETE", f"/fleets/me/members/{rider_m['id']}")
        st, d, e = await c("rider", "POST", f"/fleets/me/handovers/{h5['id']}/code")
        check("a removed rider gets no code (404)", st == 404, (st, e))
        st, d, e = await c("boss", "GET", f"/fleets/me/vehicles/{rv}/history")
        check("and the manager loses the vehicle's history (404)", st == 404 and e == "VEHICLE_NOT_FOUND", (st, e))
        rows("UPDATE fleet_handovers SET done_at = done_at - interval '91 days', started_at = started_at - interval '91 days' "
             "WHERE id=%(h)s", {"h": hid})
        async with AsyncSessionLocal() as db:
            n = await handover_service.sweep_photo_retention(db)
        r = one("SELECT photo_path, photo_deleted_at, photo_sha256 FROM fleet_handovers WHERE id=%(h)s", {"h": hid})
        check("retention: the 91-day-old photo is deleted, the record and its hash stay",
              n >= 1 and r["photo_path"] is None and r["photo_deleted_at"] is not None and r["photo_sha256"]
              and not any(k.startswith(f"handovers/{hid}/") for k in STORE), (n, r))
        st, d, e = await c("rider", "GET", f"/fleets/me/handovers/{hid}/photo-url")
        check("after retention the link answers 404", st == 404, (st, e))
        S.FLEET_PROOF_ENABLED = False
        st, d, e = await c("boss", "POST", "/fleets/me/handovers", {"member_id": rider2_m["id"], "direction": "out"})
        check("proof switch off: hand-over is 404 FLEET_DISABLED", st == 404 and e == "FLEET_DISABLED", (st, e))
        st, d, e = await c("rider", "GET", f"/vehicles/{rv}/history")
        check("history still works with proof off", st == 200, (st, e))
        S.FLEET_ENABLED = False
        st, d, e = await c("rider", "GET", f"/vehicles/{rv}/history")
        check("fleet off: owner history still works, without hand-overs",
              st == 200 and all(i["kind"] == "repair" for i in d["items"]), (st, e))
        st, d, e = await c("boss", "GET", f"/fleets/me/vehicles/{rv}/history")
        check("fleet off: manager history 404 FLEET_DISABLED", st == 404 and e == "FLEET_DISABLED", (st, e))
        S.FLEET_ENABLED = S.FLEET_PROOF_ENABLED = True

    await engine.dispose()
    section("8. Clean up")
    cleanup()
    check("database is back to where it was", counts() == base, (base, counts()))


try:
    asyncio.run(main())
finally:
    cleanup()
bad = _results.count(False)
print(f"\n{len(_results) - bad}/{len(_results)} checks passed")
sys.exit(1 if bad else 0)
