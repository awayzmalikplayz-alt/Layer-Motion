import { getStore } from "@netlify/blobs";

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

export default async (req) => {
  const store = getStore("shop");

  // Anyone can read the shop data (products, brand, etc.)
  if (req.method === "GET") {
    const data = await store.get("state", { type: "json" });
    return json(data || {});
  }

  // Only the admin (with the password) can save
  if (req.method === "POST") {
    const pw = process.env.ADMIN_PASSWORD;
    if (!pw) return json({ error: "ADMIN_PASSWORD is not set in Netlify" }, 500);

    let body;
    try {
      body = await req.json();
    } catch {
      return json({ error: "bad request" }, 400);
    }

    if (body.password !== pw) return json({ error: "wrong password" }, 401);
    if (body.check) return json({ ok: true });

    const state = body.state;
    if (!state || !Array.isArray(state.products)) {
      return json({ error: "bad data" }, 400);
    }
    await store.setJSON("state", state);
    return json({ ok: true });
  }

  return json({ error: "method not allowed" }, 405);
};
