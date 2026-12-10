"""Rented vehicles (ADR-068): the rules that need no database. Endpoints, SQL,
locks and races are tests/integration/check_rentals.py's."""
import io
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from PIL import Image
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError

from app.schemas.rental import CHECK_ITEMS, CheckSubmit, RentalCreate, RentalUpdate, clean_shop_phone
from app.services import rental_service as svc
from app.utils import proof_vision
from app.utils.errors import AppError, ErrorCode

NOW = datetime(2026, 12, 10, 10, 0, tzinfo=timezone.utc)
ME, OTHER = uuid.uuid4(), uuid.uuid4()
ALL_OK = {k: "ok" for k in CHECK_ITEMS}


class FakeDB:
    def __init__(self):
        self.commits = self.rollbacks = 0

    async def commit(self):
        self.commits += 1

    async def rollback(self):
        self.rollbacks += 1

    async def flush(self):
        pass

    async def refresh(self, obj):
        pass


@pytest.fixture
def on(monkeypatch):
    st = SimpleNamespace(RENTALS_ENABLED=True)
    monkeypatch.setattr(svc, "get_settings", lambda: st)
    return st


@pytest.fixture
def detail(monkeypatch):
    """Flows are checked by their effects and errors, not by the response builder."""
    async def fake(db, r, now=None):
        return SimpleNamespace(id=r.id, state=r.state)
    monkeypatch.setattr(svc, "_detail", fake)


def rental(**kw):
    base = dict(id=uuid.uuid4(), user_id=ME, state="active", vehicle_id=uuid.uuid4(), vehicle_number="KA01AB1234",
                starts_at=NOW, return_by=None, ended_at=None, shop_name="Ravi Rentals", shop_phone=None)
    base.update(kw)
    return SimpleNamespace(**base)


def check(stage="pickup", state="open", items=None, odo=None, level=None, cid=None):
    return SimpleNamespace(id=cid or uuid.uuid4(), stage=stage, state=state, items=items, odometer_km=odo,
                           level_pct=level, note=None, done_at=NOW if state == "done" else None)


def photo_row(check_id, side, sha="a" * 64, path="p"):
    return SimpleNamespace(check_id=check_id, side=side, photo_sha256=sha, photo_path=path, taken_at=NOW, warnings=[])


def jpeg_bytes(color=(200, 30, 30), size=(640, 480), exif=None) -> bytes:
    buf = io.BytesIO()
    im = Image.new("RGB", size, color)
    if exif is not None:
        im.save(buf, "JPEG", exif=exif)
    else:
        im.save(buf, "JPEG")
    return buf.getvalue()


# --- shop phone and names ---------------------------------------------------------------

@pytest.mark.parametrize("raw,want", [
    ("9876543210", "+919876543210"),
    ("+91 98765 43210", "+919876543210"),
    ("919876543210", "+919876543210"),
    ("09876543210", "+919876543210"),
    ("", None),
    (None, None),
])
def test_shop_phone_is_stored_as_one_format(raw, want):
    assert clean_shop_phone(raw) == want


@pytest.mark.parametrize("raw", ["12345", "5876543210", "011 2345 678", "+1 415 555 0100"])
def test_shop_phone_must_be_an_indian_mobile(raw):
    with pytest.raises(ValueError):
        clean_shop_phone(raw)


def test_create_cleans_the_shop_name_and_rejects_a_short_one():
    ok = RentalCreate(vehicle_id=uuid.uuid4(), shop_name="  Ravi   Rentals ")
    assert ok.shop_name == "Ravi Rentals"
    with pytest.raises(ValidationError):
        RentalCreate(vehicle_id=uuid.uuid4(), shop_name=" R ")


def test_create_refuses_unknown_fields():
    # extra="forbid": a client cannot send user_id and have it ignored silently (principle 5 stays obvious).
    with pytest.raises(ValidationError):
        RentalCreate(vehicle_id=uuid.uuid4(), shop_name="Ravi", user_id=str(OTHER))


