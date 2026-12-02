"""HTTP layer of the Sahayak Proof prototype. Run:  python app.py"""
import csv
import hmac
import io
import os
import socket

from fastapi import Depends, FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, StrictBool, StrictInt

import vision
from engine import REASONS, ROTATE, Engine, ProofError

HERE = os.path.dirname(os.path.abspath(__file__))
PORT = int(os.environ.get("PROOF_PORT", "8020"))
MAX_BYTES = 15 * 1024 * 1024


class NewJob(BaseModel):
    vehicle: str
    problem: str


class Money(BaseModel):
    rupees: StrictInt


class YesNo(BaseModel):
    yes: StrictBool


class Override(BaseModel):
    stage: str
    reason: str


class Label(BaseModel):
    label: str | None = None


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))  # sends nothing; only asks the OS which address it would use
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def build(folder, clock=None) -> FastAPI:
    eng = Engine(folder, clock) if clock else Engine(folder)
    app = FastAPI(title="Sahayak Proof prototype", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.engine = eng

    @app.middleware("http")
    async def limits(request: Request, call_next):
        n = request.headers.get("content-length", "")
        if request.method == "POST" and (not n.isdigit() or int(n) > MAX_BYTES + 100_000):
            return JSONResponse({"error": {"code": "TOO_LARGE", "message": "That photo is too large (15 MB limit)."}}, 413)
        r = await call_next(request)
        r.headers["Referrer-Policy"] = "no-referrer"
        r.headers["X-Content-Type-Options"] = "nosniff"
        r.headers["Content-Security-Policy"] = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'"
        r.headers["Cache-Control"] = "no-store"
        return r

    @app.exception_handler(ProofError)
    async def proof_error(_, e: ProofError):
        return JSONResponse({"error": {"code": e.code, "message": e.message}}, e.status)

    def manager(x_manager_key: str = Header("")):
        if not hmac.compare_digest(x_manager_key.encode(), eng.manager_key.encode()):
            raise HTTPException(401)

    def role(want):
        def dep(token: str):
            r, j = eng.by_token(token)
            if r != want:  # the other role's link: same answer as a bad link
                raise ProofError("NOT_FOUND", "This link is not valid.", 404)
            return j["id"]
        return dep

    def base(request: Request):
        fixed = os.environ.get("PROOF_BASE_URL")
        if fixed:
            return fixed.rstrip("/")
        host = request.url.hostname
        return f"http://{lan_ip()}:{request.url.port or 80}" if host in ("localhost", "127.0.0.1") else str(request.base_url).rstrip("/")

    # ---- manager ---------------------------------------------------------
    M = [Depends(manager)]

    @app.post("/api/manager/jobs", dependencies=M)
    def create(b: NewJob):
        return {"id": eng.create(b.vehicle, b.problem)}

    @app.get("/api/manager/jobs", dependencies=M)
    def jobs():
        return {"jobs": eng.jobs(), "drills": eng.drills()}

    @app.get("/api/manager/jobs/{jid}", dependencies=M)
    def one(jid: str, request: Request):
        j = eng.job(jid)
        links = {}
        if j["status"] != "CLOSED":
            for r in ("driver", "mechanic"):
                url = f"{base(request)}/j/{j[r + '_token']}"
                links[r] = {"url": url, "qr": vision.qr_data_uri(url)}
        return {"job": eng.view(j), "links": links, "attempts": eng.attempts(jid), "events": eng.events(jid)}

    @app.post("/api/manager/jobs/{jid}/decide", dependencies=M)
    def decide(jid: str, b: YesNo):
        eng.decide(jid, b.yes)
        return {"ok": True}

    @app.post("/api/manager/jobs/{jid}/override", dependencies=M)
    def override(jid: str, b: Override):
        eng.override(jid, b.stage, b.reason)
        return {"ok": True}

    @app.get("/api/manager/jobs/{jid}/file", dependencies=M)
    def file(jid: str):
        return JSONResponse(eng.file(jid), headers={"Content-Disposition": f'attachment; filename="sahayak-proof-{eng.job(jid)["id"]}.json"'})

    @app.post("/api/manager/attempts/{aid}/label", dependencies=M)
    def label(aid: int, b: Label):
        eng.label(aid, b.label)
        return {"ok": True}

    @app.post("/api/manager/attempts/{aid}/review", dependencies=M)
    def review(aid: int, b: YesNo):
        eng.review(aid, b.yes)
        return {"ok": True}

    @app.get("/api/manager/attempts/{aid}/photo", dependencies=M)
    def photo_file(aid: int):
        return FileResponse(eng.photo_path(aid), media_type="image/jpeg")

    @app.get("/api/manager/drills.csv", dependencies=M)
    def drills_csv():
        rows, out = eng.drill_rows(), io.StringIO()
        w = csv.DictWriter(out, ["id", "job", "stage", "at", "label", "result", "review", "code_age", "qr_share", "ms", "warning"])
        w.writeheader()
        w.writerows(rows)
        return Response(out.getvalue(), media_type="text/csv")

    # ---- driver and mechanic ---------------------------------------------
    @app.get("/api/t/{token}")
    def mine(token: str):
        r, j = eng.by_token(token)
        a = eng.attempts(j["id"])[:1]
        last = {"result": a[0]["result"], "reason": REASONS[a[0]["result"]], "stage": a[0]["stage"]} if a else None
        return {"role": r, "job": eng.view(j), "last": last}

    @app.get("/api/t/{token}/code")
    def code(jid: str = Depends(role("driver"))):
        text, stage = eng.issue(jid)
        return {"qr": vision.qr_data_uri(text), "stage": stage, "seconds": ROTATE}

    @app.post("/api/t/{token}/confirm")
    def confirm(b: YesNo, jid: str = Depends(role("driver"))):
        eng.confirm(jid, b.yes)
        return {"ok": True}

    @app.post("/api/t/{token}/quote")
    def quote(b: Money, jid: str = Depends(role("mechanic"))):
        eng.quote(jid, b.rupees)
        return {"ok": True}

    @app.post("/api/t/{token}/photo")
    def photo(file: UploadFile = File(...), jid: str = Depends(role("mechanic"))):
        data = file.file.read(MAX_BYTES + 1)
        if len(data) > MAX_BYTES:
            raise ProofError("TOO_LARGE", "That photo is too large (15 MB limit).", 413)
        return eng.photo(jid, data)

    @app.post("/api/t/{token}/bill")
    def bill(b: Money, jid: str = Depends(role("mechanic"))):
        eng.bill(jid, b.rupees)
        return {"ok": True}

    @app.post("/api/verify")
    async def verify(request: Request):
        try:
            f = await request.json()
        except (ValueError, RecursionError):
            return {"ok": False, "message": "This file is damaged."}
        return eng.verify(f)

    # ---- pages -------------------------------------------------------------
    def page(name):
        return lambda: FileResponse(os.path.join(HERE, "static", name))

    app.get("/")(page("manager.html"))
    app.get("/manager")(page("manager.html"))
    app.get("/verify")(page("verify.html"))

    @app.get("/j/{token}")
    def job_page(token: str):
        return FileResponse(os.path.join(HERE, "static", "job.html"))

    app.mount("/static", StaticFiles(directory=os.path.join(HERE, "static")), name="static")
    return app


if __name__ == "__main__":
    import uvicorn

    a = build(os.environ.get("PROOF_DATA", os.path.join(HERE, "data")))
    key = a.state.engine.manager_key
    print(f"\n  Manager (open on this laptop):  http://localhost:{PORT}/#{key}")
    print(f"  Phones must be on the same Wi-Fi. They open:  http://{lan_ip()}:{PORT}/j/...\n", flush=True)
    uvicorn.run(a, host=os.environ.get("PROOF_HOST", "0.0.0.0"), port=PORT, log_level="warning")
