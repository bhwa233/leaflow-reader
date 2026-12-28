import assert from "node:assert/strict";
import { Hono } from "hono";
import { contentRoutes } from "./content.ts";
import { mf, db } from "./local.mts";
const app = new Hono<import("./types.ts").Runtime>();
contentRoutes(app);
let calls = 0;
let expectedModel = "mock";
import type { Bindings } from "./types.ts";
const env: Bindings = {
  DB: db,
  AI_MODEL: "mock",
  AI: {
    run: async (model, input) => {
      calls++;
      assert.equal(model, expectedModel);
      assert.equal(input.messages.length, 2);
      return { response: '测试输出 <img onerror="bad">' };
    },
  },
};
try {
  await db.exec(
    "INSERT INTO feeds(id,url,title,created) VALUES ('1','https://example.org','Demo','2026-01-01'); INSERT INTO items(id,feed,guid,title,content,published,inserted) VALUES ('2','1','test','Title','<p>Text</p>','2026-01-01','2026-01-01');",
  );
  for (let i = 0; i < 2; i++) {
    const r = await app.request("/ai/summary?id=2&language=zh-CN", {}, env);
    assert.match(
      ((await r.json()) as { data: string }).data,
      /测试输出 &lt;img/,
    );
  }
  assert.equal(calls, 1);
  for (const workersModel of ["@cf/zai-org/glm-4.7-flash", ""]) {
    const saved = await app.request(
      "/library/provider",
      {
        method: "POST",
        headers: { "X-Leaflow-BYOK": "1" },
        body: JSON.stringify({ enabled: false, workersModel }),
      },
      env,
    );
    assert.equal(saved.status, 200);
    expectedModel = workersModel || "mock";
    const summary = await app.request(
      "/ai/summary?id=2&language=zh-CN",
      {},
      env,
    );
    assert.equal(summary.status, 200);
  }
  assert.equal(calls, 2);
  const model = "@cf/zai-org/glm-4.7-flash";
  const tested = await app.request(
    "/library/provider/test",
    {
      method: "POST",
      headers: { "X-Leaflow-BYOK": "1" },
      body: JSON.stringify({ workersModel: model }),
    },
    {
      ...env,
      AI: { run: async (id) => ({ response: id === model ? "OK" : "" }) },
    },
  );
  assert.equal(tested.status, 200);
  assert.equal(
    await db.prepare("SELECT model FROM workers_ai").first("model"),
    "",
  );
  const attempts: string[] = [];
  const failover = {
    ...env,
    AI: {
      run: async (id: string) => {
        attempts.push(id);
        return { response: id === "mock" ? "fallback" : "" };
      },
    },
  };
  await db
    .prepare("UPDATE workers_ai SET model=?,fallback=1")
    .bind(model)
    .run();
  const failedOver = await app.request(
    "/ai/summary?id=2&language=ja",
    {},
    failover,
  );
  assert.equal(
    ((await failedOver.json()) as { data: string }).data,
    "fallback",
  );
  assert.deepEqual(attempts, [model, "mock"]);
  await db.exec("UPDATE workers_ai SET fallback=0");
  assert.equal(
    (await app.request("/ai/summary?id=2&language=ja", {}, failover)).status,
    502,
  );
  await db.exec("UPDATE workers_ai SET model=''");
  const r = await app.request(
    "/ai/translation/batch",
    {
      method: "POST",
      body: JSON.stringify({
        ids: ["2"],
        fields: "title,content",
        language: "zh-CN",
      }),
    },
    env,
  );
  assert.match(r.headers.get("Content-Type") ?? "", /ndjson/);
  const row = JSON.parse(await r.text());
  assert.equal(row.id, "2");
  assert.deepEqual(Object.keys(row.data), ["title", "content"]);
  assert.equal(calls, 4);
  await db
    .prepare("UPDATE items SET content=? WHERE id='2'")
    .bind("<p>One <b>sentence</b>.</p><p>Two.</p>")
    .run();
  const paired = await app.request(
    "/ai/reader",
    { method: "POST", body: JSON.stringify({ id: "2" }) },
    env,
  );
  const output = (await paired.text())
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.equal(output[0].field, "title");
  assert.deepEqual(
    output.slice(1, -1).map((part) => part.source),
    ["One sentence.", "Two."],
  );
  assert(output.at(-1).done);
  console.log("PASS paragraph alignment when a provider merges paragraphs");
  const long = "Cloudflare provides services. ".repeat(250);
  await db.prepare("UPDATE items SET content=? WHERE id='2'").bind(long).run();
  const stream = async () => {
    const response = await app.request(
      "/ai/reader",
      { method: "POST", body: JSON.stringify({ id: "2", language: "zh-CN" }) },
      env,
    );
    const lines = (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.ok(lines.at(-1).done);
    const parts = lines.slice(1, -1);
    assert.ok(parts.length >= 3);
    assert.equal(parts.map((x) => x.source).join(" "), long.trim());
    assert.ok(parts.every((p) => p.source.length <= 2800));
  };
  await stream();
  const used = calls;
  await stream();
  assert.equal(calls, used);
  await db
    .prepare("UPDATE items SET content=?,description=? WHERE id='2'")
    .bind("<p> </p>", "A feed excerpt.")
    .run();
  const excerpt = await app.request("/ai/summary?id=2&language=zh-CN", {}, env);
  assert.match(
    ((await excerpt.json()) as { data: string }).data,
    /仅根据订阅简介/,
  );
  const beforeFallback = calls;
  const page = await app.request("/entries/readability?id=2", {}, env);
  assert.match(
    ((await page.json()) as { data: { content: string } }).data.content,
    /A feed excerpt/,
  );
  const fallback = await app.request(
    "/ai/summary?id=2&target=readabilityContent&language=zh-CN",
    {},
    env,
  );
  assert.match(
    ((await fallback.json()) as { data: string }).data,
    /仅根据订阅简介/,
  );
  assert.equal(calls, beforeFallback);
  console.log("PASS unavailable original page keeps cached excerpt summary");
  const translation = await app.request(
    "/ai/reader",
    { method: "POST", body: JSON.stringify({ id: "2" }) },
    env,
  );
  const lines = (await translation.text())
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  assert.equal(lines[1].source, "A feed excerpt.");
  assert.equal(lines[1].excerpt, true);
  console.log(
    "PASS missing body summary and translation use labeled feed excerpt",
  );
  console.log("PASS long article, streamed chunks, cached repeat");
  console.log(
    "PASS simulated AI binding, escaped output, D1 cache, NDJSON translation",
  );
} finally {
  await mf.dispose();
}
