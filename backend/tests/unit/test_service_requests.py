"""ADR-059: partner skill requests, approved by staff before owners see them."""
import asyncio
import uuid
from decimal import Decimal
from types import SimpleNamespace

import pytest
from pydantic import ValidationError

from app.repositories import admin_ops_repository, partner_repository
from app.repositories import service_request_repository as repo
from app.schemas.service_request import AdminServiceRequestDecision, ServiceRequestCreate
from app.services import notification_service
from app.services import service_request_service as svc
from app.utils.errors import AppError, ErrorCode

PARTNER = uuid.uuid4()
ADMIN = uuid.uuid4()
REQ = uuid.uuid4()


class FakeDB:
    def __init__(self):
        self.committed = False
        self.rolled_back = False

    async def commit(self):
        self.committed = True

    async def rollback(self):
        self.rolled_back = True

    async def flush(self):
        return None


@pytest.fixture
def world(monkeypatch):
    st = {"pending": 0, "dup": None, "row": None, "services": {"flat_tyre": SimpleNamespace(id=4, code="flat_tyre")},
          "links": [], "audits": [], "pushes": [], "created": [], "prompt": [], "prompt_args": [], "pushed_to": []}

    async def pending_with_name(db, pid, name):
        return st["dup"]

    async def count_pending(db, pid):
        return st["pending"]

    async def add_request(db, **kw):
        return SimpleNamespace(id=REQ, status="pending", decision_note=None, created_at="2026-11-22T10:00:00Z",
                               decided_at=None, **kw)

    async def get_for_update(db, rid):
        return st["row"]

    async def get_service_by_code(db, code):
        return st["services"].get(code)

    async def get_category_by_code(db, code):
        return SimpleNamespace(id=9, code=code)

    async def create_service(db, **kw):
        s = SimpleNamespace(id=42, **kw)
        st["created"].append(kw)
        st["services"][kw["code"]] = s
        return s

    async def link_services(db, partner_id, service_ids):
        st["links"].append((partner_id, list(service_ids)))

    async def add_audit(db, **kw):
        st["audits"].append(kw)

    async def notify_partner(db, pid, event):
        st["pushes"].append(event)
        st["pushed_to"].append(pid)

    async def partners_to_prompt(db, **kw):
        st["prompt_args"].append(kw)
        return st["prompt"]

    for name, fn in [("pending_with_name", pending_with_name), ("count_pending", count_pending),
                     ("add_request", add_request), ("get_for_update", get_for_update),
                     ("get_service_by_code", get_service_by_code), ("get_category_by_code", get_category_by_code),
                     ("create_service", create_service), ("partners_to_prompt", partners_to_prompt)]:
        monkeypatch.setattr(repo, name, fn)
    monkeypatch.setattr(partner_repository, "link_services", link_services)
    monkeypatch.setattr(admin_ops_repository, "add_audit", add_audit)
    monkeypatch.setattr(notification_service, "notify_partner", notify_partner)
    return st


def pending_row():
    return SimpleNamespace(id=REQ, partner_id=PARTNER, name="Car AC repair", note=None, status="pending",
                           service_id=None, decided_by=None, decided_at=None, decision_note=None,
                           created_at="2026-11-22T10:00:00Z")


def partner():
    return SimpleNamespace(role="partner", local_id=PARTNER)


def admin():
    return SimpleNamespace(role="admin", local_id=ADMIN, admin_role="ops")


def run(c):
    return asyncio.run(c)


def code_of(c):
    with pytest.raises(AppError) as e:
        run(c)
    return e.value.code


def test_a_partner_asks_and_the_request_waits(world):
    db = FakeDB()
    item = run(svc.create_request(db, ServiceRequestCreate(name="  Car   AC repair ", note=" 5 years "), partner()))
    assert item.status == "pending" and item.name == "Car AC repair" and item.note == "5 years"
    assert item.service_code is None and db.committed


def test_duplicates_and_more_than_three_waiting_are_refused(world):
    world["dup"] = object()
    assert code_of(svc.create_request(FakeDB(), ServiceRequestCreate(name="Car AC repair"), partner())) == ErrorCode.TOO_MANY_SERVICE_REQUESTS
    world["dup"], world["pending"] = None, 3
    assert code_of(svc.create_request(FakeDB(), ServiceRequestCreate(name="Denting"), partner())) == ErrorCode.TOO_MANY_SERVICE_REQUESTS