def test_update_cannot_remove_the_shop_name_but_can_clear_the_phone():
    with pytest.raises(ValidationError):
        RentalUpdate(shop_name=None)
    u = RentalUpdate(shop_phone=None)
    assert u.shop_phone is None and "shop_phone" in u.model_fields_set and "return_by" not in u.model_fields_set


# --- the checklist ---------------------------------------------------------------------------

def test_checklist_needs_every_item_and_nothing_else():
    assert list(CheckSubmit(items=ALL_OK).items) == list(CHECK_ITEMS)
    missing = dict(ALL_OK)
    missing.pop("brakes")
    with pytest.raises(ValidationError):
        CheckSubmit(items=missing)
    with pytest.raises(ValidationError):
        CheckSubmit(items={**ALL_OK, "engine": "ok"})
    with pytest.raises(ValidationError):
        CheckSubmit(items={**ALL_OK, "tyres": "bad"})


def test_checklist_readings_are_bounded_and_the_note_is_tidied():
    with pytest.raises(ValidationError):
        CheckSubmit(items=ALL_OK, level_pct=101)
    with pytest.raises(ValidationError):
        CheckSubmit(items=ALL_OK, odometer_km=-1)
    assert CheckSubmit(items=ALL_OK, note="  scratch   on  left ").note == "scratch on left"
    assert CheckSubmit(items=ALL_OK, note="   ").note is None


# --- comparison (computed on read) ----------------------------------------------------------

def test_compare_finds_new_problems_and_fixes():
    a = check("pickup", "done", items={**ALL_OK, "seat": "problem"}, odo=1000, level=80)
    b = check("return", "done", items={**ALL_OK, "brakes": "problem", "body": "problem"}, odo=1085, level=30)
    c = svc.compare(a, b)
    assert c.new_problems == ["brakes", "body"]
    assert c.fixed == ["seat"]
    assert c.km_driven == 85 and c.level_change == -50


def test_compare_needs_both_checks_done():
    a = check("pickup", "done", items=ALL_OK)
    assert svc.compare(a, None) is None
    assert svc.compare(a, check("return", "open")) is None
    assert svc.compare(None, check("return", "done", items=ALL_OK)) is None


def test_compare_leaves_readings_out_when_one_is_missing():
    c = svc.compare(check("pickup", "done", items=ALL_OK, odo=1000), check("return", "done", items=ALL_OK, level=40))
    assert c.km_driven is None and c.level_change is None and c.new_problems == []


@pytest.mark.parametrize("stage,km,other_odo,want", [
    ("return", 999, 1000, True),
    ("return", 1000, 1000, False),
    ("pickup", 1001, 1000, True),
    ("pickup", 900, 1000, False),
    ("return", None, 1000, False),
    ("return", 5, None, False),
])
def test_odometer_conflict(stage, km, other_odo, want):
    other = check("pickup" if stage == "return" else "return", "done", items=ALL_OK, odo=other_odo)
    assert svc.odometer_conflict(stage, km, other) is want


def test_odometer_against_an_unsubmitted_check_is_no_conflict():
    assert svc.odometer_conflict("return", 1, check("pickup", "open", odo=1000)) is False


def test_check_out_lists_missing_sides_in_order():
    c = check()
    out = svc.check_out(c, [photo_row(c.id, "left"), photo_row(uuid.uuid4(), "front")])
    assert [p.side for p in out.photos] == ["left"]
    assert out.missing_sides == ["front", "back", "right"]


def test_check_out_of_nothing_is_none():
    assert svc.check_out(None, []) is None


# --- return time --------------------------------------------------------------------------

def test_return_time_rules():
    svc._check_return_by(None, NOW)
    svc._check_return_by(NOW + timedelta(hours=5), NOW)
    for bad in (NOW, NOW - timedelta(minutes=1), NOW + timedelta(days=svc.MAX_RENTAL_DAYS, seconds=1),
                datetime(2026, 12, 10, 18, 0)):
        with pytest.raises(AppError) as exc:
            svc._check_return_by(bad, NOW)
        assert exc.value.status_code == 422


# --- photos ----------------------------------------------------------------------------

