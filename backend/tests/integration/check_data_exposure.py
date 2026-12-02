"""Can the public key reach our tables? (ADR-064). Reads only; limit=0, so no row is fetched.

    python tests/integration/check_data_exposure.py
"""
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

import httpx  # noqa: E402
import psycopg2  # noqa: E402

from app.config.settings import get_settings  # noqa: E402

s = get_settings()
passed = failed = 0


def check(name: str, ok: bool, got="") -> None:
    global passed, failed
    passed, failed = passed + ok, failed + (not ok)
    print(f"  [{'PASS' if ok else 'FAIL'}] {name}" + ("" if ok else f" -> {got}"))


def main() -> int:
    key = s.SUPABASE_PUBLISHABLE_KEY or s.SUPABASE_ANON_KEY
    if not (s.SUPABASE_URL and key):
        raise SystemExit("SUPABASE_URL and the publishable key are needed")
    conn = psycopg2.connect(re.sub(r"\+\w+", "", s.DATABASE_URL, count=1))
    conn.set_session(readonly=True)
    cur = conn.cursor()
    cur.execute("""
        SELECT c.relname, c.relrowsecurity,
               has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
               OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
        FROM pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
          AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
        ORDER BY 1""")
    tables = cur.fetchall()
    check("tables were found", len(tables) > 20, len(tables))
    for name, rls, granted in tables:
        check(f"{name}: row security on", rls)
        check(f"{name}: public roles hold no right", not granted)
        r = httpx.get(f"{s.SUPABASE_URL}/rest/v1/{name}", params={"select": "*", "limit": 0},
                      headers={"apikey": key}, timeout=30)
        check(f"{name}: refused at /rest/v1", r.status_code in (401, 403, 404), r.status_code)
    conn.close()
    print(f"{passed}/{passed + failed} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
