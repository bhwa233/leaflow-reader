import { chromium } from "playwright-core";
import { mf, db } from "./local.mts";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
const base = "http://127.0.0.1:8787";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
});
async function login() {
  const context = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 1684, height: 939 },
  });
  const p = await context.newPage();
  p.setDefaultTimeout(9000);
  p.on("response", (r) => {
    if (
      /settings|\/reads|reading-history|site-icon/.test(r.url()) &&
      !r.url().includes("assets")
    )
      console.log(r.status(), r.request().method(), r.url());
  });
  p.on("pageerror", (e) => console.log(e.message.slice(0, 100)));
  await context.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (u.href === "https://example.org/cover.png?a=1&b=2")
      return r.fulfill({ path: ".ui-test/assets/ocean.png" });
    if (u.origin !== base) return r.abort();
    if (u.pathname.startsWith("/timeline/") || u.pathname === "/")
      return r.fulfill({ path: ".ui-test/index.html" });
    if (existsSync(".ui-test" + u.pathname))
      return r.fulfill({ path: ".ui-test" + u.pathname });
    return r.continue();
  });
  const res = await p.request.post(base + "/better-auth/sign-in/email", {
    data: { email: "reader@example.org", password: "local-test-only-123" },
    headers: { origin: base },
  });
  assert.ok(res.ok());
  await p.goto(base + "/login.html");
  await p.waitForLoadState("load");
  if (process.env.SHOTS)
    await p.screenshot({ path: process.env.SHOTS + "/login.png" });
  await p.goto(base + "/");
  await p.locator(".item").first().waitFor();
  await p.waitForTimeout(2100);
  return p;
}
try {
  await db
    .prepare(
      "INSERT INTO feeds(id,url,title,siteUrl,created) VALUES ('123456789012345678','https://example.org/rss','阅读测试','https://example.org/',?)",
    )
    .bind(new Date().toISOString())
    .run();
  for (let i = 0; i < 25; i++) {
    const t = new Date(Date.now() - i * 60000).toISOString();
    await db
      .prepare(
        "INSERT INTO items(id,feed,guid,title,url,content,published,inserted) VALUES (?,'123456789012345678',?,?,'https://example.org/test','<p>Reading test.</p>',?,?)",
      )
      .bind("1234567890123456" + (10 + i), String(i), "阅读测试文章 " + i, t, t)
      .run();
  }
  await db
    .prepare("UPDATE items SET content=? WHERE title='阅读测试文章 2'")
    .bind("<p>长文进度测试段落</p>".repeat(160))
    .run();
  await db
    .prepare(
      "UPDATE items SET description=?,content=? WHERE title='阅读测试文章 0'",
    )
    .bind(
      "这是文章的预览摘要。",
      '<img src="https://example.org/cover.png?a=1&amp;b=2">',
    )
    .run();
  const p = await login();
  const shot = async (name: string) => {
    if (process.env.SHOTS)
      await p.screenshot({ path: process.env.SHOTS + "/" + name + ".png" });
  };

  await p.locator(".item").first().click({ button: "right" });
  await p.getByRole("menuitem", { name: "复制标题" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator('.timeline [title="全部标为已读"]').click();
  await p.getByRole("menuitem", { name: "标记可见文章" }).click();
  await p.locator(".toast button").click();
  await p.locator(".toast button").waitFor({ state: "hidden" });
  await p.locator('[title="搜索筛选"]').click();
  await p.locator(".advanced select").first().waitFor();
  await p.keyboard.press("Escape");
  await p.keyboard.press("?");
  await p.locator(".key-list").waitFor();
  assert.equal(await p.locator(".key-list h3").count(), 4);
  assert.deepEqual(
    await p
      .locator(".key-row")
      .filter({ hasText: "全部标为已读" })
      .locator("kbd")
      .allTextContents(),
    ["Shift", "A"],
  );
  await shot("shortcut-guide");
  await p.emulateMedia({ colorScheme: "dark" });
  await shot("shortcut-dark");
  await p.emulateMedia({ colorScheme: "light" });
  await p.keyboard.press("Escape");
  console.log("PASS article menu, visible read/undo, filters and shortcuts");
  await p.locator(".item").nth(1).click({ button: "right" });
  p.once("dialog", (dialog) => void dialog.accept());
  await p.getByRole("menuitem", { name: "离线保存" }).click();
  await p.getByText("已保存到本机").waitFor();
  const copy = await p.context().newPage();
  await copy.goto(base + "/offline.html");
  await copy.locator("details summary").click();
  assert.match(await copy.locator("article").innerText(), /Reading test/);
  await copy.locator("details button").click();
  assert.equal(await copy.locator("details").count(), 0);
  await copy.close();
  const folder = p.locator(".folder-name").first(),
    arrow = p.locator(".fold").first();
  assert.equal(await arrow.getAttribute("aria-expanded"), "false");
  await folder.locator("small").click();
  await p
    .locator(".timeline header strong")
    .filter({ hasText: "未分组" })
    .waitFor();
  assert.equal(await arrow.getAttribute("aria-expanded"), "false");
  await p.route("**/library/refresh", (route) =>
    route.fulfill({ json: { remaining: 0, failed: 0 } }),
  );
  const request = p.waitForRequest((req) =>
    req.url().endsWith("/library/refresh"),
  );
  await p.locator('.timeline [title="刷新分类"]').click();
  assert.deepEqual((await request).postDataJSON(), {
    start: true,
    feedIds: ["123456789012345678"],
  });
  await p.unroute("**/library/refresh");
  await folder.dblclick();
  assert.equal(await arrow.getAttribute("aria-expanded"), "true");
  await arrow.click();
  assert.equal(await arrow.getAttribute("aria-expanded"), "false");
  await p
    .locator(".timeline header strong")
    .filter({ hasText: "未分组" })
    .waitFor();
  await arrow.click();
  await p.locator(".feed-link").first().waitFor();
  await folder.click({ button: "right" });
  await p.getByRole("menuitem", { name: "刷新分类" }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "全部文章" }).first().click();
  assert.equal(await arrow.getAttribute("aria-expanded"), "true");
  await p.locator(".feed-link").first().click({ button: "right" });
  await p.getByRole("menuitem", { name: "编辑订阅" }).click();
  await p.locator(".feed-reading summary").first().click();
  await p.locator(".feed-rules").first().waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "自动化", exact: true }).click();
  await p.getByText("新建规则", { exact: false }).click();
  await p.getByPlaceholder("规则名称").fill("测试规则");
  await p.getByPlaceholder("匹配值").fill("阅读测试文章");
  await p.getByPlaceholder("添加标签，用逗号分隔").fill("测试");
  await p.getByRole("button", { name: "预览匹配" }).click();
  await p
    .getByRole("button", { name: "对本页执行" })
    .waitFor({ timeout: 7000 });
  await p.getByRole("button", { name: "保存规则" }).click();
  await p
    .locator(".rule-item strong")
    .filter({ hasText: "测试规则" })
    .first()
    .waitFor({ timeout: 7000 });
  await p.locator(".rule-footer .primary:disabled").waitFor();
  await p.locator('.rule-commands [title="复制"]').click();
  assert.equal(
    await p.getByPlaceholder("规则名称").inputValue(),
    "测试规则 (2)",
  );
  await p.getByRole("button", { name: /添加条件组/ }).click();
  assert.equal(await p.locator(".condition").count(), 2);
  p.once("dialog", (d) => d.dismiss());
  await p.locator(".settings-nav").getByText("订阅管理").click();
  assert.equal(await p.locator(".condition").count(), 2);
  await p.locator(".rule-footer").getByText("取消").click();
  assert.equal(await p.getByPlaceholder("规则名称").inputValue(), "测试规则");
  await p.locator(".auto-tabs").getByText("执行记录").click();
  await p.getByText("最近执行记录").waitFor();
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  console.log(
    "PASS local text save, offline view, removal and feed rules menu",
  );
  const title = (n: number) =>
    p.getByText("阅读测试文章 " + n, { exact: true }).first();
  await p.locator(".article .headline :is(svg,img)").first().waitFor();
  await p.locator(".article .preview").waitFor();
  assert.deepEqual(
    await p
      .locator("aside,.timeline")
      .evaluateAll((els) => els.map((el) => el.clientWidth + 1)),
    [255, 370],
  );
  assert.ok(
    (await p
      .locator(".item")
      .evaluateAll(
        (rows) =>
          rows.filter((el) => el.getBoundingClientRect().bottom <= innerHeight)
            .length,
      )) >= 9,
  );
  assert.equal(
    await p
      .locator(".headline")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    "15px",
  );
  assert.equal(
    await p
      .locator(".excerpt")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    "14px",
  );
  await p.locator('[title="文章排序"]').click();
  await p.getByRole("menuitem", { name: "最早优先" }).click();
  await title(24).waitFor();
  await p.locator('[title="文章排序"]').click();
  await p.getByRole("menuitem", { name: "最新优先" }).click();
  await title(0).waitFor();
  await shot("list-article");
  const picker = p.getByRole("button", { name: "切换视图" });
  await picker.click();
  await shot("picker");
  await p.keyboard.press("Escape");
  assert.equal(await picker.getAttribute("aria-expanded"), "false");
  await picker.click();
  await p.getByRole("button", { name: "紧凑", exact: true }).click();
  await p.locator(".compact .item").first().waitFor();
  assert.equal(
    await p.locator(".compact .excerpt,.compact .preview").count(),
    0,
  );
  await shot("list-compact");
  await picker.click();
  await p.getByRole("button", { name: "卡片", exact: true }).click();
  await p.locator(".card .preview").waitFor();
  await p.reload();
  await p.locator(".card .preview").waitFor();
  assert.equal(
    await p.locator(".card .preview").evaluate((el) => el.clientHeight),
    122,
  );
  await shot("list-card");
  await picker.click();
  await p.getByRole("button", { name: "文章", exact: true }).click();
  await p.locator(".article .excerpt").first().waitFor();
  assert.equal(
    await db.prepare("SELECT sum(seen) AS n FROM items").first("n"),
    0,
  );
  await p.evaluate(() => {
    Object.defineProperty(window, "open", {
      value: (url: string) => {
        document.body.dataset.opened = url;
        return null;
      },
      configurable: true,
    });
  });
  await title(0).click({ modifiers: ["Control"] });
  assert.equal(
    await p.locator("body").getAttribute("data-opened"),
    "https://example.org/test",
  );
  assert.equal(await p.locator(".reader").count(), 0);
  await p.evaluate(() => delete document.body.dataset.opened);
  await title(0).click({ button: "middle" });
  assert.equal(
    await p.locator("body").getAttribute("data-opened"),
    "https://example.org/test",
  );
  assert.equal(await p.locator(".reader").count(), 0);
  await p.evaluate(() => delete document.body.dataset.opened);
  await title(0).dblclick();
  assert.equal(
    await p.locator("body").getAttribute("data-opened"),
    "https://example.org/test",
  );
  await p.locator(".reader h1 a").waitFor();
  await p.getByRole("button", { name: "全部文章" }).first().click();
  assert.equal(
    await p.locator(".reader h1 a").getAttribute("href"),
    "https://example.org/test",
  );
  console.log(
    "PASS modifier, middle and double click original; reselect current list",
  );

  await p.locator(".body img").evaluate((img) => {
    const other = img.cloneNode(true) as HTMLImageElement;
    other.alt = "second";
    img.parentNode!.appendChild(other);
  });
  await p.locator(".body img").first().click();
  await p.locator(".image-preview[open] img").waitFor();
  await p.keyboard.press("ArrowRight");
  assert.equal(
    await p.locator(".image-preview[open] img").getAttribute("alt"),
    "second",
  );
  await p.keyboard.press("ArrowLeft");
  await p.keyboard.press("Escape");
  await p.locator(".image-preview[open]").waitFor({ state: "detached" });
  await p.locator(".article-source").click();
  await p.locator(".feed-link.on").waitFor();
  await p.getByRole("button", { name: "全部文章" }).first().click();
  await p.locator(".item.selected").waitFor();
  await title(2).click();
  await p.locator(".body").waitFor();
  await shot("article");
  const aa = p.getByRole("button", { name: "阅读排版" });
  const menu = p.locator(".typography");
  const size = () =>
    p.locator(".body").evaluate((el) => getComputedStyle(el).fontSize);
  assert.equal(await size(), "16px");
  assert.equal(
    await p
      .locator("article>h1")
      .evaluate((el) => getComputedStyle(el).fontSize),
    "26px",
  );
  await aa.click();
  await shot("typography");
  await menu.getByLabel("增大字号").click();
  await menu.getByText("紧凑", { exact: true }).click();
  const font = menu.getByLabel("阅读字体");
  assert.equal(await font.locator("option").count(), 10);
  await font.selectOption("SimSun");
  await p.waitForFunction(() =>
    getComputedStyle(document.querySelector(".body")!).fontFamily.includes(
      "SimSun",
    ),
  );
  for (const selector of ["article>h1", ".body"]) {
    assert.match(
      await p
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).fontFamily),
      /SimSun/,
    );
  }
  const saved = () =>
    p.waitForResponse(
      (r) =>
        r.url().endsWith("/settings/appearance") &&
        r.request().method() === "PATCH" &&
        r.request().postDataJSON().readerWidth &&
        r.ok(),
    );
  await Promise.all([saved(), menu.getByText("窄", { exact: true }).click()]);
  assert.equal(await size(), "17px");
  await p.waitForFunction(
    () => document.querySelector("article")!.offsetWidth === 650,
  );
  await p.reload();
  await title(2).click();
  assert.equal(await size(), "17px");
  await aa.click();
  assert.equal(
    await menu
      .locator("[aria-pressed=true]")
      .allTextContents()
      .then((v) => v.join(",")),
    "紧凑,窄",
  );
  assert.equal(await font.inputValue(), "SimSun");
  await Promise.all([saved(), menu.getByText("恢复默认").click()]);
  assert.equal(await font.inputValue(), "system-ui");
  await p.waitForFunction(
    () =>
      getComputedStyle(document.querySelector(".body")!).fontSize === "16px",
  );
  await p.keyboard.press("Escape");
  assert.equal(await size(), "16px");
  console.log("PASS image preview, typography, sync and reset");
  await p.locator('[title="收藏文章"]').click();
  await p.locator('[title="取消收藏"]').waitFor();
  await p.route("**/library/progress/*", (r) =>
    r.request().method() === "PUT" ? r.abort() : r.fallback(),
  );
  await p.locator(".reader .scroll").evaluate((el) => (el.scrollTop = 1200));
  await p.waitForTimeout(800);
  await p.waitForFunction(() =>
    Object.keys(localStorage).some((k) => k.startsWith("leaflow.pending.")),
  );
  await p.unroute("**/library/progress/*");
  await p.evaluate(() => window.dispatchEvent(new Event("online")));
  await p.waitForFunction(
    () =>
      !Object.keys(localStorage).some((k) => k.startsWith("leaflow.pending.")),
  );
  console.log("PASS progress survives network failure and reconnect");
  await shot("desktop");
  await p.getByText("收藏", { exact: true }).click();
  await title(2).click();
  await p.waitForFunction(
    () => document.querySelector(".reader .scroll")!.scrollTop > 1000,
  );
  await p.getByRole("button", { name: "阅读历史" }).click();
  await title(2).waitFor();
  await p.keyboard.press("/");
  await p.locator(".search input").fill("进度测试");
  await p.keyboard.press("Enter");
  await p.getByText("搜索 · 进度测试").waitFor();
  await title(2).click();
  await p.getByText("设置", { exact: true }).click();
  await p.locator("select[name=oldest]").waitFor();
  await p.getByLabel("界面字体").selectOption("Microsoft YaHei");
  await p.waitForFunction(() =>
    getComputedStyle(document.querySelector("main")!).fontFamily.includes(
      "Microsoft YaHei",
    ),
  );
  assert.equal(
    await p.locator("dialog").getByLabel("阅读字体").inputValue(),
    "system-ui",
  );
  await shot("settings");
  await p.locator(".settings-version button").click();
  await p
    .locator('.release-body[lang="zh-CN"]')
    .filter({ hasText: /[一-龥]/ })
    .waitFor();
  await shot("release-guide");
  await p.locator(".release-head button").click();
  await p
    .locator(".release-body[lang=en]")
    .filter({ hasText: /[A-Za-z]/ })
    .waitFor();
  await p.keyboard.press("Escape");
  await p.locator(".reader-guide").waitFor({ state: "detached" });
  assert(await p.locator(".settings-center").isVisible());
  await p.keyboard.press("Control+k");
  await p.getByPlaceholder("搜索设置").fill("行距");
  await p.keyboard.press("Enter");
  await p
    .locator(".settings-nav [aria-current]")
    .filter({ hasText: "外观" })
    .waitFor();
  await p.emulateMedia({ colorScheme: "light" });
  assert.equal(
    await p.locator(".brand img").evaluate((el) => getComputedStyle(el).filter),
    "none",
  );
  assert.equal(
    await p
      .locator(".accent-options input:checked + span")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(15, 110, 110)",
  );
  await p.getByRole("radio", { name: "海蓝" }).click();
  await p.locator('main[data-accent="blue"]').waitFor();
  assert.ok(await p.getByRole("radio", { name: "海蓝" }).isChecked());
  await p.getByLabel("界面字体").click();
  await shot("interface-font-options");
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "模型与服务" }).click();
  const workersId = "@cf/zai-org/glm-4.7-flash";
  await p.locator("#model-trigger").click();
  await p.getByRole("combobox", { name: "模型名称" }).fill("no-match-test");
  await p.getByText("没有匹配的模型").waitFor();
  await p.keyboard.press("Escape");
  await p.locator("#model-trigger").click();
  await p.getByPlaceholder("搜索名称、厂商或模型 ID").fill("glm");
  assert.equal(await p.locator("#model-list [role=option]").count(), 1);
  await p.getByRole("option", { name: /GLM 4.7/ }).click();
  await p.getByRole("button", { name: "测试连接", exact: true }).click();
  await p.getByText("连接失败", { exact: true }).waitFor({ timeout: 6000 });
  await p.getByRole("button", { name: "保存修改" }).click();
  await p.getByText("已保存 Workers AI 模型").waitFor();
  await p.getByRole("radio", { name: "OpenAI 兼容接口" }).check();
  await p.getByLabel("接口地址").fill("https://example.org/v1");
  await p.getByLabel("模型名称").fill("test-model");
  await p.getByLabel("API Key").fill("mock-provider-token");
  await p.getByRole("button", { name: "测试并保存" }).click();
  await p.getByText("连接成功，已启用自定义模型").waitFor();
  assert.equal(await p.getByLabel("API Key").inputValue(), "");
  assert.ok(
    !(await p.evaluate(() =>
      JSON.stringify(localStorage).includes("mock-provider-token"),
    )),
  );
  await p.reload();
  await p.getByText("设置", { exact: true }).click();
  await p.getByRole("button", { name: "模型与服务" }).click();
  await p.getByLabel("模型名称").waitFor();
  assert.equal(await p.getByLabel("模型名称").inputValue(), "test-model");
  p.once("dialog", (d) => d.accept());
  await p.getByRole("button", { name: "删除密钥" }).click();
  await p
    .getByRole("button", { name: "删除密钥" })
    .waitFor({ state: "detached" });
  assert.ok(
    await p.getByRole("radio", { name: "Cloudflare Workers AI" }).isChecked(),
  );
  assert.equal(
    await p.locator("#model-trigger").getAttribute("value"),
    workersId,
  );
  console.log("PASS private provider setup, persistence and removal");
  await p.getByRole("button", { name: "订阅管理" }).click();
  await p.locator(".feed-header .sort-name").click();
  await p.locator(".feed-header .sort-name .lucide-arrow-down").waitFor();
  await p.getByRole("button", { name: "RSSHub", exact: true }).click();
  await p.getByText("没有符合条件的订阅源").waitFor();
  await p.getByText("清除筛选").click();
  await p.getByText("仅看异常", { exact: false }).waitFor();
  const manager = p.locator(".feed-manager");
  const searchFeeds = manager.getByLabel("搜索订阅源");
  await searchFeeds.fill("EXAMPLE.org/rss");
  await manager.getByLabel("筛选分组").selectOption({ label: "未分组" });
  await manager.getByLabel("全选", { exact: true }).check();
  await manager.getByRole("button", { name: "移动分组" }).click();
  await manager.getByRole("button", { name: "确认移动" }).waitFor();
  await searchFeeds.fill("no-feed-match");
  await manager.getByText("没有符合条件的订阅源").waitFor();
  await manager.getByText("清除筛选").click();
  assert.equal(await manager.locator(".feed-row input:checked").count(), 0);
  await manager.locator(".feed-row summary").first().click();
  await manager.getByText("修复地址", { exact: true }).click();
  assert.equal(
    await manager.locator(".feed-inline input[type=url]").inputValue(),
    "https://example.org/rss",
  );
  await manager.locator(".feed-row summary").first().click();
  console.log(
    "PASS subscription search, filtered selection, reset and repair form",
  );
  await manager.getByRole("button", { name: "管理工具" }).click();
  await p.locator(".hub summary").filter({ hasText: "RSSHub" }).click();
  await p.getByLabel("RSSHub", { exact: true }).waitFor();
  const shortcuts = p.locator(".feed-shortcuts");
  assert.equal(
    await shortcuts
      .getByRole("link", { name: "导出 OPML" })
      .getAttribute("href"),
    "/subscriptions/export",
  );
  await p
    .locator(".settings-nav")
    .getByRole("button", { name: "添加订阅" })
    .click();
  await p
    .locator(".settings-nav [aria-current]")
    .filter({ hasText: "添加订阅" })
    .waitFor();
  await p.getByRole("button", { name: "阅读偏好" }).click();
  await p
    .getByRole("radiogroup", { name: "界面字号" })
    .getByRole("radio", { name: "大", exact: true })
    .click();
  await p.locator('select[name="oldest"]').selectOption("1");
  await p.locator(".settings-status").filter({ hasText: "已完成" }).waitFor();
  await p.keyboard.press("Escape");
  await p.locator("dialog[open]").waitFor({ state: "detached" });
  await p.reload();
  await title(24).waitFor();
  assert.equal(
    await p
      .locator(".headline")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    "16px",
  );
  console.log(
    "PASS independent folder navigation, scoped menu, timeline sort and interface sizing",
  );
  const timeline = p.locator(".timeline .scroll");
  const scroll = (top: number) =>
    timeline.evaluate((el, y) => {
      el.scrollTop = y;
    }, top);
  const height = await p
    .locator(".item")
    .first()
    .evaluate((el: HTMLElement) => el.offsetHeight);
  await scroll(height * 2);
  await p.waitForTimeout(1300);
  await scroll(0);
  await p.waitForTimeout(100);
  await scroll(height - 1);
  await p.waitForTimeout(250);
  assert.equal(
    await db
      .prepare("select seen from items where title='阅读测试文章 24'")
      .first("seen"),
    0,
  );
  await scroll(height * 4 + 12);
  await p.waitForTimeout(700);
  assert.equal(
    await db
      .prepare("select seen from items where title='阅读测试文章 24'")
      .first("seen"),
    1,
  );
  // A fast scroll crosses four rows. The fifth is still partly visible.
  for (const n of [23, 22, 21, 20]) {
    assert.equal(
      await db
        .prepare("select seen from items where title=?")
        .bind("阅读测试文章 " + n)
        .first("seen"),
      Number(n !== 20),
    );
  }
  await scroll(0);
  await p.waitForTimeout(200);
  assert.equal(
    await db
      .prepare("select seen from items where title='阅读测试文章 20'")
      .first("seen"),
    0,
  );
  console.log("PASS startup guard, partial row, multiple rows, reverse scroll");
  await db.exec(
    "UPDATE items SET inserted='2099-01-01T00:00:00.000Z',seen=1 WHERE title='阅读测试文章 20'",
  );
  await p.evaluate(() => window.dispatchEvent(new Event("focus")));
  await p.locator(".updates").waitFor();
  assert.equal(await timeline.evaluate((el) => el.scrollTop), 0);
  assert.equal(
    await p
      .locator(".item")
      .filter({ hasText: "阅读测试文章 20" })
      .locator("b")
      .count(),
    0,
  );
  console.log(
    "PASS incremental state sync and non-disruptive new article prompt",
  );
  await scroll(height * 3);
  await p.waitForTimeout(250);
  await p.getByRole("button", { name: "阅读历史" }).click();
  await p
    .locator(".timeline header strong")
    .filter({ hasText: "阅读历史" })
    .waitFor();
  await p.getByRole("button", { name: "全部文章" }).first().click();
  await p.waitForFunction(
    () => document.querySelector(".timeline .scroll")!.scrollTop > 100,
  );
  console.log("PASS timeline scroll position restored");
  await p.setViewportSize({ width: 390, height: 844 });
  await p.locator(".timeline .scroll").evaluate((el) => (el.scrollTop = 0));
  await p.keyboard.press("?");
  const keys = p.locator(".key-list");
  await keys.waitFor();
  assert(await keys.evaluate((el) => el.scrollWidth <= el.clientWidth));
  await shot("mobile-shortcuts");
  await keys.getByText("Esc", { exact: true }).scrollIntoViewIfNeeded();
  await p.locator(".guide-title button").click();
  await p.locator(".reader-guide").waitFor({ state: "detached" });
  const touchRow = p.locator(".item").first();
  await touchRow.dispatchEvent("touchstart", {
    touches: [{ identifier: 1, clientX: 120, clientY: 130 }],
  });
  await p.getByRole("menuitem", { name: "复制标题" }).waitFor();
  await touchRow.dispatchEvent("touchend", {
    changedTouches: [{ identifier: 1, clientX: 120, clientY: 130 }],
  });
  await p.keyboard.press("Escape");
  const swipeResult = p.waitForResponse(
    (r) => r.url().endsWith("/collections") && r.ok(),
  );
  await touchRow.dispatchEvent("touchstart", {
    touches: [{ identifier: 2, clientX: 240, clientY: 130 }],
  });
  await touchRow.dispatchEvent("touchend", {
    changedTouches: [{ identifier: 2, clientX: 60, clientY: 130 }],
  });
  await swipeResult;
  await p.waitForTimeout(500);
  console.log("PASS mobile long press and bookmark swipe");
  await picker.click();
  await shot("mobile-picker");
  await p.locator(".timeline header strong").click();
  assert.equal(await picker.getAttribute("aria-expanded"), "false");
  await title(24).click();
  await p.locator(".body").waitFor();
  await shot("mobile");
  await aa.click();
  await p.emulateMedia({ colorScheme: "dark" });
  for (const family of ["Sans", "Serif"]) {
    const kind = family.toLowerCase();
    await font.selectOption("Source Han " + family + " SC");
    await p.waitForFunction(
      (name) =>
        getComputedStyle(document.querySelector(".body")!).fontFamily.includes(
          name,
        ),
      "Source Han " + family + " SC",
    );
    // A locally installed face takes priority over the web font.
    const link = p.locator('link[href="/assets/han-' + kind + '/font.css"]');
    if (await link.count()) {
      await p.waitForFunction(
        (path) =>
          Array.from(document.styleSheets).some((sheet) =>
            sheet.href?.endsWith(path),
          ),
        "/assets/han-" + kind + "/font.css",
      );
      const count = await p.evaluate(
        async (name) =>
          (await document.fonts.load('16px "Leaflow-' + name + '"', "阅读"))
            .length,
        kind,
      );
      assert(count > 0);
      console.log("PASS Source Han", family, "Chinese glyphs");
    }
  }
  await shot("mobile-type");
  await font.click();
  await shot("mobile-font-options");
  await p.keyboard.press("Escape");
  await p.keyboard.press("Escape");
  await p.locator(".reader").waitFor();
  await p.getByText("返回", { exact: true }).click();
  await p.locator('[aria-label="菜单"]').click();
  await p.locator(".brand").getByRole("button", { name: "添加订阅" }).click();
  await p.locator("dialog input").first().waitFor();
  await p.locator(".settings-version button").click();
  await p.locator(".release-body").waitFor();
  await shot("mobile-notes");
  await p.locator(".guide-title button").click();
  await p.getByRole("button", { name: "设置目录" }).click();
  await p.getByRole("button", { name: "外观", exact: true }).click();
  assert.equal(
    await p.locator(".settings-menu").getAttribute("aria-expanded"),
    "false",
  );
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  console.log(
    "PASS timeline, favorites, progress, history, search, settings, scroll marking, mobile",
  );
} finally {
  await browser.close();
  await mf.dispose();
}
