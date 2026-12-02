"""Vehicle history (ADR-065), service due (ADR-066) and rental hand-over (ADR-067):
the rules that need no database. Endpoints, SQL and races are
tests/integration/check_vehicle_history.py's."""
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.schemas.vehicle import VehicleItem, VehicleUpdateRequest, next_service_km, service_due
from app.schemas.vehicle_history import HistoryItem
from app.services import fleet_service, handover_service, vehicle_history_service
from app.services.vehicle_service import service_updates
from app.utils.errors import BadRequestError, ErrorCode, NotFoundError

NOW = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
H = uuid.uuid4()


@pytest.fixture
def switches(monkeypatch):
    st = SimpleNamespace(FLEET_ENABLED=True, FLEET_PROOF_ENABLED=True)
    monkeypatch.setattr(fleet_service, "get_settings", lambda: st)
    return st


def veh(odo=None, interval=None, last=None):
    return SimpleNamespace(odometer_km=odo, service_interval_km=interval, last_service_km=last)


def upd(**kw):
    return VehicleUpdateRequest(**kw)


# --- ADR-066 service due -------------------------------------------------------------------

def test_service_due_needs_all_three_numbers():
    assert service_due(None, 3000, 0) is None
    assert service_due(5000, None, 0) is None
    assert service_due(5000, 3000, None) is None
    assert next_service_km(3000, None) is None


def test_service_due_at_and_after_the_next_service():
    assert next_service_km(3000, 15000) == 18000
    assert service_due(17999, 3000, 15000) is False
    assert service_due(18000, 3000, 15000) is True
    assert service_due(25000, 3000, 15000) is True


def test_vehicle_item_carries_the_computed_fields():
    item = VehicleItem(id=uuid.uuid4(), vehicle_number="KA01AB1234", created_at=NOW,
                       odometer_km=18250, service_interval_km=3000, last_service_km=15000)
    dumped = item.model_dump()
    assert dumped["next_service_km"] == 18000 and dumped["service_due"] is True


def test_odometer_cannot_go_down():
    with pytest.raises(BadRequestError) as exc:
        service_updates(veh(odo=18000), upd(odometer_km=17999))
    assert exc.value.code == ErrorCode.ODOMETER_WENT_DOWN


def test_same_or_higher_odometer_is_fine():
    assert service_updates(veh(odo=18000), upd(odometer_km=18000)) == {"odometer_km": 18000}
    assert service_updates(veh(odo=18000), upd(odometer_km=18500)) == {"odometer_km": 18500}


def test_first_interval_counts_from_the_current_reading():
    # Not "overdue since 0 km" the moment an interval is set.
    out = service_updates(veh(odo=18250), upd(service_interval_km=3000))
    assert out == {"service_interval_km": 3000, "last_service_km": 18250}
    assert service_due(18250, 3000, out["last_service_km"]) is False


def test_interval_without_any_odometer_leaves_last_service_empty():
    assert service_updates(veh(), upd(service_interval_km=3000)) == {"service_interval_km": 3000}


def test_last_service_cannot_be_after_the_odometer():
    with pytest.raises(BadRequestError) as exc:
        service_updates(veh(odo=10000), upd(last_service_km=10001))
    assert exc.value.code == ErrorCode.ODOMETER_WENT_DOWN


def test_mark_serviced_now_sets_last_service_to_the_reading():
    out = service_updates(veh(odo=18000, interval=3000, last=15000), upd(odometer_km=18300, last_service_km=18300))
    assert out == {"odometer_km": 18300, "last_service_km": 18300}


def test_null_interval_switches_the_reminder_off():
    assert service_updates(veh(odo=18000, interval=3000, last=15000), upd(service_interval_km=None)) == \
        {"service_interval_km": None}


def test_null_odometer_is_ignored_not_cleared():
    assert service_updates(veh(odo=18000), upd(odometer_km=None)) == {}


@pytest.mark.parametrize("field,value", [("service_interval_km", 499), ("service_interval_km", 20001),
                                         ("odometer_km", -1), ("last_service_km", -5)])
def test_out_of_range_numbers_are_422(field, value):
    with pytest.raises(ValidationError):
        upd(**{field: value})


# --- ADR-065 history merge -------------------------------------------------------------------

def hi(minutes, kind="repair"):
    return HistoryItem(kind=kind, at=NOW - timedelta(minutes=minutes), status="completed")


