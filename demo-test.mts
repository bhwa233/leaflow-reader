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
  await p.goto(base + "/");
  await p.locator("input[name=email]").fill("test");
  await p.locator("input[name=password]").fill("wrong");
  await p.locator("form button").first().click();
  await p.getByText(/登录失败/).waitFor();
  await p.locator("input[name=password]").fill("test");
  await p.locator("form button").first().click();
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
  await p.getByText("Sign out").click();
  await p.waitForURL(base + "/login");
  await p.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  console.log(
    "PASS public demo, local favorites, isolated API, offline fallback, reconnect and logout",
  );
} finally {
  await browser.close();
}
