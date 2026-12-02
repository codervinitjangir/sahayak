"""Every test is one way to cheat, or one thing an honest person must still be able to do.
Photos are generated. Run from prototype/proof:  python -m pytest -q
"""
import copy
import json
import os
import sys
import threading

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import app as web  # noqa: E402
import engine as E  # noqa: E402
import vision  # noqa: E402


class Clock:
    t = 1_800_000_000.0

    def __call__(self):
        return self.t


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def eng(tmp_path, clock):
    return E.Engine(str(tmp_path), clock)


def background(seed, w=1600, h=1200):
    """A busy, unique scene."""
    r = np.random.default_rng(seed)
    img = np.full((h, w, 3), r.integers(60, 190, 3), np.uint8)
    for _ in range(260):
        p = r.integers(0, [w, h], (2, 2))
        c = tuple(int(x) for x in r.integers(0, 255, 3))
        if r.random() < .5:
            cv2.rectangle(img, tuple(map(int, p[0])), tuple(map(int, p[0] + r.integers(10, 160, 2))), c, -1)
        else:
            cv2.circle(img, tuple(map(int, p[0])), int(r.integers(6, 70)), c, -1)
    return img


def with_qr(img, text, share=.2, at=(.4, .4), camera=True):
    """camera=True: grey blacks, soft edges and noise, like a phone screen seen by a lens."""
    img = img.copy()
    h, w = img.shape[:2]
    s = int(w * share)
    q = cv2.imdecode(np.frombuffer(vision.qr_png(text, 720), np.uint8), 1)
    y, x = int(h * at[1]), int(w * at[0])
    s = min(s, h - y, w - x)
    q = cv2.resize(q, (s, s), interpolation=cv2.INTER_AREA)
    if camera:
        q = cv2.GaussianBlur(q, (0, 0), 1).astype(np.float32) * .72 + 34
        q = np.clip(q + np.random.default_rng(1).normal(0, 6, q.shape), 0, 255).astype(np.uint8)
    img[y:y + s, x:x + s] = q
    return img


def jpg(img, q=80):
    return cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, q])[1].tobytes()


def shot(text, seed, **k):
    return jpg(with_qr(background(seed), text, **k))


def approved(eng, vehicle="KA00AB1234", rupees=1000):
    j = eng.create(vehicle, "Dead battery")
    eng.quote(j, rupees)
    eng.decide(j, True)
    return j


def done(eng, seed=1):
    j = approved(eng)
    assert eng.photo(j, shot(eng.issue(j)[0], seed))["accepted"]
    assert eng.photo(j, shot(eng.issue(j)[0], seed + 1))["accepted"]
    return j


def closed(eng, seed=1):
    j = done(eng, seed)
    eng.confirm(j, True)
    eng.bill(j, 900)
    return j


def fails(code, f, *a):
    with pytest.raises(E.ProofError) as x:
        f(*a)
    assert x.value.code == code


# ---- honest path ----------------------------------------------------------
def test_honest_job_is_proven_and_sealed(eng):
    j = closed(eng)
    v = eng.verify(eng.file(j))
    assert v["ok"] and v["proof"] == "PROVEN" and v["rupees"] == 900 and v["photos_missing"] == 0


def test_seal_survives_a_browser_round_trip(eng, clock):
    """JavaScript has one number type. 5.0 comes back as 5, so no hashed value may be a float."""
    clock.t += .5
    f = eng.file(closed(eng))

    def floats(o):
        return isinstance(o, float) or any(map(floats, o.values() if isinstance(o, dict) else o if isinstance(o, list) else ()))
    assert not floats(f)


@pytest.mark.parametrize("share", [.1, .15, .25, .4])
def test_code_is_read_at_normal_sizes(eng, share):
    j = approved(eng)
    assert eng.photo(j, shot(eng.issue(j)[0], 5, share=share, at=(.1, .1)))["accepted"]


def test_slow_upload_inside_the_window_is_fine(eng, clock):
    j = approved(eng)
    p = shot(eng.issue(j)[0], 5)
    clock.t += E.ROTATE + E.UPLOAD_GRACE
    assert eng.photo(j, p)["accepted"]


def test_good_code_wins_over_an_old_one_in_the_same_photo(eng):
    j, k = approved(eng), approved(eng)
    img = with_qr(with_qr(background(9), eng.issue(k)[0], at=(.05, .1)), eng.issue(j)[0], at=(.6, .5))
    assert eng.photo(j, jpg(img))["accepted"]


