import { el, rs, api } from "/static/util.js";

const $ = (i) => document.getElementById(i);
let key = location.hash.slice(1);
try {
  if (key) { sessionStorage.setItem("proof-key", key); history.replaceState(null, "", location.pathname); }
  else key = sessionStorage.getItem("proof-key") || "";
} catch {}
addEventListener("hashchange", () => location.reload()); // link pasted into an open tab
let cur = null, drawn = "", drawnList = "";
const pics = new Map(); // attempt id -> object URL

const call = (p, o = {}) => api("/api/manager" + p, { key, ...o });
function err(m) { $("err").hidden = !m; $("err").textContent = m || ""; }
async function act(f) { try { err(); await f(); } catch (e) { err(e.message); } drawn = drawnList = ""; await load(); }

const STATUS = { NEW: "Waiting for price", APPROVED: "Photo before work", WORKING: "Photo after work", DONE: "Confirm and bill", CLOSED: "Closed" };
const WORDS = {
  JOB_CREATED: "Job created", PRICE_ASKED: "Price asked", PRICE_APPROVED: "Price approved", PRICE_REFUSED: "Price refused",
  PHOTO_ACCEPTED: "Photo accepted", PHOTO_REFUSED: "Photo refused", PROOF_SKIPPED: "Proof skipped by manager", DRIVER_CONFIRMED: "Driver confirmed",
  DRIVER_SAYS_NOT_FIXED: "Driver says not fixed", BILL_REFUSED: "Bill refused", BILL_CLOSED: "Bill closed and sealed",
  PHOTO_CHECKED_OK: "Manager checked photo: fine", PHOTO_REJECTED_BY_MANAGER: "Manager rejected photo",
};
const WHY = {
  ACCEPTED: "Accepted", BAD_IMAGE: "Not a photo", NO_CODE: "No live code in the photo", UNKNOWN_CODE: "Code not issued by us", WRONG_JOB: "Code from another job",
  WRONG_STAGE: "Code from an earlier step", USED_CODE: "Code already used", EXPIRED_CODE: "Code too old", TOO_CLOSE: "Too close, no vehicle",
};

async function pic(a, img) {
  if (!a.sha) return;
  if (!pics.has(a.id)) {
    try { pics.set(a.id, URL.createObjectURL(await (await call(`/attempts/${a.id}/photo`, { raw: true })).blob())); } catch { return; }
  }
  img.src = pics.get(a.id);
}

function attempt(a, closed) {
  const img = el("img", { alt: "Photo " + a.id, tabindex: "0", onclick: () => { $("zoom").firstElementChild.src = img.src; $("zoom").showModal(); } });
  pic(a, img);
  const ok = a.result === "ACCEPTED", lab = (v, name) => el("button", { class: "btn tiny" + (a.label === v ? " on" : ""), "aria-pressed": String(a.label === v), onclick: () => act(() => call(`/attempts/${a.id}/label`, { body: { label: a.label === v ? null : v } })) }, name);
  return el("div", { class: "att" }, img, el("div", { class: "col", style: "gap:8px" },
    el("p", { class: "v " + (ok ? "ok" : "bad") }, (ok ? "Accepted" : "Refused: " + WHY[a.result])),
    el("p", { class: "small soft" }, `${a.stage === "before" ? "Before work" : "After work"}, photo ${a.id}` +
      (a.code_age !== null ? `, code was ${a.code_age.toFixed(0)} s old` : "") + (a.qr_share !== null ? `, QR ${(a.qr_share * 100).toFixed(0)}% of photo` : "") + `, checked in ${a.ms} ms`),
    a.warning ? el("p", { class: "msg warn small" }, a.warning + (a.review === "OK" ? " Checked: fine." : a.review === "REJECTED" ? " Rejected by you." : "")) : null,
    a.review === "NEEDED" && !closed ? el("div", { class: "flex" },
      el("button", { class: "btn tiny", onclick: () => act(() => call(`/attempts/${a.id}/review`, { body: { yes: true } })) }, "Photo is fine"),
      el("button", { class: "btn tiny bad", onclick: () => act(() => call(`/attempts/${a.id}/review`, { body: { yes: false } })) }, "Reject photo")) : null,
    el("div", { class: "flex" }, el("span", { class: "small soft" }, "This try was:"), lab("honest", "Honest"), lab("cheat", "Cheat"))));
}

