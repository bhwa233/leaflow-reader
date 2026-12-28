import { compileRules, config, type Config, type Effects } from "./actions.ts";
import { rewrite } from "./actions.ts";
import { imageAttachment } from "./media.ts";
import { media } from "./contracts.ts";
import type {
  Feed,
  TimelinePage,
  Bindings,
  Bind,
  FeedRow,
  TimelineRow,
  SubscriptionInput,
  TimelineInput,
} from "./types.ts";
import { decodeHTML } from "entities";
// Only project the first image tag from sanitized HTML, never the full article.
export const previewColumn = `CASE WHEN instr(i.content,'<img ') THEN substr(i.content,instr(i.content,'<img '),2304) END AS preview`;
export function previewUrl(tag: string | null) {
  const src = tag?.match(/^<img [^>]*?\bsrc="(https:\/\/[^"]+)"/)?.[1];
  return src ? decodeHTML(src) : undefined;
}

import { fetchFeed, invalid, discover } from "./feeds.ts";
import { uid } from "./auth.ts";
export const now = () => new Date().toISOString();
export const id = () =>
  String(
    100000000000000000n +
      (crypto.getRandomValues(new BigUint64Array(1))[0] % 800000000000000000n),
  );
export const sql = (db: D1Database, q: string, ...args: Bind[]) =>
  db.prepare(q).bind(...args);
export const all = async <T>(db: D1Database, q: string, ...args: Bind[]) =>
  (await sql(db, q, ...args).all<T>()).results;
export async function feedId(url: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(url),
  );
  return String(
    100000000000000000n +
      (new DataView(bytes).getBigUint64(0) % 800000000000000000n),
  );
}
export const feed = (
  f: Pick<FeedRow, "id" | "title" | "description" | "siteUrl" | "url"> & {
    error?: string | null;
  },
) => ({
  type: "feed",
  id: f.id,
  title: f.title,
  description: f.description,
  siteUrl: f.siteUrl,
  url: f.url,
  errorMessage: f.error ?? null,
  image: null,
});
export const subscription = (
  f: FeedRow,
): Feed & { userId: string; createdAt: string; isPrivate: boolean } => ({
  feedId: f.id,
  rules: JSON.parse(f.rules || "{}"),
  userId: uid,
  view: f.view,
  category: f.category,
  title: f.alias,
  createdAt: f.created,
  refreshIntervalMinutes: f.minutes,
  feeds: feed(f),
  isPrivate: true,
});
export const interval = (n: unknown) =>
  n == null ? null : Math.max(1, Math.min(20160, parseInt(String(n)) || 60));
