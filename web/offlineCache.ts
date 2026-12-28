import Dexie, { type Table } from "dexie";
import type {
  Row,
  TimelineInput,
  TimelinePage,
  Feed,
  ReaderOptions,
} from "../models";
import type { OfflineIndex, OfflineChange, SyncPage } from "../contracts";
import { language } from "./i18n";
import { imageName, shellName, saveShell } from "./offlineShell";
import { clearSaved, snapshots } from "./offlineStore";

const label = (zh: string, en: string) => (language === "en" ? en : zh);
export const needNetwork = () =>
  Error(label("此操作需要联网", "Connect to the internet for this action"));
const preference = "leaflow.offline";
const disabled = "leaflow.offline.disabled";
let initializing: Promise<void> | undefined;
export async function startCaching(force: boolean) {
  if (localStorage.getItem(disabled)) return;
  if (config()) return syncNow(force);
  if (!navigator.serviceWorker || !window.caches || !window.indexedDB) return;
  if (!initializing)
    initializing = configure(defaultsOffline, true).finally(() => {
      initializing = undefined;
    });
  return initializing;
}
export async function disableCache() {
  localStorage.setItem(disabled, "1");
  await resetCache();
}
export const defaultsOffline = { days: 7, mb: 200, stars: true, images: false };
export type Policy = typeof defaultsOffline;
type Config = Policy & { owner: string };
export function config(): Config | null {
  try {
    return JSON.parse(localStorage.getItem(preference) || "null");
  } catch {
    return null;
  }
}
type Meta = {
  id: string;
  row: Row;
  bytes: number;
  revision?: number;
  opened?: number;
};
type Body = {
  id: string;
  content: string;
  bytes: number;
  full?: string;
  ai?: Record<string, Part[]>;
};
export type Part = {
  text: string;
  source?: string;
  field?: import("../models").Field;
};
type Setting = {
  key: string;
  tab: string;
  field: string;
  value: unknown;
  before: unknown;
  at: number;
};
type Settings = { settings: Record<string, Record<string, unknown>> };
const store = new Dexie("leaflow-offline");
store.version(1).stores({
  metadata: "id",
  bodies: "id,bytes",
  values: "",
  changes: "[id+kind]",
  patches: "key",
  pictures: "url",
});
const meta: Table<Meta, string> = store.table("metadata"),
  bodies: Table<Body, string> = store.table("bodies"),
  values: Table<unknown, string> = store.table("values"),
  changes: Table<OfflineChange, [string, string]> = store.table("changes"),
  patches: Table<Setting, string> = store.table("patches"),
  pictures: Table<{ url: string; bytes: number; id: string }, string> =
    store.table("pictures");