def test_clean_photo_drops_exif_and_hashes_the_stored_bytes():
    exif = Image.Exif()
    exif[0x010F] = "PhoneMaker"          # Make; a GPS block would be dropped the same way
    raw = jpeg_bytes(exif=exif.tobytes())
    assert b"PhoneMaker" in raw
    out = svc.clean_photo(raw)
    assert b"PhoneMaker" not in out.jpeg and out.jpeg[:2] == b"\xff\xd8"
    import hashlib
    assert out.sha256 == hashlib.sha256(out.jpeg).hexdigest()
    assert svc.clean_photo(raw).sha256 == out.sha256          # same input, same hash


def test_clean_photo_refuses_what_is_not_a_photo():
    with pytest.raises(proof_vision.BadImage):
        svc.clean_photo(b"not an image at all")
    with pytest.raises(proof_vision.BadImage):
        svc.clean_photo(jpeg_bytes(size=(50, 50)))


# --- switch -----------------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_switch_off_means_not_found_everywhere(monkeypatch):
    monkeypatch.setattr(svc, "get_settings", lambda: SimpleNamespace(RENTALS_ENABLED=False))
    db, rid = FakeDB(), uuid.uuid4()
    calls = [
        svc.get_active(db, ME), svc.list_mine(db, ME, limit=5), svc.get_one(db, rid, ME),
        svc.start(db, ME, RentalCreate(vehicle_id=uuid.uuid4(), shop_name="Ravi")),
        svc.update(db, rid, ME, RentalUpdate(shop_phone=None)), svc.end(db, rid, ME),
        svc.send_photo(db, rid, ME, "pickup", "front", b"x", NOW),
        svc.submit_check(db, rid, ME, "pickup", CheckSubmit(items=ALL_OK)),
        svc.photo_url(db, rid, ME, "pickup", "front"), svc.set_reimbursed(db, rid, ME, uuid.uuid4(), True),
    ]
    for call in calls:
        with pytest.raises(AppError) as exc:
            await call
        assert exc.value.status_code == 404 and exc.value.code == ErrorCode.RENTALS_DISABLED


@pytest.mark.asyncio
async def test_retention_sweep_off_means_no_query(monkeypatch):
    monkeypatch.setattr(svc, "get_settings", lambda: SimpleNamespace(RENTALS_ENABLED=False))

    async def boom(*a, **k):
        raise AssertionError("must not query")
    monkeypatch.setattr(svc.repo, "expired_check_photos", boom)
    assert await svc.sweep_photo_retention(FakeDB()) == 0


# --- ownership and state --------------------------------------------------------------------

@pytest.mark.asyncio
async def test_someone_elses_rental_is_not_found(on, monkeypatch):
    r = rental(user_id=OTHER)

    async def get_rental(db, rid, for_update=False):
        return r
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    for call in (svc.get_one(FakeDB(), r.id, ME), svc.end(FakeDB(), r.id, ME)):
        with pytest.raises(AppError) as exc:
            await call
        assert exc.value.code == ErrorCode.RENTAL_NOT_FOUND


@pytest.mark.asyncio
async def test_start_with_someone_elses_vehicle_is_not_found(on, monkeypatch):
    async def get_vehicle(db, vid):
        return SimpleNamespace(id=vid, user_id=OTHER, vehicle_number="KA01")
    monkeypatch.setattr(svc.vehicle_repository, "get_vehicle_by_id", get_vehicle)
    with pytest.raises(AppError) as exc:
        await svc.start(FakeDB(), ME, RentalCreate(vehicle_id=uuid.uuid4(), shop_name="Ravi"))
    assert exc.value.code == ErrorCode.VEHICLE_NOT_FOUND


@pytest.mark.asyncio
async def test_second_active_rental_is_a_conflict(on, detail, monkeypatch):
    async def get_vehicle(db, vid):
        return SimpleNamespace(id=vid, user_id=ME, vehicle_number="KA01")

    async def add_rental(db, **kw):
        raise IntegrityError("insert", {}, Exception("uq_rentals_active"))
    monkeypatch.setattr(svc.vehicle_repository, "get_vehicle_by_id", get_vehicle)
    monkeypatch.setattr(svc.repo, "add_rental", add_rental)
    db = FakeDB()
    with pytest.raises(AppError) as exc:
        await svc.start(db, ME, RentalCreate(vehicle_id=uuid.uuid4(), shop_name="Ravi"))
    assert exc.value.code == ErrorCode.RENTAL_ALREADY_ACTIVE and db.rollbacks == 1 and db.commits == 0


