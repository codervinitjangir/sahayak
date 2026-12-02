import { el, rs, api } from "/static/util.js";

const T = "/api/t/" + location.pathname.split("/").pop();
const app = document.getElementById("app"), langBtn = document.getElementById("lang");
let hi = false, st = null, code = null, busy = false, note = null, drawn = "";
try { hi = localStorage.getItem("proof-lang") === "hi"; } catch {}
const t = (e, h) => (hi ? h : e);

const WHY = {
  ACCEPTED: ["Accepted. Live code read from the photo.", "स्वीकार हुआ। फोटो में लाइव कोड मिल गया।"],
  BAD_IMAGE: ["This file is not a photo we can read.", "यह फाइल फोटो नहीं है।"],
  NO_CODE: ["No live code found. Keep the driver's phone clearly visible.", "लाइव कोड नहीं मिला। ड्राइवर का फोन साफ दिखना चाहिए।"],
  UNKNOWN_CODE: ["This code was not issued by Sahayak.", "यह कोड सहायक का नहीं है।"],
  WRONG_JOB: ["This code belongs to a different job.", "यह कोड किसी दूसरे काम का है।"],
  WRONG_STAGE: ["This code belongs to an earlier step.", "यह कोड पिछले चरण का है।"],
  USED_CODE: ["This code was already used once.", "यह कोड पहले इस्तेमाल हो चुका है।"],
  EXPIRED_CODE: ["This code is too old. Take a new photo now.", "यह कोड पुराना है। अभी नई फोटो लें।"],
  TOO_CLOSE: ["Too close. Step back so the vehicle is in the photo too.", "बहुत पास है। पीछे हटें ताकि गाड़ी भी दिखे।"],
};
const why = (r) => t(...(WHY[r] || [r, r]));

function steps(j) {
  const order = ["NEW", "APPROVED", "WORKING", "DONE", "CLOSED"], at = order.indexOf(j.status);
  const names = [t("Price", "दाम"), t("Before", "पहले"), t("After", "बाद में"), t("Confirm, bill", "पुष्टि, बिल")];
  const bad = [null, j.before_proof, j.after_proof, j.driver_ok];
  return el("ol", { class: "steps" }, names.map((n, i) => el("li", {
    class: at > i ? (bad[i] && !["PROVEN", "CONFIRMED"].includes(bad[i]) ? "skip" : "done") : at === i ? "now" : "",
    "aria-current": at === i ? "step" : null,
  }, n)));
}

async function act(f) {
  if (busy) return;
  busy = true; note = null; draw();
  try { await f(); } catch (e) { note = ["bad", e.message]; }
  busy = false;
  await load();
}

function money(id, label, btn, path, hint) {
  const inp = el("input", { id, type: "number", inputmode: "numeric", min: "1", step: "1", required: true });
  return el("form", { class: "card", onsubmit: (e) => { e.preventDefault(); const v = Number(inp.value); act(() => api(T + path, { body: { rupees: v } })); } },
    el("label", { for: id }, label, inp), hint ? el("p", { class: "small soft" }, hint) : null,
    el("button", { class: "btn main wide", id: id + "-go", disabled: busy }, btn));
}

function photoCard(j) {
  const send = (e) => {
    const f = e.target.files[0];
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    act(async () => {
      const r = await api(T + "/photo", { form });
      note = [r.accepted ? "ok" : "bad", why(r.result)];
    });
  };
  const pick = (id, label, cls, cap) => el("label", { class: "btn wide " + cls, for: id }, busy && cap ? t("Checking...", "जांच हो रही है...") : label,
    el("input", { id, type: "file", accept: "image/jpeg,image/png,image/webp", capture: cap ? "environment" : null, class: "vh", onchange: send, disabled: busy }));
  return el("section", { class: "card" },
    el("h2", {}, j.stage === "before" ? t("Photo before work", "काम से पहले की फोटो") : t("Photo after work", "काम के बाद की फोटो")),
    el("p", {}, t("Ask the driver to hold their phone beside the vehicle. Get the code and the vehicle in one photo.", "ड्राइवर से फोन गाड़ी के पास पकड़ने को कहें। कोड और गाड़ी एक ही फोटो में लें।")),
    el("p", { class: "small soft" }, t("Only when you are both safely off the road.", "सिर्फ तब, जब आप दोनों सड़क से हटकर सुरक्षित हों।")),
    pick("cam", t("Take photo", "फोटो लें"), "main", true),
    pick("gal", t("Choose an old photo", "पुरानी फोटो चुनें"), "", false));
}

function mechanic(j) {
  const out = [];
  if (j.pending !== null) out.push(el("p", { class: "msg warn" }, t(`${rs(j.pending)} sent. Waiting for the manager.`, `${rs(j.pending)} भेजा। मैनेजर के जवाब का इंतजार।`)));
  if (j.status === "NEW" && j.pending === null) out.push(money("quote", t("Your price (₹)", "आपका दाम (₹)"), t("Send price", "दाम भेजें"), "/quote", t("Work starts after approval.", "मंजूरी के बाद काम शुरू होगा।")));
  if (j.approved !== null) out.push(el("section", { class: "card" }, el("p", { class: "soft small" }, t("Approved price", "मंजूर दाम")), el("p", { class: "big" }, rs(j.approved))));
  if (j.stage) out.push(photoCard(j));
  if (j.status === "DONE") {
    if (!j.driver_ok) out.push(el("p", { class: "msg warn" }, t("Waiting for the driver to confirm.", "ड्राइवर की पुष्टि का इंतजार।")));
    else if (j.pending === null) out.push(money("bill", t("Final bill (₹)", "अंतिम बिल (₹)"), t("Close bill", "बिल बंद करें"), "/bill"));
  }
  if (j.approved !== null && j.status !== "CLOSED" && j.pending === null)
    out.push(el("details", {}, el("summary", { class: "small" }, t("I need a higher price", "मुझे ज्यादा दाम चाहिए")), money("more", t("New total (₹)", "नया कुल दाम (₹)"), t("Ask manager", "मैनेजर से पूछें"), "/quote")));
  return out;
}