const get = <T>(k: string) => values.get(k) as Promise<T | undefined>;
const bytes = (v: unknown) => new Blob([JSON.stringify(v)]).size;
const day = 86400000;
const metaPaths = ["/settings", "/subscriptions", "/library/options", "/reads"];
let generation = 0;
let trimming = 0;
function scheduleTrim() {
  if (trimming) return;
  trimming = window.setTimeout(() => {
    trimming = 0;
    const policy = config();
    if (!policy || job) return;
    void clean(policy, generation, false).catch(() =>
      window.dispatchEvent(new Event("leaflow-cache-error")),
    );
  }, 30000);
}
export function scopedHeaders(): Record<string, string> {
  const c = config();
  return c ? { "X-Leaflow-Owner": c.owner } : {};
}
function assertLive(token: number) {
  if (token !== generation || !config()) throw Error("Cache closed");
}
export async function forgetAccount() {
  clearSaved();
  for (const k of Object.keys(localStorage))
    if (k.startsWith("leaflow.pending.")) localStorage.removeItem(k);
  if (
    initializing ||
    localStorage.getItem(preference) ||
    (await window.caches?.has(shellName))
  )
    await resetCache();
}
export async function resetCache() {
  generation++;
  localStorage.removeItem(preference);
  await Promise.all([
    store.transaction("rw", store.tables, async () => {
      for (const table of store.tables) await table.clear();
    }),
    ...(window.caches
      ? [caches.delete(shellName), caches.delete(imageName)]
      : []),
  ]);
}
export async function stats() {
  let bodyBytes = 0,
    bodyCount = 0;
  const [posts, images, pending, edits, last] = await Promise.all([
    meta.toArray(),
    pictures.toArray(),
    changes.count(),
    patches.count(),
    get<number>("last"),
    bodies.orderBy("bytes").eachKey((n) => {
      bodyBytes += Number(n);
      bodyCount++;
    }),
  ]);
  const sum = (rows: { bytes: number }[]) =>
    rows.reduce((n, r) => n + r.bytes, 0);
  return {
    count: bodyCount,
    total: posts.length,
    mb: (sum(posts) + bodyBytes + sum(images)) / 1048576,
    pending:
      pending +
      edits +
      Object.keys(localStorage).filter((k) => k.startsWith("leaflow.pending."))
        .length,
    last,
  };
}
async function putBody(b: Body) {
  b.bytes = bytes(b);
  await bodies.put(b);
}
async function remember(rows: Row[], token: number) {
  await store.transaction("rw", meta, bodies, changes, async () => {
    assertLive(token);
    const old = await meta.bulkGet(rows.map((r) => r.entries.id));
    const pending = await changes.toArray();
    const batch: Meta[] = [];
    for (const [i, r] of rows.entries()) {
      const { content, ...entries } = r.entries,
        id = entries.id;
      const row = { ...r, entries };
      for (const e of pending) if (e.id === id) apply(row, e);
      batch.push({ ...old[i], id, row, bytes: bytes(row) });
      if (content !== undefined) {
        const prev = await bodies.get(id);
        await putBody({
          ...(prev?.content === (content || "") ? prev : {}),
          id,
          content: content || "",
          bytes: 0,
        });
      }
    }
    await meta.bulkPut(batch);
  });
}
function apply(row: Row, e: OfflineChange) {
  if (e.kind === "read") row.read = e.value;
  if (e.kind === "star")
    row.collections = e.value
      ? { createdAt: new Date(e.at).toISOString() }
      : undefined;
}
async function record(
  path: string,
  input: unknown,
  method: string,
  queued: boolean,
) {
  const { entryIds, entryId } = input as {
    entryIds?: string[];
    entryId?: string;
  };
  const kind =
    path === "/reads" ? "read" : path === "/collections" ? "star" : "opened";
  const at = Date.now();
  await store.transaction("rw", meta, changes, async () => {
    if (!config()) return;
    for (const id of entryIds ?? (entryId ? [entryId] : [])) {
      const m = await meta.get(id);
      const e = {
        id,
        at,
        kind,
        value: method !== "DELETE",
      } satisfies OfflineChange;
      if (queued) await changes.put(e);
      else await changes.delete([id, kind]);
      if (!m) continue;
      if (kind === "opened") m.opened = at;
      apply(m.row, e);
      await meta.put(m);
    }
  });
}
async function mergePrefs(data: Settings) {
  for (const edit of await patches.toArray())
    (data.settings[edit.tab] ??= {})[edit.field] = edit.value;
  return data;
}
async function editPrefs(path: string, input: unknown, queued: boolean) {
  await store.transaction("rw", values, patches, async () => {
    const data = await get<Settings>("/settings");
    if (!data) throw needNetwork();
    const tab = path.split("/")[2],
      prefs = (data.settings[tab] ??= {});
    for (const [field, value] of Object.entries(
      input as Record<string, unknown>,
    )) {
      const key = tab + "." + field,
        prev = await patches.get(key);
      if (queued)
        await patches.put({
          key,
          tab,
          field,
          value,
          at: Date.now(),
          before: prev ? prev.before : prefs[field],
        });
      else await patches.delete(key);
      prefs[field] = value;
    }
    await values.put(data, "/settings");
  });
}
function historyPath(p: string) {
  return p.startsWith("/reading-history?");
}
export async function localList(b: TimelineInput): Promise<TimelinePage> {
  const oldest = (await get<ReaderOptions>("/library/options"))?.oldest;
  const ascending = b.order ? b.order === "asc" : !!oldest;
  const active = new Set(
    (await get<{ data: Feed[] }>("/subscriptions"))?.data.map((f) => f.feedId),
  );
  const term = b.query?.toLowerCase();
  const textHits = new Set<string>();
  if (term && b.field !== "title" && b.field !== "author") {
    await bodies.each((b) => {
      if ((b.content + " " + (b.full ?? "")).toLowerCase().includes(term))
        textHits.add(b.id);
    });
    for (const saved of snapshots())
      if (saved.body.toLowerCase().includes(term)) textHits.add(saved.id);
  }
  const matches = (text?: string | null) => text?.toLowerCase().includes(term!);
  const found: Row[] = [];
  const ids = b.ids && new Set(b.ids),
    feeds = b.feedIdList && new Set(b.feedIdList);
  for (const { row } of await meta.toArray()) {
    const a = row.entries,
      f = row.feeds.id;
    if (
      (!b.isCollection && !active.has(f)) ||
      (b.isCollection && !row.collections) ||
      (ids && !ids.has(a.id)) ||
      (feeds && !feeds.has(f)) ||
      (b.feedId && b.feedId !== f) ||
      (b.read !== undefined && row.read !== b.read) ||
      (b.fromDate && a.publishedAt < b.fromDate) ||
      (b.toDate && a.publishedAt >= b.toDate)
    )
      continue;
    if (term?.startsWith("#") && term.length > 1) {
      if (!a.categories?.some((x) => x.toLowerCase() === term.slice(1)))
        continue;
    } else if (term) {
      const field = b.field || "all";
      if (
        !((field === "title" || field === "all") && matches(a.title)) &&
        !((field === "author" || field === "all") && matches(a.author)) &&
        !(
          (field === "content" || field === "all") &&
          (matches(a.description) || textHits.has(a.id))
        )
      )
        continue;
    }
    found.push(row);
  }
  const stamp = (r: Row) =>
    b.isCollection ? r.collections?.createdAt || "" : r.entries.publishedAt;
  found.sort(
    (a, b) =>
      (ascending ? 1 : -1) *
      (stamp(a).localeCompare(stamp(b)) ||
        a.entries.id.localeCompare(b.entries.id)),
  );
  const seen = new Set<string>();
  const rows =
    b.dedup && !feeds && !b.feedId
      ? found.filter(
          ({ entries: { url } }) => !url || (!seen.has(url) && !!seen.add(url)),
        )
      : found;
  let after = b.publishedAfter;
  if (after && !/^\d+$/.test(after)) {
    try {
      after = JSON.parse(
        atob(after.replaceAll("-", "+").replaceAll("_", "/")),
      ).id;
    } catch {
      return { data: [], ascending };
    }
  }
  const start = after ? rows.findIndex((r) => r.entries.id === after) + 1 : 0;
  if (after && !start) return { data: [], ascending };
  const data = rows.slice(start, start + (b.limit || 40));
  return {
    data,
    ascending,
    nextCursor:
      start + data.length < rows.length ? data.at(-1)?.entries.id : undefined,
  };
}
export async function localArticle(id: string): Promise<Row> {
  const m = await meta.get(id),
    b = await bodies.get(id);
  const manual = snapshots().find((s) => s.id === id);
  if (!m) throw needNetwork();
  if (!b && !manual)
    throw Error(
      label("正文未缓存，联网后可阅读", "Body not cached. Reconnect to read."),
    );
  const content =
    manual && !b
      ? manual.body
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll("\n", "<br>")
      : b?.content;
  return { ...m.row, entries: { ...m.row.entries, content } };
}

