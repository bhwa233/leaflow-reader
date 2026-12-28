import { readChange, sync, type SyncPage } from "./contracts.ts";
import { ZodError } from "zod";
import type {
  Bindings,
  CronRow,
  Runtime,
  Ctx,
  ReaderRequest,
  FeedRow,
  ItemRow,
} from "./types.ts";
import { automationRoutes, runJobs } from "./automation.ts";
import { library } from "./library.ts";
import { readingRoutes } from "./reading.ts";

import { contentRoutes } from "./content.ts";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { configure } from "./auth.ts";
import { opml } from "./opml.ts";
import { subscriptionUrl, discover, invalid } from "./feeds.ts";
import {
  feedId,
  feed,
  subscription,
  all,
  sql,
  follow,
  timeline,
  scheduled,
  refresh,
  claim,
  asView,
  interval,
  now,
  filters,
  visible,
} from "./store.ts";
import { mcp, access } from "./mcp.ts";
const body = async (c: Ctx) => {
  const b = await c.req.json<ReaderRequest>();
  if (!b || typeof b !== "object" || Array.isArray(b)) invalid();
  return b;
};
const app = new Hono<Runtime>({ strict: false });
const ok = (c: Ctx, data: unknown = null) => c.json({ code: 0, data });
app.onError((e, c) => {
  if (e instanceof HTTPException)
    return c.json({ code: e.status, message: e.message }, e.status);
  if (e instanceof ZodError) return c.json({ code: 400 }, 400);
  if (e instanceof SyntaxError || e instanceof RangeError)
    return c.json({ code: 400, message: "Invalid data" }, 400);
  return c.json({ code: 500, message: "Request failed" }, 500);
});
// Preserve old bookmarks without forwarding credentials or writes.
app.use("*", async (c, next) => {
  const url = new URL(c.req.url);
  if (!c.env.PRIMARY_HOST || url.hostname !== c.env.LEGACY_HOST) return next();
  if (!["GET", "HEAD"].includes(c.req.method)) return c.notFound();
  url.hostname = c.env.PRIMARY_HOST;
  url.port = "";
  url.protocol = "https:";
  return c.redirect(url.href, 302);
});
configure(app, mcp);
access(app);
automationRoutes(app);
contentRoutes(app);

