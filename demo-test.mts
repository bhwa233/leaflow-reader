import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base = process.env.DEMO_URL || "http://localhost:8799";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
try {
  const p = await browser.newPage({
    locale: "zh-CN",
    viewport: { width: 1440, height: 900 },
  });
  p.setDefaultTimeout(12000);
  p.on("pageerror", (e) => console.log(e.message.slice(0, 120)));
  // Also exercise the built-in examples without the upstream feed.
  await p.route("**/demo/news", (r) => r.fulfill({ json: [] }));
  await p.goto(base + "/");
  assert.equal(await p.locator("input[type=password]").count(), 0);
  assert.equal(
    (await p.request.post(base + "/better-auth/sign-in/email")).status(),
    405,
  );
  assert.equal((await p.context().cookies()).length, 0);
  await p.locator(".item").first().waitFor();
  assert.equal(await p.locator(".item").count(), 12);
  await p.getByText("公开演示", { exact: true }).waitFor();
  await p.locator(".item").first().click();
  await p.locator(".body").waitFor();
  assert.equal(await p.locator(".tools").count(), 0);
  await p.locator('[title="收藏文章"]').click();
  await p.locator('[title="取消收藏"]').waitFor();
  await p.reload();
  await p.locator(".reader h1").waitFor();
  assert.equal(
    await p.locator(".reader h1").innerText(),
    await p.locator(".item.selected .headline").innerText(),
  );
  await p.getByRole("button", { name: "收藏", exact: true }).click();
  await p.locator(".item").nth(1).waitFor();
  assert.equal((await p.request.get(base + "/subscriptions")).status(), 404);
  await p.getByText("设置", { exact: true }).click();
  assert.equal(await p.locator("dialog nav button").count(), 2);
  await p.keyboard.press("Escape");
  await p.waitForFunction(() => !!navigator.serviceWorker.controller);
  const cached = await p.evaluate(async () =>
    (
      await (
        await caches.open(
          (await caches.keys()).find((k) => k.startsWith("leaflow-static-"))!,
        )
      ).keys()
    )
      .map((r) => new URL(r.url).pathname)
      .sort(),
  );
  assert.deepEqual(cached, [
    "/icon-192.png",
    "/icon-512.png",
    "/manifest.webmanifest",
    "/offline",
    "/offline.js",
  ]);
  await p.context().setOffline(true);
  await p.reload();
  await p.getByText("Leaflow 暂时离线").waitFor();
  await p.context().setOffline(false);
  await p.getByText("重新连接").click();
  await p.locator(".item").first().waitFor();
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + "/Leaflow-demo.png" });
  await p.getByText("设置", { exact: true }).click();
  await p.keyboard.press("Escape");
  await p.getByText("English", { exact: true }).click();
  await p
    .locator(".timeline")
    .getByText("A morning walk along the canal", { exact: true })
    .waitFor();
  await p.getByText("Settings", { exact: true }).click();
  assert.equal(await p.getByText("Sign out").count(), 0);
  await p.getByText("Leaflow on GitHub", { exact: false }).waitFor();
  await p.unroute("**/demo/news");
  const sample = await p.request.get(base + "/demo/news");
  assert.equal(sample.status(), 200);
  const news = await sample.json();
  assert(news.length > 0 && news.length <= 5);
  for (const item of news)
    assert.equal(new URL(item.url).origin, "https://blog.cloudflare.com");
  await p.goto(base + "/login");
  await p.locator(".item").first().waitFor();
  assert.equal(p.url(), base + "/");
  await p
    .locator(".item")
    .filter({ hasText: "Cloudflare Blog" })
    .first()
    .click();
  await p.locator(".body").waitFor();
  assert.match(
    (await p.locator("article h1 a").getAttribute("href")) ?? "",
    /^https:\/\/blog\.cloudflare\.com\//,
  );
  console.log(
    "PASS live RSS, direct demo, local favorites, isolated API, offline fallback and legacy login link",
  );
} finally {
  await browser.close();
}