async function cached(
  path: string,
  input: unknown,
  method: string,
): Promise<unknown> {
  if (method === "GET" && metaPaths.includes(path)) {
    if (path === "/reads") {
      const data: Record<string, number> = {};
      for (const { row } of await meta.toArray())
        if (!row.read) data[row.feeds.id] = (data[row.feeds.id] || 0) + 1;
      return { data };
    }
    const result = await values.get(path);
    if (result) return result;
  }
  if (path === "/entries") return localList(input as TimelineInput);
  if (path.startsWith("/entries?id="))
    return { data: await localArticle(path.split("=")[1]) };
  if (path.startsWith("/entries/readability?id=")) {
    const content = (await bodies.get(path.split("=")[1]))?.full;
    if (content) return { data: { content } };
  }
  if (path.startsWith("/library/progress/"))
    return (await values.get(path)) ?? { value: 0 };
  if (historyPath(path)) {
    const data = (await meta.toArray())
      .filter((m) => m.opened)
      .sort((a, b) => b.opened! - a.opened!)
      .map(({ row, id, opened }) => ({
        id,
        opened,
        feed: row.feeds.id,
        source: row.feeds.title,
        title: row.entries.title,
        description: row.entries.description,
        thumbnail: row.entries.thumbnail,
      }));
    return { data, next: null };
  }
  if (input && ["/reads", "/collections", "/reading-history"].includes(path)) {
    await record(path, input, method, true);
    return { code: 0 };
  }
  if (
    method === "PATCH" &&
    /^\/settings\/(general|appearance|ai)$/.test(path)
  ) {
    await editPrefs(path, input, true);
    return { code: 0 };
  }
  throw needNetwork();
}
export async function localAPI(
  path: string,
  input: unknown,
  method: string,
  network: () => Promise<unknown>,
) {
  if (!config()) return network();
  const token = generation;
  if (!navigator.onLine) return cached(path, input, method);
  let result: unknown;
  try {
    result = await network();
  } catch (e) {
    if (e instanceof TypeError && config()) return cached(path, input, method);
    throw e;
  }
  if (!config() || generation !== token) return result;
  try {
    if (method === "GET" && metaPaths.includes(path)) {
      if (path === "/settings") result = await mergePrefs(result as Settings);
      await values.put(result, path);
    } else if (path === "/entries" || path.startsWith("/entries?id=")) {
      const { data } = result as { data: Row[] | Row | null };
      if (data) {
        await remember(Array.isArray(data) ? data : [data], token);
        scheduleTrim();
      }
    } else if (path.startsWith("/entries/readability?id=")) {
      await updateBody(
        path.split("=")[1],
        (b) =>
          (b.full = (result as { data: { content: string } }).data.content),
      );
    } else if (path.startsWith("/library/progress/"))
      await values.put(result, path);
    else if (
      input &&
      ["/reads", "/collections", "/reading-history"].includes(path)
    )
      await record(path, input, method, false);
    else if (method === "PATCH" && path.startsWith("/settings/"))
      await editPrefs(path, input, false);
    else if (historyPath(path)) {
      const rows = (result as { data: { id: string; opened: number }[] }).data;
      await meta.bulkUpdate(
        rows.map(({ id, opened }) => ({ key: id, changes: { opened } })),
      );
    } else if (path === "/reading-history" && method === "DELETE") {
      await meta.toCollection().modify((m) => {
        delete m.opened;
      });
      await values.where(":id").startsWith("/library/progress/").delete();
      await changes.filter((e) => e.kind === "opened").delete();
    } else if (path === "/library/sync")
      await applyStates((result as SyncPage).states);
  } catch {
    window.dispatchEvent(new Event("leaflow-cache-error"));
  }
  return result;
}
async function updateBody(id: string, fn: (b: Body) => void) {
  await store.transaction("rw", bodies, async () => {
    const b = await bodies.get(id);
    if (b) {
      fn(b);
      await putBody(b);
    }
  });
}
export async function cachedAI(id: string, key: string) {
  return config() ? (await bodies.get(id))?.ai?.[key] : undefined;
}
export async function saveAI(id: string, key: string, parts: Part[]) {
  if (config()) await updateBody(id, (b) => ((b.ai ??= {})[key] = parts));
}
async function applyStates(states: SyncPage["states"]) {
  await store.transaction("rw", meta, changes, async () => {
    const edits = await changes.toArray();
    for (const state of states) {
      const m = await meta.get(state.id);
      if (!m) continue;
      m.row.read = !!state.seen;
      m.row.collections = state.star ? { createdAt: state.star } : undefined;
      for (const e of edits) if (e.id === state.id) apply(m.row, e);
      await meta.put(m);
    }
  });
}

