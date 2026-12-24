import type { App, FeedRow } from "./types.ts";
import { list, xml, invalid, source } from "./feeds.ts";
import { all, now, feedId } from "./store.ts";
interface Outline {
  "@title"?: string;
  "@text"?: string;
  "@xmlUrl"?: string;
  outline?: Outline | Outline[];
}
const escape = (v: string) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
function outlines(raw: string) {
  const body = xml<{ opml?: { body?: Outline } }>(raw).opml?.body;
  if (!body) invalid("Invalid OPML");
  const rows: {
    url: string;
    title: string;
    category: string | null;
    view: number;
  }[] = [];
  function walk(
    nodes: Outline | Outline[] | undefined,
    category: string | null = null,
    depth = 0,
  ) {
    if (depth > 25) invalid("Too many levels");
    for (const n of list(nodes)) {
      const title = n["@title"] || n["@text"] || "";
      if (n["@xmlUrl"])
        rows.push({ url: n["@xmlUrl"], title, category, view: 0 });
      else if (n.outline) walk(n.outline, title, depth + 1);
    }
  }
  walk(body.outline);
  if (rows.length > 500) invalid("Maximum 500 subscriptions per file");
  return rows;
}
export function opml(app: App) {
  app.post("/subscriptions/parse-opml", async (c) =>
    c.json({ code: 0, data: { subscriptions: outlines(await c.req.text()) } }),
  );
  app.post("/subscriptions/import", async (c) => {
    const form = await c.req.formData(),
      file = form.get("file");
    if (!file || typeof file === "string") invalid("File required");
    const selected = form.has("items")
      ? new Set(JSON.parse(String(form.get("items"))))
      : null;
    const rows = outlines(await file.text()),
      successfulItems: string[] = [],
      conflictItems: string[] = [],
      parsedErrorItems: string[] = [];
    const base = await c.env.DB.prepare(
      "SELECT base FROM hub_config",
    ).first<string>("base");
    const env = base ? { ...c.env, RSSHUB_BASE: base } : c.env;
    const batch = [];
    for (const b of rows) {
      if (selected && !selected.has(b.url)) continue;
      try {
        const url = source(b.url, env);
        batch.push({
          original: b.url,
          url,
          id: await feedId(url),
          title: b.title || url,
          category: b.category,
        });
      } catch {
        parsedErrorItems.push(b.url);
      }
    }
    for (let i = 0; i < batch.length; i += 40) {
      const group = batch.slice(i, i + 40);
      const inserted = await all<{ url: string }>(
        c.env.DB,
        `INSERT INTO feeds(id,url,title,siteUrl,category,created)
 SELECT json_extract(value,'$.id'),json_extract(value,'$.url'),json_extract(value,'$.title'),json_extract(value,'$.url'),json_extract(value,'$.category'),?
 FROM json_each(?) WHERE true ON CONFLICT(url) DO UPDATE SET active=1,category=excluded.category,next=0 WHERE feeds.active=0 RETURNING url`,
        now(),
        JSON.stringify(group),
      );
      const urls = new Set(inserted.map((r) => r.url));
      for (const row of group)
        (urls.delete(row.url) ? successfulItems : conflictItems).push(
          row.original,
        );
    }
    return c.json({
      code: 0,
      data: { successfulItems, conflictItems, parsedErrorItems },
    });
  });
  app.get("/subscriptions/export", async (c) => {
    const rows = await all<FeedRow>(
      c.env.DB,
      "SELECT * FROM feeds WHERE active=1 ORDER BY category,title",
    );
    const groups = new Map<string | null, string>();
    for (const f of rows) {
      const title = escape(f.alias || f.title);
      groups.set(
        f.category,
        (groups.get(f.category) || "") +
          '<outline type="rss" title="' +
          title +
          '" text="' +
          title +
          '" xmlUrl="' +
          escape(f.fetch_url || f.url) +
          '"/>',
      );
    }
    const body = [...groups]
      .map(([name, content]) =>
        name
          ? '<outline text="' + escape(name) + '">' + content + "</outline>"
          : content,
      )
      .join("");
    return c.body(
      '<?xml version="1.0" encoding="UTF-8"?><opml version="2.0"><head><title>Leaflow</title></head><body>' +
        body +
        "</body></opml>",
      200,
      {
        "Content-Type": "application/xml",
        "Content-Disposition": 'attachment; filename="subscriptions.opml"',
      },
    );
  });
}
