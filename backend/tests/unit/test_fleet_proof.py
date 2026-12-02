"""Sahayak Fleet (ADR-062) and Proof (ADR-063): the rules that need no database.
The endpoints, SQL and races are tests/integration/check_fleet.py's."""
import base64
import io
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image

from app.schemas.fleet import FleetJobItem
from app.services import fleet_service, proof_service
from app.services.auth_service import Identity
from app.utils import proof_vision
from app.utils.errors import ConflictError, ErrorCode, NotFoundError

NOW = datetime(2026, 12, 1, 12, 0, tzinfo=timezone.utc)
A, B, JOB = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()


@pytest.fixture
def switches(monkeypatch):
    st = SimpleNamespace(FLEET_ENABLED=True, FLEET_PROOF_ENABLED=True)
    monkeypatch.setattr(fleet_service, "get_settings", lambda: st)
    return st


def att(stage, partner=A, result="ACCEPTED", review="none"):
    return SimpleNamespace(stage=stage, partner_id=partner, result=result, review=review)


class NoDb:
    def __getattr__(self, name):
        raise AssertionError("the switch is off: no query may run")


# --- switched off, nothing touches the database -----------------------------------------

@pytest.mark.asyncio
async def test_off_means_no_query_anywhere(switches):
    switches.FLEET_ENABLED = False
    who = Identity(role="user", local_id=A, auth_user_id="x")
    job = SimpleNamespace(id=JOB, user_id=A, vehicle_id=B)
    db = NoDb()
    assert await fleet_service.link_new_job(db, job) is None
    assert await fleet_service.active_fleet_job(db, JOB) is None
    assert await fleet_service.manages_job(db, JOB, who) is False
    assert await fleet_service.forget_user(db, A) is None
    assert await fleet_service.export_rows(db, A) == []
    assert await proof_service.check_completion(db, job) is None
    assert (await fleet_service.my_fleet(db, A)).enabled is False
    with pytest.raises(NotFoundError) as exc:
        await fleet_service.create_fleet(db, A, "x")
    assert exc.value.code == ErrorCode.FLEET_DISABLED


def test_proof_needs_both_switches(switches):
    switches.FLEET_ENABLED = False
    assert not fleet_service.proof_enabled()
    switches.FLEET_ENABLED, switches.FLEET_PROOF_ENABLED = True, False
    assert not fleet_service.proof_enabled()


# --- proof state ---------------------------------------------------------------------

def state(attempts, status="in_progress", overridden=False, partner=A, required=True):
    return proof_service.state_of(status=status, required=required, overridden=overridden,
                                  attempts=attempts, partner_id=partner)


def test_proven_needs_both_photos_from_the_same_mechanic(switches):
    assert state([]) == "waiting"
    assert state([att("before")]) == "waiting"
    assert state([att("before"), att("after")]) == "proven"
    assert state([att("before", B), att("after", A)]) == "waiting"
    assert state([att("before", B), att("after", A)], status="completed", partner=None) == "not_proven"


def test_a_warning_waits_for_the_manager_and_a_rejection_reopens_the_step(switches):
    waiting = [att("before"), att("after", review="pending")]
    assert state(waiting) == "needs_review"
    assert proof_service.next_stage(waiting, A) is None
    assert state([att("before"), att("after", review="ok")]) == "proven"
    rejected = [att("before"), att("after", review="rejected")]
    assert state(rejected) == "waiting"
    assert proof_service.next_stage(rejected, A) == "after"


def test_refused_photos_never_count(switches):
    assert proof_service.next_stage([att("before", result="NO_CODE")], A) == "before"


def test_override_and_an_unproven_finish_say_not_proven(switches):
    assert state([att("before"), att("after")], overridden=True) == "not_proven"
    assert state([att("before")], status="completed") == "not_proven"
    assert state([], status="cancelled") == "not_required"
    assert state([], required=False) == "not_required"


def test_steps_open_with_the_job_status():
    assert proof_service._open("partner_en_route", "before")
    assert not proof_service._open("partner_en_route", "after")
    assert proof_service._open("in_progress", "after")
    assert not proof_service._open("assigned", "before")


@pytest.mark.asyncio
async def test_the_gate_names_what_is_missing(switches, monkeypatch):
    async def link(*_):
        return SimpleNamespace(proof_required=True, override_at=None)

    async def holder(*_):
        return A

    attempts: list = []

    async def listed(*_):
        return attempts

    monkeypatch.setattr(fleet_service, "active_fleet_job", link)
    monkeypatch.setattr(proof_service, "_holder", holder)
    monkeypatch.setattr(proof_service.repo, "list_attempts", listed)
    job = SimpleNamespace(id=JOB, status="in_progress")
    for have, word in (([], "before"), ([att("before")], "after"),
                       ([att("before"), att("after", review="pending")], "manager must look")):
        attempts[:] = have
        with pytest.raises(ConflictError) as exc:
            await proof_service.check_completion(None, job)
        assert exc.value.code == ErrorCode.PROOF_REQUIRED and word in str(exc.value.detail)
    attempts[:] = [att("before"), att("after")]
    assert await proof_service.check_completion(None, job) is None