function driver(j) {
  const out = [];
  if (j.status === "NEW") out.push(el("p", { class: "msg warn" }, t("Waiting for the price to be approved.", "दाम की मंजूरी का इंतजार।")));
  if (j.stage) {
    out.push(el("section", { class: "card" },
      el("h2", {}, t("Hold this beside the vehicle", "इसे गाड़ी के पास पकड़ें")),
      el("div", { class: "qr" }, el("img", { id: "qr", alt: t("Live code", "लाइव कोड"), src: code ? code.qr : "data:," })),
      el("div", { class: "bar" }, el("i", { id: "bar" })),
      el("p", { class: "small soft" }, j.stage === "before" ? t("Photo before work. Turn screen brightness up.", "काम से पहले की फोटो। स्क्रीन की रोशनी बढ़ाएं।") : t("Photo after work. Turn screen brightness up.", "काम के बाद की फोटो। स्क्रीन की रोशनी बढ़ाएं।")),
      el("p", { class: "small soft" }, t("Show it only to the mechanic standing with you. Never send it.", "सिर्फ साथ खड़े मैकेनिक को दिखाएं। किसी को भेजें नहीं।"))));
  }
  if (j.status === "DONE" && !j.driver_ok) out.push(el("section", { class: "card" }, el("h2", {}, t("Is the vehicle working?", "क्या गाड़ी ठीक चल रही है?")),
    el("button", { class: "btn main wide", id: "yes", disabled: busy, onclick: () => act(() => api(T + "/confirm", { body: { yes: true } })) }, t("Yes, it works", "हां, ठीक है")),
    el("button", { class: "btn bad wide", id: "no", disabled: busy, onclick: () => act(() => api(T + "/confirm", { body: { yes: false } })) }, t("No, not fixed", "नहीं, ठीक नहीं हुई"))));
  if (j.status === "DONE" && j.driver_ok) out.push(el("p", { class: "msg ok" }, t("Thank you. Waiting for the bill.", "धन्यवाद। बिल का इंतजार।")));
  return out;
}

function draw() {
  if (!st) return;
  const j = st.job, shown = JSON.stringify([st, hi, busy, note]);
  if (shown === drawn) return; // keep what the mechanic is typing
  const keep = {};
  for (const i of app.querySelectorAll("input[type=number]")) keep[i.id] = i.value;
  const focus = document.activeElement?.id, open = !!app.querySelector("details[open]");
  drawn = shown;
  langBtn.textContent = hi ? "English" : "हिन्दी";
  document.documentElement.lang = hi ? "hi" : "en";
  app.replaceChildren(
    el("div", { class: "flex" }, el("h1", {}, st.role === "driver" ? t("Driver", "ड्राइवर") : t("Mechanic", "मैकेनिक")), el("span", { class: "plate" }, j.vehicle)),
    el("p", { class: "soft" }, j.problem), steps(j),
    el("div", { role: "status" }, note ? el("p", { class: "msg " + note[0], id: "note" }, note[1]) : ""),
    ...(j.status === "CLOSED" ? [el("section", { class: "card" }, el("h2", {}, t("Closed and sealed", "बंद और सील")), el("p", { class: "big" }, rs(j.bill)), el("p", { class: "small soft" }, t("Seal", "सील") + ": " + j.seal.slice(0, 16)))] : (st.role === "driver" ? driver : mechanic)(j)));
  for (const [id, v] of Object.entries(keep)) { const i = document.getElementById(id); if (i && v) i.value = v; }
  if (open) app.querySelector("details")?.setAttribute("open", "");
  if (focus) document.getElementById(focus)?.focus();
}

async function load() {
  try {
    st = await api(T);
    if (note && note[2]) note = null;
  } catch (e) {
    if (!st) { app.replaceChildren(el("p", { class: "msg bad" }, e.message)); return; }
    note = ["bad", e.message, true];
  }
  if (st.role === "driver") await newCode();
  draw();
}

// The old picture is hidden the moment it is due, so a driver with no signal never shows a dead code.
async function newCode() {
  const stage = st.job.stage;
  if (!stage) { code = null; return; }
  if (code && code.stage === stage && Date.now() < code.until) return;
  code = null;
  try {
    const c = await api(T + "/code");
    code = { ...c, until: Date.now() + c.seconds * 1000 };
  } catch {}
  const img = document.getElementById("qr");
  if (img) img.src = code ? code.qr : "data:,";
}

setInterval(() => {
  const b = document.getElementById("bar");
  if (b) b.style.width = code ? Math.max(0, (code.until - Date.now()) / code.seconds / 10) + "%" : "0%";
}, 250);
langBtn.onclick = () => { hi = !hi; try { localStorage.setItem("proof-lang", hi ? "hi" : "en"); } catch {} note = null; draw(); };
(async function loop() { if (!busy) await load(); setTimeout(loop, 1200); })();
