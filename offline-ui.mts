import { chromium } from "playwright-core";
import { mf, db } from "./local.mts";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const upstream = "http://127.0.0.1:8787";
let translations = 0;
const server = createServer(async (req, res) => {
  const path = new URL(req.url!, upstream).pathname;
  const file =
    path === "/"
      ? "index.html"
      : path === "/offline"
        ? "offline.html"
        : path.slice(1);
  if (
    /^(index\.html|offline\.html|[\w-]+\.(js|css|webmanifest|png)|assets\/\w+\.png)$/.test(
      file,
    )
  ) {
    res.setHeader(
      "Content-Type",
      file.endsWith(".js")
        ? "application/javascript"
        : file.endsWith(".css")
          ? "text/css"
          : file.endsWith(".png")
            ? "image/png"
            : "text/html; charset=utf-8",
    );
    res.setHeader("Vary", "Origin");
    res.end(readFileSync(".ui-test/" + file));
    return;
  }
  if (path === "/ai/reader") {
    res.setHeader("Content-Type", "application/x-ndjson");
    let body = "";
    for await (const chunk of req) body += chunk;
    if (!JSON.parse(body).summary) {
      translations++;
      res.end(
        [
          { field: "title", source: "测试离线", text: "离线阅读指南" },
          {
            field: "content",
            source: "An article can be read offline.",
            text: "断网后也能阅读文章。",
          },
          {
            field: "content",
            source: "Bookmarks sync when you reconnect.",
            text: "重新联网后，收藏会自动同步。",
          },
          { done: true },
        ]
          .map((v) => JSON.stringify(v))
          .join("\n") + "\n",
      );
      return;
    }
    res.end(
      JSON.stringify({ text: "本机测试摘要" }) +
        "\n" +
        JSON.stringify({ done: true }) +
        "\n",
    );
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk);
  const r = await fetch(upstream + req.url, {
    method: req.method,
    headers: {
      Cookie: req.headers.cookie || "",
      "Content-Type": "application/json",
      "X-Leaflow-Owner": String(req.headers["x-leaflow-owner"] || ""),
      Origin: upstream,
    },
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  res.writeHead(r.status, {
    "Content-Type": r.headers.get("Content-Type") || "application/json",
    "Set-Cookie": r.headers.getSetCookie(),
  });
  res.end(Buffer.from(await r.arrayBuffer()));
});
await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
const addr = server.address();
assert(addr && typeof addr === "object");
const base = "http://127.0.0.1:" + addr.port;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
const context = await browser.newContext({
  locale: "zh-CN",
  colorScheme: "dark",
  serviceWorkers: "allow",
});
await context.route("https://example.org/offline.png", (r) =>
  r.fulfill({
    path: ".ui-test/icon-192.png",
    headers: { "Access-Control-Allow-Origin": "*" },
  }),
);
const p = await context.newPage();
p.on("pageerror", (e) => console.log(e.message));
p.setDefaultTimeout(10000);
try {
  const stamp = new Date().toISOString(),
    id = "123456789012345671";
  await db
    .prepare(
      "INSERT INTO feeds(id,url,title,created) VALUES ('123456789012345678','https://example.org/rss','测试源',?)",
    )
    .bind(stamp)
    .run();
  await db
    .prepare(
      "INSERT INTO items(id,feed,guid,title,content,published,inserted) VALUES (?,'123456789012345678','guid','测试离线',?,?,?)",
    )
    .bind(
      id,
      '<p>An <strong>article</strong> can be read offline.</p><p>Bookmarks sync when you reconnect.</p><img src="https://example.org/offline.png">' +
        "<p>离线正文测试</p>".repeat(150),
      stamp,
      stamp,
    )
    .run();
  const auth = await p.request.post(base + "/better-auth/sign-in/email", {
    data: { email: "reader@example.org", password: "local-test-only-123" },
  });
  assert(auth.ok());
  await p.addInitScript(() => {
    const extra = document.createElement("script");
    extra.type = "application/json";
    extra.src = "/cdn-cgi/extra.js";
    document.addEventListener("DOMContentLoaded", () =>
      document.head.appendChild(extra),
    );
  });
  await p.goto(base);
  await p.locator(".item").first().waitFor();
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const open = async () => {
    await p.locator(".sidebar-foot [aria-label=设置]").click();
    await p.getByRole("button", { name: "离线与缓存" }).click();
  };
  await p.waitForFunction(() => !!localStorage.getItem("leaflow.offline"));
  assert(
    !(await p.evaluate(async () =>
      (await (await caches.match("/"))!.text()).includes("cdn-cgi"),
    )),
  );
  await open();
  await p.getByText("已缓存正文 · 1").waitFor();
  assert(await p.getByRole("switch").first().isChecked());
  p.once("dialog", (d) => void d.accept());
  await p.getByRole("switch").first().click();
  await p.getByRole("switch", { name: "自动缓存", checked: false }).waitFor();
  await p.reload();
  await p.locator(".item").first().waitFor();
  await open();
  assert.equal(await p.getByRole("switch").first().isChecked(), false);
  assert.equal(
    await p.evaluate(() => localStorage.getItem("leaflow.offline.disabled")),
    "1",
  );
  assert.equal(
    await p.evaluate(() => caches.has("leaflow-reader-shell")),
    false,
  );
  p.once("dialog", (d) => void d.accept());
  await p.getByRole("switch").first().click();
  await p.getByText("已缓存正文 · 1").waitFor();
  await p.getByRole("switch").last().click();
  await p.waitForFunction(
    async () => !!(await caches.match("https://example.org/offline.png")),
  );
  await p
    .locator("dialog .settings-status")
    .filter({ hasText: "已完成" })
    .waitFor();
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + "/offline-settings.png" });
  await p.keyboard.press("Escape");
  await p.locator(".item").first().click();
  const translate = p.locator('[data-key="t"]');
  await translate.click();
  const first = p.locator(".body p").first();
  await first.locator(".translated-line").waitFor();
  assert.equal(
    await first.textContent(),
    "An article can be read offline.断网后也能阅读文章。",
  );
  assert.equal(
    await p.locator(".body p").nth(1).textContent(),
    "Bookmarks sync when you reconnect.重新联网后，收藏会自动同步。",
  );
  assert.equal(await p.locator(".ai").count(), 0);
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + "/bilingual.png" });
  await p.getByRole("button", { name: "仅译文" }).click();
  assert.equal(await first.textContent(), "断网后也能阅读文章。");
  assert.equal(
    await p.locator(".reading-page h1").textContent(),
    "离线阅读指南",
  );
  assert.equal(await p.locator(".body img").count(), 1);
  await p.getByRole("button", { name: "双语对照" }).click();
  assert.equal(translations, 1);
  await translate.click();
  assert.equal(await first.textContent(), "An article can be read offline.");
  await p.getByText("AI 摘要", { exact: true }).first().click();
  await p.locator(".ai p").waitFor();
  await p.waitForTimeout(450);
  await context.unroute("https://example.org/offline.png");
  await context.route("https://example.org/offline.png", (r) => r.abort());
  await context.setOffline(true);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.locator(".offline-indicator").waitFor();
  await p.keyboard.press("/");
  await p.locator(".search input").fill("正文测试");
  await p.keyboard.press("Enter");
  await p.locator(".item").first().click();
  await p.locator(".body").waitFor();
  assert.match(await p.locator(".body").innerText(), /离线正文测试/);
  await p.getByText("AI 摘要", { exact: true }).first().click();
  await p.locator(".ai p").filter({ hasText: "本机测试摘要" }).waitFor();
  await translate.click();
  await first.locator(".translated-line").waitFor();
  assert.equal(translations, 1);
  await translate.click();
  console.log(
    "PASS translation display modes, source formatting and offline reuse",
  );
  await p.locator(".body img[data-loaded]").waitFor();
  await p.locator(".aa").click();
  await p.getByRole("button", { name: "增大字号" }).click();
  await p.keyboard.press("Escape");
  await p.locator('[title="收藏文章"]').click();
  await p.locator('[title="取消收藏"]').waitFor();
  await p.locator(".reader .scroll").evaluate((el) => (el.scrollTop = 700));
  await p.waitForTimeout(800);
  await p.reload({ waitUntil: "domcontentloaded" });
  await p.getByText("收藏", { exact: true }).click();
  await p.locator(".item").first().click();
  await p.locator('[title="取消收藏"]').waitFor();
  await p.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".body")!).fontSize === "17px",
  );
  await p.locator('[data-key="m"]').click();
  await p.locator('[data-key="m"][title="标为已读"]').waitFor();
  await p.waitForTimeout(350);
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + "/offline-reading.png" });
  // A later edit on a second device wins even if it changes the value back.
  await db.prepare("UPDATE items SET seen=0 WHERE id=?").bind(id).run();
  await db.prepare("UPDATE items SET seen=1 WHERE id=?").bind(id).run();
  const synced = p.waitForResponse(
    (r) => r.url().endsWith("/library/offline-changes") && r.ok(),
  );
  await context.setOffline(false);
  await synced;
  await p.waitForFunction(
    () =>
      !Object.keys(localStorage).some((k) => k.startsWith("leaflow.pending.")),
  );
  const row = await db
    .prepare(
      "SELECT seen,star,progress FROM items JOIN reading_history ON entry=id WHERE id=?",
    )
    .bind(id)
    .first();
  assert(
    row?.star && row.seen === 1 && Number(row.progress) > 0,
    JSON.stringify(row),
  );
  const owner = (
    await (await p.request.get(base + "/library/offline-owner")).json()
  ).owner;
  const stale = [{ kind: "star", id, value: false, at: 1 }];
  assert.equal(
    (
      await p.request.post(base + "/library/offline-changes", {
        data: stale,
        headers: { "X-Leaflow-Owner": "old" },
      })
    ).status(),
    409,
  );
  assert(
    (
      await (
        await p.request.post(base + "/library/offline-changes", {
          data: stale,
          headers: { "X-Leaflow-Owner": owner },
        })
      ).json()
    ).states[0].star,
  );
  await open();
  await p.getByText("立即同步", { exact: true }).click();
  await p
    .locator("dialog .settings-status")
    .filter({ hasText: "已完成" })
    .waitFor();
  assert.equal(
    (await (await p.request.get(base + "/settings")).json()).settings.appearance
      .contentFontSize,
    17,
  );
  // Force another cold launch with a fresh mobile viewport and no network.
  await context.setOffline(true);
  const mobile = await context.newPage();
  mobile.setDefaultTimeout(8000);
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.goto(base, { waitUntil: "domcontentloaded" });
  await mobile.locator(".item").first().click();
  await mobile.locator(".body").waitFor();
  assert.equal(
    await mobile.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await mobile.close();
  await context.setOffline(false);
  await p.bringToFront();
  await p.getByText("立即同步", { exact: true }).click();
  await p
    .locator("dialog .settings-status")
    .filter({ hasText: "已完成" })
    .waitFor();
  await p.getByRole("button", { name: "退出登录" }).click();
  await p.waitForURL("**/login");
  assert.equal(
    await p.evaluate(() => localStorage.getItem("leaflow.offline")),
    null,
  );
  assert.equal(
    await p.evaluate(() => caches.has("leaflow-reader-shell")),
    false,
  );
  console.log(
    "PASS offline cold start, search, body, bookmark, progress, replay, conflict resolution, AI, images, typography, logout",
  );
} catch (e) {
  console.log(
    p.url(),
    (
      await p
        .locator("body")
        .innerText()
        .catch(() => "")
    ).slice(-460),
  );
  throw e;
} finally {
  await browser.close();
  server.close();
  await mf.dispose();
}