def test_refused_photo_does_not_burn_the_code(eng):
    j = approved(eng)
    c = eng.issue(j)[0]
    assert eng.photo(j, shot(c, 5, share=.9, at=(0, 0)))["result"] == "TOO_CLOSE"
    assert eng.photo(j, shot(c, 5))["accepted"]


# ---- photo cheats ----------------------------------------------------------
def test_no_code(eng):
    j = approved(eng)
    assert eng.photo(j, jpg(background(3)))["result"] == "NO_CODE"
    assert eng.job(j)["status"] == "APPROVED"


def test_same_photo_again(eng):
    j = approved(eng)
    p = shot(eng.issue(j)[0], 3)
    assert eng.photo(j, p)["accepted"]
    assert eng.photo(j, p)["result"] == "USED_CODE"


def test_old_photo(eng, clock):
    j = approved(eng)
    p = shot(eng.issue(j)[0], 3)
    clock.t += E.ROTATE + E.UPLOAD_GRACE + 1
    assert eng.photo(j, p)["result"] == "EXPIRED_CODE"


def test_code_from_the_future_is_refused(eng, clock):
    j = approved(eng)
    p = shot(eng.issue(j)[0], 3)
    clock.t -= 10
    assert eng.photo(j, p)["result"] == "EXPIRED_CODE"


def test_code_from_another_job(eng):
    j, k = approved(eng), approved(eng)
    assert eng.photo(j, shot(eng.issue(k)[0], 3))["result"] == "WRONG_JOB"


def test_unused_before_code_cannot_prove_the_after_photo(eng):
    j = approved(eng)
    spare = eng.issue(j)[0]
    assert eng.photo(j, shot(eng.issue(j)[0], 3))["accepted"]
    assert eng.photo(j, shot(spare, 4))["result"] == "WRONG_STAGE"


def test_home_made_code(eng):
    assert eng.photo(approved(eng), shot("SP1" + "A" * 16, 3))["result"] == "UNKNOWN_CODE"


def test_other_peoples_qr_is_ignored(eng):
    assert eng.photo(approved(eng), shot("upi://pay?pa=x", 3))["result"] == "NO_CODE"


def test_screenshot_of_the_driver_screen(eng):
    j = approved(eng)
    p = vision.qr_png(eng.issue(j)[0], 1000)
    assert eng.photo(j, p)["result"] == "TOO_CLOSE"


@pytest.mark.parametrize("img", [
    lambda c: np.vstack([np.full((700, 1080, 3), 251, np.uint8), cv2.resize(cv2.imdecode(np.frombuffer(vision.qr_png(c), np.uint8), 1), (1080, 1080)), np.full((620, 1080, 3), 251, np.uint8)]),
    lambda c: with_qr(background(8), c, camera=False),
], ids=["phone screenshot", "pasted on a new photo"])
def test_screenshot_or_pasted_code_needs_the_manager(eng, img):
    j = approved(eng)
    r = eng.photo(j, jpg(img(eng.issue(j)[0])))
    assert not r["accepted"] or "screenshot" in r["warning"]
    if r["accepted"]:
        assert eng.attempts(j)[0]["review"] == "NEEDED"


@pytest.mark.parametrize("gain,lift,noise", [(.72, 34, 6), (.9, 20, 3), (1.1, 12, 8), (.5, 15, 10)])
def test_photographed_code_is_not_called_a_screenshot(eng, gain, lift, noise):
    j = approved(eng)
    img = with_qr(background(8), eng.issue(j)[0], camera=False).astype(np.float32)
    img = cv2.GaussianBlur(img, (0, 0), 1) * gain + lift + np.random.default_rng(2).normal(0, noise, img.shape)
    r = eng.photo(j, jpg(np.clip(img, 0, 255).astype(np.uint8)))
    assert r["accepted"] and r["warning"] is None


@pytest.mark.parametrize("data", [b"", b"hello", b"\xff\xd8\xff\xe0" + b"0" * 500, b"GIF89a" + b"0" * 50])
def test_not_a_photo(eng, data):
    assert eng.photo(approved(eng), data)["result"] == "BAD_IMAGE"


def test_decompression_bomb_is_refused_before_decoding(eng, monkeypatch):
    monkeypatch.setattr(cv2, "imdecode", lambda *a: pytest.fail("decoded a bomb"))
    import io

    from PIL import Image
    b = io.BytesIO()
    Image.new("1", (12000, 12000)).save(b, "PNG")
    assert eng.photo(approved(eng), b.getvalue())["result"] == "BAD_IMAGE"


