"""Live check: Sahayak Fleet (ADR-062) and Sahayak Proof (ADR-063).

    FLEET_ENABLED=true FLEET_PROOF_ENABLED=true python tests/integration/check_fleet.py

Needs alembic/0025. Real database through the real app; identity by
dependency_overrides, storage held in memory, dispatch off (partners are put on
jobs by SQL). Rows are scoped by phone +91900000085x and removed at the end.
"""
import asyncio
import base64
import hashlib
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

from app.config.database import engine  # noqa: E402
from app.config.settings import get_settings  # noqa: E402
from app.main import app  # noqa: E402
from app.services import job_service, proof_service  # noqa: E402
from app.services.auth_service import Identity  # noqa: E402
from app.utils import auth, proof_vision, rate_limit, storage  # noqa: E402

S = get_settings()
if not (S.FLEET_ENABLED and S.FLEET_PROOF_ENABLED):
    sys.exit("Set FLEET_ENABLED=true and FLEET_PROOF_ENABLED=true")
PHONE = "+91900000085"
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
    us = "SELECT id FROM users WHERE phone LIKE %(p)s"
    js = f"SELECT id FROM jobs WHERE user_id IN ({us})"
    ps = "SELECT id FROM partners WHERE phone LIKE %(p)s"
    for sql in (
        f"DELETE FROM notifications WHERE recipient_id IN ({us}) OR recipient_id IN ({ps}) OR job_id IN ({js})",
        f"DELETE FROM fleet_proof_attempts WHERE job_id IN ({js})",
        f"DELETE FROM fleet_proof_codes WHERE job_id IN ({js})",
        f"DELETE FROM fleet_jobs WHERE job_id IN ({js})",
        f"DELETE FROM job_photos WHERE job_id IN ({js})",
        f"DELETE FROM job_price_revisions WHERE job_id IN ({js})",
        f"DELETE FROM job_status_history WHERE job_id IN ({js})",
        f"DELETE FROM job_assignments WHERE job_id IN ({js})",
        f"DELETE FROM jobs WHERE id IN ({js})",
        f"DELETE FROM fleet_members WHERE user_id IN ({us})",
        f"DELETE FROM fleets WHERE created_by IN ({us})",
        f"DELETE FROM vehicles WHERE user_id IN ({us})",
        f"DELETE FROM users WHERE id IN ({us})",
        f"DELETE FROM partners WHERE id IN ({ps})",
    ):
        rows(sql, {"p": PHONE + "%"})


TABLES = ("users", "vehicles", "partners", "jobs", "job_photos", "notifications", "fleets", "fleet_members",
          "fleet_jobs", "fleet_proof_codes", "fleet_proof_attempts")


def counts():
    return {t: one(f"SELECT count(*) n FROM {t}")["n"] for t in TABLES}


# --- seams -------------------------------------------------------------------------

WHO: dict[str, Identity] = {}
STORE: dict[str, bytes] = {}
DOWN = {"storage": False}


async def fake_identity(request: Request):
    return WHO[request.headers["x-test-who"]]


async def _up(path, data, ct):
    if DOWN["storage"]:
        raise storage.StorageError("down")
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


def scene(qr_text=None, *, share=0.22, seed=1, flat=False, extra=None, size=(1200, 900)):
    """A camera-like photo: a textured scene and a slightly soft, unevenly lit QR."""
    rng = np.random.default_rng(seed)
    im = Image.fromarray(rng.integers(60, 190, (9, 12, 3), dtype=np.uint8)).resize(size, Image.Resampling.BICUBIC)
    for i, text in enumerate(t for t in (qr_text, extra) if t):
        png = proof_vision.qr_data_uri(text).split(",")[1]
        qr = Image.open(io.BytesIO(base64.b64decode(png))).convert("RGB")
        side = int(max(size) * share)
        qr = qr.resize((side, side), Image.Resampling.NEAREST if flat else Image.Resampling.LANCZOS)
        if not flat:
            a = np.asarray(qr, dtype=float) * .72 + 34
            a += rng.normal(0, 7, a.shape)
            qr = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(.8))
        off = 60 if share < .5 else 10
        im.paste(qr, (off + i * (side + 60), off))
    buf = io.BytesIO()
    im.save(buf, "PNG" if flat else "JPEG", **({} if flat else {"quality": 88}))
    return buf.getvalue()


