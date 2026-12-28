import { seed } from "./seed.mts";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { mf, db } from "./local.mts";
let pages = 0;
let mode = 0,
  conditional = false;
const fixture = http.createServer((r, res) => {
  if (r.url === "/favicon.ico") return res.end("<html>no icon</html>");
  if (r.url === "/home")
    return res.end(
      '<html><head><link rel="alternate" type="application/rss+xml" href="/demo.xml"></head></html>',
    );
  if (r.url === "/two") {
    pages++;
    return res.end(
      "<html><body><nav>noise</nav><article><h2>Full article</h2><p>" +
        "Readable text. ".repeat(10) +
        '</p><a href="/author" onclick="bad()">Writer</a><img src="/safe.png" onerror="bad()"><a href="javascript:alert(1)">link</a><script>bad()</script></article></body></html>',
    );
  }
  if (r.url === "/redirect") {
    res.writeHead(302, { Location: "http://127.0.0.1/x" });
    return res.end();
  }
  if (r.url === "/too-big") return res.end("x".repeat(5000001));
  if (r.url === "/large-ok")
    return res.end(
      '<feed xmlns="http://www.w3.org/2005/Atom"><title>Large</title><entry><id>big1</id><title>Big</title><summary>' +
        "a".repeat(1700000) +
        "</summary><updated>2025-02-03T00:00:00Z</updated></entry></feed>",
    );
  // Some feed providers (e.g. V2EX) challenge unidentified clients.
  if (
    (r.url === "/atom" || r.url === "/demo.xml") &&
    !r.headers["user-agent"]?.startsWith("Leaflow/")
  ) {
    res.writeHead(403, { "cf-mitigated": "challenge" });
    return res.end();
  }
  if (r.url === "/atom")
    return res.end(
      '<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><id>same</id><title>Two</title><link href="/two"/><link rel="enclosure" type="audio/mpeg" href="/track.mp3"/><updated>2025-02-03T00:00:00Z</updated></entry><entry><id>other</id><title>Three</title><updated>2025-02-03T00:00:00Z</updated></entry></feed>',
    );
  if (r.url === "/jobs")
    return res.end(
      '<rss version="2.0"><channel><title>Jobs</title><item><guid>job</guid><title>Two</title><description>Article for automation</description><link>https://example.org/jobs/1</link><enclosure url="/track.mp3" type="audio/mpeg"/></item></channel></rss>',
    );
  if (r.url === "/json")
    return res.end(
      JSON.stringify({
        title: "JSON",
        items: [
          {
            id: "same",
            title: "JSON article",
            attachments: [
              { url: "https://example.org/song.ogg", mime_type: "audio/ogg" },
              { url: "javascript:invalid" },
            ],
            content_html: "<script>bad()</script>Body",
          },
        ],
      }),
    );
  if (mode === 2) {
    res.statusCode = 503;
    return res.end();
  }
  if (r.headers["if-none-match"] === '"test"' && !mode) {
    conditional = true;
    res.statusCode = 304;
    return res.end();
  }
  res.setHeader("etag", '"test"');
  res.end(
    readFileSync("sample.xml", "utf8")
      .replace(
        "</item>",
        '<enclosure url="/movie.mp4" type="video/mp4"/></item>',
      )
      .replace(
        "</channel>",
        mode ? "<item><title>New item</title></item></channel>" : "</channel>",
      ),
  );
});
await new Promise<void>((resolve) =>
  fixture.listen(8792, "127.0.0.1", resolve),
);
let cookie = "";
async function call(
  path: string,
  method = "GET",
  data: unknown = undefined,
  status = 200,
  headers: Record<string, string> = {},
) {
  const r = await fetch("http://127.0.0.1:8787" + path, {
    method,
    headers: {
      origin: "http://localhost:2234",
      cookie,
      ...(method === "POST" && !(data instanceof FormData)
        ? { "content-type": "application/json" }
        : {}),
      ...headers,
    },
    body:
      data instanceof FormData || typeof data === "string"
        ? data
        : JSON.stringify(data),
  });
  const text = await r.text();
  assert.equal(r.status, status, path + " " + text.slice(0, 160));
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie")!.split(";")[0];
  return text.startsWith("{") && !text.trim().includes("\n")
    ? JSON.parse(text)
    : text;
}
const login = () =>
  call("/better-auth/sign-in/email", "POST", {
    email: "reader@example.org",
    password: "local-test-only-123",
  });