def test_live_code_pasted_on_an_old_photo_needs_the_manager(eng):
    done(eng, seed=40)
    j = approved(eng)
    r = eng.photo(j, jpg(cv2.convertScaleAbs(with_qr(background(40), eng.issue(j)[0], at=(.1, .2)), alpha=1.1, beta=10)))
    assert r["accepted"] and r["warning"]
    assert eng.photo(j, shot(eng.issue(j)[0], 60))["accepted"]
    eng.confirm(j, True)
    fails("MANAGER_MUST_LOOK", eng.bill, j, 900)
    eng.review(r["id"], False)
    fails("NOT_FOUND", eng.review, r["id"], True)
    eng.bill(j, 900)
    assert eng.verify(eng.file(j))["proof"] == "NOT FULLY PROVEN"


def test_manager_can_clear_a_false_warning(eng):
    done(eng, seed=40)
    j = approved(eng)
    r = eng.photo(j, shot(eng.issue(j)[0], 40))
    eng.review(r["id"], True)
    assert eng.photo(j, shot(eng.issue(j)[0], 60))["accepted"]
    eng.confirm(j, True)
    eng.bill(j, 900)
    assert eng.verify(eng.file(j))["proof"] == "PROVEN"


def test_different_scenes_do_not_warn(eng):
    done(eng, seed=40)
    j = approved(eng)
    assert eng.photo(j, shot(eng.issue(j)[0], 70))["warning"] is None


def test_before_and_after_of_one_job_never_warn(eng):
    j = approved(eng)
    eng.photo(j, shot(eng.issue(j)[0], 5))
    assert eng.photo(j, shot(eng.issue(j)[0], 5, at=(.1, .1)))["warning"] is None


def test_two_phones_race_with_one_code(eng):
    j = approved(eng)
    c = eng.issue(j)[0]
    out, gate = [], threading.Barrier(6)

    def go(i):
        p = shot(c, 100 + i)
        gate.wait()
        out.append(eng.photo(j, p)["result"])
    ts = [threading.Thread(target=go, args=(i,)) for i in range(6)]
    [t.start() for t in ts]
    [t.join() for t in ts]
    assert out.count("ACCEPTED") == 1 and eng.job(j)["status"] == "WORKING"


# ---- money cheats ----------------------------------------------------------
def test_no_approval_no_photo_no_work(eng):
    j = eng.create("KA00AB1234", "Puncture")
    fails("NO_CODE_NEEDED", eng.issue, j)
    fails("WRONG_STEP", eng.photo, j, jpg(background(1)))
    eng.quote(j, 500)
    fails("NO_CODE_NEEDED", eng.issue, j)
    eng.decide(j, False)
    fails("NO_CODE_NEEDED", eng.issue, j)


def test_bill_above_approval(eng):
    j = done(eng)
    eng.confirm(j, True)
    fails("BILL_TOO_HIGH", eng.bill, j, 1001)
    assert eng.job(j)["status"] == "DONE" and eng.events(j)[-1]["kind"] == "BILL_REFUSED"
    eng.bill(j, 1000)


def test_higher_price_needs_a_new_yes(eng):
    j = done(eng)
    eng.confirm(j, True)
    eng.quote(j, 1800)
    fails("PRICE_PENDING", eng.bill, j, 900)
    eng.decide(j, False)
    fails("BILL_TOO_HIGH", eng.bill, j, 1800)
    eng.quote(j, 1500)
    eng.decide(j, True)
    eng.bill(j, 1500)


def test_bill_without_proof_or_driver(eng):
    j = approved(eng)
    fails("WRONG_STEP", eng.bill, j, 900)
    eng.photo(j, shot(eng.issue(j)[0], 1))
    fails("WRONG_STEP", eng.bill, j, 900)
    eng.photo(j, shot(eng.issue(j)[0], 2))
    fails("DRIVER_NOT_CONFIRMED", eng.bill, j, 900)


def test_closed_job_is_frozen(eng):
    j = closed(eng)
    for f, a in ((eng.bill, (j, 1)), (eng.quote, (j, 5000)), (eng.confirm, (j, False)), (eng.override, (j, "before", "a long reason"))):
        fails("WRONG_STEP", f, *a)


@pytest.mark.parametrize("bad", [0, -5, 1.5, True, "900", E.MAX_RUPEES + 1, None])
def test_silly_amounts(eng, bad):
    fails("BAD_AMOUNT", eng.quote, eng.create("KA1", "x"), bad)


def test_driver_says_not_fixed_kills_the_old_after_codes(eng):
    j = approved(eng)
    eng.photo(j, shot(eng.issue(j)[0], 1))
    spare = eng.issue(j)[0]
    eng.photo(j, shot(eng.issue(j)[0], 2))
    eng.confirm(j, False)
    assert eng.job(j)["status"] == "WORKING" and eng.job(j)["after_proof"] is None
    assert eng.photo(j, shot(spare, 3))["result"] == "WRONG_STAGE"
    assert eng.photo(j, shot(eng.issue(j)[0], 4))["accepted"]