@pytest.mark.asyncio
async def test_other_integrity_errors_are_not_called_already_active(on, detail, monkeypatch):
    async def get_vehicle(db, vid):
        return SimpleNamespace(id=vid, user_id=ME, vehicle_number="KA01")

    async def add_rental(db, **kw):
        raise IntegrityError("insert", {}, Exception("ck_rentals_return_after_start"))
    monkeypatch.setattr(svc.vehicle_repository, "get_vehicle_by_id", get_vehicle)
    monkeypatch.setattr(svc.repo, "add_rental", add_rental)
    with pytest.raises(AppError) as exc:
        await svc.start(FakeDB(), ME, RentalCreate(vehicle_id=uuid.uuid4(), shop_name="Ravi"))
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_start_copies_the_vehicle_number_and_leaves_the_time_to_the_database(on, detail, monkeypatch):
    seen = {}

    async def get_vehicle(db, vid):
        return SimpleNamespace(id=vid, user_id=ME, vehicle_number="KA05XY9999")

    async def add_rental(db, **kw):
        seen.update(kw)
        return rental(**{k: v for k, v in kw.items() if k in ("vehicle_id", "vehicle_number", "shop_name")})
    monkeypatch.setattr(svc.vehicle_repository, "get_vehicle_by_id", get_vehicle)
    monkeypatch.setattr(svc.repo, "add_rental", add_rental)
    db = FakeDB()
    await svc.start(db, ME, RentalCreate(vehicle_id=uuid.uuid4(), shop_name="Ravi", shop_phone="98765 43210"))
    assert seen["vehicle_number"] == "KA05XY9999" and seen["user_id"] == ME and seen["state"] == "active"
    # starts_at is left to the database clock, the clock jobs.requested_at uses.
    assert seen["shop_phone"] == "+919876543210" and "starts_at" not in seen and db.commits == 1


@pytest.mark.asyncio
async def test_ending_twice_is_a_conflict(on, detail, monkeypatch):
    r = rental(state="ended", ended_at=NOW)

    async def get_rental(db, rid, for_update=False):
        return r
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    db = FakeDB()
    with pytest.raises(AppError) as exc:
        await svc.end(db, r.id, ME)
    assert exc.value.code == ErrorCode.RENTAL_NOT_ACTIVE and db.commits == 0


@pytest.mark.asyncio
async def test_end_marks_it_ended(on, detail, monkeypatch):
    r = rental()

    async def get_rental(db, rid, for_update=False):
        assert for_update, "end must lock the rental row"
        return r
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    db = FakeDB()
    await svc.end(db, r.id, ME)
    assert r.state == "ended" and r.ended_at is not None and db.commits == 1


# --- submitting a check ------------------------------------------------------------------

def _patch_checks(monkeypatch, r, checks: dict, photos: list):
    async def get_rental(db, rid, for_update=False):
        return r

    async def get_check(db, rid, stage, for_update=False):
        return checks.get(stage)

    async def get_photos(db, ids):
        return [p for p in photos if p.check_id in ids]
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    monkeypatch.setattr(svc.repo, "get_check", get_check)
    monkeypatch.setattr(svc.repo, "get_photos", get_photos)


@pytest.mark.asyncio
async def test_submit_needs_all_four_sides(on, detail, monkeypatch):
    c = check()
    _patch_checks(monkeypatch, rental(), {"pickup": c}, [photo_row(c.id, "front"), photo_row(c.id, "back")])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "pickup", CheckSubmit(items=ALL_OK))
    assert exc.value.code == ErrorCode.RENTAL_CHECK_INCOMPLETE and "left, right" in str(exc.value.detail)
    assert c.state == "open"