# --- the verdict ---------------------------------------------------------------------

def photo(*texts, share=0.2):
    return SimpleNamespace(codes=[proof_vision.Found(t, share, []) for t in texts])


def stored(**k):
    return SimpleNamespace(**{"job_id": JOB, "stage": "before", "used_at": None,
                              "expires_at": NOW + timedelta(seconds=10), **k})


@pytest.mark.parametrize("ph,code,want", [
    (photo("a"), stored(), "ACCEPTED"),
    (photo("a", "a"), stored(), "ACCEPTED"),
    (photo(), stored(), "NO_CODE"),
    (photo("a", "b"), stored(), "MANY_CODES"),
    (photo("a"), None, "UNKNOWN_CODE"),
    (photo("a"), stored(job_id=uuid.uuid4()), "WRONG_JOB"),
    (photo("a"), stored(stage="after"), "WRONG_STAGE"),
    (photo("a"), stored(used_at=NOW), "USED_CODE"),
    (photo("a"), stored(expires_at=NOW - timedelta(seconds=1)), "EXPIRED_CODE"),
    (photo("a"), stored(expires_at=NOW), "ACCEPTED"),
    (photo("a", share=0.51), stored(), "TOO_CLOSE"),
])
def test_verdicts(ph, code, want):
    assert proof_service.judge(ph, code=code, stage="before", job_id=JOB, at=NOW) == want
    assert want in proof_service.MESSAGES


# --- reading pictures ------------------------------------------------------------------

def picture(text=None, seed=1, size=(1200, 900), side=260):
    rng = np.random.default_rng(seed)
    im = Image.fromarray(rng.integers(60, 190, (9, 12, 3), dtype=np.uint8)).resize(size, Image.Resampling.BICUBIC)
    if text:
        qr = Image.open(io.BytesIO(base64.b64decode(proof_vision.qr_data_uri(text).split(",")[1]))).convert("L")
        a = np.asarray(qr.resize((side, side), Image.Resampling.LANCZOS), dtype=float) * .72 + 34
        a += rng.normal(0, 7, a.shape)
        im.paste(Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).convert("RGB"), (100, 100))
    return im


def jpeg(im, **k):
    b = io.BytesIO()
    im.save(b, "JPEG", quality=88, **k)
    return b.getvalue()


def test_the_code_is_read_at_several_turns():
    for turn in (0, 90, 180, 270, 12):
        im = picture("SHK1.hello-there-123").rotate(turn, expand=True)
        got = proof_vision.analyse(jpeg(im), "SHK1.")
        assert [c.text for c in got.codes] == ["SHK1.hello-there-123"], turn


def test_the_share_is_measured_against_the_whole_photo():
    share = proof_vision.analyse(jpeg(picture("SHK1.abc", side=300)), "SHK1.").codes[0].share
    assert 0.15 < share < 0.25


def test_hidden_data_is_removed():
    im = picture("SHK1.abc")
    exif = Image.Exif()
    exif[0x010E] = "secret place"
    raw = jpeg(im, exif=exif)
    assert b"secret place" in raw
    out = proof_vision.analyse(raw, "SHK1.")
    assert b"secret place" not in out.jpeg and not Image.open(io.BytesIO(out.jpeg)).getexif()


@pytest.mark.parametrize("data", [b"", b"nope", b"\xff\xd8\xff\xe0broken"])
def test_not_a_photo(data):
    with pytest.raises(proof_vision.BadImage):
        proof_vision.analyse(data, "SHK1.")


def test_a_huge_picture_is_refused_from_its_header():
    b = io.BytesIO()
    Image.new("1", (20000, 20000)).save(b, "PNG")
    assert len(b.getvalue()) < 100_000
    with pytest.raises(proof_vision.BadImage):
        proof_vision.analyse(b.getvalue(), "SHK1.")


def test_a_tiny_or_gif_picture_is_refused():
    b = io.BytesIO()
    Image.new("RGB", (300, 300)).save(b, "GIF")
    with pytest.raises(proof_vision.BadImage):
        proof_vision.load(b.getvalue())
    with pytest.raises(proof_vision.BadImage):
        proof_vision.load(jpeg(Image.new("RGB", (150, 600))))


