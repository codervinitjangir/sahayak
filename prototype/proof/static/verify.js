import { el, rs, api } from "/static/util.js";
const $ = (i) => document.getElementById(i);
const show = (c, m) => $("r").replaceChildren(el("p", { class: "msg " + c }, m));
async function check() {
  let f;
  try { f = JSON.parse($("t").value); } catch { return show("bad", "This is not a Sahayak Proof file."); }
  try {
    const r = await api("/api/verify", { body: f });
    show(r.ok ? "ok" : "bad", r.ok ? `${r.message} Bill ${rs(r.rupees)}. ${r.proof === "PROVEN" ? "Proven." : "Not fully proven."}${r.photos_missing ? ` ${r.photos_missing} photo(s) are no longer stored.` : ""}` : r.message);
  } catch (e) { show("bad", e.message); }
}
$("f").onchange = async (e) => { const f = e.target.files[0]; if (!f) return; $("t").value = await f.text(); try { $("t").value = JSON.stringify(JSON.parse($("t").value), null, 1); } catch {} check(); };
$("go").onclick = check;
$("one").onclick = () => {
  try {
    const f = JSON.parse($("t").value);
    f.events[f.events.length - 1].data.rupees += 1;
    $("t").value = JSON.stringify(f, null, 1);
  } catch { return show("bad", "Load a sealed file first."); }
  check();
};