async function fetchJSON<T>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  const r = await fetch(path, {
    method,
    signal: AbortSignal.timeout(30000),
    cache: "no-store",
    headers: { ...scopedHeaders(), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 409) {
    await forgetAccount();
    location.replace("/login");
  }
  if (r.status === 401) location.replace("/login");
  if (!r.ok) throw Error(label("同步中断，请重试", "Sync interrupted. Retry."));
  return r.json();
}
export async function hasPending() {
  return !!(
    (await changes.count()) ||
    (await patches.count()) ||
    Object.keys(localStorage).some((k) => k.startsWith("leaflow.pending."))
  );
}
export async function waitingHistory(id: string) {
  return config() && !!(await changes.get([id, "opened"]));
}
async function replay(token: number) {
  for (;;) {
    const batch = await changes.limit(50).toArray();
    if (!batch.length) break;
    assertLive(token);
    const reply = await fetchJSON<Pick<SyncPage, "states">>(
      "/library/offline-changes",
      batch,
    );
    await store.transaction("rw", changes, meta, async () => {
      for (const e of batch) {
        const key: [string, string] = [e.id, e.kind];
        if ((await changes.get(key))?.at === e.at) await changes.delete(key);
      }
      await applyStates(reply.states);
    });
  }
  const edits = await patches.toArray();
  if (edits.length) {
    const remote = await fetchJSON<Settings>("/settings");
    for (const e of edits) {
      assertLive(token);
      // An intervening edit on another device takes precedence for this field.
      if (
        JSON.stringify(remote.settings[e.tab]?.[e.field]) ===
        JSON.stringify(e.before)
      )
        await fetchJSON("/settings/" + e.tab, { [e.field]: e.value }, "PATCH");
      if ((await patches.get(e.key))?.at === e.at) await patches.delete(e.key);
    }
  }
}
async function picture(url: string, id: string, left: number, token: number) {
  const u = URL.parse(url);
  if (
    !u ||
    u.protocol !== "https:" ||
    u.origin === location.origin ||
    (await pictures.get(url))
  )
    return 0;
  const response = await fetch(url, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(6000),
  });
  if (
    !response.ok ||
    !/^image\/(jpeg|png|webp|gif|avif)/i.test(
      response.headers.get("content-type") || "",
    )
  )
    return 0;
  const limit = Math.min(left, 5 * 1048576);
  const reader = response.body?.getReader();
  if (!reader) return 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      return 0;
    }
    chunks.push(new Uint8Array(value));
  }
  assertLive(token);
  const cache = await caches.open(imageName);
  await cache.put(
    url,
    new Response(
      new Blob(chunks, { type: response.headers.get("content-type")! }),
    ),
  );
  if (!config() || generation !== token) {
    await cache.delete(url);
    return 0;
  }
  await pictures.put({ id, url, bytes: size });
  return size;
}
async function clean(policy: Policy, token: number, download: boolean) {
  assertLive(token);
  const ordered = (await meta.toArray()).sort(
    (a, b) =>
      Number(!!b.row.collections) - Number(!!a.row.collections) ||
      b.row.entries.publishedAt.localeCompare(a.row.entries.publishedAt),
  );
  const pinned = new Set(snapshots().map((s) => s.id));
  const waiting = new Set((await changes.toArray()).map((e) => e.id));
  const keep = new Set<string>(),
    wanted: Meta[] = [],
    dead: string[] = [];
  let left = policy.mb * 1048576,
    count = 0;
  for (const m of ordered) {
    const age = Date.now() - Date.parse(m.row.entries.publishedAt);
    const star = policy.stars && m.row.collections;
    if (
      !pinned.has(m.id) &&
      !waiting.has(m.id) &&
      ((age > 30 * day && !star) || left < m.bytes)
    ) {
      dead.push(m.id);
      continue;
    }
    left -= m.bytes;
    if (star || (age < policy.days * day && count++ < 1000)) wanted.push(m);
  }
  assertLive(token);
  await meta.bulkDelete(dead);
  await values.bulkDelete(dead.map((id) => "/library/progress/" + id));
  const available = new Map<string, number>();
  await bodies.orderBy("bytes").eachKey((n, c) => {
    available.set(String(c.primaryKey), Number(n));
  });
  const missing: Meta[] = [];
  for (const m of wanted) {
    const n = available.get(m.id);
    if (n !== undefined && n <= left) {
      keep.add(m.id);
      left -= n;
    } else if (n === undefined && download) missing.push(m);
  }
  await bodies.bulkDelete([...available.keys()].filter((id) => !keep.has(id)));
  for (let i = 0; i < missing.length && left > 0; i += 20) {
    assertLive(token);
    const ids = missing.slice(i, i + 20).map((m) => m.id);
    const page = await fetchJSON<TimelinePage>("/entries", {
      ids,
      limit: 20,
      withContent: true,
      order: "desc",
    });
    const found = new Set(page.data.map((r) => r.entries.id));
    const extra = ids.filter((id) => !found.has(id));
    if (extra.length)
      page.data.push(
        ...(
          await fetchJSON<TimelinePage>("/entries", {
            ids: extra,
            isCollection: true,
            limit: 20,
            withContent: true,
          })
        ).data,
      );
    const add: Body[] = [];
    for (const { entries: e } of page.data) {
      const b = { id: e.id, content: e.content || "", bytes: 0 };
      b.bytes = bytes(b);
      if (b.bytes > left) continue;
      left -= b.bytes;
      keep.add(b.id);
      add.push(b);
    }
    assertLive(token);
    await bodies.bulkPut(add);
  }
  const cache = await caches.open(imageName);
  for (const pic of await pictures.toArray()) {
    if (!policy.images || !keep.has(pic.id) || left < pic.bytes) {
      await cache.delete(pic.url);
      await pictures.delete(pic.url);
    } else left -= pic.bytes;
  }
  if (!download || !policy.images) return;
  let budget = 60;
  const deadline = Date.now() + 20000;
  for (const id of keep) {
    if (Date.now() > deadline || !navigator.onLine) return;
    const b = await bodies.get(id);
    if (!b) continue;
    const template = document.createElement("template");
    template.innerHTML = b.full || b.content;
    for (const img of template.content.querySelectorAll("img[src]")) {
      if (left <= 0 || budget <= 0 || Date.now() > deadline) return;
      const url = img.getAttribute("src")!;
      if (await pictures.get(url)) continue;
      budget--;
      left -= await picture(url, id, left, token).catch(() => 0);
    }
  }
}
async function sync(token: number, force: boolean) {
  const cfg = config();
  if (!cfg) return;
  if (!navigator.onLine) throw needNetwork();
  const pending = await hasPending();
  await replay(token);
  if (pending || force) window.dispatchEvent(new Event("leaflow-replayed"));
  const last = await get<number>("last");

  const bundle =
    document.querySelector<HTMLScriptElement>("script[type=module]")?.src ?? "";
  if (
    bundle !== (await get<string>("bundle")) ||
    !(await caches.has(shellName))
  ) {
    await saveShell();
    assertLive(token);
    await values.put(bundle, "bundle");
  }
  assertLive(token);
  if (
    !force &&
    !pending &&
    last &&
    Date.now() - last <
      Math.min(
        1440,
        Math.max(1, Number(localStorage.getItem("leaflow.syncMinutes")) || 15),
      ) *
        60000
  )
    return;
  for (const path of metaPaths) {
    const data = await fetchJSON<unknown>(path);
    assertLive(token);
    await values.put(
      path === "/settings" ? await mergePrefs(data as Settings) : data,
      path,
    );
  }
  const existing = new Map((await meta.toArray()).map((m) => [m.id, m]));
  const listed: OfflineIndex[] = [];
  let cursor = "";
  for (;;) {
    assertLive(token);
    const page = await fetchJSON<{ data: OfflineIndex[] }>(
      "/library/offline-index?stars=" + Number(cfg.stars) + "&after=" + cursor,
    );
    listed.push(...page.data);
    if (page.data.length < 1000) break;
    cursor = page.data[page.data.length - 1].id;
  }
  const live = new Set(listed.map((r) => r.id));
  const pinned = new Set([
    ...snapshots().map((s) => s.id),
    ...(await changes.toArray()).map((e) => e.id),
  ]);
  const gone = [...existing.keys()].filter(
    (id) => !live.has(id) && !pinned.has(id),
  );
  assertLive(token);
  await meta.bulkDelete(gone);
  await values.bulkDelete(gone.map((id) => "/library/progress/" + id));
  const changed = listed.filter(
    (i) => existing.get(i.id)?.revision !== i.revision,
  );
  for (const star of [false, true]) {
    const updates = changed.filter((i) => !!i.star === star);
    for (let i = 0; i < updates.length; i += 100) {
      assertLive(token);
      const ids = updates.slice(i, i + 100).map((i) => i.id);
      const page = await fetchJSON<TimelinePage>("/entries", {
        ids,
        limit: 100,
        isCollection: star,
        order: "desc",
      });
      await remember(page.data, token);
      await bodies.bulkDelete(
        ids.filter((id) => existing.get(id)?.revision !== undefined),
      );
    }
  }
  const waiting = new Set((await changes.toArray()).map((e) => e.id));
  const active = listed.filter((i) => !waiting.has(i.id));
  const dirty = active.filter((i) => {
    const m = existing.get(i.id);
    return (
      !m ||
      m.revision !== i.revision ||
      m.row.read !== !!i.seen ||
      m.row.collections?.createdAt !== (i.star ?? undefined) ||
      m.opened !== (i.opened ?? undefined)
    );
  });
  assertLive(token);
  await meta.bulkUpdate(
    dirty.map((i) => ({
      key: i.id,
      changes: {
        revision: i.revision,
        opened: i.opened ?? undefined,
        "row.read": !!i.seen,
        "row.collections": i.star ? { createdAt: i.star } : undefined,
      },
    })),
  );
  const progress = active.filter((i) => i.opened);
  await values.bulkPut(
    progress.map((i) => ({ value: i.progress ?? 0, at: i.progress_at ?? 0 })),
    progress.map((i) => "/library/progress/" + i.id),
  );
  await values.bulkDelete(
    active
      .filter((i) => !i.opened && existing.get(i.id)?.opened)
      .map((i) => "/library/progress/" + i.id),
  );
  await clean(cfg, token, true);
  assertLive(token);
  await values.put(Date.now(), "last");
}
let job: Promise<void> | undefined;
export function syncNow(force = true): Promise<void> {
  if (job) return force ? job.catch(() => {}).then(() => syncNow(true)) : job;
  const token = generation;
  const run = () => sync(token, force);
  job = (
    navigator.locks ? navigator.locks.request("leaflow-sync", run) : run()
  ).finally(() => {
    job = undefined;
    window.dispatchEvent(new Event("leaflow-stats"));
  });
  return job;
}
export async function configure(policy: Policy, automatic = false) {
  const token = generation;
  const cancelled = () =>
    token !== generation || (automatic && !!localStorage.getItem(disabled));
  const current = config();
  const owner =
    current?.owner ??
    (await fetchJSON<{ owner: string }>("/library/offline-owner")).owner;
  if (!current) {
    const initial = await Promise.all(metaPaths.map((path) => fetchJSON(path)));
    if (cancelled()) return;
    await saveShell();
    if (cancelled()) {
      await caches.delete(shellName);
      return;
    }
    await values.bulkPut(initial, metaPaths);
    await values.put(
      document.querySelector<HTMLScriptElement>("script[type=module]")?.src ??
        "",
      "bundle",
    );
  }
  if (cancelled()) return;
  if (!automatic) localStorage.removeItem(disabled);
  localStorage.setItem(preference, JSON.stringify({ ...policy, owner }));
  window.dispatchEvent(new Event("leaflow-stats"));
  if (navigator.onLine) await syncNow();
  else await clean(policy, generation, false);
}
export async function warmStart() {
  if (!config()) return;
  return {
    feeds: (await get<{ data: Feed[] }>("/subscriptions"))?.data,
    prefs: (await get<Settings>("/settings"))?.settings,
    counts: (await get<{ data: Record<string, number> }>("/reads"))?.data,
  };
}