def test_approving_creates_the_service_links_the_partner_audits_and_notifies(world):
    world["row"] = row = pending_row()
    db = FakeDB()
    d = AdminServiceRequestDecision(approve=True, reason="Checked experience", code="car_ac_repair",
                                    name="Car AC repair", category_code="mechanical", base_price=Decimal("799"))
    item = run(svc.decide(db, REQ, d, admin()))
    assert item.status == "approved" and item.service_code == "car_ac_repair"
    assert world["created"][0]["base_price"] == Decimal("799") and world["created"][0]["booking_only"] is False
    assert world["links"] == [(PARTNER, [42])] and row.service_id == 42
    assert world["audits"][0]["action"] == "service_request_approved" and world["audits"][0]["target_id"] == PARTNER
    assert world["pushes"] == ["service_request_approved"] and db.committed


def test_approving_onto_an_existing_service_creates_nothing(world):
    world["row"] = pending_row()
    d = AdminServiceRequestDecision(approve=True, reason="Same as puncture", existing_code="flat_tyre")
    item = run(svc.decide(FakeDB(), REQ, d, admin()))
    assert item.service_code == "flat_tyre" and world["created"] == [] and world["links"] == [(PARTNER, [4])]


def test_rejecting_tells_the_partner_why_and_links_nothing(world):
    world["row"] = pending_row()
    item = run(svc.decide(FakeDB(), REQ, AdminServiceRequestDecision(approve=False, reason="Not offered in your city yet"), admin()))
    assert item.status == "rejected" and item.decision_note == "Not offered in your city yet"
    assert world["links"] == [] and world["pushes"] == ["service_request_rejected"]


def test_a_decided_request_a_taken_code_and_a_bad_category_are_refused(world):
    world["row"] = SimpleNamespace(**{**pending_row().__dict__, "status": "approved"})
    reject = AdminServiceRequestDecision(approve=False, reason="dup")
    assert code_of(svc.decide(FakeDB(), REQ, reject, admin())) == ErrorCode.SERVICE_REQUEST_CLOSED
    world["row"] = pending_row()
    taken = AdminServiceRequestDecision(approve=True, reason="x" * 3, code="flat_tyre", name="Tyre",
                                        category_code="mechanical", base_price=Decimal("1"))
    assert code_of(svc.decide(FakeDB(), REQ, taken, admin())) == ErrorCode.SERVICE_CODE_TAKEN
    bad = AdminServiceRequestDecision(approve=True, reason="xyz", code="ac_fix", name="AC fix",
                                      category_code="fuel", base_price=Decimal("1"))
    assert code_of(svc.decide(FakeDB(), REQ, bad, admin())) == ErrorCode.INVALID_CATEGORY_CODE
    world["row"] = None
    assert code_of(svc.decide(FakeDB(), REQ, reject, admin())) == ErrorCode.SERVICE_REQUEST_NOT_FOUND


def test_a_new_service_needs_every_field_and_a_clean_code():
    with pytest.raises(ValidationError):
        AdminServiceRequestDecision(approve=True, reason="ok!", code="ac", name="AC")
    with pytest.raises(ValidationError):
        AdminServiceRequestDecision(approve=True, reason="ok!", code="Car AC", name="Car AC",
                                    category_code="mechanical", base_price=Decimal("500"))


def test_a_new_service_prompts_others_in_the_trade_but_mapping_onto_an_old_one_does_not(world):
    others = [uuid.uuid4(), uuid.uuid4()]
    world["row"], world["prompt"] = pending_row(), others
    d = AdminServiceRequestDecision(approve=True, reason="Checked experience", code="car_ac_repair",
                                    name="Car AC repair", category_code="mechanical", base_price=Decimal("799"))
    run(svc.decide(FakeDB(), REQ, d, admin()))
    assert world["prompt_args"] == [{"category_id": 9, "service_id": 42, "exclude": PARTNER}]
    assert world["pushes"] == ["service_request_approved", "service_available", "service_available"]
    assert world["pushed_to"] == [PARTNER, *others]
    assert world["audits"][0]["details"]["prompted_partners"] == 2

    world.update(row=pending_row(), pushes=[], prompt_args=[])
    run(svc.decide(FakeDB(), REQ, AdminServiceRequestDecision(approve=True, reason="Same as puncture",
                                                              existing_code="flat_tyre"), admin()))
    assert world["prompt_args"] == [] and world["pushes"] == ["service_request_approved"]
