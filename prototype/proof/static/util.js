// el("div",{class:"x",onclick:f},"text",child) : text is always text, never HTML.
export function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k === "class") n.className = v;
    else if (v === true) n.setAttribute(k, "");
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return n;
}
export const rs = (n) => "₹" + Number(n).toLocaleString("en-IN");

export async function api(path, { key, body, form, raw, method } = {}) {
  const headers = {};
  if (key) headers["X-Manager-Key"] = key;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let r;
  try {
    r = await fetch(path, { method: method || (body !== undefined || form ? "POST" : "GET"), headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined) });
  } catch {
    throw Object.assign(new Error("No connection to the laptop. Check the Wi-Fi."), { code: "OFFLINE" });
  }
  if (!r.ok) {
    const e = await r.json().catch(() => null);
    throw Object.assign(new Error(e?.error?.message || (r.status === 401 ? "Open the manager link printed in the terminal." : "Something went wrong. Try again.")), { code: e?.error?.code || String(r.status) });
  }
  return raw ? r : r.json();
}