export const asView = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 7 ? v : 0;
export function create(
  db: D1Database,
  f: Pick<FeedRow, "id" | "title" | "url" | "siteUrl" | "description">,
  b: SubscriptionInput,
) {
  return sql(
    db,
    `INSERT INTO feeds(id,url,title,siteUrl,description,category,alias,view,minutes,created) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(url) DO UPDATE SET active=1,category=excluded.category,alias=excluded.alias,view=excluded.view,minutes=excluded.minutes,next=0 WHERE feeds.active=0`,
    f.id,
    f.url,
    f.title,
    f.siteUrl || f.url,
    f.description || "",
    b.category || null,
    b.title || null,
    asView(b.view),
    interval(b.refreshIntervalMinutes),
    now(),
  );
}
function save(
  db: D1Database,
  f: Pick<FeedRow, "id" | "url" | "minutes" | "category" | "alias" | "view">,
  data: Awaited<ReturnType<typeof fetchFeed>>,
  cfg: Config,
  env: Bindings,
) {
  const next =
    Math.floor(Date.now() / 60000) * 60000 + (f.minutes || cfg.minutes) * 60000;
  const match = compileRules(
    cfg.rules.filter((r) => r.enabled),
    env,
  );
  if (!data)
    return [
      sql(
        db,
        "UPDATE feeds SET checked=unixepoch()*1000,last_success=unixepoch()*1000,lease=0,next=?,failures=0,error=NULL WHERE id=?",
        next,
        f.id,
      ),
    ];
  const { feed, etag, modified, items } = data;
  return [
    sql(
      db,
      "UPDATE feeds SET checked=unixepoch()*1000,last_success=unixepoch()*1000,lease=0,title=?,siteUrl=?,description=?,etag=?,modified=?,failures=0,error=NULL,next=? WHERE id=?",
      feed.title,
      feed.siteUrl,
      feed.description,
      etag,
      modified,
      next,
      f.id,
    ),
    ...Array.from({ length: Math.ceil(items.length / 8) }, (_, index) => {
      const group = items.slice(index * 8, index * 8 + 8);
      return sql(
        db,
        `INSERT INTO items(id,feed,guid,title,url,author,content,description,published,inserted,attachments,actions)
 VALUES ${group.map(() => "(?,?,?,?,?,?,?,?,?,?,?,?)").join(",")}
 ON CONFLICT(feed,guid) DO UPDATE SET attachments=excluded.attachments,content=excluded.content,description=excluded.description,title=excluded.title,url=excluded.url,author=excluded.author
 WHERE items.attachments IS NOT excluded.attachments OR items.content IS NOT excluded.content OR items.title IS NOT excluded.title OR items.description IS NOT excluded.description OR items.url IS NOT excluded.url OR items.author IS NOT excluded.author`,
        ...group.flatMap((i) => [
          id(),
          f.id,
          i.guid,
          i.title,
          i.url,
          i.author,
          i.content,
          i.description,
          i.publishedAt,
          now(),
          JSON.stringify(i.attachments),
          JSON.stringify(
            match({
              ...i,
              attachments: JSON.stringify(i.attachments),
              published: i.publishedAt,
              feed: f.id,
              feedUrl: f.url,
              siteUrl: feed.siteUrl,
              sourceName: f.alias || feed.title,
              category: f.category,
              view: f.view,
            }),
          ),
        ]),
      );
    }),
  ];
}
export async function follow(env: Bindings, url: string, b: SubscriptionInput) {
  const db = env.DB;
  let old = await sql(
    db,
    "SELECT * FROM feeds WHERE url=?",
    url,
  ).first<FeedRow>();
  if (old?.active) return old;
  const data = await discover(url, env);
  if (data.feedUrl !== url) {
    url = data.feedUrl;
    old = await sql(
      db,
      "SELECT * FROM feeds WHERE url=?",
      url,
    ).first<FeedRow>();
    if (old?.active) return old;
  }
  data.feed.url = url;
  const f = {
    ...data.feed,
    alias: b.title || null,
    category: b.category || null,
    view: asView(b.view),
    id: old?.id || (await feedId(url)),
    minutes: interval(b.refreshIntervalMinutes),
  };
  await db.batch([
    create(db, f, b),
    ...save(db, f, data, await config(db), env),
  ]);
  const saved = await sql(
    db,
    "SELECT * FROM feeds WHERE url=?",
    url,
  ).first<FeedRow>();
  if (!saved) throw Error("Subscription was not saved");
  return saved;
}
// Claim before fetching. All entry points share the same atomic lease.
// Keep the due date separate from the lease so retries survive a stopped Worker.
export async function claim(
  db: D1Database,
  kind: "single" | "due" | "manual",
  id = "",
  manualIds?: string[],
  capacity = 6,
) {
  const t = Date.now();
  const condition =
    kind === "single"
      ? "id=?"
      : kind === "manual"
        ? "queued=1 " +
          (manualIds ? " AND id IN (SELECT value FROM json_each(?))" : "") +
          " ORDER BY id LIMIT 4"
        : "next<=? ORDER BY next,id LIMIT ?";
  return all<FeedRow>(
    db,
    `UPDATE feeds SET lease=?,queued=0 WHERE id IN(SELECT id FROM feeds WHERE active=1 AND lease<=? AND ${kind === "single" ? "1" : "coalesce(json_extract(rules,'$.paused'),0)=0"} AND ${condition}) RETURNING *`,
    t + 300000,
    t,
    ...(kind === "manual"
      ? manualIds
        ? [JSON.stringify(manualIds)]
        : []
      : kind === "single"
        ? [id]
        : [t, capacity]),
  );
}
export async function replaceSource(env: Bindings, id: string, url: string) {
  const [f] = await claim(env.DB, "single", id);
  if (!f) invalid("Refresh in progress");
  try {
    const data = await fetchFeed(url, env);
    if (!data) invalid();
    await env.DB.batch([
      ...save(env.DB, f, data, await config(env.DB), env),
      sql(
        env.DB,
        "UPDATE feeds SET fetch_url=? WHERE id=?",
        url === f.url ? null : url,
        id,
      ),
    ]);
  } catch (e) {
    await sql(
      env.DB,
      "UPDATE feeds SET lease=0 WHERE id=? AND lease=?",
      id,
      f.lease,
    ).run();
    throw e;
  }
}
export async function refresh(env: Bindings, f: FeedRow, cfg?: Config) {
  const db = env.DB;
  try {
    const data = await fetchFeed(f.fetch_url || f.url, env, f);
    await db.batch(save(db, f, data, cfg ?? (await config(db)), env));
    return true;
  } catch (reason) {
    const err = reason instanceof Error ? reason : new Error();
    await sql(
      db,
      "UPDATE feeds SET checked=unixepoch()*1000,lease=0,failures=failures+1,error=?,next=? WHERE id=?",
      /^Feed HTTP [0-9]+$/.test(err.message)
        ? err.message
        : err.name === "TimeoutError"
          ? "请求超时"
          : err.message === "Feed exceeds size limit"
            ? "订阅源体积超限"
            : err.message === "Invalid XML" ||
                err.message === "RSS, Atom or JSON Feed required"
              ? "订阅格式无效"
              : "status" in err && err.status === 400
                ? "订阅格式或地址无效"
                : "无法连接订阅源",
      Date.now() + Math.min(86400, 900 * 2 ** f.failures) * 1000,
      f.id,
    ).run();
    return false;
  }
}
export async function scheduled(
  controller: ScheduledController | undefined | null,
  env: Bindings,
) {
  const db = env.DB,
    t = Date.now();
  if (!controller || new Date(controller.scheduledTime).getUTCMinutes() === 0) {
    await db.batch([
      sql(
        db,
        "DELETE FROM automation_log WHERE state<>'pending' AND created<?",
        t - 7 * 86400000,
      ),
      sql(db, "DELETE FROM session WHERE expiresAt<=?", now()),
      sql(db, "DELETE FROM attempts WHERE reset<=?", t),
      sql(db, "DELETE FROM content_cache WHERE expires<=?", t),
      sql(db, "DELETE FROM cron_runs WHERE started<?", t - 7 * 86400000),
    ]);
    if (
      await db.prepare("SELECT days FROM reader_options").first<number>("days")
    )
      await db
        .prepare(
          `DELETE FROM items WHERE id IN (SELECT i.id FROM items i JOIN reader_options o ON o.id=1 WHERE o.days>0 AND i.star IS NULL AND (i.seen=1 OR o.keep_unread=0) AND i.inserted<strftime('%Y-%m-%dT%H:%M:%fZ','now','-'||o.days||' days') ORDER BY i.inserted LIMIT 100)`,
        )
        .run();
  }
  const cfg = await config(db);
  const due = await claim(db, "due", "", undefined, cfg.capacity);
  const oldest = Math.min(
    t,
    ...due.filter((f) => f.next > 0).map((f) => f.next),
  );
  if (!due.length) return;
  const results: boolean[] = [];
  for (let i = 0; i < due.length; i += 6)
    results.push(
      ...(await Promise.all(
        due.slice(i, i + 6).map((f) => refresh(env, f, cfg)),
      )),
    );
  await sql(
    db,
    "INSERT OR REPLACE INTO cron_runs VALUES (?,?,?,?,?)",
    t,
    Date.now(),
    due.length,
    results.filter(Boolean).length,
    oldest ? t - oldest : 0,
  ).run();
}
const join = " FROM items i JOIN feeds f ON i.feed=f.id ";
function visibility(i: string, f: string) {
  return `coalesce(json_extract(${i}.actions,'$.hide'),0)=0 AND (${f}.rules='{}' OR NOT EXISTS (SELECT 1 FROM json_each(${f}.rules,'$.exclude') k WHERE instr(lower(coalesce(${i}.title,'')||' '||coalesce(${i}.description,'')),lower(k.value))>0))`;
}
export const visible = visibility("i", "f");
export function filters(b: TimelineInput) {
  let where = b.isCollection
    ? "i.star IS NOT NULL"
    : b.query
      ? "(f.active=1 OR i.star IS NOT NULL)"
      : "f.active=1";
  const args: Bind[] = [];
  function add(q: string, value: Bind) {
    where += " AND " + q;
    args.push(value);
  }
  if (b.view !== undefined && b.view >= 0) add("f.view=?", b.view);
  if (b.feedId) add("i.feed=?", b.feedId);
  if (b.feedIdList)
    add(
      "i.feed IN (SELECT value FROM json_each(?))",
      JSON.stringify(b.feedIdList),
    );
  if (b.ids)
    add("i.id IN (SELECT value FROM json_each(?))", JSON.stringify(b.ids));
  if (b.fromDate) add("i.published>=?", new Date(b.fromDate).toISOString());
  if (b.toDate) add("i.published<?", new Date(b.toDate).toISOString());
  if (b.query) {
    if (
      typeof b.query !== "string" ||
      b.query.length > 120 ||
      b.query.includes("\0")
    )
      invalid("Invalid search");
    if (b.query.startsWith("#") && b.query.length > 1)
      add(
        "EXISTS(SELECT 1 FROM json_each(i.actions,'$.tags') WHERE value=? COLLATE NOCASE)",
        b.query.slice(1),
      );
    else if (Array.from(b.query).length >= 3 && b.field !== "author") {
      const prefix =
        b.field === "title"
          ? "title:"
          : b.field === "content"
            ? "{description content}:"
            : "";
      const byAuthor = !prefix;
      add(
        "(i.id IN (SELECT CAST(rowid AS TEXT) FROM article_index WHERE article_index MATCH ?)" +
          (byAuthor ? " OR instr(lower(i.author),lower(?))>0" : "") +
          ")",
        prefix + '"' + b.query.replaceAll('"', '""') + '"',
      );
      if (byAuthor) args.push(b.query);
    } else {
      const col =
        b.field === "author"
          ? "i.author"
          : b.field === "content"
            ? "coalesce(i.description,'')||' '||coalesce(i.content,'')"
            : b.field === "title"
              ? "i.title"
              : "coalesce(i.title,'')||' '||coalesce(i.description,'')||' '||coalesce(i.content,'')||' '||coalesce(i.author,'')";
      add("instr(lower(" + col + "),lower(?))>0", b.query);
    }
  }
  if (!b.entryId && !b.isCollection) where += " AND " + visible;
  if (b.dedup && !b.feedId && !b.feedIdList && !b.entryId && !b.isCollection)
    where += ` AND NOT EXISTS (SELECT 1 FROM items j JOIN feeds g ON g.id=j.feed WHERE j.url=i.url AND i.url<>'' AND j.feed<>i.feed AND g.active=1 AND (j.published,j.id)>(i.published,i.id) AND ${visibility("j", "g")})`;
  if (b.entryId) add("i.id=?", b.entryId);
  if (b.read !== undefined) add("i.seen=?", Number(b.read));
  if (b.startTime)
    add("i.inserted>=?", new Date(b.startTime * 1000).toISOString());
  if (b.endTime) add("i.inserted<=?", new Date(b.endTime * 1000).toISOString());
  if (b.insertedBefore)
    add("i.inserted<?", new Date(b.insertedBefore * 1000).toISOString());
  const sort = b.isCollection ? "i.star" : "i.published";
  for (const [raw, sign] of [
    [b.publishedAfter, "<"],
    [b.publishedBefore, ">"],
  ] as const) {
    if (!raw) continue;
    if (/^\d{4}-/.test(raw))
      add(sort + sign + "?", new Date(raw).toISOString());
    else {
      let cursor: { publishedAt: string; id: string };
      try {
        cursor = JSON.parse(
          atob(raw.replaceAll("-", "+").replaceAll("_", "/")),
        );
      } catch {
        invalid("Invalid cursor");
      }
      add("(" + sort + ",i.id)" + sign + "(?,?)", cursor.publishedAt);
      args.push(cursor.id);
    }
  }
  return { where, args, sort };
}
function publicActions(raw: string) {
  const { tags, ai, language, full, original } = JSON.parse(raw) as Effects;
  return { categories: tags || [], ai, language, full, original };
}
export async function timeline(
  db: D1Database,
  b: TimelineInput,
  showImages = true,
) {
  const asc =
    b.order === "asc" ||
    (!b.order &&
      !b.entryId &&
      (await db
        .prepare("SELECT oldest FROM reader_options")
        .first<number>("oldest")) === 1);
  const { where, args, sort } = filters(
    asc
      ? {
          ...b,
          publishedBefore: b.publishedAfter,
          publishedAfter: b.publishedBefore,
        }
      : b,
  );
  const limit = Math.min(Math.max(1, Number(b.limit) || 50), 100);
  const rows = await all<TimelineRow>(
    db,
    `SELECT f.*,i.id eid,i.actions,i.attachments files,i.title headline,i.url link,i.description summary,${previewColumn},i.guid,i.author,i.seen,i.star,i.inserted,i.published,${b.withContent ? "i.content" : "NULL"} body` +
      join +
      "WHERE " +
      where +
      " ORDER BY " +
      sort +
      (asc ? " ASC,i.id ASC LIMIT ?" : " DESC,i.id DESC LIMIT ?"),
    ...args,
    limit + 1,
  );
  const more = rows.length > limit;
  if (more) rows.pop();
  const last = rows.at(-1);
  const nextCursor =
    more && last
      ? btoa(
          JSON.stringify({
            publishedAt: b.isCollection ? last.star : last.published,
            id: last.eid,
          }),
        )
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replace(/=+$/, "")
      : undefined;
  const data = rows.map((r) => {
    const changes = (JSON.parse(r.actions) as Effects).rewrites;
    return {
      view: r.view,
      read: !!r.seen,
      from: ["feed"],
      settings: {},
      feeds: feed(r),
      subscriptions: { category: r.category, title: r.alias },
      ...(r.star ? { collections: { createdAt: r.star } } : {}),
      entries: {
        id: r.eid,
        title: rewrite(r.headline, changes),
        url: r.link,
        description: rewrite(r.summary, changes),
        author: r.author,
        guid: r.guid,
        insertedAt: r.inserted,
        publishedAt: r.published,
        media: [],
        thumbnail: previewUrl(r.preview),
        attachments: media
          .parse(JSON.parse(r.files))
          .filter((file) => showImages || !imageAttachment(file)),
        ...publicActions(r.actions),
        ...(b.withContent ? { content: rewrite(r.body, changes, true) } : {}),
      },
    };
  });
  return {
    code: 0,
    data,
    ascending: asc,
    nextCursor,
  } satisfies TimelinePage & { code: 0 };
}