# ---- stranded driver --------------------------------------------------------
def test_stuck_driver_can_always_finish_but_it_shows(eng):
    j = approved(eng)
    fails("REASON_NEEDED", eng.override, j, "before", "  ")
    fails("WRONG_STEP", eng.override, j, "after", "no signal here")
    for s in ("before", "after", "driver"):
        eng.override(j, s, "no signal here")
    eng.bill(j, 900)
    assert eng.verify(eng.file(j))["proof"] == "NOT FULLY PROVEN"
    assert [e["kind"] for e in eng.events(j)].count("PROOF_SKIPPED") == 3


# ---- seal -------------------------------------------------------------------
def test_one_rupee_change_is_found(eng):
    f = eng.file(closed(eng))
    f["events"][-1]["data"]["rupees"] += 1
    v = eng.verify(f)
    assert not v["ok"] and "BILL_CLOSED" in v["message"]


def test_any_change_anywhere_is_found(eng):
    f = eng.file(closed(eng))
    for i in range(len(f["events"])):
        for k, v in (("at", 1), ("actor", "x"), ("kind", "x"), ("data", {"x": 1}), ("prev", "x"), ("hash", "x"), ("seq", 99)):
            g = copy.deepcopy(f)
            g["events"][i][k] = v
            assert not eng.verify(g)["ok"], (i, k)
        g = copy.deepcopy(f)
        del g["events"][i]
        assert not eng.verify(g)["ok"], i
    for k in ("job", "seal", "signature", "format"):
        g = copy.deepcopy(f)
        g[k] = "x"
        assert not eng.verify(g)["ok"], k


def test_rebuilding_the_whole_chain_still_fails_without_our_key(eng):
    f = eng.file(closed(eng))
    f["events"][-1]["data"]["rupees"] = 5000
    prev = ""
    for e in f["events"]:
        e["prev"] = prev
        prev = e["hash"] = E.event_hash(f["job"], e["seq"], e["at"], e["actor"], e["kind"], e["data"], prev)
    f["seal"] = prev
    assert not eng.verify(f)["ok"]


def test_database_edit_is_found(eng):
    j = closed(eng)
    eng.db.execute("UPDATE events SET data=replace(data,'900','990') WHERE job=? AND kind='BILL_CLOSED'", (j,))
    assert not eng.verify(eng.file(j))["ok"]


def test_swapped_photo_on_disk_is_found_and_deleted_photo_is_reported(eng):
    f = eng.file(closed(eng))
    s = next(e["data"]["photo_sha256"] for e in f["events"] if e["kind"] == "PHOTO_ACCEPTED")
    p = os.path.join(eng.folder, "photos", s)
    with open(p, "ab") as h:
        h.write(b"x")
    assert not eng.verify(f)["ok"]
    os.remove(p)
    assert eng.verify(f)["photos_missing"] == 1


@pytest.mark.parametrize("junk", [None, [], 5, "x", {}, {"format": E.FORMAT, "events": [1]}, {"format": E.FORMAT, "job": "j", "events": [{}]}])
def test_junk_file(eng, junk):
    assert eng.verify(junk)["ok"] is False


# ---- web layer ----------------------------------------------------------------
@pytest.fixture
def site(tmp_path, clock):
    a = web.build(str(tmp_path), clock)
    c = TestClient(a)
    c.eng = a.state.engine
    c.m = {"X-Manager-Key": c.eng.manager_key}
    return c


def test_manager_routes_need_the_key(site):
    paths = [r for r in site.app.routes if getattr(r, "path", "").startswith("/api/manager")]
    assert len(paths) >= 9
    for r in paths:
        p = r.path.replace("{jid}", "x").replace("{aid}", "1")
        for m in r.methods - {"HEAD"}:
            for h in ({}, {"X-Manager-Key": "wrong"}):
                assert site.request(m, p, headers=h, json={} if m == "POST" else None).status_code == 401, p


def test_roles_cannot_do_each_others_work(site):
    j = site.eng.job(approved(site.eng))
    d, m = j["driver_token"], j["mechanic_token"]
    assert site.get(f"/api/t/{m}/code").status_code == 404  # the mechanic can never fetch the code
    assert site.post(f"/api/t/{m}/confirm", json={"yes": True}).status_code == 404
    assert site.post(f"/api/t/{d}/quote", json={"rupees": 5}).status_code == 404
    assert site.post(f"/api/t/{d}/bill", json={"rupees": 5}).status_code == 404
    assert site.post(f"/api/t/{d}/photo", files={"file": b"x"}).status_code == 404
    assert site.get("/api/t/nope").status_code == 404
    for t in (d, m):
        body = site.get(f"/api/t/{t}").text
        assert d not in body and m not in body and "token" not in body


