import {
  rules,
  media,
  offlineChanges,
  type OfflineIndex,
} from "./contracts.ts";
import { repair, hub, progress } from "./contracts.ts";
import type {
  FeedBackup,
  ItemBackup,
  FeedStatus,
  App,
  Ctx,
  ListingRow,
  ReaderOptions,
  PreferenceRow,
} from "./types.ts";
import {
  visible,
  previewColumn,
  previewUrl,
  all,
  sql,
  refresh,
  claim,
  replaceSource,
  feedId,
  asView,
  interval,
  now,
} from "./store.ts";
import {
  invalid,
  source,
  discover,
  subscriptionUrl,
  fetchFeed,
} from "./feeds.ts";
import { replacements } from "./actionSchema.ts";
import { config, compileRules } from "./actions.ts";
import { settings } from "./actionSchema.ts";
import { z } from "zod";
const restoredActions = z.object({
  original: z.boolean().optional(),
  rewrites: replacements.optional(),
  tags: z.array(z.string().max(40)).optional(),
  hide: z.boolean().optional(),
  full: z.boolean().optional(),
});
import { render } from "./rich.ts";

function validId(x: unknown): x is string {
  return typeof x === "string" && /^\d{18}$/.test(x);
}
function str(x: unknown, max = 2048) {
  if (typeof x !== "string" || x.length > max) invalid();
  return x;
}
const date = (x: string | number) => new Date(x).toISOString();
function page(c: Ctx) {
  const after = c.req.query("after") || "";
  if (after && !validId(after)) invalid();
  return after;
}
export function library(app: App) {
  // A compact manifest allows clients to fetch only changed metadata and missing bodies.
  app.get("/library/offline-index", async (c) => {
    const cursor = c.req.query("after") || "";
    if (cursor && !/^\d{13,19}$/.test(cursor)) invalid();
    const stars = c.req.query("stars") === "1";
    const data = await all<OfflineIndex>(
      c.env.DB,
      `SELECT i.id,i.seen,i.star,i.offline_revision AS revision,h.opened,h.progress,h.progress_at
      FROM items i JOIN feeds f ON f.id=i.feed LEFT JOIN reading_history h ON h.entry=i.id
      WHERE i.id>? AND ((i.published>=? AND f.active=1 AND ${visible}) ${stars ? "OR i.star IS NOT NULL" : ""})
      ORDER BY i.id LIMIT 1000`,
      cursor,
      date(Date.now() - 30 * 86400000),
    );
    return c.json({ data });
  });
  app.post("/library/offline-changes", async (c) => {
    const changes = offlineChanges.parse(await c.req.json<unknown>());
    const db = c.env.DB;
    const now = Date.now();
    await db.batch(
      changes.map(({ kind, id, value, at }) => {
        const stamp = Math.min(at, now);
        if (kind === "opened")
          return db
            .prepare(
              "INSERT INTO reading_history(entry,opened) SELECT id,? FROM items WHERE id=? ON CONFLICT(entry) DO UPDATE SET opened=excluded.opened WHERE excluded.opened>reading_history.opened",
            )
            .bind(stamp, id);
        if (kind === "read")
          return db
            .prepare(
              "UPDATE items SET seen=?,seen_at=?,undo_group=NULL WHERE id=? AND seen_at<?",
            )
            .bind(Number(value), stamp, id, stamp);
        return db
          .prepare("UPDATE items SET star=?,star_at=? WHERE id=? AND star_at<?")
          .bind(value ? date(stamp) : null, stamp, id, stamp);
      }),
    );
    const states = await all<{ id: string; seen: number; star: string | null }>(
      db,
      "SELECT id,seen,star FROM items WHERE id IN (SELECT value FROM json_each(?))",
      JSON.stringify(changes.map((c) => c.id)),
    );
    return c.json({ states });
  });
  app.put("/library/rules/:id", async (c) => {
    const id = c.req.param("id");
    if (!validId(id)) invalid();
    const value = rules.parse(await c.req.json<unknown>());
    const result = await sql(
      c.env.DB,
      "UPDATE feeds SET rules=?,queued=0 WHERE active=1 AND id=?",
      JSON.stringify(value),
      id,
    ).run();
    return result.meta.changes ? c.json({ ok: true }) : c.notFound();
  });
  app.get("/library/search", async (c) => {
    const q = str(c.req.query("q"), 120).trim();
    if (!q || q.includes("\0")) invalid();
    const offset = Number(c.req.query("offset") || 0);
    if (!Number.isSafeInteger(offset) || offset < 0) invalid();
    const rows = await searchArticles(c.env.DB, q, offset);
    return c.json({ data: rows.slice(0, 30), more: rows.length > 30 });
  });
  app.post("/library/discover", async (c) => {
    const { url } = await c.req.json<{ url: string }>();
    const d = await discover(await subscriptionUrl(url, c.env), c.env);
    return c.json({ title: d.feed.title, url: d.feedUrl });
  });
  app.get("/library/hub", async (c) =>
    c.json({
      base:
        (await c.env.DB.prepare("SELECT base FROM hub_config").first<string>(
          "base",
        )) ??
        c.env.RSSHUB_BASE ??
        "",
    }),
  );
  app.put("/library/hub", async (c) => {
    const { base } = hub.parse(await c.req.json<unknown>());
    if (base === "") await c.env.DB.prepare("DELETE FROM hub_config").run();
    else {
      const url = new URL(source(base, c.env));
      if (url.protocol !== "https:" || url.search) invalid();
      await c.env.DB.batch([
        sql(
          c.env.DB,
          "INSERT OR REPLACE INTO hub_config VALUES(1,?)",
          url.href.replace(/\/+$/, ""),
        ),
        sql(
          c.env.DB,
          "UPDATE feeds SET next=0 WHERE active=1 AND fetch_url IS NULL AND (url LIKE 'https://rsshub.app/%' OR url LIKE 'http://rsshub.app/%')",
        ),
      ]);
    }
    return c.json({ ok: true });
  });
  app.post("/library/repair", async (c) => {
    const { id, url, apply } = repair.parse(await c.req.json<unknown>());
    if (!validId(id)) invalid();
    const target = source(url, c.env);
    if (apply) await replaceSource(c.env, id, target);
    else if (!(await fetchFeed(target, c.env))) invalid();
    return c.json({ ok: true });
  });
  app.get("/library/feeds", async (c) =>
    c.json({
      data: await all<FeedStatus>(
        c.env.DB,
        "SELECT id,coalesce(alias,title) title,category,view,created,checked,last_success,fetch_url,failures,error,next FROM feeds WHERE active ORDER BY category,title",
      ),
    }),
  );
  app.patch("/subscriptions/batch", async (c) => {
    const { feedIds, category, view } = await c.req.json<{
      feedIds: string[];
      category?: string | null;
      view?: number;
    }>();
    if (
      !Array.isArray(feedIds) ||
      !feedIds.length ||
      feedIds.length > 500 ||
      !feedIds.every(validId) ||
      (category === undefined && view === undefined)
    )
      invalid();
    if (view !== undefined && asView(view) !== view) invalid();
    const group = category == null ? null : str(category, 160).trim() || null;
    await sql(
      c.env.DB,
      "UPDATE feeds SET category=CASE WHEN ? THEN ? ELSE category END,view=coalesce(?,view) WHERE active AND id IN(SELECT value FROM json_each(?))",
      Number(category !== undefined),
      group,
      view ?? null,
      JSON.stringify(feedIds),
    ).run();
    return c.json({ code: 0, data: null });
  });
  app.post("/library/refresh", async (c) => {
    const db = c.env.DB;
    const { start, feedIds } = await c.req.json<{
      start?: boolean;
      feedIds?: string[];
    }>();
    if (
      feedIds !== undefined &&
      (!Array.isArray(feedIds) || !feedIds.length || !feedIds.every(validId))
    )
      invalid();
    const limit = feedIds ? " AND id IN (SELECT value FROM json_each(?))" : "";
    const args = feedIds ? [JSON.stringify(feedIds)] : [];
    const eligible =
      "active=1 AND coalesce(json_extract(rules,'$.paused'),0)=0 AND lease<=unixepoch()*1000" +
      limit;
    if (start === true)
      await sql(
        db,
        "UPDATE feeds SET queued=1,next=0 WHERE " + eligible,
        ...args,
      ).run();
    const jobs = await claim(db, "manual", "", feedIds);
    const results = await Promise.all(jobs.map((f) => refresh(c.env, f)));
    return c.json({
      failed: results.filter((r) => !r).length,
      remaining: await sql(
        db,
        "SELECT count(*) FROM feeds WHERE queued=1 AND " + eligible,
        ...args,
      ).first<number>("count(*)"),
    });
  });
  app.get("/library/options", async (c) =>
    c.json(
      await c.env.DB.prepare(
        "SELECT * FROM reader_options",
      ).first<ReaderOptions>(),
    ),
  );
  app.patch("/library/options", async (c) => {
    const { oldest, days, keep_unread } = await c.req.json<ReaderOptions>();
    if (
      days === undefined &&
      keep_unread === undefined &&
      [0, 1].includes(oldest)
    ) {
      await sql(c.env.DB, "UPDATE reader_options SET oldest=?", oldest).run();
      return c.json({ ok: true });
    }
    if (
      ![0, 1].includes(oldest) ||
      ![0, 30, 90, 180].includes(days) ||
      ![0, 1].includes(keep_unread)
    )
      invalid();
    await sql(
      c.env.DB,
      "UPDATE reader_options SET oldest=?,days=?,keep_unread=?",
      oldest,
      days,
      keep_unread,
    ).run();
    return c.json({ ok: true });
  });
  app.get("/library/progress/:id", async (c) =>
    c.json(
      (await sql(
        c.env.DB,
        "SELECT progress AS value,progress_at AS at FROM reading_history WHERE entry=?",
        c.req.param("id"),
      ).first<{ value: number; at: number }>()) ?? { value: 0, at: 0 },
    ),
  );
  app.put("/library/progress/:id", async (c) => {
    const { value, at = Date.now() } = progress.parse(
      await c.req.json<unknown>(),
    );
    if (at > Date.now() + 300000) invalid();
    const result = await sql(
      c.env.DB,
      "UPDATE reading_history SET progress=?,progress_at=? WHERE entry=? AND progress_at<=?",
      value,
      at,
      c.req.param("id"),
      at,
    ).run();
    if (
      !result.meta.changes &&
      !(await sql(
        c.env.DB,
        "SELECT entry FROM reading_history WHERE entry=?",
        c.req.param("id"),
      ).first<{ entry: string }>())
    )
      return c.notFound();
    return c.json({ ok: true });
  });
  app.get("/library/backup/:type", async (c) => {
    const db = c.env.DB,
      type = c.req.param("type");
    if (type === "settings") {
      const cfg = await config(db);
      return c.json({
        hub: await db
          .prepare("SELECT base FROM hub_config")
          .first<string>("base"),
        automation: {
          ...cfg,
          rules: cfg.rules.map((r) => ({
            ...r,
            webhook: "",
            webhooks: [],
            enabled: false,
          })),
        },
        preferences: await all<PreferenceRow>(db, "SELECT * FROM preferences"),
        options: await db
          .prepare("SELECT * FROM reader_options")
          .first<ReaderOptions>(),
      });
    }
    const query =
      type === "feeds"
        ? "SELECT id,url,fetch_url,rules,title,description,siteUrl,alias,minutes,active,view,category,created FROM feeds WHERE id>? ORDER BY id LIMIT 100"
        : type === "items"
          ? "SELECT i.*,h.opened,h.progress FROM items i LEFT JOIN reading_history h ON h.entry=i.id WHERE i.id>? ORDER BY i.id LIMIT 12"
          : null;
    if (!query) invalid();
    return c.json({
      data: await all<FeedBackup | ItemBackup>(db, query, page(c)),
    });
  });
  app.post("/library/restore/:type", async (c) => {
    const db = c.env.DB,
      type = c.req.param("type"),
      { data } = await c.req.json<{ data: unknown }>();
    if (type === "settings") {
      if (
        !data ||
        typeof data !== "object" ||
        !("preferences" in data) ||
        !Array.isArray(data.preferences)
      )
        invalid();
      const cmds = [];
      for (const r of data.preferences as PreferenceRow[]) {
        if (!["general", "appearance", "ai"].includes(r.tab)) invalid();
        const payload = JSON.parse(str(r.payload, 131072), (k, v) => {
          if (["__proto__", "constructor", "prototype"].includes(k)) invalid();
          return v;
        });
        if (!payload || typeof payload !== "object" || Array.isArray(payload))
          invalid();
        cmds.push(
          sql(
            db,
            "INSERT OR IGNORE INTO preferences VALUES(?,?,?)",
            r.tab,
            r.payload,
            now(),
          ),
        );
      }
      if ("automation" in data && data.automation) {
        const cfg = settings.parse(data.automation),
          existing = await config(db);
        const merged = [...existing.rules];
        for (const r of cfg.rules) {
          if (merged.some((x) => x.id === r.id)) continue;
          merged.push({ ...r, enabled: false, webhook: "", webhooks: [] });
        }
        compileRules(merged, c.env);
        cmds.push(
          sql(
            db,
            "UPDATE automation SET rules=?,minutes=CASE WHEN revision=0 THEN ? ELSE minutes END,capacity=CASE WHEN revision=0 THEN ? ELSE capacity END,revision=revision+1 WHERE revision=?",
            JSON.stringify(merged),
            cfg.minutes,
            cfg.capacity,
            existing.revision,
          ),
        );
      }
      if ("hub" in data && data.hub) {
        const url = new URL(source(data.hub, c.env));
        if (url.protocol !== "https:" || url.search) invalid();
        cmds.push(
          sql(
            db,
            "INSERT OR IGNORE INTO hub_config VALUES(1,?)",
            url.href.endsWith("/") ? url.href.slice(0, -1) : url.href,
          ),
        );
      }
      // A restore must never silently enable scheduled deletion.
      if (
        ("options" in data &&
          (data.options as Partial<ReaderOptions>)?.oldest) === 1
      )
        cmds.push(db.prepare("UPDATE reader_options SET oldest=1"));
      if (cmds.length) await db.batch(cmds);
      return c.json({ ok: true });
    }
    if (!Array.isArray(data) || data.length > 30) invalid();
    const cmds = [];
    for (const r of data as (FeedBackup | ItemBackup)[]) {
      if (!validId(r.id)) invalid();
      if (type === "feeds" && "created" in r) {
        const url = source(r.url, c.env);
        if ((await feedId(url)) !== r.id) invalid();
        cmds.push(
          sql(
            db,
            "INSERT INTO feeds(id,url,title,description,siteUrl,alias,minutes,active,view,category,created,fetch_url,rules) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET active=1,next=0 WHERE feeds.active=0 AND excluded.active=1 AND feeds.url=excluded.url",
            r.id,
            url,
            str(r.title),
            str(r.description || "", 60000),
            source(r.siteUrl || url, c.env),
            r.alias ? str(r.alias) : null,
            interval(r.minutes),
            Number(!!r.active),
            asView(r.view),
            r.category ? str(r.category) : null,
            date(r.created),
            r.fetch_url ? source(r.fetch_url, c.env) : null,
            JSON.stringify(rules.parse(JSON.parse(r.rules || "{}"))),
          ),
        );
      } else if (type === "items" && "feed" in r && r.url) {
        if (!validId(r.feed)) invalid();
        const url = new URL(r.url);
        if (
          !["http:", "https:"].includes(url.protocol) ||
          url.username ||
          url.password
        )
          invalid();
        const key = [r.feed, str(r.guid)];
        cmds.push(
          sql(
            db,
            `INSERT INTO items(id,feed,guid,url,title,author,content,description,published,inserted,seen,star,attachments,actions) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(feed,guid) DO UPDATE SET seen=max(items.seen,excluded.seen),star=coalesce(items.star,excluded.star)`,
            r.id,
            ...key,
            url.href,
            str(r.title || "", 10000),
            str(r.author || ""),
            render(
              str(r.content || "", 200000),
              url.href,
              false,
              c.env.SHOW_IMAGES !== "false",
            ),
            str(r.description || "", 10000),
            date(r.published),
            date(r.inserted),
            Number(!!r.seen),
            r.star ? date(r.star) : null,
            JSON.stringify(media.parse(JSON.parse(r.attachments || "[]"))),
            JSON.stringify(
              restoredActions.parse(JSON.parse(r.actions || "{}")),
            ),
          ),
        );
        if (Number.isSafeInteger(r.opened))
          cmds.push(
            sql(
              db,
              `INSERT INTO reading_history(entry,opened,progress) SELECT id,?,? FROM items WHERE feed=? AND guid=? ON CONFLICT(entry) DO UPDATE SET opened=excluded.opened,progress=excluded.progress WHERE excluded.opened>reading_history.opened`,
              r.opened,
              Number(r.progress) >= 0 && Number(r.progress) <= 1
                ? Number(r.progress)
                : 0,
              ...key,
            ),
          );
      } else invalid();
    }
    if (cmds.length) await db.batch(cmds);
    return c.json({ ok: true });
  });
}
export async function searchArticles(
  db: D1Database,
  q: string,
  offset: number,
) {
  const indexed = Array.from(q).length >= 3;
  const rows = await all<ListingRow & { published: string }>(
    db,
    `SELECT i.id,i.title,i.published,i.feed,i.description,${previewColumn},coalesce(f.alias,f.title) AS source FROM article_index a JOIN items i ON i.id=CAST(a.rowid AS TEXT) JOIN feeds f ON i.feed=f.id WHERE (f.active OR i.star IS NOT NULL) AND ${indexed ? "article_index MATCH ?" : "instr(lower(coalesce(a.title,'')||' '||coalesce(a.description,'')||' '||coalesce(a.content,'')), lower(?))>0"} ORDER BY i.published DESC,i.id DESC LIMIT 31 OFFSET ?`,
    indexed ? '"' + q.replaceAll('"', '""') + '"' : q,
    offset,
  );
  return rows.map(({ preview, ...row }) => ({
    ...row,
    thumbnail: previewUrl(preview),
  }));
}