function detail(d) {
  const j = d.job, out = [];
  out.push(el("div", { class: "flex" }, el("h1", {}, j.problem), el("span", { class: "plate" }, j.vehicle), el("span", { class: "soft" }, STATUS[j.status])));
  if (j.pending !== null) out.push(el("section", { class: "card" }, el("h2", {}, "Price waiting for you"), el("p", { class: "big" }, rs(j.pending)),
    j.approved !== null ? el("p", { class: "soft small" }, "Approved before: " + rs(j.approved)) : null,
    el("div", { class: "flex" }, el("button", { class: "btn main", id: "approve", onclick: () => act(() => call(`/jobs/${j.id}/decide`, { body: { yes: true } })) }, "Approve " + rs(j.pending)),
      el("button", { class: "btn bad", id: "refuse", onclick: () => act(() => call(`/jobs/${j.id}/decide`, { body: { yes: false } })) }, "Refuse"))));
  if (j.status === "CLOSED") {
    const last = d.events[d.events.length - 1].data;
    out.push(el("section", { class: "card" }, el("h2", {}, "Closed and sealed"), el("p", { class: "big" }, rs(j.bill)),
      el("p", { class: "msg " + (last.proof === "PROVEN" ? "ok" : "warn") }, last.proof === "PROVEN" ? "Proven" : "Not fully proven"),
      el("p", { class: "small soft", style: "overflow-wrap:anywhere" }, "Seal: " + j.seal),
      el("button", { class: "btn", id: "dl", onclick: () => act(async () => {
        const b = await (await call(`/jobs/${j.id}/file`, { raw: true })).blob();
        const a = el("a", { href: URL.createObjectURL(b), download: `sahayak-proof-${j.id}.json` });
        a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }) }, "Download sealed file")));
  } else {
    out.push(el("section", { class: "card" }, el("h2", {}, "Scan to join"), el("div", { class: "two" }, ["driver", "mechanic"].map((r) =>
      el("div", { class: "link" }, el("h3", {}, r === "driver" ? "Driver's phone" : "Mechanic's phone"), el("img", { src: d.links[r].qr, alt: r + " link" }),
        el("a", { class: "small", href: d.links[r].url, target: "_blank", rel: "noopener", id: "open-" + r }, "Open here"))))));
    const stage = j.stage || (j.status === "DONE" && !j.driver_ok ? "driver" : null);
    if (stage) {
      const why = el("input", { id: "why", maxlength: "200", placeholder: "Example: no signal, driver phone broken" });
      out.push(el("details", { class: "card" }, el("summary", {}, "Help a stuck driver: continue without this proof"),
        el("p", { class: "small soft" }, "The file will say NOT PROVEN for this step."), el("label", { for: "why" }, "Reason", why),
        el("button", { class: "btn", id: "skip", onclick: () => act(() => call(`/jobs/${j.id}/override`, { body: { stage, reason: why.value } })) }, "Continue without proof")));
    }
  }
  out.push(el("section", { class: "card" }, el("h2", {}, `Photos tried (${d.attempts.length})`), d.attempts.length ? d.attempts.map((a) => attempt(a, j.status === "CLOSED")) : el("p", { class: "soft" }, "None yet.")));
  out.push(el("section", { class: "card", style: "gap:0" }, el("h2", { style: "margin-bottom:10px" }, "Everything that happened"), d.events.map((e) =>
    el("div", { class: "ev" }, el("span", { class: "soft" }, new Date(e.at).toLocaleTimeString("en-IN", { hour12: false })),
      el("div", {}, `${WORDS[e.kind] || e.kind}${e.data.rupees ? " " + rs(e.data.rupees) : ""}${e.data.result && e.data.result !== "ACCEPTED" ? ": " + WHY[e.data.result] : ""}${e.data.reason ? ": " + e.data.reason : ""}`, el("br"), el("code", {}, e.hash.slice(0, 24)))))));
  return out;
}

async function load() {
  try {
    const l = await call("/jobs");
    const ls = JSON.stringify([l, cur]);
    if (ls !== drawnList) {
      drawnList = ls;
      if (!cur && l.jobs.length) cur = l.jobs[0].id;
      $("jobs").replaceChildren(...(l.jobs.length ? l.jobs.map((j) => el("button", { class: "row" + (j.id === cur ? " on" : ""), onclick: () => { cur = j.id; act(() => {}); } }, el("b", {}, j.vehicle), el("span", { class: "small soft" }, `${j.problem}. ${STATUS[j.status]}`))) : [el("p", { class: "soft" }, "No jobs yet.")]));
      const d = l.drills;
      $("drills").replaceChildren(el("p", {}, `Cheats refused: ${d.cheats_refused} of ${d.cheats}`), el("p", {}, `Honest photos accepted: ${d.honest_accepted} of ${d.honest}`),
        el("p", { class: "small soft" }, "Counts only photos you marked Honest or Cheat. These are drills, not real breakdowns."),
        el("button", { class: "btn tiny", onclick: () => act(async () => { const b = await (await call("/drills.csv", { raw: true })).blob(); const a = el("a", { href: URL.createObjectURL(b), download: "proof-drills.csv" }); a.click(); }) }, "Download CSV"));
    }
    if (cur) {
      const d = await call("/jobs/" + cur), ds = JSON.stringify(d);
      if (ds !== drawn) {
        const w = $("why")?.value, open = !!$("job").querySelector("details[open]"), f = document.activeElement?.id;
        drawn = ds;
        $("job").replaceChildren(...detail(d));
        if (w && $("why")) $("why").value = w;
        if (open) $("job").querySelector("details")?.setAttribute("open", "");
        if (f) $(f)?.focus();
      }
    } else $("job").replaceChildren(el("section", { class: "card" }, el("h1", {}, "One photo. Two phones. No fake repair."), el("p", { class: "soft" }, "Create a breakdown, then scan the two codes with the driver's and the mechanic's phone.")));
  } catch (e) { err(e.message); }
}

$("new").onsubmit = (e) => {
  e.preventDefault();
  act(async () => { cur = (await call("/jobs", { body: { vehicle: $("veh").value, problem: $("prob").value } })).id; e.target.reset(); });
};
(async function loop() { await load(); setTimeout(loop, 1500); })();