def test_merge_takes_the_newest_of_both_lists():
    jobs = [hi(1), hi(5), hi(9)]
    hands = [hi(2, "handover_out"), hi(3, "handover_in")]
    page, cursor = vehicle_history_service.merge(jobs, hands, 3)
    assert [i.at for i in page] == [NOW - timedelta(minutes=m) for m in (1, 2, 3)]
    assert cursor == NOW - timedelta(minutes=3)


def test_merge_sets_no_cursor_on_the_last_page():
    page, cursor = vehicle_history_service.merge([hi(1)], [hi(2, "handover_in")], 3)
    assert len(page) == 2 and cursor is None


def test_merge_of_nothing():
    assert vehicle_history_service.merge([], [], 20) == ([], None)


@pytest.mark.asyncio
async def test_manager_history_off_means_not_found(switches):
    switches.FLEET_ENABLED = False
    with pytest.raises(NotFoundError) as exc:
        await vehicle_history_service.manager_history(object(), uuid.uuid4(), uuid.uuid4())
    assert exc.value.code == ErrorCode.FLEET_DISABLED


# --- ADR-067 hand-over -------------------------------------------------------------------------

def photo(*texts, share=0.2):
    return SimpleNamespace(codes=[SimpleNamespace(text=t, share=share) for t in texts])


def code(handover_id=H, used=None, expires=NOW + timedelta(seconds=30)):
    return SimpleNamespace(handover_id=handover_id, used_at=used, expires_at=expires)


@pytest.mark.parametrize("p,c,want", [
    (photo(), code(), "NO_CODE"),
    (photo("a", "b"), code(), "MANY_CODES"),
    (photo("a"), None, "UNKNOWN_CODE"),
    (photo("a"), code(handover_id=uuid.uuid4()), "WRONG_HANDOVER"),
    (photo("a"), code(used=NOW), "USED_CODE"),
    (photo("a"), code(expires=NOW - timedelta(seconds=1)), "EXPIRED_CODE"),
    (photo("a", share=0.9), code(), "TOO_CLOSE"),
    (photo("a"), code(), "ACCEPTED"),
])
def test_handover_judge(p, c, want):
    assert handover_service.judge(p, code=c, handover_id=H, at=NOW) == want


def test_every_verdict_has_a_message():
    for v in ("NO_CODE", "MANY_CODES", "UNKNOWN_CODE", "WRONG_HANDOVER", "USED_CODE", "EXPIRED_CODE",
              "TOO_CLOSE", "ACCEPTED", "BAD_IMAGE"):
        assert handover_service.MESSAGES[v]


def test_handover_prefix_differs_from_the_job_prefix():
    from app.services import proof_service
    assert handover_service.PREFIX != proof_service.PREFIX


def handover(state="open"):
    return SimpleNamespace(id=H, member_id=uuid.uuid4(), vehicle_id=uuid.uuid4(), vehicle_number="KA01AB1234",
                           direction="out", state=state, started_at=NOW, done_at=None, odometer_km=None, note=None,
                           warnings=[], tries=0, photo_path=None)


def test_only_the_rider_is_told_to_show_a_code():
    assert handover_service.item(handover(), "Ravi", "rider").can_show_code is True
    assert handover_service.item(handover(), "Ravi", "manager").can_show_code is False
    assert handover_service.item(handover("done"), "Ravi", "rider").can_show_code is False


def test_closed_handover_is_refused():
    from app.utils.errors import ConflictError
    for state in ("done", "cancelled"):
        with pytest.raises(ConflictError) as exc:
            handover_service._must_be_open(handover(state))
        assert exc.value.code == ErrorCode.HANDOVER_NOT_OPEN
    handover_service._must_be_open(handover())


class NoDb:
    def __getattr__(self, name):
        raise AssertionError("the switch is off: no query may run")


@pytest.mark.asyncio
async def test_handover_needs_both_switches(switches):
    switches.FLEET_PROOF_ENABLED = False
    for call in (handover_service.start(NoDb(), uuid.uuid4(), uuid.uuid4(), "out"),
                 handover_service.issue_code(NoDb(), H, uuid.uuid4())):
        with pytest.raises(NotFoundError) as exc:
            await call
        assert exc.value.code == ErrorCode.FLEET_DISABLED


@pytest.mark.asyncio
async def test_retention_sweep_off_means_no_query(switches):
    switches.FLEET_ENABLED = False
    assert await handover_service.sweep_photo_retention(NoDb()) == 0