@pytest.mark.asyncio
async def test_a_typed_odometer_reading_needs_the_odometer_photo(on, detail, monkeypatch):
    c = check()
    _patch_checks(monkeypatch, rental(), {"pickup": c}, [photo_row(c.id, s) for s in svc.SIDES])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "pickup", CheckSubmit(items=ALL_OK, odometer_km=1200))
    assert exc.value.code == ErrorCode.RENTAL_CHECK_INCOMPLETE and "odometer" in str(exc.value.detail)
    assert c.state == "open"


@pytest.mark.asyncio
async def test_no_reading_means_no_odometer_photo_needed(on, detail, monkeypatch):
    c = check()
    _patch_checks(monkeypatch, rental(), {"pickup": c}, [photo_row(c.id, s) for s in svc.SIDES])
    await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "pickup", CheckSubmit(items=ALL_OK, level_pct=50))
    assert c.state == "done" and c.odometer_km is None


def test_check_out_shows_the_odometer_photo_but_never_lists_it_missing():
    c = check()
    out = svc.check_out(c, [photo_row(c.id, "odometer"), photo_row(c.id, "front")])
    assert [p.side for p in out.photos] == ["front", "odometer"]
    assert out.missing_sides == ["back", "left", "right"]


@pytest.mark.asyncio
async def test_submit_with_no_photos_at_all_is_incomplete(on, detail, monkeypatch):
    _patch_checks(monkeypatch, rental(), {}, [])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "return", CheckSubmit(items=ALL_OK))
    assert exc.value.code == ErrorCode.RENTAL_CHECK_INCOMPLETE


@pytest.mark.asyncio
async def test_submit_locks_the_check(on, detail, monkeypatch):
    c = check()
    _patch_checks(monkeypatch, rental(), {"pickup": c}, [photo_row(c.id, s) for s in svc.PHOTO_SLOTS])
    db = FakeDB()
    await svc.submit_check(db, uuid.uuid4(), ME, "pickup",
                           CheckSubmit(items={**ALL_OK, "horn": "problem"}, odometer_km=1200, level_pct=60))
    assert c.state == "done" and c.done_at is not None and c.items["horn"] == "problem" and c.odometer_km == 1200
    assert db.commits == 1


@pytest.mark.asyncio
async def test_a_submitted_check_never_changes(on, detail, monkeypatch):
    c = check(state="done", items=ALL_OK)
    _patch_checks(monkeypatch, rental(), {"pickup": c}, [photo_row(c.id, s) for s in svc.SIDES])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "pickup", CheckSubmit(items=ALL_OK))
    assert exc.value.code == ErrorCode.RENTAL_CHECK_LOCKED


@pytest.mark.asyncio
async def test_no_pickup_check_after_the_return_check(on, detail, monkeypatch):
    p, ret = check("pickup"), check("return", "done", items=ALL_OK)
    _patch_checks(monkeypatch, rental(), {"pickup": p, "return": ret}, [photo_row(p.id, s) for s in svc.SIDES])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "pickup", CheckSubmit(items=ALL_OK))
    assert exc.value.code == ErrorCode.RENTAL_CHECK_LOCKED


@pytest.mark.asyncio
async def test_return_odometer_below_pickup_is_refused(on, detail, monkeypatch):
    p, ret = check("pickup", "done", items=ALL_OK, odo=1000), check("return")
    _patch_checks(monkeypatch, rental(), {"pickup": p, "return": ret}, [photo_row(ret.id, s) for s in svc.PHOTO_SLOTS])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "return", CheckSubmit(items=ALL_OK, odometer_km=990))
    assert exc.value.code == ErrorCode.ODOMETER_WENT_DOWN and ret.state == "open"


@pytest.mark.asyncio
async def test_checks_on_an_ended_rental_are_refused(on, detail, monkeypatch):
    c = check()
    _patch_checks(monkeypatch, rental(state="ended", ended_at=NOW), {"pickup": c}, [photo_row(c.id, s) for s in svc.SIDES])
    with pytest.raises(AppError) as exc:
        await svc.submit_check(FakeDB(), uuid.uuid4(), ME, "pickup", CheckSubmit(items=ALL_OK))
    assert exc.value.code == ErrorCode.RENTAL_NOT_ACTIVE


# --- photos through the service ----------------------------------------------------------

