import type { Ctx, App, PreferenceRow, ListingRow } from "./types.ts";
import { uid } from "./auth.ts";
import { source, invalid } from "./feeds.ts";
import { previewColumn, previewUrl, all, sql, now } from "./store.ts";

const tabs = ["general", "appearance", "ai"];
function object(x: unknown): x is Record<string, unknown> {
  return !!x && typeof x === "object" && !Array.isArray(x);
}
async function preferences(c: Ctx) {
  const settings = { general: {}, appearance: {}, ai: {} },
    updated: Record<string, string | null> = {
      general: null,
      appearance: null,
      ai: null,
    };
  for (const row of await all<PreferenceRow>(
    c.env.DB,
    "SELECT * FROM preferences",
  )) {
    settings[row.tab] = JSON.parse(row.payload);
    updated[row.tab] = row.updated;
  }
  return c.json({ code: 0, settings, updated });
}
async function patch(c: Ctx) {
  const body = await c.req.json<unknown>();
  if (!object(body)) invalid();
  const { tab: given, ...flat } = body,
    tab = c.req.param("tab") || given;
  const payload = "payload" in flat ? flat.payload : flat;
  if (typeof tab !== "string" || !tabs.includes(tab) || !object(payload))
    invalid();
  const json = JSON.stringify(payload, (k, v) => {
    if (["__proto__", "constructor", "prototype"].includes(k)) invalid();
    return v;
  });
  if (json.length > 131072) invalid();
  const row = await sql(
    c.env.DB,
    `INSERT INTO preferences VALUES(?,?,?) ON CONFLICT(tab) DO UPDATE SET payload=json_patch(preferences.payload,excluded.payload),updated=excluded.updated RETURNING *`,
    tab,
    json,
    now(),
  ).first<PreferenceRow>();
  if (!row) throw Error("Missing preference");
  return c.json({
    code: 0,
    data: null,
    settings: { [tab]: JSON.parse(row.payload) },
    updated: { [tab]: row.updated },
  });
}
async function icon(c: Ctx) {
  const domain = (c.req.query("domain") || "").toLowerCase();
  if (!/^[a-z0-9.-]{3,253}$/.test(domain)) invalid();
  const url = source("https://" + domain + "/favicon.ico", c.env);
  if (new URL(url).hostname !== domain) invalid();
  const known = await sql(
    c.env.DB,
    `SELECT 1 FROM feeds WHERE active=1 AND (lower(siteUrl) LIKE ? OR lower(url) LIKE ? OR lower(siteUrl) IN (?,?)) LIMIT 1`,
    "%://" + domain + "/%",
    "%://" + domain + "/%",
    "https://" + domain,
    "http://" + domain,
  ).first<{ "1": number }>();
  if (!known) return c.body(null, 204);
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Content-Security-Policy", "default-src 'none'");
  try {
    const signal = AbortSignal.timeout(4000);
    let target = url;
    for (let hop = 0; hop < 3; hop++) {
      const r = await fetch(target, { redirect: "manual", signal });
      if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
        await r.body?.cancel();
        target = source(
          new URL(r.headers.get("location")!, target).href,
          c.env,
        );
        if (!target.startsWith("https://")) break;
        continue;
      }
      if (!r.ok || !r.body) break;
      const bytes = new Uint8Array(262144);
      let n = 0;
      for await (const chunk of r.body) {
        if (n + chunk.length > bytes.length) throw Error("large icon");
        bytes.set(chunk, n);
        n += chunk.length;
      }
      const type =
        n > 12 &&
        (bytes[0] === 137 &&
        bytes[1] === 80 &&
        bytes[2] === 78 &&
        bytes[3] === 71
          ? "image/png"
          : bytes[0] === 0 && bytes[1] === 0 && bytes[2] === 1 && bytes[3] === 0
            ? "image/x-icon"
            : bytes[0] === 255 && bytes[1] === 216
              ? "image/jpeg"
              : null);
      if (!type) break;
      c.header("Cache-Control", "private, max-age=86400");
      c.header("Content-Type", type);
      return c.body(bytes.slice(0, n));
    }
  } catch {
    /* Sites without a usable favicon get a local monogram. */
  }
  c.header("Cache-Control", "private, max-age=3600");
  c.header("Content-Type", "image/svg+xml");
  const letter = domain.replace(/^www\./, "")[0].toUpperCase();
  const hue = Array.from(domain).reduce(
    (n, x) => (n * 31 + x.charCodeAt(0)) % 360,
    0,
  );
  return c.body(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32"><rect width="32" height="32" rx="8" fill="hsl(${hue},55%,40%)"/><text x="16" y="23" font-size="20" font-family="sans-serif" text-anchor="middle" fill="white">${letter}</text></svg>`,
  );
}
export function readingRoutes(app: App) {
  app.get("/site-icon", icon);
  app.get("/settings", preferences);
  app.patch("/settings", patch);
  app.patch("/settings/:tab", patch);
  app.post("/reading-history", async (c) => {
    const id = (await c.req.json<{ entryId?: string }>())?.entryId;
    if (typeof id !== "string" || !/^\d{13,19}$/.test(id)) invalid();
    const r = await sql(
      c.env.DB,
      `INSERT INTO reading_history(entry,opened) SELECT id,? FROM items WHERE id=? ON CONFLICT(entry) DO UPDATE SET opened=excluded.opened`,
      Date.now(),
      id,
    ).run();
    return r.meta.changes ? c.json({ code: 0 }) : c.notFound();
  });
  app.get("/reading-history", async (c) => {
    const cursor = c.req.query("before") || "9999999999999-9999999999999999999";
    if (!/^\d{13}-\d{13,19}$/.test(cursor)) invalid();
    const [t, id] = cursor.split("-");
    const rows = await all<ListingRow & { view: number; opened: number }>(
      c.env.DB,
      `SELECT i.id,i.title,i.feed,i.description,${previewColumn},coalesce(f.alias,f.title) AS source,f.view,h.opened FROM reading_history h JOIN items i ON i.id=h.entry JOIN feeds f ON f.id=i.feed WHERE (h.opened,h.entry)<(?,?) ORDER BY h.opened DESC,h.entry DESC LIMIT 41`,
      Number(t),
      id,
    );
    return c.json({
      code: 0,
      data: rows.slice(0, 40).map(({ preview, ...row }) => ({
        ...row,
        thumbnail: previewUrl(preview),
      })),
      next: rows.length > 40 ? rows[39].opened + "-" + rows[39].id : null,
    });
  });
  app.delete("/reading-history", async (c) => {
    await c.env.DB.prepare("DELETE FROM reading_history").run();
    return c.json({ code: 0 });
  });
  app.get("/entries/read-histories/:id", async (c) => {
    const read = await sql(
      c.env.DB,
      "SELECT opened FROM reading_history WHERE entry=?",
      c.req.param("id"),
    ).first<{ opened: number }>();
    return c.json({
      code: 0,
      data: {
        users: read
          ? { [uid]: { id: uid, name: "我", handle: null, image: null } }
          : {},
        total: Number(!!read),
        entryReadHistories: {
          userIds: read ? [uid] : [],
          readCount: Number(!!read),
        },
        nextCursor: null,
      },
    });
  });
}
