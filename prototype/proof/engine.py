"""The rules of Sahayak Proof. No HTTP in here.

A job moves:  NEW -> APPROVED -> WORKING -> DONE -> CLOSED
  NEW       mechanic sends a price, manager approves it       (no approval, no work)
  APPROVED  a "before" photo with a live code is needed
  WORKING   an "after" photo with a live code is needed
  DONE      driver confirms, then the bill can close           (no proof, no closed bill)

The manager can step past a failed proof so a driver is never left stranded. That is
written into the file as NOT PROVEN and cannot be hidden later.
"""
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import threading
import time

import vision

ROTATE = 30  # seconds before the driver's screen asks for a new code
UPLOAD_GRACE = 45  # extra seconds for the photo to reach us
TOO_CLOSE = 0.5  # QR wider than half the photo: the vehicle cannot be in the frame
MAX_RUPEES = 500_000
PREFIX = "SP1"
PHOTO_STAGE = {"APPROVED": "before", "WORKING": "after"}
FORMAT = "sahayak-proof-1"

REASONS = {
    "ACCEPTED": "Accepted. Live code read from the photo.",
    "BAD_IMAGE": "This file is not a photo we can read.",
    "NO_CODE": "No live code found in the photo. Keep the driver's phone clearly visible.",
    "UNKNOWN_CODE": "This code was not issued by Sahayak.",
    "WRONG_JOB": "This code belongs to a different job.",
    "WRONG_STAGE": "This code belongs to an earlier step of this job.",
    "USED_CODE": "This code was already used once.",
    "EXPIRED_CODE": "This code is too old. Take a new photo with the code on screen now.",
    "TOO_CLOSE": "Too close. Step back so the vehicle is in the photo too.",
}