@pytest.fixture
def no_limit(monkeypatch):
    async def ok(*a, **k):
        return None
    monkeypatch.setattr(svc.rate_limit, "check", ok)


@pytest.mark.asyncio
async def test_photo_for_an_ended_rental_is_refused_before_any_decoding(on, no_limit, monkeypatch):
    _patch_checks(monkeypatch, rental(state="ended", ended_at=NOW), {}, [])

    def boom(data):
        raise AssertionError("must not decode")
    monkeypatch.setattr(svc, "clean_photo", boom)
    with pytest.raises(AppError) as exc:
        await svc.send_photo(FakeDB(), uuid.uuid4(), ME, "pickup", "front", jpeg_bytes(), NOW)
    assert exc.value.code == ErrorCode.RENTAL_NOT_ACTIVE


@pytest.mark.asyncio
async def test_unreadable_photo_is_422_and_nothing_is_stored(on, no_limit, monkeypatch):
    _patch_checks(monkeypatch, rental(), {}, [])

    async def upload(*a, **k):
        raise AssertionError("must not store")
    monkeypatch.setattr(svc.storage, "upload", upload)
    with pytest.raises(AppError) as exc:
        await svc.send_photo(FakeDB(), uuid.uuid4(), ME, "pickup", "front", b"garbage", NOW)
    assert exc.value.status_code == 422 and exc.value.code == ErrorCode.RENTAL_BAD_PHOTO


@pytest.mark.asyncio
async def test_photo_that_lands_after_end_is_discarded(on, no_limit, monkeypatch):
    """The rental ended while the photo was read: the second look, under the lock, refuses it
    and the uploaded file is deleted."""
    states = iter(["active", "ended"])
    r = rental()

    async def get_rental(db, rid, for_update=False):
        r.state = next(states)
        return r

    async def get_check(db, rid, stage, for_update=False):
        return None

    async def ensure_check(db, rid, stage):
        return check()
    uploaded, deleted = [], []

    async def upload(path, data, ct):
        uploaded.append(path)

    async def delete_objects(paths):
        deleted.extend(paths)
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    monkeypatch.setattr(svc.repo, "get_check", get_check)
    monkeypatch.setattr(svc.repo, "ensure_check", ensure_check)
    monkeypatch.setattr(svc.storage, "upload", upload)
    monkeypatch.setattr(svc.storage, "delete_objects", delete_objects)
    with pytest.raises(AppError) as exc:
        await svc.send_photo(FakeDB(), r.id, ME, "pickup", "front", jpeg_bytes(), NOW)
    assert exc.value.code == ErrorCode.RENTAL_NOT_ACTIVE
    assert uploaded and deleted == uploaded


@pytest.mark.asyncio
async def test_return_photo_identical_to_pickup_gets_a_warning(on, no_limit, detail, monkeypatch):
    raw = jpeg_bytes()
    sha = svc.clean_photo(raw).sha256
    r, p, ret = rental(), check("pickup", "done", items=ALL_OK), check("return")
    _patch_checks(monkeypatch, r, {"pickup": p, "return": ret}, [photo_row(p.id, "front", sha=sha)])
    added = {}

    async def ensure_check(db, rid, stage):
        return ret

    async def get_photo(db, cid, side):
        return None

    async def add_photo(db, **kw):
        added.update(kw)

    async def upload(*a, **k):
        return None
    monkeypatch.setattr(svc.repo, "ensure_check", ensure_check)
    monkeypatch.setattr(svc.repo, "get_photo", get_photo)
    monkeypatch.setattr(svc.repo, "add_photo", add_photo)
    monkeypatch.setattr(svc.storage, "upload", upload)
    await svc.send_photo(FakeDB(), r.id, ME, "return", "front", raw, NOW)
    assert added["warnings"] == [svc.WARN_SAME_AS_PICKUP] and added["taken_at"] == NOW
    assert added["photo_sha256"] == sha and added["photo_path"].startswith(f"rentals/{r.id}/return/front-")