app.get("/status/refresh", async (c) =>
  ok(
    c,
    await all<CronRow>(
      c.env.DB,
      "SELECT * FROM cron_runs ORDER BY started DESC LIMIT 50",
    ),
  ),
);
opml(app);
app.get("/feeds", async (c) => {
  const raw = c.req.query("url");
  const url = raw ? await subscriptionUrl(raw, c.env) : null;
  const found = await sql(
    c.env.DB,
    "SELECT * FROM feeds WHERE url=? OR id=?",
    url,
    c.req.query("id") || null,
  ).first<FeedRow>();
  const counts = found?.active ?? 0;
  const details = {
    readCount: 0,
    subscriptionCount: counts,
    analytics: { updatesPerWeek: 0, subscriptionCount: counts },
  };
  if (found) return ok(c, { feed: feed(found), entries: [], ...details });
  if (!url) invalid();
  const data = await discover(url, c.env);
  const f = { ...data.feed, url: data.feedUrl, id: await feedId(data.feedUrl) };
  return ok(c, { feed: feed(f), entries: data.items.slice(0, 5), ...details });
});
app.get("/feeds/refresh", async (c) => {
  const [f] = await claim(c.env.DB, "single", c.req.query("id") ?? "");
  if (!f) {
    const active = await sql(
      c.env.DB,
      "SELECT id FROM feeds WHERE id=? AND active=1",
      c.req.query("id") ?? "",
    ).first<{ id: string }>();
    return active ? c.json({ code: 409 }, 409) : c.notFound();
  }
  if (!(await refresh(c.env, f)))
    return c.json({ code: 502, message: "Refresh failed" }, 502);
  return ok(c, { jobId: f.id, status: "completed" });
});
app.get("/subscriptions", async (c) =>
  ok(
    c,
    (await all<FeedRow>(c.env.DB, "SELECT * FROM feeds WHERE active=1")).map(
      subscription,
    ),
  ),
);
app.post("/subscriptions", async (c) => {
  const b = await body(c);
  const f = await follow(c.env, await subscriptionUrl(b.url, c.env), b);
  const count = await sql(
    c.env.DB,
    "SELECT count(*) AS n FROM items WHERE feed=? AND seen=0",
    f.id,
  ).first<number>("n");
  return c.json({
    code: 0,
    feed: feed(f),
    list: null,
    unread: { [f.id]: count },
  });
});
app.patch("/subscriptions", async (c) => {
  const b = await body(c),
    db = c.env.DB;
  const f = await sql(
    db,
    "SELECT * FROM feeds WHERE id=? AND active=1",
    b.feedId || null,
  ).first<FeedRow>();
  if (!f) return c.notFound();
  const {
    category = f.category,
    title = f.alias,
    refreshIntervalMinutes = f.minutes,
    view = f.view,
  } = b;
  const row = await sql(
    db,
    "UPDATE feeds SET category=?,alias=?,minutes=?,view=?,next=MIN(next,?) WHERE id=? RETURNING *",
    category,
    title,
    interval(refreshIntervalMinutes),
    asView(view),
    Date.now() +
      (interval(refreshIntervalMinutes) ||
        (await db
          .prepare("SELECT minutes FROM automation")
          .first<number>("minutes")) ||
        60) *
        60000,
    b.feedId ?? null,
  ).first<FeedRow>();
  return ok(c, row && subscription(row));
});
app.delete("/subscriptions", async (c) => {
  const b = await body(c);
  const ids = JSON.stringify(b.feedIdList ?? [b.feedId]);
  await c.env.DB.batch([
    sql(
      c.env.DB,
      "UPDATE feeds SET active=0 WHERE id IN (SELECT value FROM json_each(?))",
      ids,
    ),
    sql(
      c.env.DB,
      "DELETE FROM items WHERE feed IN (SELECT value FROM json_each(?)) AND star IS NULL",
      ids,
    ),
  ]);
  return ok(c);
});
app.get("/categories", async (c) =>
  ok(
    c,
    (
      await all<{ category: string }>(
        c.env.DB,
        "SELECT DISTINCT category FROM feeds WHERE active=1 AND category IS NOT NULL",
      )
    ).map((r) => r.category),
  ),
);
app.on(["PATCH", "DELETE"], "/categories", async (c) => {
  const b = await body(c);
  await sql(
    c.env.DB,
    "UPDATE feeds SET category=? WHERE id IN (SELECT value FROM json_each(?))",
    c.req.method === "DELETE" ? null : (b.category ?? null),
    JSON.stringify(b.feedIdList || []),
  ).run();
  return ok(c);
});
app.post("/entries", async (c) =>
  c.json(
    await timeline(c.env.DB, await body(c), c.env.SHOW_IMAGES !== "false"),
  ),
);
app.get("/entries", async (c) => {
  const entryId = c.req.query("id");
  if (!entryId) invalid();
  return ok(
    c,
    (
      await timeline(
        c.env.DB,
        { entryId, withContent: true, limit: 1 },
        c.env.SHOW_IMAGES !== "false",
      )
    ).data[0] ??
      (
        await timeline(
          c.env.DB,
          {
            entryId,
            withContent: true,
            isCollection: true,
            limit: 1,
          },
          c.env.SHOW_IMAGES !== "false",
        )
      ).data[0] ??
      null,
  );
});
app.post("/entries/stream", async (c) => {
  const { ids } = await body(c);
  if (!Array.isArray(ids) || ids.length > 30) invalid();
  const rows = await all<Pick<ItemRow, "id" | "description" | "content">>(
    c.env.DB,
    "SELECT id,content,description FROM items WHERE id IN (SELECT value FROM json_each(?))",
    JSON.stringify(ids),
  );
  return c.text(rows.map((x) => JSON.stringify(x) + "\n").join(""), 200, {
    "Content-Type": "application/x-ndjson",
  });
});
app.get("/entries/check-new", async (c) => {
  const b = c.req.query();
  const { where, args } = filters({
    view: b.view === undefined ? undefined : Number(b.view),
    feedId: b.feedId,
    feedIdList: b.feedIdList
      ? b.feedIdList.startsWith("[")
        ? JSON.parse(b.feedIdList)
        : b.feedIdList.split(",")
      : undefined,
  });
  const latest = await sql(
    c.env.DB,
    "SELECT i.id,i.published publishedAt FROM items i JOIN feeds f ON f.id=i.feed WHERE " +
      where +
      " AND i.inserted>? ORDER BY i.inserted DESC LIMIT 1",
    ...args,
    new Date(Number(b.insertedAfter)).toISOString(),
  ).first<{ id: string; publishedAt: string }>();
  return ok(c, {
    has_new: !!latest,
    lastest_at: latest?.publishedAt,
    entry_id: latest?.id,
  });
});
app.post("/library/sync", async (c) => {
  const b = sync.parse(await c.req.json<unknown>());
  const { where, args } = filters({ ...b, ids: undefined });
  const added =
    (await sql(
      c.env.DB,
      "SELECT count(*) n FROM items i JOIN feeds f ON i.feed=f.id WHERE " +
        where +
        " AND i.inserted>?",
      ...args,
      b.since,
    ).first<number>("n")) ?? 0;
  const states = await all<SyncPage["states"][number]>(
    c.env.DB,
    "SELECT id,seen,star FROM items WHERE id IN (SELECT value FROM json_each(?))",
    JSON.stringify(b.ids),
  );
  return c.json({ added, states } satisfies SyncPage);
});
app.get("/reads", async (c) => {
  const rows = await all<{ id: string; n: number }>(
    c.env.DB,
    "SELECT f.id,count(i.id) n FROM feeds f LEFT JOIN items i ON i.feed=f.id AND i.seen=0 AND " +
      visible +
      " WHERE f.active=1 GROUP BY f.id",
  );
  return ok(c, Object.fromEntries(rows.map((x) => [x.id, x.n])));
});
app.on(["POST", "DELETE"], "/reads", async (c) => {
  const b = readChange.parse(await c.req.json<unknown>());
  await sql(
    c.env.DB,
    "UPDATE items SET seen=?,undo_group=NULL WHERE id IN (SELECT value FROM json_each(?))",
    Number(c.req.method === "POST"),
    JSON.stringify("entryIds" in b ? b.entryIds : [b.entryId]),
  ).run();
  return ok(c);
});
app.post("/reads/all", async (c) => {
  const b = await body(c);
  if (b.inboxId || b.listId) invalid();
  const { where, args } = filters({ ...b, read: false });
  const undo = crypto.randomUUID();
  const rows = await all<{ feed: string }>(
    c.env.DB,
    "UPDATE items SET seen=1,undo_group=? WHERE id IN (SELECT i.id FROM items i JOIN feeds f ON i.feed=f.id WHERE " +
      where +
      ") RETURNING feed",
    undo,
    ...args,
  );
  const read: Record<string, number> = {};
  for (const r of rows) read[r.feed] = (read[r.feed] || 0) + 1;
  return ok(c, { read, undo });
});
app.post("/reads/undo", async (c) => {
  const { undo } = await c.req.json<{ undo: string }>();
  if (typeof undo !== "string" || undo.length !== 36) invalid();
  await sql(
    c.env.DB,
    "UPDATE items SET seen=0,undo_group=NULL WHERE undo_group=?",
    undo,
  ).run();
  return ok(c);
});
app.get("/collections", async (c) =>
  ok(
    c,
    !!(await sql(
      c.env.DB,
      "SELECT id FROM items WHERE id=? AND star IS NOT NULL",
      c.req.query("entryId") || null,
    ).first<{ id: string }>()),
  ),
);
app.on(["POST", "DELETE"], "/collections", async (c) => {
  const b = await body(c);
  if (!b.entryId) invalid();
  await sql(
    c.env.DB,
    "UPDATE items SET star=? WHERE id=?",
    c.req.method === "POST" ? now() : null,
    b.entryId ?? null,
  ).run();
  return ok(c);
});
readingRoutes(app);
library(app);
for (const p of ["/lists", "/actions", "/inboxes", "/wallets"])
  app.get(p, (c) => ok(c, []));
app.get("*", (c) =>
  c.env.ASSETS &&
  (c.req.header("Accept")?.includes("text/html") ||
    /^\/(assets|vendor|locales)\//.test(c.req.path) ||
    /^\/[\w.-]+\.(png|svg|ico|webmanifest)$/.test(c.req.path))
    ? c.env.ASSETS.fetch(c.req.raw)
    : c.notFound(),
);
export default {
  fetch: app.fetch,
  async scheduled(controller, env) {
    await scheduled(controller, env);
    await runJobs(env);
  },
} satisfies ExportedHandler<Bindings>;