def test_full_job_over_http(site):
    jid = site.post("/api/manager/jobs", headers=site.m, json={"vehicle": "ka00ab1234", "problem": "Dead battery"}).json()["id"]
    one = site.get(f"/api/manager/jobs/{jid}", headers=site.m).json()
    d, m = (one["links"][r]["url"].split("/")[-1] for r in ("driver", "mechanic"))
    assert site.post(f"/api/t/{m}/quote", json={"rupees": 1000}).status_code == 200
    site.post(f"/api/manager/jobs/{jid}/decide", headers=site.m, json={"yes": True})
    import base64
    for n in (1, 2):
        c = site.get(f"/api/t/{d}/code").json()
        png = cv2.imdecode(np.frombuffer(base64.b64decode(c["qr"].split(",")[1]), np.uint8), 1)
        img = background(n)
        img[300:620, 500:820] = cv2.GaussianBlur(cv2.resize(png, (320, 320), interpolation=cv2.INTER_AREA), (0, 0), 1) * .7 + 35
        r = site.post(f"/api/t/{m}/photo", files={"file": ("a.jpg", jpg(img), "image/jpeg")}).json()
        assert r["accepted"], r
    site.post(f"/api/t/{d}/confirm", json={"yes": True})
    assert site.post(f"/api/t/{m}/bill", json={"rupees": 1800}).json()["error"]["code"] == "BILL_TOO_HIGH"
    assert site.post(f"/api/t/{m}/bill", json={"rupees": 1000}).status_code == 200
    f = site.get(f"/api/manager/jobs/{jid}/file", headers=site.m).json()
    assert site.post("/api/verify", json=f).json()["ok"]
    assert site.get(f"/api/manager/jobs/{jid}", headers=site.m).json()["links"] == {}
    aid = site.get(f"/api/manager/jobs/{jid}", headers=site.m).json()["attempts"][0]["id"]
    assert site.get(f"/api/manager/attempts/{aid}/photo", headers=site.m).content[:2] == b"\xff\xd8"


def test_too_large_upload(site):
    m = site.eng.job(approved(site.eng))["mechanic_token"]
    assert site.post(f"/api/t/{m}/photo", files={"file": b"0" * (web.MAX_BYTES + 200_000)}).status_code == 413


def test_bad_json_is_handled(site):
    h = {"content-type": "application/json"}
    assert site.post("/api/verify", content=b"{", headers=h).json()["ok"] is False
    assert site.post("/api/verify", content=b"[" * 100_000, headers=h).json()["ok"] is False
    assert site.post("/api/verify", content=b"\xff\xfe", headers=h).json()["ok"] is False


def test_drill_score_counts_only_labelled(site):
    e = site.eng
    j = approved(e)
    cheat = e.photo(j, jpg(background(1)))["id"]
    ok = e.photo(j, shot(e.issue(j)[0], 2))["id"]
    e.photo(j, jpg(background(3)))
    site.post(f"/api/manager/attempts/{cheat}/label", headers=site.m, json={"label": "cheat"})
    site.post(f"/api/manager/attempts/{ok}/label", headers=site.m, json={"label": "honest"})
    assert site.post(f"/api/manager/attempts/{ok}/label", headers=site.m, json={"label": "x"}).status_code == 422
    assert site.get("/api/manager/jobs", headers=site.m).json()["drills"] == dict(cheats=1, cheats_refused=1, honest=1, honest_accepted=1)
    assert site.get("/api/manager/drills.csv", headers=site.m).text.count("\n") == 4


def test_cheat_caught_by_the_manager_counts_as_caught(site):
    e = site.eng
    j = approved(e)
    a = e.photo(j, jpg(with_qr(background(2), e.issue(j)[0], camera=False)))["id"]
    e.label(a, "cheat")
    assert e.drills()["cheats_refused"] == 0
    e.review(a, False)
    assert e.drills()["cheats_refused"] == 1


def test_pages_load_and_are_locked_down(site):
    for p in ("/", "/verify", "/j/anything", "/static/job.js", "/static/manager.js"):
        r = site.get(p)
        assert r.status_code == 200 and "default-src 'self'" in r.headers["content-security-policy"]
    assert json.loads(json.dumps(site.get("/openapi.json").status_code)) == 404
