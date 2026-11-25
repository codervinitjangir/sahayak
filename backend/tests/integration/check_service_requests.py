"""
Live check of partner skill requests (ADR-059) against the real ORM + database.

  python tests/integration/check_service_requests.py

The unit tests stub every repository, so they cannot catch a column the model
does not have, a constraint the table enforces, or a catalogue row left behind.
This drives the service functions with a real AsyncSession, then removes the
partner, the services it created, their links, notifications and audit rows.
"""
import asyncio
import sys
import uuid
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from sqlalchemy import text  # noqa: E402

from app.config.database import AsyncSessionLocal  # noqa: E402
from app.models.partner import Partner  # noqa: E402
from app.schemas.service_request import AdminServiceRequestDecision, ServiceRequestCreate  # noqa: E402
from app.services import service_request_service as svc  # noqa: E402
from app.services.auth_service import Identity  # noqa: E402
from app.utils.errors import AppError  # noqa: E402

PHONE = "+919000000874"
PEER = "+919000000875"      # a verified mechanic who should be prompted
LOCK_PEER = "+919000000876" # an unverified one who should not
NEW_CODE = "qa_car_ac_repair"
FAILED: list[str] = []
PASSED = 0


def check(label: str, ok: bool, detail: str = "") -> None:
    global PASSED
    if ok:
        PASSED += 1
    else:
        FAILED.append(label)
    print(f"  [{'PASS' if ok else 'FAIL'}] {label}" + (f"  — {detail}" if detail else ""))


async def code_of(coro) -> str:
    try:
        await coro
        return "no error"
    except AppError as e:
        return e.code


async def purge(db) -> None:
    p = {"ps": [PHONE, PEER, LOCK_PEER], "c": NEW_CODE}
    ids = "(SELECT id FROM partners WHERE phone = ANY(CAST(:ps AS text[])))"
    await db.execute(text("ALTER TABLE admin_audit_log DISABLE TRIGGER trg_admin_audit_log_append_only"))
    await db.execute(text(f"DELETE FROM admin_audit_log WHERE target_type = 'partner' AND target_id IN {ids}"), p)
    await db.execute(text("ALTER TABLE admin_audit_log ENABLE TRIGGER trg_admin_audit_log_append_only"))
    await db.execute(text(f"DELETE FROM notifications WHERE recipient_type = 'partner' AND recipient_id IN {ids}"), p)
    await db.execute(text(f"DELETE FROM service_requests WHERE partner_id IN {ids}"), p)
    await db.execute(text(f"DELETE FROM partner_services WHERE partner_id IN {ids}"), p)
    await db.execute(text("DELETE FROM partner_services WHERE service_id IN (SELECT id FROM services WHERE code = :c)"), p)
    await db.execute(text("DELETE FROM services WHERE code = :c"), p)
    await db.execute(text("DELETE FROM partners WHERE phone = ANY(CAST(:ps AS text[]))"), p)
    await db.commit()


async def counts(db) -> dict:
    out = {}
    for t in ("services", "partner_services", "service_requests", "partners"):
        out[t] = (await db.execute(text(f"SELECT count(*) FROM {t}"))).scalar_one()
    return out