const follow = (url: string) =>
  call("/subscriptions", "POST", { url, category: "News" });
const entries = async (b: object = {}) =>
  (await call("/entries", "POST", b)).data;
const tick = async () => {
  const worker = await mf.getWorker();
  await worker.scheduled({
    cron: "* * * * *",
    scheduledTime: new Date(Math.floor(Date.now() / 3600000) * 3600000),
  });
};
try {
  await call("/subscriptions", "GET", undefined, 401);
  await call("/library/provider", "GET", undefined, 401);
  await call("/better-auth/sign-up/email", "POST", {}, 404);
  for (const path of [
    "/settings",
    "/reading-history",
    "/site-icon?domain=example.org",
  ])
    await call(path, "GET", undefined, 401);
  await call(
    "/better-auth/sign-in/email",
    "POST",
    { email: "stranger@example.org", password: "not-the-owner-123" },
    401,
  );
  assert.equal(
    await db.prepare("SELECT email FROM user").first("email"),
    "reader@example.org",
  );
  await login();
  await call("/subscriptions", "POST", {}, 403, {
    origin: "https://evil.invalid",
  });
  for (const url of [
    "file:///test",
    "http://127.0.0.1",
    "https://example.org/redirect",
    "https://example.org/too-big",
  ])
    await call("/subscriptions", "POST", { url }, 400);
  console.log("PASS auth, invalid origins, URL and size limits");
  const url = "https://example.org/demo.xml";
  const direct = await call("/library/discover", "POST", {
    url: "https://example.org/atom",
  });
  assert.equal(direct.title, "Atom");
  const { feed } = await follow(url);
  assert.equal((await follow(url)).feed.id, feed.id);
  const automationPath = "/library/automation";
  const original = await call(automationPath);
  const action = {
    id: "test",
    enabled: true,
    name: "Tag audio",
    feeds: [],
    match: "all",
    conditions: [
      { field: "title", op: "regex", value: "^twO$" },
      { field: "type", op: "equals", value: "audio" },
    ],
    tags: ["audio"],
    actions: [],
    webhook: "",
    language: "zh-CN",
  };
  const updated = { ...original, minutes: 1, rules: [action] };
  await call(automationPath, "PUT", updated);
  await call(automationPath, "PUT", updated, 409);
  const atom = (await follow("rsshub://atom")).feed;
  assert.equal((await entries({ query: "#audio" })).length, 1);
  await call("/feeds/refresh?id=" + atom.id);
  const matched = await call(automationPath);
  assert.equal(matched.logs.length, 1);
  const preview = await call(automationPath + "/preview", "POST", {
    rule: { ...action, actions: ["hide"] },
  });
  assert.equal(preview.hits.length, 1);
  assert.equal((await entries({ query: "#audio" })).length, 1);
  await call(automationPath + "/preview", "POST", {
    rule: { ...action, actions: ["hide"] },
    ids: [preview.hits[0].id],
  });
  assert.equal((await entries({ query: "#audio" })).length, 0);
  await call(automationPath + "/show", "POST", { id: preview.hits[0].id });
  await call(automationPath + "/interval", "PUT", {
    ids: [atom.id],
    minutes: 1,
  });
  assert.equal(
    await db
      .prepare("SELECT minutes FROM feeds WHERE id=?")
      .bind(atom.id)
      .first("minutes"),
    1,
  );
  await call(automationPath + "/interval", "PUT", {
    ids: [atom.id],
    minutes: null,
  });
  await call(automationPath, "PUT", {
    ...matched,
    rules: [{ ...action, webhook: "https://example.org/secret-key" }],
  });
  const safeSettings = await call("/library/backup/settings");
  assert.equal(safeSettings.automation.rules[0].enabled, false);
  assert.equal(safeSettings.automation.rules[0].webhook, "");
  await call(automationPath, "PUT", {
    ...original,
    revision: matched.revision + 1,
  });
  console.log(
    "PASS action preview, new-only matching, hidden recovery, redaction, batch frequency and revision checks",
  );
  await follow("https://example.org/json");
  assert.equal((await entries({})).length, 4);
  assert.ok(
    !(await entries({ withContent: true })).some(
      (r: { entries: { content: string } }) =>
        r.entries.content.includes("<script>"),
    ),
  );
  const item = (await entries({ feedId: atom.id })).find(
    (x: { entries: { title: string } }) => x.entries.title === "Two",
  ).entries;
  assert.deepEqual(
    (await entries({ query: "JSON article" }))[0].entries.attachments,
    [{ url: "https://example.org/song.ogg", type: "audio/ogg" }],
  );
  assert.equal(
    (await entries({ feedId: feed.id }))[0].entries.attachments[0].type,
    "video/mp4",
  );
  const jsonRow = (await entries({ query: "JSON article" }))[0].entries;
  await db
    .prepare("UPDATE items SET url=? WHERE id=?")
    .bind(item.url, jsonRow.id)
    .run();
  assert.equal((await entries({ dedup: true })).length, 3);
  await db
    .prepare("UPDATE items SET url=? WHERE id=?")
    .bind(jsonRow.url, jsonRow.id)
    .run();
  assert.equal(item.attachments[0].type, "audio/mpeg");
  assert.ok(item.attachments[0].url.endsWith("/track.mp3"));
  assert.equal(
    (await entries({ query: "Body", field: "content", ids: [jsonRow.id] }))
      .length,
    1,
  );
  assert.equal(
    (await entries({ query: "TWO", field: "title", feedId: atom.id })).length,
    1,
  );
  assert.equal(
    (await entries({ toDate: "2025-02-02T00:00:00Z", feedId: atom.id })).length,
    0,
  );
  await call("/library/rules/" + atom.id, "PUT", {
    paused: true,
    pinned: true,
    exclude: ["two"],
  });
  assert.equal((await entries({ feedId: atom.id })).length, 1);
  assert.equal((await call("/reads")).data[atom.id], 1);
  await call("/library/rules/" + atom.id, "PUT", {});
  const batch = await call("/reads/all", "POST", { ids: [item.id] });
  assert.equal(batch.data.read[atom.id], 1);
  const rest = await call("/reads/all", "POST", { feedId: atom.id });
  assert.equal(rest.data.read[atom.id], 1);
  await call("/reads/undo", "POST", { undo: rest.data.undo });
  assert.equal(
    (await entries({ feedId: atom.id, read: true }))[0].entries.id,
    item.id,
  );
  await call("/reads/undo", "POST", { undo: batch.data.undo });
  assert.equal((await call("/reads")).data[atom.id], 2);
  console.log(
    "PASS enclosure, scoped filters, feed rules and independent undo",
  );
  await call("/settings/general", "PATCH", { hoverMarkUnread: true });
  await call("/settings", "PATCH", {
    tab: "general",
    payload: { scrollMarkUnread: false },
  });
  await call("/settings/appearance", "PATCH", { wideMode: true });
  await call("/settings/unknown", "PATCH", {}, 400);
  const prefs = await call("/settings");
  assert.deepEqual(prefs.settings.general, {
    hoverMarkUnread: true,
    scrollMarkUnread: false,
  });
  assert.ok(
    prefs.settings.appearance.wideMode && Date.parse(prefs.updated.general),
  );
  await call("/site-icon?domain=localhost", "GET", undefined, 400);
  await call("/site-icon?domain=unknown.org", "GET", undefined, 204);
  assert.match(await call("/site-icon?domain=example.org"), /^<svg/);
  await call("/reads", "POST", { entryIds: [item.id] });
  assert.equal((await call("/reading-history")).data.length, 0);
  await call("/reads", "DELETE", { entryId: item.id });
  for (let i = 0; i < 2; i++)
    await call("/reading-history", "POST", { entryId: item.id });
  assert.equal((await call("/reading-history")).data.length, 1);
  assert.equal(
    (await call("/entries/read-histories/" + item.id)).data.total,
    1,
  );
  await call("/library/progress/" + item.id, "PUT", { value: 0.42 });
  assert.equal((await call("/library/progress/" + item.id)).value, 0.42);
  await call("/library/progress/" + item.id, "PUT", { value: 0.2, at: 1 });
  assert.equal((await call("/library/progress/" + item.id)).value, 0.42);
  await call("/library/progress/" + item.id, "PUT", { value: 1.1 }, 400);
  await call("/reading-history", "DELETE");
  assert.equal((await call("/reading-history")).data.length, 0);
  console.log(
    "PASS preferences, icon fallback, history separate from read flags",
  );
  await call("/subscriptions/batch", "PATCH", {
    feedIds: [feed.id, atom.id],
    category: "Library",
    view: 0,
  });
  assert.equal(
    (await call("/library/feeds")).data.filter(
      (x: { category: string }) => x.category === "Library",
    ).length,
    2,
  );
  await call("/subscriptions/batch", "PATCH", {
    feedIds: [feed.id],
    category: "News",
  });
  const found = await call("/library/discover", "POST", {
    url: "https://example.org/home",
  });
  assert.equal(found.url, url);
  assert.equal((await follow("https://example.org/home")).feed.id, feed.id);
  assert.equal((await call("/library/search?q=Worker")).data.length, 1);
  assert.equal((await call("/library/search?q=D1")).data.length, 1);
  const options = { oldest: 1, days: 0, keep_unread: 1 };
  await call("/library/options", "PATCH", options);
  const ascending = await entries({});
  assert.ok(
    ascending.every(
      (x: { entries: { publishedAt: string } }, i: number) =>
        !i || x.entries.publishedAt >= ascending[i - 1].entries.publishedAt,
    ),
  );
  await call("/library/options", "PATCH", { ...options, oldest: 0 });
  console.log(
    "PASS RSS auto discovery, FTS5 body and short query, batch and oldest first",
  );
  const urlFull = "/entries/readability?id=" + item.id;
  const full = (await call(urlFull)).data.content;
  assert.match(full, /<h2>Full article/);
  assert.match(full, /https:\/\/example.org\/safe.png/);
  assert.match(full, /https:\/\/example.org\/author/);
  assert.doesNotMatch(full, /noise|bad|javascript:|onerror|onclick/);
  assert.equal((await call(urlFull)).data.content, full);
  assert.equal(pages, 1);
  await db
    .prepare("UPDATE items SET content='Edited' WHERE id=?")
    .bind(item.id)
    .run();
  await call(urlFull);
  assert.equal(pages, 2);
  assert.equal((await call("/ai/summary?id=" + item.id)).data, "");
  await call(
    "/ai/translation/batch",
    "POST",
    { ids: [item.id], language: "zh-CN", fields: "title" },
    503,
  );
  console.log(
    "PASS full article, relative URLs, rich text filtering, cache invalidation and AI disabled",
  );
  const providerPath = "/library/provider";
  const byok = {
    enabled: true,
    endpoint: "https://example.org/v1",
    model: "test-model",
  };
  const custom = { "X-Leaflow-BYOK": "1" };
  const token = "mock-provider-token";
  await call(providerPath, "POST", byok, 400);
  await call(
    providerPath,
    "POST",
    { ...byok, key: token, endpoint: "http://localhost" },
    400,
    custom,
  );
  await call(
    providerPath,
    "POST",
    { ...byok, key: token, endpoint: "https://example.org/redirect" },
    502,
    custom,
  );
  await call(providerPath, "POST", { ...byok, key: token }, 200, custom);
  assert.deepEqual(await call(providerPath), {
    ...byok,
    configured: true,
    workersModel: "",
    defaultModel: "",
    fallback: false,
  });
  await call(
    providerPath,
    "POST",
    { enabled: false, workersModel: "@cf/unknown" },
    400,
    custom,
  );
  assert.equal((await call(providerPath)).enabled, true);
  const beforeJobs = await call(automationPath);
  const background = {
    ...action,
    actions: ["classify", "summary", "translate", "read", "star"],
    webhook: "https://example.org/hook",
  };
  await call(automationPath, "PUT", {
    ...beforeJobs,
    rules: [
      background,
      { ...action, id: "retry", webhook: "https://example.org/fail-hook" },
    ],
  });
  const jobFeed = (await follow("https://example.org/jobs")).feed;
  await tick();
  await tick();
  const jobs = await db
    .prepare(
      "SELECT rule,kind,state,attempts,error FROM automation_log WHERE entry IN(SELECT id FROM items WHERE feed=?) AND kind!='local'",
    )
    .bind(jobFeed.id)
    .all();
  assert.equal(
    jobs.results.filter((j) => j.state === "done").length,
    4,
    JSON.stringify(jobs.results),
  );
  assert.equal(
    jobs.results.filter(
      (j) =>
        j.state === "pending" &&
        j.attempts === 1 &&
        j.error === "HTTP 503" &&
        j.rule === "retry",
    ).length,
    1,
  );
  const article = (
    await entries({ feedId: jobFeed.id, query: "#test-model response" })
  )[0];
  assert.ok(article.read && article.collections);
  await call(automationPath, "PUT", {
    ...beforeJobs,
    revision: beforeJobs.revision + 1,
  });
  assert.equal(
    await db
      .prepare("SELECT count(*) n FROM automation_log WHERE state='pending'")
      .first("n"),
    0,
  );
  await db.prepare("DELETE FROM feeds WHERE id=?").bind(jobFeed.id).run();
  console.log("PASS queued AI, webhook delivery, retry and cancellation");
  const baseRules = await call(automationPath);
  const more = {
    ...action,
    id: "nested",
    conditions: [
      { field: "title", op: "equals", value: "absent" },
      { group: 1, field: "mediaCount", op: "gt", value: "0" },
      { group: 1, field: "feedUrl", op: "contains", value: "/jobs" },
    ],
    rewrites: [
      { from: "Two", to: "Updated" },
      { from: "Article", to: "<img onerror=x>" },
    ],
    actions: ["original", "notify"],
    webhook: "https://example.org/extended1",
    webhooks: ["https://example.org/extended2"],
    extended: true,
    tags: ["matched"],
  };
  const statusRule = {
    ...action,
    id: "onstar",
    conditions: [{ field: "status", op: "equals", value: "collected" }],
    actions: ["read"],
    tags: ["later"],
  };
  await call(automationPath, "PUT", {
    ...baseRules,
    rules: [more, statusRule],
  });
  const testDevice = {
    endpoint: "https://fcm.googleapis.com/mock",
    keys: {
      p256dh: (await call(automationPath + "/push")).key,
      auth: Buffer.alloc(16, 1).toString("base64url"),
    },
  };
  await call(automationPath + "/push", "POST", testDevice);
  const scoped = (await follow("https://example.org/jobs")).feed;
  const hit = (await entries({ feedId: scoped.id, withContent: true }))[0]
    .entries;
  assert.equal(hit.title, "Updated");
  assert.ok(
    hit.original &&
      hit.content.includes("&lt;img") &&
      !hit.content.includes("<img"),
  );
  assert.deepEqual(hit.categories, ["matched"]);
  await call("/collections", "POST", { entryId: hit.id });
  await tick();
  const after = (await entries({ feedId: scoped.id }))[0];
  assert.ok(after.read && after.entries.categories.includes("later"));
  const deliveries = await db
    .prepare(
      "SELECT kind,state,error FROM automation_log WHERE entry=? AND kind!='local'",
    )
    .bind(hit.id)
    .all();
  assert.equal(deliveries.results.length, 3);
  assert.ok(
    deliveries.results.every((j) => j.state === "done"),
    JSON.stringify(deliveries.results),
  );
  await call(automationPath + "/push", "DELETE", {
    endpoint: testDevice.endpoint,
  });
  assert.equal((await call(automationPath + "/push")).key.length, 87);
  await call(automationPath, "PUT", {
    ...baseRules,
    revision: baseRules.revision + 1,
  });
  await db.prepare("DELETE FROM feeds WHERE id=?").bind(scoped.id).run();
  console.log(
    "PASS grouped rules, safe rewriting, original navigation, status trigger and push key",
  );
  assert.ok(
    !JSON.stringify(
      await db.prepare("SELECT * FROM ai_provider").first(),
    ).includes(token),
  );
  assert.ok(
    !JSON.stringify(await call("/library/backup/settings")).includes(token),
  );
  await call(
    providerPath,
    "POST",
    { ...byok, endpoint: "https://other.example.org/v1" },
    400,
    custom,
  );
  await call(providerPath, "POST", { ...byok, model: "bad" }, 502, custom);
  assert.match(
    (await call("/ai/summary?id=" + item.id)).data,
    /test-model response/,
  );
  assert.match(
    JSON.stringify(
      await call("/ai/reader", "POST", { id: item.id, summary: false }),
    ),
    /test-model response/,
  );
  await call(
    providerPath,
    "POST",
    { ...byok, model: "new-model" },
    200,
    custom,
  );
  assert.match(
    (await call("/ai/summary?id=" + item.id)).data,
    /new-model response/,
  );
  assert.match(
    JSON.stringify(
      await call("/ai/translation/batch", "POST", {
        ids: [item.id],
        language: "en",
        fields: "title",
      }),
    ),
    /new-model response/,
  );
  await call(providerPath, "POST", { enabled: false }, 200, custom);
  assert.equal((await call("/ai/summary?id=" + item.id)).data, "");
  await call(providerPath, "DELETE", undefined, 200, custom);
  assert.equal((await call(providerPath)).configured, false);
  console.log(
    "PASS BYOK encryption, endpoint binding, probe, rotation, model cache, translation and deletion",
  );
  const first = await call("/entries", "POST", { feedId: atom.id, limit: 1 });
  const second = await entries({
    feedId: atom.id,
    limit: 1,
    publishedAfter: first.nextCursor,
  });
  assert.equal(second.length, 1);
  assert.notEqual(first.data[0].entries.id, second[0].entries.id);
  await call("/categories", "PATCH", {
    feedIdList: [atom.id],
    category: "Tech",
  });
  assert.deepEqual((await call("/categories")).data.sort(), ["News", "Tech"]);
  await call("/reads/all", "POST", { feedId: atom.id });
  assert.equal((await call("/reads")).data[atom.id], 0);
  console.log(
    "PASS three formats, RSSHub, duplicate subscriptions, tied timestamps, groups and scoped reads",
  );
  const entryId = (await entries({ feedId: feed.id }))[0].entries.id;
  await call("/collections", "POST", { entryId });
  await call("/reads", "POST", { entryId });
  const refresh = () => call("/feeds/refresh?id=" + feed.id);
  await refresh();
  assert.ok(conditional);
  mode = 1;
  await refresh();
  assert.equal((await entries({ feedId: feed.id })).length, 2);
  assert.equal((await entries({ isCollection: true }))[0].read, true);
  mode = 2;
  await db.prepare("UPDATE feeds SET next=0 WHERE id=?").bind(feed.id).run();
  await tick();
  const runs = (await call("/status/refresh")).data;
  assert.equal(runs[0].attempted, 1);
  assert.equal(runs[0].succeeded, 0);
  const failed = await db
    .prepare("SELECT failures,next FROM feeds WHERE id=?")
    .bind(feed.id)
    .first<{ failures: number; next: number }>();
  assert.ok(failed);
  assert.equal(failed.failures, 1);
  assert.ok(failed.next > Date.now());
  mode = 0;
  console.log("PASS ETag, deduplication, state preservation and cron backoff");
  const xml =
    '<opml><body><outline text="A &amp; B"><outline text="Imported" xmlUrl="https://example.org/extra"/><outline xmlUrl="http://localhost/"/></outline></body></opml>';
  const form = new FormData();
  form.append("file", new Blob([xml]), "reader.opml");
  assert.equal(
    (await call("/subscriptions/parse-opml", "POST", xml)).data.subscriptions
      .length,
    2,
  );
  const imported = (await call("/subscriptions/import", "POST", form)).data;
  assert.equal(imported.successfulItems.length, 1);
  assert.equal(imported.parsedErrorItems.length, 1);
  await tick();
  assert.equal((await entries({})).length, 6);
  const exported = await call("/subscriptions/export");
  assert.ok(exported.includes("A &amp; B"));
  assert.equal(
    (await call("/subscriptions/parse-opml", "POST", exported)).data
      .subscriptions.length,
    4,
  );
  await call("/subscriptions", "DELETE", { feedIdList: [feed.id] });
  assert.equal((await entries({ feedId: feed.id })).length, 0);
  assert.equal((await entries({ isCollection: true })).length, 1);
  console.log(
    "PASS OPML import, cron fetch, round trip, unsubscribe keeps stars",
  );
  await tick();
  const history = (await call("/status/refresh")).data;
  assert.equal(history.length, 2);
  assert.ok(history.every((r: { attempted: number }) => r.attempted > 0));
  console.log(
    "PASS three scheduled cycles skip idle writes",
    history.map((r: { attempted: number; succeeded: number }) => [
      r.attempted,
      r.succeeded,
    ]),
  );
  const rsshubRowId = "100000000000000999";
  await db
    .prepare(
      "INSERT INTO feeds(id,url,title,siteUrl,created,next,failures,error) VALUES (?,?,?,?,?,9999999999999,3,'Feed HTTP 403')",
    )
    .bind(
      rsshubRowId,
      "https://rsshub.app/atom",
      "RSSHub Atom",
      "https://rsshub.app/atom",
      new Date().toISOString(),
    )
    .run();
  await call("/library/hub", "PUT", { base: "http://localhost" }, 400);
  await call("/library/hub", "PUT", { base: "https://example.org/" });
  assert.equal((await call("/library/hub")).base, "https://example.org");
  assert.equal(
    await db
      .prepare("SELECT next FROM feeds WHERE id=?")
      .bind(rsshubRowId)
      .first("next"),
    0,
  );
  await call("/feeds/refresh?id=" + rsshubRowId);
  const rewritten = await db
    .prepare("SELECT url,fetch_url,failures,error FROM feeds WHERE id=?")
    .bind(rsshubRowId)
    .first<{
      url: string;
      fetch_url: string | null;
      failures: number;
      error: string | null;
    }>();
  assert.deepEqual(rewritten, {
    url: "https://rsshub.app/atom",
    fetch_url: null,
    failures: 0,
    error: null,
  });
  await db.prepare("DELETE FROM feeds WHERE id=?").bind(rsshubRowId).run();
  const largeFeed = (await follow("https://example.org/large-ok")).feed;
  assert.equal(largeFeed.title, "Large");
  await db
    .prepare("UPDATE feeds SET fetch_url=? WHERE id=?")
    .bind("https://example.org/too-big", largeFeed.id)
    .run();
  await call("/feeds/refresh?id=" + largeFeed.id, "GET", undefined, 502);
  assert.equal(
    await db
      .prepare("SELECT error FROM feeds WHERE id=?")
      .bind(largeFeed.id)
      .first("error"),
    "订阅源体积超限",
  );
  await db.prepare("DELETE FROM feeds WHERE id=?").bind(largeFeed.id).run();
  const repair = { id: atom.id, url: "https://example.org/atom", apply: false };
  await call("/library/repair", "POST", repair);
  await call(
    "/library/repair",
    "POST",
    { ...repair, url: "https://example.org/redirect", apply: true },
    400,
  );
  assert.equal(
    (await call("/library/feeds")).data.find(
      (f: { id: string }) => f.id === atom.id,
    ).fetch_url,
    null,
  );
  await call("/library/repair", "POST", { ...repair, apply: true });
  const live = await call("/library/sync", "POST", {
    ids: [item.id],
    since: new Date(0).toISOString(),
    feedId: atom.id,
  });
  assert.equal(live.added, 2);
  assert.equal(live.states[0].id, item.id);
  await call("/library/sync", "POST", { ids: [1], since: "no" }, 400);
  await db
    .prepare("UPDATE feeds SET lease=?,next=0 WHERE id=?")
    .bind(Date.now() + 300000, atom.id)
    .run();
  await call("/feeds/refresh?id=" + atom.id, "GET", undefined, 409);
  await tick();
  assert.equal(
    await db
      .prepare("SELECT next FROM feeds WHERE id=?")
      .bind(atom.id)
      .first("next"),
    0,
  );
  await db.prepare("UPDATE feeds SET lease=0 WHERE id=?").bind(atom.id).run();
  console.log(
    "PASS source repair, validation, refresh lease and incremental sync",
  );
  const repaired = await call("/library/repair", "POST", {
    id: atom.id,
    url: "https://example.org/atom?new=1",
    apply: true,
  });
  assert.ok(repaired.ok);
  assert.ok((await call("/subscriptions/export")).includes("/atom?new=1"));
  await db.prepare("UPDATE feeds SET queued=1 WHERE id=?").bind(atom.id).run();
  await call("/library/refresh", "POST", { start: true, feedIds: [] }, 400);
  await call("/library/refresh", "POST", { start: true, feedIds: [feed.id] });
  assert.equal(
    await db
      .prepare("SELECT queued FROM feeds WHERE id=?")
      .bind(atom.id)
      .first("queued"),
    1,
  );
  console.log("PASS scoped refresh preserves other pending feeds");
  const queued = await call("/library/refresh", "POST", { start: true });
  assert.equal(queued.remaining, 0);
  const backup: Record<string, unknown[]> = {};
  for (const key of ["feeds", "items", "settings"]) {
    const chunk = await call("/library/backup/" + key);
    backup[key] = chunk.data || chunk;
  }
  await db.exec("DELETE FROM feeds");
  assert.equal((await call("/library/search?q=Worker")).data.length, 0);
  for (let pass = 0; pass < 2; pass++)
    for (const key of ["feeds", "items", "settings"])
      await call("/library/restore/" + key, "POST", { data: backup[key] });
  assert.equal((await entries({ isCollection: true })).length, 1);
  assert.equal(
    (await call("/library/backup/items")).data.length,
    backup.items.length,
  );
  assert.equal(
    await db
      .prepare("SELECT fetch_url FROM feeds WHERE id=?")
      .bind(atom.id)
      .first("fetch_url"),
    "https://example.org/atom?new=1",
  );
  await db.exec("UPDATE items SET inserted='2020-01-01T00:00:00.000Z'");
  await tick();
  assert.equal(
    (await call("/library/backup/items")).data.length,
    backup.items.length,
  );
  await call("/library/options", "PATCH", {
    days: 30,
    keep_unread: 1,
    oldest: 0,
  });
  await tick();
  const kept: { seen: number; star: string | null }[] = (
    await call("/library/backup/items")
  ).data;
  assert.ok(
    kept.length < backup.items.length &&
      kept.some((x) => !x.seen) &&
      kept.some((x) => x.star),
  );
  assert.ok(kept.every((x) => !x.seen || x.star));
  console.log(
    "PASS refresh all, backup round trip, idempotent restore, retention defaults and exemptions",
  );
  const old = cookie;
  await call("/better-auth/sign-out", "POST", {});
  cookie = old;
  await call("/subscriptions", "GET", undefined, 401);
  await call("/library/provider", "GET", undefined, 401);
  await login();
  await db.exec("UPDATE session SET expiresAt='2000-01-01T00:00:00.000Z'");
  await call("/subscriptions", "GET", undefined, 401);
  await call("/library/provider", "GET", undefined, 401);
  console.log("PASS revoked and expired sessions");
  await login();
  await db.exec(
    await seed("reader@example.org", "updated-test-only-987", true),
  );
  await call("/subscriptions", "GET", undefined, 401);
  await call("/library/provider", "GET", undefined, 401);
  await call(
    "/better-auth/sign-in/email",
    "POST",
    { email: "reader@example.org", password: "local-test-only-123" },
    401,
  );
  await call("/better-auth/sign-in/email", "POST", {
    email: "reader@example.org",
    password: "updated-test-only-987",
  });
  await call("/subscriptions");
  console.log(
    "PASS password rotation revokes existing sessions and preserves account",
  );
  const newPassword = crypto.randomUUID().slice(0, 9);
  await call(
    "/library/password",
    "POST",
    {
      currentPassword: "updated-test-only-987",
      newPassword: newPassword.slice(1),
    },
    400,
  );
  await call(
    "/library/password",
    "POST",
    { currentPassword: "wrong", newPassword },
    400,
  );
  await call("/library/password", "POST", {
    currentPassword: "updated-test-only-987",
    newPassword,
  });
  await call("/subscriptions", "GET", undefined, 401);
  await call("/library/provider", "GET", undefined, 401);
  await call("/better-auth/sign-in/email", "POST", {
    email: "reader@example.org",
    password: newPassword,
  });
  console.log("PASS change password, wrong password rejection and logout");
} finally {
  fixture.close();
  await mf.dispose();
}