@pytest.mark.asyncio
async def test_retaking_a_side_replaces_it_and_deletes_the_old_file(on, no_limit, detail, monkeypatch):
    r, c = rental(), check()
    old = photo_row(c.id, "left", sha="b" * 64, path="rentals/old.jpg")
    _patch_checks(monkeypatch, r, {"pickup": c}, [old])
    deleted = []

    async def ensure_check(db, rid, stage):
        return c

    async def get_photo(db, cid, side):
        return old

    async def upload(*a, **k):
        return None

    async def delete_objects(paths):
        deleted.extend(paths)
    monkeypatch.setattr(svc.repo, "ensure_check", ensure_check)
    monkeypatch.setattr(svc.repo, "get_photo", get_photo)
    monkeypatch.setattr(svc.storage, "upload", upload)
    monkeypatch.setattr(svc.storage, "delete_objects", delete_objects)
    await svc.send_photo(FakeDB(), r.id, ME, "pickup", "left", jpeg_bytes(color=(10, 200, 10)), NOW)
    assert old.photo_path.startswith(f"rentals/{r.id}/pickup/left-") and old.photo_sha256 != "b" * 64
    assert deleted == ["rentals/old.jpg"]


# --- bills ---------------------------------------------------------------------------------

@pytest.mark.asyncio
async def test_reimbursing_a_job_that_is_not_a_bill_is_not_found(on, detail, monkeypatch):
    r = rental()

    async def get_rental(db, rid, for_update=False):
        return r

    async def bills(db, rr, until):
        return [(SimpleNamespace(id=uuid.uuid4()), "Puncture", "paid")]

    async def set_reimbursed(*a, **k):
        raise AssertionError("must not write")
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    monkeypatch.setattr(svc.repo, "bills", bills)
    monkeypatch.setattr(svc.repo, "set_reimbursed", set_reimbursed)
    with pytest.raises(AppError) as exc:
        await svc.set_reimbursed(FakeDB(), r.id, ME, uuid.uuid4(), True)
    assert exc.value.code == ErrorCode.RENTAL_BILL_NOT_FOUND


@pytest.mark.asyncio
async def test_reimbursement_is_allowed_after_the_rental_ended(on, detail, monkeypatch):
    r, job = rental(state="ended", ended_at=NOW), SimpleNamespace(id=uuid.uuid4())
    seen = {}

    async def get_rental(db, rid, for_update=False):
        return r

    async def bills(db, rr, until):
        seen["until"] = until
        return [(job, "Puncture", "paid")]

    async def set_reimbursed(db, rid, jid, value, at):
        seen["value"] = value
    monkeypatch.setattr(svc.repo, "get_rental", get_rental)
    monkeypatch.setattr(svc.repo, "bills", bills)
    monkeypatch.setattr(svc.repo, "set_reimbursed", set_reimbursed)
    db = FakeDB()
    await svc.set_reimbursed(db, r.id, ME, job.id, True)
    assert seen == {"until": NOW, "value": True} and db.commits == 1


@pytest.mark.asyncio
async def test_detail_totals_and_overdue(on, monkeypatch):
    r = rental(return_by=NOW - timedelta(minutes=5))
    paid_back = uuid.uuid4()
    jobs = [
        (SimpleNamespace(id=paid_back, requested_at=NOW, completed_at=NOW, price_final=300), "Puncture", "paid"),
        (SimpleNamespace(id=uuid.uuid4(), requested_at=NOW, completed_at=NOW, price_final=450), "Battery", "pending"),
    ]

    async def get_checks(db, rid):
        return []

    async def get_photos(db, ids):
        return []

    async def reimbursements(db, rid):
        return {paid_back: NOW}

    async def bills(db, rr, until):
        return jobs
    for name, fn in (("get_checks", get_checks), ("get_photos", get_photos),
                     ("reimbursements", reimbursements), ("bills", bills)):
        monkeypatch.setattr(svc.repo, name, fn)
    d = await svc._detail(FakeDB(), r, NOW)
    assert d.overdue is True and d.bills_total == 750 and d.not_reimbursed_total == 450
    assert [b.paid for b in d.bills] == [True, False] and d.checks == {"pickup": None, "return": None}
    assert d.comparison is None and d.check_items == list(CHECK_ITEMS)
    r.state = "ended"
    assert (await svc._detail(FakeDB(), r, NOW)).overdue is False