class ProofError(Exception):
    def __init__(self, code, message, status=409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


SCHEMA = """
CREATE TABLE IF NOT EXISTS jobs(
  id TEXT PRIMARY KEY, created REAL, vehicle TEXT, problem TEXT, status TEXT,
  driver_token TEXT UNIQUE, mechanic_token TEXT UNIQUE,
  pending INTEGER, approved INTEGER, bill INTEGER,
  before_proof TEXT, after_proof TEXT, driver_ok TEXT, seal TEXT, signature TEXT);
CREATE TABLE IF NOT EXISTS codes(
  hash TEXT PRIMARY KEY, job TEXT, stage TEXT, round INTEGER, issued REAL, used INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS attempts(
  id INTEGER PRIMARY KEY, job TEXT, stage TEXT, at REAL, result TEXT, code_age REAL, qr_share REAL,
  ms INTEGER, sha TEXT, warning TEXT, review TEXT, label TEXT, phash BLOB, pts BLOB, des BLOB, std REAL);
CREATE TABLE IF NOT EXISTS events(
  job TEXT, seq INTEGER, at INTEGER, actor TEXT, kind TEXT, data TEXT, prev TEXT, hash TEXT,
  PRIMARY KEY(job, seq));
"""


def canon(o) -> str:
    return json.dumps(o, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def event_hash(job, seq, at, actor, kind, data, prev) -> str:
    return hashlib.sha256(canon([job, seq, at, actor, kind, data, prev]).encode()).hexdigest()


def code_hash(text) -> str:
    return hashlib.sha256(text.encode()).hexdigest()


class Engine:
    def __init__(self, folder, clock=time.time):
        os.makedirs(os.path.join(folder, "photos"), exist_ok=True)
        self.folder, self.clock, self.lock = folder, clock, threading.RLock()
        self.db = sqlite3.connect(os.path.join(folder, "proof.sqlite3"), check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.manager_key = self._secret("manager.key")
        self.sign_key = self._secret("signing.key").encode()

    def _secret(self, name):
        p = os.path.join(self.folder, name)
        if not os.path.exists(p):
            with open(p, "w") as f:
                f.write(secrets.token_urlsafe(24))
        with open(p) as f:
            return f.read().strip()

    # ---- small helpers -------------------------------------------------
    def tx(self):
        return _Tx(self)

    def job(self, jid):
        r = self.db.execute("SELECT * FROM jobs WHERE id=?", (jid,)).fetchone()
        if r is None:
            raise ProofError("NOT_FOUND", "Job not found.", 404)
        return r

    def by_token(self, token):
        r = self.db.execute("SELECT * FROM jobs WHERE driver_token=? OR mechanic_token=?", (token, token)).fetchone()
        if r is None:
            raise ProofError("NOT_FOUND", "This link is not valid.", 404)
        return ("driver" if hmac.compare_digest(r["driver_token"], token) else "mechanic"), r

    def _set(self, jid, **kw):
        self.db.execute(f"UPDATE jobs SET {','.join(k + '=?' for k in kw)} WHERE id=?", (*kw.values(), jid))

    def _log(self, jid, actor, kind, **data):
        last = self.db.execute("SELECT seq,hash FROM events WHERE job=? ORDER BY seq DESC LIMIT 1", (jid,)).fetchone()
        seq, prev = (last["seq"] + 1, last["hash"]) if last else (1, "")
        at = int(self.clock() * 1000)  # whole numbers only: JavaScript rewrites 5.0 as 5 and would break the hash
        h = event_hash(jid, seq, at, actor, kind, data, prev)
        self.db.execute("INSERT INTO events VALUES(?,?,?,?,?,?,?,?)", (jid, seq, at, actor, kind, canon(data), prev, h))
        return h

    def events(self, jid):
        return [dict(seq=r["seq"], at=r["at"], actor=r["actor"], kind=r["kind"], data=json.loads(r["data"]),
                     prev=r["prev"], hash=r["hash"])
                for r in self.db.execute("SELECT * FROM events WHERE job=? ORDER BY seq", (jid,))]

    def _need(self, job, *states):
        if job["status"] not in states:
            raise ProofError("WRONG_STEP", "That is not the next step for this job.")

    @staticmethod
    def _rupees(v):
        if isinstance(v, bool) or not isinstance(v, int) or not 1 <= v <= MAX_RUPEES:
            raise ProofError("BAD_AMOUNT", "Enter a whole amount in rupees.", 422)
        return v

    # ---- job and money -------------------------------------------------
    def create(self, vehicle, problem):
        vehicle, problem = vehicle.strip()[:20].upper(), problem.strip()[:120]
        if not re.search(r"[A-Z0-9]", vehicle) or not problem:
            raise ProofError("BAD_INPUT", "Enter the vehicle number and the problem.", 422)
        jid = secrets.token_hex(4)
        with self.tx():
            self.db.execute("INSERT INTO jobs(id,created,vehicle,problem,status,driver_token,mechanic_token) VALUES(?,?,?,?,?,?,?)",
                            (jid, self.clock(), vehicle, problem, "NEW", secrets.token_urlsafe(16), secrets.token_urlsafe(16)))
            self._log(jid, "manager", "JOB_CREATED", vehicle=vehicle, problem=problem)
        return jid

    def quote(self, jid, rupees):
        rupees = self._rupees(rupees)
        with self.tx():
            j = self.job(jid)
            self._need(j, "NEW", "APPROVED", "WORKING", "DONE")
            if j["pending"] is not None:
                raise ProofError("PRICE_PENDING", "The manager has not answered your last price yet.")
            if j["approved"] is not None and rupees <= j["approved"]:
                raise ProofError("PRICE_NOT_HIGHER", "You can already bill that much.")
            self._set(jid, pending=rupees)
            self._log(jid, "mechanic", "PRICE_ASKED", rupees=rupees)

    def decide(self, jid, approve):
        with self.tx():
            j = self.job(jid)
            if j["pending"] is None or j["status"] == "CLOSED":
                raise ProofError("NO_PRICE", "There is no price waiting.")
            if approve:
                self._set(jid, approved=j["pending"], pending=None, status="APPROVED" if j["status"] == "NEW" else j["status"])
            else:
                self._set(jid, pending=None)
            self._log(jid, "manager", "PRICE_APPROVED" if approve else "PRICE_REFUSED", rupees=j["pending"])

    def confirm(self, jid, ok):
        with self.tx():
            j = self.job(jid)
            self._need(j, "DONE")
            if j["driver_ok"]:
                raise ProofError("WRONG_STEP", "You already answered.")
            if ok:
                self._set(jid, driver_ok="CONFIRMED")
                self._log(jid, "driver", "DRIVER_CONFIRMED")
            else:  # back to work, and the after photo must be taken again with a fresh code
                self._set(jid, status="WORKING", after_proof=None)
                self._log(jid, "driver", "DRIVER_SAYS_NOT_FIXED")

    def override(self, jid, stage, reason):
        reason = reason.strip()[:200]
        if len(reason) < 5:
            raise ProofError("REASON_NEEDED", "Write a short reason.", 422)
        with self.tx():
            j = self.job(jid)
            if stage == "driver":
                self._need(j, "DONE")
                if j["driver_ok"]:
                    raise ProofError("WRONG_STEP", "The driver already answered.")
                self._set(jid, driver_ok="NOT PROVEN")
            elif PHOTO_STAGE.get(j["status"]) == stage and stage == "before":
                self._set(jid, status="WORKING", before_proof="NOT PROVEN")
            elif PHOTO_STAGE.get(j["status"]) == stage and stage == "after":
                self._set(jid, status="DONE", after_proof="NOT PROVEN")
            else:
                raise ProofError("WRONG_STEP", "That is not the next step for this job.")
            self._log(jid, "manager", "PROOF_SKIPPED", stage=stage, reason=reason)

    def review(self, aid, ok):
        """A photo that looks like an old one: the manager looks, a machine never decides."""
        with self.tx():
            a = self.db.execute("SELECT * FROM attempts WHERE id=?", (aid,)).fetchone()
            if a is None or a["review"] != "NEEDED":
                raise ProofError("NOT_FOUND", "This photo is not waiting for a check.", 404)
            self.db.execute("UPDATE attempts SET review=? WHERE id=?", ("OK" if ok else "REJECTED", aid))
            if not ok:
                self._set(a["job"], **{a["stage"] + "_proof": "REJECTED"})
            self._log(a["job"], "manager", "PHOTO_CHECKED_OK" if ok else "PHOTO_REJECTED_BY_MANAGER",
                      stage=a["stage"], photo_sha256=a["sha"])

    def bill(self, jid, rupees):
        rupees = self._rupees(rupees)
        with self.tx():
            j = self.job(jid)
            self._need(j, "DONE")
            if j["pending"] is not None:
                raise ProofError("PRICE_PENDING", "A higher price is waiting for the manager.")
            if not j["driver_ok"]:
                raise ProofError("DRIVER_NOT_CONFIRMED", "The driver has not confirmed the repair yet.")
            if self.db.execute("SELECT 1 FROM attempts WHERE job=? AND review='NEEDED'", (jid,)).fetchone():
                raise ProofError("MANAGER_MUST_LOOK", "The manager must look at a photo first.")
            refused = rupees > j["approved"]
            if refused:
                self._log(jid, "mechanic", "BILL_REFUSED", rupees=rupees, approved=j["approved"])
            else:
                level = "PROVEN" if (j["before_proof"], j["after_proof"], j["driver_ok"]) == ("PROVEN", "PROVEN", "CONFIRMED") else "NOT FULLY PROVEN"
                seal = self._log(jid, "mechanic", "BILL_CLOSED", rupees=rupees, approved=j["approved"], proof=level)
                self._set(jid, status="CLOSED", bill=rupees, seal=seal, signature=self._sign(seal))
        if refused:
            raise ProofError("BILL_TOO_HIGH", f"The manager approved ₹{j['approved']}. ₹{rupees} needs a new approval first.")

    # ---- live code and photo -------------------------------------------
    def _round(self, jid, stage):
        """Counts how often this stage was reopened, so a code from before that is dead."""
        return self.db.execute("SELECT COUNT(*) FROM events WHERE job=? AND kind='DRIVER_SAYS_NOT_FIXED'", (jid,)).fetchone()[0] if stage == "after" else 0

    def issue(self, jid):
        with self.tx():
            j = self.job(jid)
            stage = PHOTO_STAGE.get(j["status"])
            if stage is None:
                raise ProofError("NO_CODE_NEEDED", "No photo is needed right now.")
            text = PREFIX + secrets.token_hex(8).upper()
            self.db.execute("INSERT INTO codes(hash,job,stage,round,issued) VALUES(?,?,?,?,?)",
                            (code_hash(text), jid, stage, self._round(jid, stage), self.clock()))
            return text, stage

    def _judge(self, jid, stage, found, now):
        """First matching verdict wins; an accepted code beats any other code in the same photo."""
        best = ("NO_CODE", None, None, None)
        for f in found:
            h = code_hash(f.text)
            c = self.db.execute("SELECT * FROM codes WHERE hash=?", (h,)).fetchone()
            age = None if c is None else now - c["issued"]
            if c is None:
                v = "UNKNOWN_CODE"
            elif c["job"] != jid:
                v = "WRONG_JOB"
            elif c["used"]:
                v = "USED_CODE"
            elif c["stage"] != stage or c["round"] != self._round(jid, stage):
                v = "WRONG_STAGE"
            elif not 0 <= age <= ROTATE + UPLOAD_GRACE:
                v = "EXPIRED_CODE"
            elif f.share > TOO_CLOSE:
                v = "TOO_CLOSE"
            else:
                return "ACCEPTED", h, age, f
            best = (v, None, age, f)
        return best

    def photo(self, jid, data: bytes):
        """Pixels first (slow, no lock), then one short transaction that decides."""
        received, t0 = self.clock(), time.perf_counter()
        sha = hashlib.sha256(data).hexdigest()
        found, fp, warning, bad = [], None, None, False
        try:
            img = vision.load(data)
            found = vision.find_codes(img, PREFIX)
            fp = vision.fingerprint(img, [f.box for f in found])
        except vision.BadImage:
            bad = True
        if fp:
            with self.lock:
                old = self.db.execute("SELECT id,job,phash,pts,des,std FROM attempts WHERE job<>? AND phash IS NOT NULL ORDER BY id DESC LIMIT 100", (jid,)).fetchall()
            for o in old:
                if vision.similar(fp, (o["phash"], o["pts"], o["des"], o["std"])):
                    warning = f"Looks like photo {o['id']} from job {o['job']}. Please look."
                    break
            path = os.path.join(self.folder, "photos", sha)
            if not os.path.exists(path):
                tmp = path + "." + secrets.token_hex(4)
                with open(tmp, "wb") as f:
                    f.write(data)
                os.replace(tmp, path)
        with self.tx():
            j = self.job(jid)
            stage = PHOTO_STAGE.get(j["status"])
            if stage is None:
                raise ProofError("WRONG_STEP", "No photo is needed right now.")
            result, h, age, hit = ("BAD_IMAGE", None, None, None) if bad else self._judge(jid, stage, found, received)
            share = hit and hit.share
            if hit and vision.looks_digital(img, hit.box):
                warning = " ".join(filter(None, ["The code looks like a screenshot or a pasted picture, not a photo of a phone. Please look.", warning]))
            if result == "ACCEPTED":
                n = self.db.execute("UPDATE codes SET used=1 WHERE hash=? AND used=0", (h,)).rowcount
                if n != 1:
                    result = "USED_CODE"
                elif stage == "before":
                    self._set(jid, status="WORKING", before_proof="PROVEN")
                else:
                    self._set(jid, status="DONE", after_proof="PROVEN")
            ms = int((time.perf_counter() - t0) * 1000)
            cur = self.db.execute(
                "INSERT INTO attempts(job,stage,at,result,code_age,qr_share,ms,sha,warning,review,phash,pts,des,std) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (jid, stage, received, result, age, share, ms, None if bad else sha, warning,
                 "NEEDED" if warning and result == "ACCEPTED" else None, *(fp or (None,) * 4)))
            aid = cur.lastrowid
            self._log(jid, "mechanic", "PHOTO_ACCEPTED" if result == "ACCEPTED" else "PHOTO_REFUSED",
                      stage=stage, result=result, photo_sha256=sha, code_age_s=None if age is None else int(age), warning=warning)
        return dict(id=aid, accepted=result == "ACCEPTED", result=result, reason=REASONS[result], warning=warning, stage=stage, ms=ms)

    # ---- views ----------------------------------------------------------
    def attempts(self, jid):
        return [dict(r) for r in self.db.execute(
            "SELECT id,job,stage,at,result,code_age,qr_share,ms,sha,warning,review,label FROM attempts WHERE job=? ORDER BY id DESC", (jid,))]

    def view(self, j):
        keys = ("id", "created", "vehicle", "problem", "status", "pending", "approved", "bill", "before_proof", "after_proof", "driver_ok", "seal")
        return {**{k: j[k] for k in keys}, "stage": PHOTO_STAGE.get(j["status"])}

    def jobs(self):
        return [self.view(r) for r in self.db.execute("SELECT * FROM jobs ORDER BY created DESC LIMIT 100")]

    def label(self, aid, label):
        if label not in ("honest", "cheat", None):
            raise ProofError("BAD_INPUT", "Label must be honest or cheat.", 422)
        if self.db.execute("UPDATE attempts SET label=? WHERE id=?", (label, aid)).rowcount == 0:
            raise ProofError("NOT_FOUND", "Photo not found.", 404)

    def drills(self):
        rows = self.db.execute("SELECT label, (result='ACCEPTED' AND COALESCE(review,'')<>'REJECTED') AS ok, COUNT(*) n FROM attempts WHERE label IS NOT NULL GROUP BY 1,2").fetchall()
        g = {(r["label"], bool(r["ok"])): r["n"] for r in rows}
        return dict(cheats=g.get(("cheat", True), 0) + g.get(("cheat", False), 0), cheats_refused=g.get(("cheat", False), 0),
                    honest=g.get(("honest", True), 0) + g.get(("honest", False), 0), honest_accepted=g.get(("honest", True), 0))

    def drill_rows(self):
        return [dict(r) for r in self.db.execute("SELECT id,job,stage,at,label,result,review,code_age,qr_share,ms,warning FROM attempts ORDER BY id")]

    def photo_path(self, aid):
        r = self.db.execute("SELECT sha FROM attempts WHERE id=?", (aid,)).fetchone()
        if r is None or not r["sha"]:
            raise ProofError("NOT_FOUND", "Photo not found.", 404)
        return os.path.join(self.folder, "photos", r["sha"])

    # ---- seal ------------------------------------------------------------
    def _sign(self, seal):
        return hmac.new(self.sign_key, seal.encode(), hashlib.sha256).hexdigest()

    def file(self, jid):
        j = self.job(jid)
        if j["status"] != "CLOSED":
            raise ProofError("NOT_CLOSED", "The file is ready after the bill closes.")
        return dict(format=FORMAT, job=jid, events=self.events(jid), seal=j["seal"], signature=j["signature"])

    def verify(self, f):
        """Works only from the file plus our signing key, so an edited database is caught too."""
        def no(msg):
            return dict(ok=False, message=msg)
        try:
            if not isinstance(f, dict) or f.get("format") != FORMAT or not isinstance(f.get("events"), list) or not f["events"]:
                return no("This is not a Sahayak Proof file.")
            prev = ""
            for n, e in enumerate(f["events"], 1):
                want = event_hash(f["job"], n, e["at"], e["actor"], e["kind"], e["data"], prev)
                if e["seq"] != n or e["prev"] != prev or e["hash"] != want:
                    return no(f"Changed after sealing: step {n} ({str(e.get('kind'))[:40]}).")
                prev = want
            if f.get("seal") != prev or not hmac.compare_digest(str(f.get("signature")), self._sign(prev)):
                return no("The seal does not match. Steps were added, removed or rewritten.")
        except (KeyError, TypeError, AttributeError, ValueError, RecursionError):
            return no("This file is damaged.")
        missing = []
        for e in f["events"]:
            s = e["data"].get("photo_sha256") if e["kind"] == "PHOTO_ACCEPTED" else None
            if s and re.fullmatch(r"[0-9a-f]{64}", s):
                p = os.path.join(self.folder, "photos", s)
                if not os.path.exists(p):
                    missing.append(s)
                else:
                    with open(p, "rb") as fh:
                        if hashlib.sha256(fh.read()).hexdigest() != s:
                            return no("A stored photo was changed after sealing.")
        last = f["events"][-1]["data"]
        return dict(ok=True, message="Unchanged since it was sealed.", proof=last.get("proof"), rupees=last.get("rupees"),
                    photos_missing=len(missing))


class _Tx:
    def __init__(self, eng):
        self.e = eng

    def __enter__(self):
        self.e.lock.acquire()
        try:
            self.e.db.execute("BEGIN IMMEDIATE")
        except BaseException:
            self.e.lock.release()
            raise

    def __exit__(self, t, *_):
        try:
            self.e.db.execute("COMMIT" if t is None else "ROLLBACK")
        finally:
            self.e.lock.release()