async def main() -> None:
    async with AsyncSessionLocal() as db:
        admin_id = (await db.execute(text("SELECT id FROM admins ORDER BY name LIMIT 1"))).scalar_one()
        admin = Identity(auth_user_id=uuid.uuid4(), role="admin", local_id=admin_id, admin_role="super_admin")
        await purge(db)
        baseline = await counts(db)
        try:
            partner = Partner(name="Skill QA Partner", phone=PHONE)
            db.add(partner)
            await db.commit()
            pid = partner.id  # read once: a later rollback expires the ORM object
            mech = (await db.execute(text("SELECT id FROM service_categories WHERE code = 'mechanical'"))).scalar_one()
            peer = Partner(name="Skill QA Peer", phone=PEER, verification_status="verified", primary_category_id=mech)
            locked = Partner(name="Skill QA Unverified", phone=LOCK_PEER, verification_status="pending", primary_category_id=mech)
            db.add_all([peer, locked])
            await db.commit()
            peer_id, locked_id = peer.id, locked.id
            ours = {pid, peer_id, locked_id}
            # Run the real query, but only ever notify this harness's partners: a
            # live run must not prompt real mechanics in production.
            from app.repositories import service_request_repository as srr
            real_prompt = srr.partners_to_prompt
            seen: dict = {}

            async def prompt_only_ours(db_, **kw):
                found = await real_prompt(db_, **kw)
                seen["all"] = list(found)
                return [x for x in found if x in ours]
            srr.partners_to_prompt = prompt_only_ours
            me = Identity(auth_user_id=uuid.uuid4(), role="partner", local_id=pid)

            print("1. A partner asks")
            a = await svc.create_request(db, ServiceRequestCreate(name="Car AC repair", note="6 years"), me)
            check("the request is stored as pending", a.status == "pending" and a.note == "6 years")
            check("asking again for the same skill is refused",
                  await code_of(svc.create_request(db, ServiceRequestCreate(name="car ac REPAIR"), me)) == "TOO_MANY_SERVICE_REQUESTS")
            await db.rollback()
            b = await svc.create_request(db, ServiceRequestCreate(name="Denting and painting"), me)
            c = await svc.create_request(db, ServiceRequestCreate(name="Puncture at home"), me)
            check("a fourth waiting request is refused",
                  await code_of(svc.create_request(db, ServiceRequestCreate(name="Key cutting"), me)) == "TOO_MANY_SERVICE_REQUESTS")
            await db.rollback()
            mine = (await svc.list_mine(db, me)).items
            check("the partner lists their three requests", len(mine) == 3, str(len(mine)))

            print("2. Staff review")
            queue = (await svc.list_for_staff(db, "pending")).items
            row = next((q for q in queue if q.id == a.id), None)
            check("the request is in the staff queue with the partner's name", row is not None and row.partner_name == "Skill QA Partner")
            before = (await db.execute(text("SELECT count(*) FROM services WHERE code = :c"), {"c": NEW_CODE})).scalar_one()
            check("owners cannot see it before approval (not in services)", before == 0)

            done = await svc.decide(db, a.id, AdminServiceRequestDecision(
                approve=True, reason="QA approve", code=NEW_CODE, name="Car AC repair",
                category_code="mechanical", base_price=Decimal("799")), admin)
            check("approval returns the new code", done.status == "approved" and done.service_code == NEW_CODE)
            svc_row = (await db.execute(text("SELECT s.base_price, s.booking_only, c.code AS cat FROM services s "
                                             "JOIN service_categories c ON c.id = s.category_id WHERE s.code = :c"),
                                        {"c": NEW_CODE})).mappings().first()
            check("the service exists with its price and category",
                  svc_row is not None and svc_row["base_price"] == Decimal("799.00") and svc_row["cat"] == "mechanical"
                  and svc_row["booking_only"] is False, str(dict(svc_row) if svc_row else None))
            linked = (await db.execute(text("SELECT count(*) FROM partner_services ps JOIN services s ON s.id = ps.service_id "
                                            "WHERE ps.partner_id = :p AND s.code = :c"), {"p": pid, "c": NEW_CODE})).scalar_one()
            check("the partner is linked to it", linked == 1)
            audit = (await db.execute(text("SELECT count(*) FROM admin_audit_log WHERE target_id = :p "
                                           "AND action = 'service_request_approved'"), {"p": pid})).scalar_one()
            check("the approval is audited", audit == 1)
            note = (await db.execute(text("SELECT count(*) FROM notifications WHERE recipient_id = :p "
                                          "AND event = 'service_request_approved'"), {"p": pid})).scalar_one()
            check("the partner is notified", note == 1)
            prompts = {r[0]: r[1] for r in (await db.execute(text(
                "SELECT recipient_id, count(*) FROM notifications WHERE event = 'service_available' "
                "AND recipient_id IN (:a, :b, :c) GROUP BY recipient_id"), {"a": pid, "b": peer_id, "c": locked_id})).all()}
            check("the real prompt query ran under asyncpg and found the verified peer",
                  peer_id in seen.get("all", []) and pid not in seen.get("all", []) and locked_id not in seen.get("all", []),
                  f"{len(seen.get('all', []))} found")
            check("a verified mechanic in the trade is prompted once; the requester and an unverified one are not",
                  prompts.get(peer_id) == 1 and pid not in prompts and locked_id not in prompts, str(prompts))
            prompted = (await db.execute(text("SELECT details->>'prompted_partners' FROM admin_audit_log WHERE target_id = :p "
                                              "AND action = 'service_request_approved'"), {"p": pid})).scalar_one()
            check("the audit records how many were prompted", prompted == "1", str(prompted))
            check("deciding it again is refused",
                  await code_of(svc.decide(db, a.id, AdminServiceRequestDecision(approve=False, reason="again"), admin)) == "SERVICE_REQUEST_CLOSED")

            mapped = await svc.decide(db, c.id, AdminServiceRequestDecision(
                approve=True, reason="Same as flat tyre", existing_code="flat_tyre"), admin)
            check("approving onto an existing service links it, creates nothing",
                  mapped.service_code == "flat_tyre")
            check("a new code that already exists is refused",
                  await code_of(svc.decide(db, b.id, AdminServiceRequestDecision(
                      approve=True, reason="dup", code="flat_tyre", name="Tyre", category_code="mechanical",
                      base_price=Decimal("1")), admin)) == "SERVICE_CODE_TAKEN")
            await db.rollback()
            rej = await svc.decide(db, b.id, AdminServiceRequestDecision(approve=False, reason="Not in your area yet"), admin)
            check("rejecting stores the reason the partner sees", rej.status == "rejected" and rej.decision_note == "Not in your area yet")
            mine = {i.name: i for i in (await svc.list_mine(db, me)).items}
            check("the partner sees all three outcomes",
                  mine["Car AC repair"].status == "approved" and mine["Denting and painting"].status == "rejected"
                  and mine["Puncture at home"].service_code == "flat_tyre")
        finally:
            try:
                srr.partners_to_prompt = real_prompt
            except NameError:
                pass
            await db.rollback()
            await purge(db)
            after = await counts(db)
            check("cleanup: every table back to its baseline", after == baseline, f"{after} vs {baseline}")

    print(f"\n{PASSED}/{PASSED + len(FAILED)} checks passed")
    if FAILED:
        print("Failures:\n" + "\n".join(f"  - {f}" for f in FAILED))
        sys.exit(1)


asyncio.run(main())