def plant(job_id, stage, *, age=0):
    """A code whose text we know. The real one exists only inside the rider's QR."""
    text = proof_service.PREFIX + uuid.uuid4().hex
    at = proof_service._now() - timedelta(seconds=age)
    rows("INSERT INTO fleet_proof_codes(job_id,stage,code_hash,issued_at,expires_at) VALUES (%(j)s,%(s)s,%(h)s,%(i)s,%(e)s)",
         {"j": job_id, "s": stage, "h": proof_service._hash(text), "i": at,
          "e": at + timedelta(seconds=proof_service.ROTATE_S + proof_service.UPLOAD_GRACE_S)})
    return text


async def main():
    cleanup()
    base = counts()
    sid = one("SELECT code FROM services WHERE booking_only IS NOT TRUE AND requires_vehicle_equipment IS NOT TRUE "
              "ORDER BY id LIMIT 1")["code"]
    cat = one("SELECT id FROM service_categories ORDER BY id LIMIT 1")["id"]

    def user(n, name):
        uid = one("INSERT INTO users(id,name,phone) VALUES (gen_random_uuid(),%(n)s,%(p)s) RETURNING id",
                  {"n": name, "p": f"{PHONE}{n}"})["id"]
        WHO[name] = Identity(role="user", local_id=uuid.UUID(str(uid)), auth_user_id=str(uuid.uuid4()))
        return str(uid)

    def vehicle(uid, number):
        return str(one("INSERT INTO vehicles(id,user_id,vehicle_type,make,model,vehicle_number) VALUES "
                       "(gen_random_uuid(),%(u)s,'two_wheeler','Ola','S1',%(n)s) RETURNING id",
                       {"u": uid, "n": number})["id"])

    def partner(n, name):
        pid = one("INSERT INTO partners(id,name,phone,primary_category_id,verification_status,is_available) VALUES "
                  "(gen_random_uuid(),%(n)s,%(p)s,%(c)s,'verified',false) RETURNING id",
                  {"n": name, "p": f"{PHONE}{n}", "c": cat})["id"]
        WHO[name] = Identity(role="partner", local_id=uuid.UUID(str(pid)), auth_user_id=str(uuid.uuid4()))
        return str(pid)

    ids = {n: user(i, n) for i, n in enumerate(("boss", "rider", "rider2", "stranger", "rival"))}
    rv, rv_own = vehicle(ids["rider"], "KA01FL0001"), vehicle(ids["rider"], "KA01PR0009")
    r2v, sv = vehicle(ids["rider2"], "ka 01 fl 0001"), vehicle(ids["stranger"], "KA05XX1111")
    mech, mech2 = partner(6, "mech"), partner(7, "mech2")

    def assign(job, pid, status="partner_en_route"):
        rows("UPDATE job_assignments SET status='cancelled' WHERE job_id=%(j)s AND status='accepted'", {"j": job})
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

        async def new_job(who, vid, key=None):
            return await c(who, "POST", "/jobs", {"vehicle_id": vid, "service_code": sid, "pickup_lat": 12.97,
                                                  "pickup_lng": 77.59, "pickup_address_text": "MG Road"},
                           headers={"Idempotency-Key": key} if key else None)

        async def complete(who, job, price):
            return await c(who, "POST", f"/jobs/{job}/status", {"status": "completed", "price_final": price})

        async def photo(who, job, stage, data):
            return await c(who, "POST", f"/jobs/{job}/proof/photos/{stage}", content=data,
                           headers={"content-type": "image/jpeg"})

        section("1. Fleet and members")
        st, d, e = await c("boss", "GET", "/fleets/me")
        check("no fleet yet: enabled, fleet null", st == 200 and d["enabled"] and d["fleet"] is None, (st, d, e))
        st, d, e = await c("mech", "POST", "/fleets", {"name": "X fleet"})
        check("a mechanic cannot start a fleet (403)", st == 403, (st, e))
        st, d, e = await c("boss", "POST", "/fleets", {"name": "  Speedy   Riders "})
        check("manager starts a fleet and sees the code", st == 201 and d["role"] == "manager"
              and len(d["fleet"]["join_code"]) == 8 and d["fleet"]["name"] == "Speedy Riders", (st, d, e))
        code = d["fleet"]["join_code"]
        st, d, e = await c("boss", "POST", "/fleets", {"name": "Second"})
        check("one fleet at a time", st == 409 and e == "FLEET_ALREADY_MEMBER", (st, e))
        st, d, e = await c("rider", "POST", "/fleets/join", {"code": "WRONGXYZ", "vehicle_id": rv})
        check("wrong code 404", st == 404 and e == "FLEET_CODE_INVALID", (st, e))
        st, d, e = await c("rider", "POST", "/fleets/join", {"code": code, "vehicle_id": sv})
        check("someone else's vehicle 404", st == 404 and e == "VEHICLE_NOT_FOUND", (st, e))
        st, d, e = await c("rider", "POST", "/fleets/join", {"code": f"{code[:4].lower()}-{code[4:].lower()} ", "vehicle_id": rv})
        check("rider joins; dash, space and small letters are fine; the rider is not shown the code",
              st == 200 and d["role"] == "rider" and d["fleet"]["join_code"] is None, (st, d, e))
        for path in ("/fleets/me/members", "/fleets/me/jobs", "/fleets/me/report"):
            st, d, e = await c("rider", "GET", path)
            check(f"a rider cannot read {path} (404)", st == 404 and e == "FLEET_NOT_FOUND", (st, e))
        st, d, e = await c("rider", "POST", "/fleets/me/join-code")
        check("a rider cannot make a new code", st == 404, (st, e))
        st, d, e = await c("rider", "PATCH", "/fleets/me", {"proof_required": False})
        check("a rider cannot switch proof off", st == 404, (st, e))
        got = await asyncio.gather(*[c("rider2", "POST", "/fleets/join", {"code": code, "vehicle_id": r2v}) for _ in range(3)])
        check("three joins at once: one wins, the rest 409", sorted(x[0] for x in got) == [200, 409, 409], [x[0] for x in got])
        st, d, e = await c("boss", "GET", "/fleets/me/members")
        check("manager sees 3 people, self first", st == 200 and len(d) == 3 and d[0]["is_me"], (st, d))
        st, d, e = await c("boss", "POST", "/fleets/me/leave")
        check("the last manager cannot walk away from riders", st == 409 and e == "FLEET_LAST_MANAGER", (st, e))
        st, d, e = await c("stranger", "GET", "/fleets/me/jobs")
        check("a stranger sees no fleet", st == 404, (st, e))

        section("2. Which jobs belong to the fleet")
        st, job, e = await new_job("rider", rv, key=str(uuid.uuid4()))
        check("rider's fleet scooter job is made", st == 201, (st, e))
        j = job["id"]
        st, own, e = await new_job("rider", rv_own)
        check("the rider's own scooter stays private",
              one("SELECT 1 FROM fleet_jobs WHERE job_id=%(a)s", {"a": own["id"]}) is None
              and one("SELECT 1 FROM fleet_jobs WHERE job_id=%(a)s", {"a": j}) is not None)
        st, d, e = await c("boss", "GET", "/fleets/me/jobs?state=live")
        check("manager's live board shows only the fleet job", st == 200 and [x["id"] for x in d["items"]] == [j], (st, d))
        check("it carries the rider but no coordinates or start code", d["items"][0]["rider_name"] == "rider"
              and "start_code" not in d["items"][0] and "12.97" not in str(d), d["items"][0])
        st, d, e = await c("boss", "GET", f"/fleets/me/jobs/{own['id']}")
        check("manager cannot open the private job (404)", st == 404, (st, e))
        st, d, e = await c("boss", "GET", f"/jobs/{j}")
        check("the ordinary job read gives a manager no start code, share link or coordinates",
              not d.get("start_code") and not d.get("share_token") and "12.97" not in str(d), d)
        ev = rows("SELECT event, job_id FROM notifications WHERE recipient_id=%(u)s", {"u": ids["boss"]})
        check("manager was told once, with no job link",
              [x["event"] for x in ev] == ["fleet_breakdown_reported"] and ev[0]["job_id"] is None, ev)
        key = str(uuid.uuid4())
        _, a, _ = await new_job("rider2", r2v, key=key)
        _, b, _ = await new_job("rider2", r2v, key=key)
        check("a retried request is one fleet job", a["id"] == b["id"])
        rows("UPDATE jobs SET status='cancelled', cancelled_at=now() WHERE id=%(a)s", {"a": a["id"]})

        section("3. The manager approves the price")
        assign(j, mech, "in_progress")
        est = float(one("SELECT price_estimate p FROM jobs WHERE id=%(j)s", {"j": j})["p"])
        st, d, e = await c("mech", "GET", f"/jobs/{j}/safeguards")
        check("no 10% margin on a fleet job", float(d["price_allowed_max"]) == est and d["price_decided_by"] == "fleet_manager", d)
        st, d, e = await complete("mech", j, est + 1)
        check("one rupee above the estimate is refused", st == 409 and e == "PRICE_APPROVAL_REQUIRED", (st, e))
        st, rev, e = await c("mech", "POST", f"/jobs/{j}/price-revisions", {"amount": est + 250, "reason": "new tube needed"})
        check("mechanic asks for more", st == 201, (st, e))
        boss_ev = [x["event"] for x in rows("SELECT event FROM notifications WHERE recipient_id=%(u)s", {"u": ids["boss"]})]
        rider_ev = [x["event"] for x in rows("SELECT event FROM notifications WHERE recipient_id=%(u)s", {"u": ids["rider"]})]
        check("the manager is told, not the rider", "fleet_price_requested" in boss_ev and "price_revision_requested" not in rider_ev, (boss_ev, rider_ev))
        for who, want in (("rider", (403, "FLEET_MANAGER_DECIDES")), ("stranger", (404, "JOB_NOT_FOUND")), ("rider2", (404, "JOB_NOT_FOUND"))):
            st, d, e = await c(who, "POST", f"/jobs/{j}/price-revisions/{rev['id']}/decision", {"approve": True})
            check(f"{who} cannot approve: {want[1]}", (st, e) == want, (st, e))
        st, d, e = await c("boss", "GET", "/fleets/me/jobs?state=live")
        check("board says it needs the manager", d["items"][0]["price_waiting"] and d["items"][0]["needs_you"], d["items"][0])
        st, d, e = await c("boss", "POST", f"/jobs/{j}/price-revisions/{rev['id']}/decision", {"approve": True})
        check("manager approves", st == 200 and d["status"] == "approved", (st, e))
        st, d, e = await c("boss", "GET", f"/fleets/me/jobs/{j}")
        check("detail shows the approved limit, and a timeline without notes",
              st == 200 and float(d["price_allowed_max"]) == est + 250 and all(set(t) == {"status", "at"} for t in d["timeline"]), (st, d, e))
        st, o, _ = await c("rider", "GET", f"/jobs/{own['id']}/safeguards")
        check("the private job keeps the 10% margin and its owner",
              float(o["price_allowed_max"]) > float(o["price_estimate"]) and o["price_decided_by"] == "owner", o)

        st, d, e = await c("rival", "POST", "/fleets", {"name": "Rival riders"})
        tries = [("GET", f"/fleets/me/jobs/{j}", None), ("GET", f"/jobs/{j}/safeguards", None), ("GET", f"/jobs/{j}/proof", None),
                 ("POST", f"/jobs/{j}/proof/override", {"reason": "not my job"}),
                 ("POST", f"/jobs/{j}/price-revisions/{rev['id']}/decision", {"approve": True})]
        for method, path, body in tries:
            st2, _, e2 = await c("rival", method, path, body)
            check(f"another fleet's manager: 404 on {method} ...{path[-28:]}", st2 == 404, (st2, e2))

        section("4. Proof: the rider's code")
        st, d, e = await c("mech", "GET", f"/jobs/{j}/proof")
        check("proof is required and waits for 'before'", d["required"] and d["next_stage"] == "before" and d["can_send_now"], d)
        st, d, e = await c("rider", "GET", f"/jobs/{own['id']}/proof")
        check("an ordinary job needs no proof", st == 200 and not d["required"], (st, d))
        st, d, e = await c("stranger", "GET", f"/jobs/{j}/proof")
        check("a stranger gets 404", st == 404, (st, e))
        for who in ("boss", "stranger", "rider2"):
            st, d, e = await c(who, "POST", f"/jobs/{j}/proof/code")
            check(f"{who} cannot get the code (404)", st == 404, (st, e))
        st, d, e = await c("mech", "POST", f"/jobs/{j}/proof/code")
        check("the mechanic can never get the code (403)", st == 403, (st, e))
        st, d, e = await c("rider", "POST", f"/jobs/{j}/proof/code")
        check("the rider gets a QR for 'before'", st == 200 and d["stage"] == "before" and d["qr"].startswith("data:image/png"), (st, e))
        png = Image.open(io.BytesIO(base64.b64decode(d["qr"].split(",")[1]))).convert("RGB")
        real = proof_vision.find_codes(png, proof_service.PREFIX)[0].text
        h = {"h": proof_service._hash(real)}
        check("only a hash is stored", one("SELECT 1 FROM fleet_proof_codes WHERE code_hash=%(h)s", h) is not None
              and one("SELECT 1 FROM fleet_proof_codes WHERE code_hash=%(h)s", {"h": real}) is None)

        section("5. Proof: cheats are refused")

        async def refused(label, data, want):
            st, d, e = await photo("mech", j, "before", data)
            check(f"{label}: {want}", st == 200 and not d["accepted"] and d["attempt"]["result"] == want
                  and d["attempt"]["photo_id"] is None, (st, d and d["attempt"]["result"], e))

        await refused("text instead of a photo", b"hello" * 100, "BAD_IMAGE")
        await refused("no code in the photo", scene(None), "NO_CODE")
        await refused("a made-up code", scene(proof_service.PREFIX + "made-up-code-123"), "UNKNOWN_CODE")
        await refused("another company's QR", scene("https://example.com/pay"), "NO_CODE")
        await refused("a code that is too old", scene(plant(j, "before", age=80)), "EXPIRED_CODE")
        await refused("a code from another job", scene(plant(own["id"], "before")), "WRONG_JOB")
        await refused("a code for the other step", scene(plant(j, "after")), "WRONG_STAGE")
        await refused("only the code, very close", scene(plant(j, "before"), share=.72), "TOO_CLOSE")
        await refused("two codes", scene(plant(j, "before"), extra=plant(j, "before")), "MANY_CODES")
        check("refused photos are not kept", not STORE, list(STORE))
        st, d, e = await photo("mech", j, "after", scene(plant(j, "after")))
        check("'after' before 'before' is not open", st == 409 and e == "PROOF_NOT_OPEN", (st, e))
        st, d, e = await photo("mech2", j, "before", scene(real))
        check("another mechanic 403", st == 403, (st, e))
        st, d, e = await photo("rider", j, "before", scene(real))
        check("the rider cannot send photos", st == 403, (st, e))
        st, d, e = await photo("mech", j, "before", b"x" * (proof_service.PHOTO_MAX_BYTES + 1))
        check("over 5 MB is 413", st == 413 and e == "PROOF_PHOTO_TOO_LARGE", (st, e))
        st, d, e = await complete("mech", j, est)
        check("no proof, no completion", st == 409 and e == "PROOF_REQUIRED", (st, e))

        section("6. Proof: an honest job")
        DOWN["storage"] = True
        st, d, e = await photo("mech", j, "before", scene(real))
        DOWN["storage"] = False
        check("storage down: 503, and the code is not used up", st == 503
              and one("SELECT used_at FROM fleet_proof_codes WHERE code_hash=%(h)s", h)["used_at"] is None, (st, e))
        data = scene(real, seed=11)
        got = await asyncio.gather(*[photo("mech", j, "before", data) for _ in range(3)])
        ok = [g for g in got if g[0] == 200 and g[1]["accepted"]]
        check("the same photo three times at once: exactly one counts", len(ok) == 1,
              [(g[0], g[1] and g[1]["attempt"]["result"], g[2]) for g in got])
        check("exactly one file is kept", len(STORE) == 1, list(STORE))
        check("no warning on a camera-like photo", ok[0][1]["attempt"]["warnings"] == [], ok[0][1]["attempt"])
        kept = next(iter(STORE.values()))
        check("the kept photo has no hidden data (EXIF)", not Image.open(io.BytesIO(kept)).getexif())
        check("the recorded hash is of the kept file", ok[0][1]["attempt"]["sha256"] == hashlib.sha256(kept).hexdigest())
        st, d, e = await complete("mech", j, est)
        check("one photo is not enough", st == 409 and e == "PROOF_REQUIRED", (st, e))
        st, d, e = await c("rider", "POST", f"/jobs/{j}/proof/code")
        check("the rider's code is now for 'after'", st == 200 and d["stage"] == "after", (st, e))
        st, d, e = await photo("mech", j, "after", scene(plant(j, "after"), seed=12, flat=True))
        check("a screenshot-like photo is accepted with a warning", st == 200 and d["accepted"] and d["attempt"]["review"] == "pending",
              (st, d and d["attempt"], e))
        att = d["attempt"]["id"]
        check("manager is told to look", one("SELECT count(*) n FROM notifications WHERE recipient_id=%(b)s AND event='fleet_proof_review'",
                                             {"b": ids["boss"]})["n"] == 1)
        st, d, e = await complete("mech", j, est)
        check("a photo waiting for the manager does not complete the job", st == 409 and e == "PROOF_REQUIRED", (st, e))
        st, d, e = await c("rider", "POST", f"/jobs/{j}/proof/attempts/{att}/review", {"ok": True})
        check("the rider cannot clear the warning", st == 404, (st, e))
        st, d, e = await c("boss", "POST", f"/jobs/{j}/proof/attempts/{att}/review", {"ok": False, "note": "screenshot"})
        check("manager rejects; 'after' opens again", st == 200 and d["next_stage"] == "after", (st, d, e))
        st, d, e = await c("boss", "POST", f"/jobs/{j}/proof/attempts/{att}/review", {"ok": True})
        check("a rejected photo stays rejected", st == 409, (st, e))
        st, d, e = await photo("mech", j, "after", scene(plant(j, "after"), seed=13))
        check("a fresh 'after' photo completes the proof", st == 200 and d["accepted"] and d["proof"]["state"] == "proven"
              and d["proof"]["next_stage"] is None, (st, d and d["proof"]["state"], e))
        pid = d["attempt"]["photo_id"]
        for who, want in (("boss", 200), ("rider", 200), ("mech", 200), ("stranger", 404), ("rider2", 404)):
            st, _, e = await c(who, "GET", f"/jobs/{j}/photos/{pid}/url")
            check(f"photo link for {who}: {want}", st == want, (st, e))
        st, d, e = await c("mech", "GET", f"/jobs/{j}/safeguards")
        check("older clients do not meet proof photos in safeguards", d["photos"] == [], d["photos"])
        st, d, e = await complete("mech", j, est + 250)
        check("completes at the approved price", st == 200, (st, e))
        st, d, e = await c("boss", "POST", f"/jobs/{j}/proof/override", {"reason": "too late now"})
        check("a closed job cannot be overridden", st == 409, (st, e))
        st, d, e = await c("rider", "POST", f"/jobs/{j}/proof/code")
        check("no codes after the end", st == 409 and e == "PROOF_NOT_OPEN", (st, e))

        section("7. Reused photo, replaced mechanic, continue without proof")
        rows("UPDATE jobs SET status='cancelled', cancelled_at=now() WHERE id=%(a)s", {"a": own["id"]})
        _, k, _ = await new_job("rider", rv)
        k = k["id"]
        assign(k, mech)
        st, d, e = await photo("mech", k, "before", scene(plant(k, "before"), seed=11))
        check("a picture like one from another job gets a warning", st == 200 and d["accepted"]
              and any("another job" in w for w in d["attempt"]["warnings"]), (st, d and d["attempt"], e))
        st, d, e = await photo("mech", k, "after", scene(plant(k, "after"), seed=21))
        check("'after' is closed until work starts", st == 409 and e == "PROOF_NOT_OPEN", (st, e))
        assign(k, mech2, "in_progress")
        st, d, e = await c("mech2", "GET", f"/jobs/{k}/proof")
        check("the first mechanic's photo does not count for the second", d["next_stage"] == "before", d)
        st, d, e = await photo("mech2", k, "before", scene(plant(k, "before"), seed=31))
        check("the second mechanic's does", st == 200 and d["accepted"] and d["proof"]["next_stage"] == "after", (st, e))
        st, d, e = await c("rider", "POST", f"/jobs/{k}/proof/override", {"reason": "phone is broken"})
        check("the rider cannot skip proof", st == 404, (st, e))
        st, d, e = await c("boss", "POST", f"/jobs/{k}/proof/override", {"reason": "    "})
        check("a reason is needed", st == 422, (st, e))
        st, d, e = await c("boss", "POST", f"/jobs/{k}/proof/override", {"reason": "rider phone broken"})
        check("manager continues without proof", st == 200 and d["state"] == "not_proven", (st, d, e))
        st, d, e = await photo("mech2", k, "after", scene(plant(k, "after"), seed=32))
        check("no photos after that", st == 409, (st, e))
        st, d, e = await complete("mech2", k, est)
        check("it completes", st == 200, (st, e))
        st, d, e = await c("boss", "GET", f"/fleets/me/jobs/{k}")
        check("and says NOT PROVEN for ever", d["job"]["proof"] == "not_proven" and d["proof"]["override_reason"] == "rider phone broken", d["job"])

        section("8. Report")
        st, r, e = await c("boss", "GET", "/fleets/me/report?days=30")
        check("counts: 3 reported, 2 completed, 1 cancelled", (r["breakdowns"], r["completed"], r["cancelled"]) == (3, 2, 1), r)
        check("cost is the real final prices", float(r["total_cost"]) == est * 2 + 250, r["total_cost"])
        check("repeat scooter found; the cancelled one is not counted",
              len(r["repeat_vehicles"]) == 1 and r["repeat_vehicles"][0]["breakdowns"] == 2, r["repeat_vehicles"])
        check("proof counts", (r["proven"], r["not_proven"]) == (1, 1) and r["photos_refused"] >= 9, r)
        check("every time says how many it is based on", r["to_fixed"]["count"] == 2 and r["to_accept"]["count"] == 2, r)

        section("9. No manager left, leaving, removing")
        _, m, _ = await new_job("rider", rv)
        m = m["id"]
        assign(m, mech, "in_progress")
        rows("UPDATE users SET suspended_at=now() WHERE id=%(u)s", {"u": ids["boss"]})
        st, d, e = await c("mech", "GET", f"/jobs/{m}/safeguards")
        check("a fleet with no working manager strands nobody: the owner decides again", d["price_decided_by"] == "owner", d)
        st, d, e = await complete("mech", m, est)
        check("and the job can complete", st == 200, (st, e))
        rows("UPDATE users SET suspended_at=NULL WHERE id=%(u)s", {"u": ids["boss"]})
        st, d, e = await c("boss", "GET", f"/fleets/me/jobs/{m}")
        check("its record is honest: not proven", d["job"]["proof"] == "not_proven", d["job"]["proof"])
        _, mem, _ = await c("boss", "GET", "/fleets/me/members")
        r2 = next(x for x in mem if x["name"] == "rider2")
        rider_m = next(x for x in mem if x["name"] == "rider")
        st, d, e = await c("boss", "PUT", f"/fleets/me/members/{r2['id']}/role", {"role": "manager"})
        check("make a second manager", st == 200 and sum(x["role"] == "manager" for x in d) == 2, (st, e))
        st1, st2 = [x[0] for x in await asyncio.gather(c("boss", "POST", "/fleets/me/leave"), c("rider2", "POST", "/fleets/me/leave"))]
        check("two managers leave at once: one stays", sorted((st1, st2)) == [200, 409], (st1, st2))
        stays, gone = ("boss", "rider2") if st1 == 409 else ("rider2", "boss")
        st, d, e = await c(gone, "GET", "/fleets/me/jobs")
        check("the one who left sees nothing", st == 404, (st, e))
        st, d, e = await c(stays, "POST", "/fleets/me/join-code")
        new = d["fleet"]["join_code"]
        st, d, e = await c("stranger", "POST", "/fleets/join", {"code": code, "vehicle_id": sv})
        check("the old code stops working", new != code and st == 404, (st, e))
        st, d, e = await c(stays, "PATCH", "/fleets/me", {"proof_required": False})
        check("manager can switch proof off for new breakdowns", st == 200 and d["fleet"]["proof_required"] is False, (st, e))
        _, q, _ = await new_job("rider", rv)
        assign(q["id"], mech, "in_progress")
        st, d, e = await complete("mech", q["id"], est)
        check("then a new breakdown completes without photos", st == 200, (st, e))
        st, d, e = await c(stays, "DELETE", f"/fleets/me/members/{rider_m['id']}")
        check("remove the rider", st == 200 and all(x["name"] != "rider" for x in d), (st, e))
        _, z, _ = await new_job("rider", rv)
        check("a removed rider's scooter is private again", one("SELECT 1 FROM fleet_jobs WHERE job_id=%(j)s", {"j": z["id"]}) is None)
        st, d, e = await c("rider", "GET", "/users/me/export")
        check("the data export lists the fleet", st == 200 and any(f["fleet"] == "Speedy Riders" for f in d["fleets"]), (st, e))

        section("10. Switched off")
        S.FLEET_PROOF_ENABLED = False
        st, d, e = await c("rider", "GET", f"/jobs/{k}/proof")
        check("proof off: not required", st == 200 and not d["required"], (st, d, e))
        S.FLEET_ENABLED = False
        st, d, e = await c("boss", "GET", "/fleets/me")
        check("fleet off: enabled=false", st == 200 and d["enabled"] is False, (st, d, e))
        st, d, e = await c("boss", "POST", "/fleets", {"name": "nope"})
        check("fleet off: everything else 404 FLEET_DISABLED", st == 404 and e == "FLEET_DISABLED", (st, e))
        S.FLEET_ENABLED = S.FLEET_PROOF_ENABLED = True

    await engine.dispose()
    section("11. Clean up")
    cleanup()
    check("database is back to where it was", counts() == base, (base, counts()))


try:
    asyncio.run(main())
finally:
    cleanup()
bad = _results.count(False)
print(f"\n{len(_results) - bad}/{len(_results)} checks passed")
sys.exit(1 if bad else 0)
