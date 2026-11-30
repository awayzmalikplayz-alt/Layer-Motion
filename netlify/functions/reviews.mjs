// Customer reviews for the store. Netlify Function (v2) using Netlify Blobs.
//   GET    -> { reviews: { "<productId>": [ {id,n,r,t,d,ts}, ... ] } }
//   POST   -> { pid, n, r, t, hp }  adds a review (goes live immediately)
//   DELETE -> { password, pid, id } owner only (password is checked by your existing "store" function)
import { getStore } from "@netlify/blobs";

const KEY = "all";
const MAX_PER_PRODUCT = 200;
const COOLDOWN_MS = 60 * 1000;

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

const clean = (v, max) =>
  String(v == null ? "" : v)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim()
    .slice(0, max);

async function ipKey(req) {
  const ip =
    req.headers.get("x-nf-client-connection-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  return "rl-" + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}

export default async (req) => {
  const store = getStore("reviews");

  if (req.method === "GET") {
    const all = (await store.get(KEY, { type: "json" })) || {};
    return json({ reviews: all });
  }

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Bad request" }, 400);
  }

  if (req.method === "POST") {
    if (body.hp) return json({ ok: true }); // honeypot: silently ignore bots
    const pid = Number(body.pid);
    const r = Math.round(Number(body.r));
    const t = clean(body.t, 600);
    const n = clean(body.n, 40);
    if (!Number.isInteger(pid) || pid < 1) return json({ error: "Invalid product." }, 400);
    if (!(r >= 1 && r <= 5)) return json({ error: "Please choose a rating from 1 to 5." }, 400);
    if (t.length < 3) return json({ error: "Please write your review." }, 400);

    const rl = await ipKey(req);
    const last = Number(await store.get(rl)) || 0;
    if (Date.now() - last < COOLDOWN_MS)
      return json({ error: "Please wait a minute before posting another review." }, 429);

    const all = (await store.get(KEY, { type: "json" })) || {};
    const review = {
      id: crypto.randomUUID().slice(0, 8),
      n,
      r,
      t,
      d: new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" }),
      ts: Date.now(),
    };
    all[pid] = [review, ...(all[pid] || [])].slice(0, MAX_PER_PRODUCT);
    await store.setJSON(KEY, all);
    await store.set(rl, String(Date.now()));
    return json({ ok: true, review });
  }

  if (req.method === "DELETE") {
    // Reuse the dashboard password check of the existing store function.
    let ok = false;
    try {
      const vr = await fetch(new URL("/.netlify/functions/store", req.url), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password: body.password, check: true }),
      });
      ok = vr.ok;
    } catch {}
    if (!ok) return json({ error: "Not allowed" }, 401);
    const all = (await store.get(KEY, { type: "json" })) || {};
    const pid = String(body.pid);
    if (all[pid]) {
      all[pid] = all[pid].filter((x) => x.id !== String(body.id));
      if (!all[pid].length) delete all[pid];
      await store.setJSON(KEY, all);
    }
    return json({ ok: true });
  }

  return json({ error: "Method not allowed" }, 405);
};