def test_screenshot_warning_and_none_for_a_camera_like_photo():
    text = "SHK1.abc-def"
    assert not proof_vision.analyse(jpeg(picture(text)), "SHK1.").digital
    flat = picture()
    qr = Image.open(io.BytesIO(base64.b64decode(proof_vision.qr_data_uri(text).split(",")[1]))).convert("RGB")
    flat.paste(qr.resize((270, 270), Image.Resampling.NEAREST), (100, 100))
    b = io.BytesIO()
    flat.save(b, "PNG")
    assert proof_vision.analyse(b.getvalue(), "SHK1.").digital


def test_fingerprint_ignores_the_code_and_compression_but_not_the_scene():
    one = proof_vision.analyse(jpeg(picture("SHK1.aaaaaaaaaa", seed=5)), "SHK1.").fingerprint
    two = proof_vision.analyse(jpeg(picture("SHK1.zzzzzzzzzz", seed=5).resize((1000, 750))), "SHK1.").fingerprint
    other = proof_vision.analyse(jpeg(picture("SHK1.aaaaaaaaaa", seed=6)), "SHK1.").fingerprint
    assert proof_vision.distance(one, two) <= proof_service.REUSE_DISTANCE
    assert proof_vision.distance(one, other) > proof_service.REUSE_DISTANCE
    assert proof_vision.fingerprint(Image.new("RGB", (400, 300), (90, 90, 90)), []) == ""


# --- codes, plates, report ------------------------------------------------------------

def test_join_codes_have_no_confusing_letters_and_typing_is_forgiven():
    codes = {fleet_service.new_code() for _ in range(200)}
    assert len(codes) == 200 and not any(ch in c for c in codes for ch in "01OIL")
    assert fleet_service.clean_code(" ab2c-d3ef ") == "AB2CD3EF"


def item(status="completed", plate="KA01AB1234", mins=(5, 20, 50), price="300", proof="proven", req=NOW):
    acc, start, done = (req + timedelta(minutes=m) if m is not None else None for m in mins)
    return FleetJobItem(id=uuid.uuid4(), status=status, service_name="Puncture", vehicle_number=plate,
                        price_final=Decimal(price) if price else None, requested_at=req, accepted_at=acc,
                        started_at=start, completed_at=done if status == "completed" else None, proof=proof)


def rep(items, **k):
    return fleet_service.build_report(items, days=30, from_at=NOW, refused=0, truncated=False, **k)


def test_an_empty_report_invents_nothing():
    r = rep([])
    assert r.breakdowns == 0 and r.to_fixed.count == 0 and r.to_fixed.median_min is None
    assert r.average_cost is None and r.total_cost == 0 and r.repeat_vehicles == []


def test_report_uses_the_median_and_says_how_many():
    r = rep([item(mins=(5, 20, 40)), item(mins=(7, 25, 50), plate="X1"), item(mins=(90, 100, 400), plate="X2")])
    assert (r.to_fixed.count, r.to_fixed.median_min, r.to_fixed.slowest_min) == (3, 50.0, 400.0)
    r = rep([item(), item(status="in_progress", mins=(5, None, None), price=None, plate="X1")])
    assert (r.to_accept.count, r.to_start.count, r.to_fixed.count, r.live) == (2, 1, 1, 1)


def test_report_has_one_row_per_india_day_with_the_fixed_in_median():
    # 20:00 UTC is 01:30 the next morning in India: it belongs to that India day.
    late = NOW.replace(hour=20, minute=0)
    r = rep([item(mins=(5, 20, 40), req=NOW.replace(hour=6)), item(mins=(5, 20, 60), req=NOW.replace(hour=7), plate="X1"),
             item(status="cancelled", mins=(None, None, None), price=None, req=NOW.replace(hour=8), plate="X2"),
             item(mins=(5, 20, 30), req=late, plate="X3")])
    rows = [(d.day.isoformat(), d.breakdowns, d.fixed, d.fixed_median_min) for d in r.daily]
    first = (NOW.replace(hour=6) + timedelta(hours=5, minutes=30)).date()
    assert rows == [(first.isoformat(), 3, 2, 50.0), ((first + timedelta(days=1)).isoformat(), 1, 1, 30.0)]
    assert rep([]).daily == []


def test_repeat_scooters_join_spellings_and_skip_cancelled():
    r = rep([item(plate="KA01AB1234"), item(plate="ka 01-ab 1234", price="200"),
             item(plate="KA02", status="cancelled", price=None), item(plate="KA02")])
    assert [(v.vehicle_number, v.breakdowns, v.cost) for v in r.repeat_vehicles] == [("KA01AB1234", 2, Decimal("500"))]


def test_costs_and_proof_count_completed_jobs_only():
    r = rep([item(price="100"), item(price="250", proof="not_proven", plate="X"),
             item(status="cancelled", price=None, plate="Y", proof="not_required")])
    assert (r.total_cost, r.average_cost, r.proven, r.not_proven) == (Decimal("350"), Decimal("175.00"), 1, 1)
