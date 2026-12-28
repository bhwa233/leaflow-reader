import { exportData } from "./exportData";
import { Automation, autoTab } from "./Automation";
import { FontPicker } from "./Fonts";
import { useAppearance } from "./Typography";
import { config, hasPending } from "./offlineCache";
import { OfflineSettings } from "./OfflineSettings";
import { tr } from "./ReaderTools";
import { clearSaved } from "./offlineStore";
import { clearProgress } from "./progress";
import { Provider } from "./Provider";
import { FeedManager } from "./FeedManager";
import { t } from "./i18n";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  X,
  SlidersHorizontal,
  Sparkles,
  Rss,
  Database,
  HardDrive,
  Plug,
  Info,
  Plus,
} from "lucide-react";
import {
  api,
  demo,
  restore,
  client,
  message,
  type Feed,
  type Prefs,
} from "./api";
const tabs = [
  [t("阅读偏好"), SlidersHorizontal],
  [t("添加订阅"), Plus],
  [t("订阅管理"), Rss],
  [autoTab, Sparkles],
  [t("数据与密码"), Database],
  [tr("离线与缓存", "Offline & cache"), HardDrive],
  [t("AI 模型"), Sparkles],
  [t("MCP 连接"), Plug],
  [t("关于"), Info],
] as const;
export function Settings({
  modal,
  categoryDraft,
  p,
  feeds,
  close,
  changed,
}: {
  modal: string;
  categoryDraft: string;
  p: Prefs;
  feeds: Feed[];
  close: () => void;
  changed: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const [tab, set] = useState(modal),
    [note, say] = useState(""),
    [busy, working] = useState(false),
    [prefs, edit] = useState(p),
    [token, reveal] = useState(""),
    [url, address] = useState(""),
    [found, preview] = useState<{ title: string; url: string }>();
  const updateFont = useAppearance((e) => say(message(e)));
  const options = useQuery({
    queryKey: ["options"],
    queryFn: () => api("/library/options"),
  });
  const mcp = useQuery({
    queryKey: ["mcp"],
    enabled: tab === t("MCP 连接"),
    queryFn: () => api("/library/mcp"),
  });
  async function run(fn: () => Promise<unknown>) {
    working(true);
    say("");
    try {
      const s = await fn();
      say(typeof s === "string" ? s : t("已完成"));
    } catch (e) {
      say(message(e));
    } finally {
      working(false);
    }
  }
  async function save(f: FormData) {
    const {
      contentFontSize,
      contentLineHeight,
      theme,
      summary,
      actionLanguage,
      scrollMarkUnread,
      hoverMarkUnread,
      renderMarkUnread,
    } = prefs;
    const o = {
      days: Number(f.get("days")),
      keep_unread: Number(f.has("keep")),
      oldest: Number(f.get("oldest")),
    };
    if (
      navigator.onLine &&
      o.days &&
      (o.days !== options.data?.days ||
        o.keep_unread !== options.data?.keep_unread) &&
      !confirm(t("自动清理会永久删除超期文章，收藏除外。确认保存？"))
    )
      return t("已取消");
    await api(
      "/settings/general",
      { scrollMarkUnread, hoverMarkUnread, renderMarkUnread },
      "PATCH",
    );
    await api(
      "/settings/appearance",
      {
        contentFontSize,
        contentLineHeight,
        theme,
        interfaceSize: prefs.interfaceSize ?? "standard",
      },
      "PATCH",
    );
    await api("/settings/ai", { summary, actionLanguage }, "PATCH");
    if (navigator.onLine || !config())
      await api("/library/options", o, "PATCH");
    await client.invalidateQueries();
    close();
  }
  return (
    <dialog
      ref={dialog}
      onCancel={close}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div>
        <header>
          <img width="28" src="/assets/tide.png" alt="" />
          <strong>{t("阅读器设置")}</strong>
          <button className="ml-auto" onClick={close}>
            <X />
          </button>
        </header>
        <div className="panel">
          <nav>
            {tabs
              .filter(
                ([name]) =>
                  !demo || name === t("阅读偏好") || name === t("关于"),
              )
              .map(([name, I]) => (
                <button
                  key={name}
                  className={tab === name ? "on" : ""}
                  disabled={busy}
                  onClick={() => {
                    set(name);
                    say("");
                    reveal("");
                  }}
                >
                  <I />
                  {name}
                </button>
              ))}
          </nav>
          <fieldset disabled={busy}>
            <h2>{tab}</h2>
            {tab === tr("离线与缓存", "Offline & cache") && (
              <OfflineSettings run={run} />
            )}
            {tab === t("阅读偏好") &&
              (options.data ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    run(() => save(f));
                  }}
                >
                  {(
                    [
                      ["scrollMarkUnread", t("滚过文章后标为已读")],
                      ["hoverMarkUnread", t("鼠标悬停时标为已读")],
                      ["renderMarkUnread", t("进入可视区域后标为已读")],
                      ["summary", t("打开文章时自动生成 AI 摘要")],
                    ] as const
                  )
                    .filter(([k]) => !demo || k !== "summary")
                    .map(([k, label]) => (
                      <label key={k}>
                        {label}
                        <input
                          type="checkbox"
                          checked={!!prefs[k]}
                          onChange={(e) =>
                            edit({ ...prefs, [k]: e.target.checked })
                          }
                        />
                      </label>
                    ))}
                  {!demo && (
                    <label>
                      {t("摘要和翻译语言")}
                      <select
                        value={prefs.actionLanguage}
                        onChange={(e) =>
                          edit({ ...prefs, actionLanguage: e.target.value })
                        }
                      >
                        {[
                          "zh-CN",
                          "zh-TW",
                          "en",
                          "ja",
                          "ko",
                          "fr",
                          "de",
                          "es",
                        ].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label>
                    {t("正文字号 ·")} {prefs.contentFontSize}px
                    <input
                      type="range"
                      min="14"
                      max="28"
                      value={prefs.contentFontSize}
                      onChange={(e) =>
                        edit({ ...prefs, contentFontSize: +e.target.value })
                      }
                    />
                  </label>
                  <label>
                    {t("行距 ·")} {prefs.contentLineHeight}
                    <input
                      type="range"
                      min="1.3"
                      max="2.5"
                      step=".05"
                      value={prefs.contentLineHeight}
                      onChange={(e) =>
                        edit({ ...prefs, contentLineHeight: +e.target.value })
                      }
                    />
                  </label>
                  <label>
                    {t("界面字体")}
                    <FontPicker
                      label={t("界面字体")}
                      value={p.interfaceFontFamily}
                      onChange={(interfaceFontFamily) =>
                        updateFont({ interfaceFontFamily })
                      }
                    />
                  </label>
                  <label>
                    {t("阅读字体")}
                    <FontPicker
                      label={t("阅读字体")}
                      value={p.readerFontFamily}
                      onChange={(readerFontFamily) =>
                        updateFont({ readerFontFamily })
                      }
                    />
                  </label>
                  <label>
                    {t("主题")}
                    <select
                      value={prefs.theme}
                      onChange={(e) =>
                        edit({ ...prefs, theme: e.target.value })
                      }
                    >
                      <option value="system">{t("跟随系统")}</option>
                      <option value="light">{t("浅色")}</option>
                      <option value="dark">{t("深色")}</option>
                    </select>
                  </label>
                  <label>
                    {tr("界面字号", "Interface size")}
                    <select
                      name="interfaceSize"
                      value={prefs.interfaceSize ?? "standard"}
                      onChange={(e) =>
                        edit({
                          ...prefs,
                          interfaceSize: e.target
                            .value as Prefs["interfaceSize"],
                        })
                      }
                    >
                      <option value="small">{tr("小", "Small")}</option>
                      <option value="standard">{tr("标准", "Standard")}</option>
                      <option value="large">{tr("大", "Large")}</option>
                    </select>
                  </label>
                  <label>
                    {t("文章排序")}
                    <select
                      disabled={!navigator.onLine && !demo}
                      name="oldest"
                      defaultValue={options.data.oldest}
                    >
                      <option value="0">{t("最新优先")}</option>
                      <option value="1">{t("最早优先")}</option>
                    </select>
                  </label>
                  {!demo && (
                    <label>
                      {t("文章保留")}
                      <select
                        disabled={!navigator.onLine}
                        name="days"
                        defaultValue={options.data?.days}
                      >
                        {[0, 30, 90, 180].map((n) => (
                          <option key={n} value={n}>
                            {n ? n + t(" 天") : t("永久")}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {!demo && (
                    <label>
                      {t("保留未读文章")}
                      <input
                        type="checkbox"
                        name="keep"
                        disabled={!navigator.onLine}
                        defaultChecked={!!options.data?.keep_unread}
                      />
                    </label>
                  )}
                  <button className="primary">
                    {demo ? t("保存到此浏览器") : t("保存并同步")}
                  </button>
                </form>
              ) : options.error ? (
                t("读取失败")
              ) : (
                t("加载中…")
              ))}
            {tab === t("添加订阅") && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  run(async () => {
                    if (!found) {
                      preview(await api("/library/discover", { url }));
                      return t("请确认订阅信息");
                    }
                    await api("/subscriptions", {
                      url: found.url,
                      category: String(f.get("category") || "") || null,
                      view: 0,
                    });
                    changed();
                    close();
                  });
                }}
              >
                <input
                  required
                  placeholder={t("网站、RSS 或 Atom 地址")}
                  value={url}
                  onChange={(e) => {
                    address(e.target.value);
                    preview(undefined);
                  }}
                />
                {found && (
                  <>
                    <p>{found.title}</p>
                    <small>{found.url}</small>
                    <input
                      defaultValue={categoryDraft}
                      name="category"
                      placeholder={t("分组（可选）")}
                    />
                  </>
                )}
                <button className="primary">
                  {found ? t("确认订阅") : t("查找订阅源")}
                </button>
              </form>
            )}
            {tab === autoTab && !demo && (
              <Automation {...{ feeds, run, changed }} />
            )}
            {tab === t("订阅管理") && (
              <FeedManager {...{ feeds, changed, run }} />
            )}
            {tab === t("数据与密码") && (
              <>
                <a href="/subscriptions/export" download>
                  {t("导出 OPML")}
                </a>
                <label>
                  {t("导入 OPML")}
                  <input
                    type="file"
                    accept=".opml,.xml"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file)
                        run(async () => {
                          const form = new FormData();
                          form.append("file", file);
                          const { data: d } = await api(
                            "/subscriptions/import",
                            form,
                          );
                          changed();
                          return (
                            t("已导入 ") +
                            d.successfulItems.length +
                            t("，重复 ") +
                            d.conflictItems.length +
                            t("，失败 ") +
                            d.parsedErrorItems.length
                          );
                        });
                    }}
                  />
                </label>
                <div className="feed-actions">
                  <button onClick={() => run(() => exportData("csv"))}>
                    {tr("导出文章 CSV", "Export articles CSV")}
                  </button>
                  <button onClick={() => run(() => exportData("md"))}>
                    {tr("导出 Markdown", "Export Markdown")}
                  </button>
                </div>
                <button onClick={() => run(() => exportData("json"))}>
                  {t("下载 JSON 备份")}
                </button>
                <small>
                  {t("备份含文章及可能携带密钥的订阅地址，请妥善保管。")}
                </small>
                <label>
                  {t("合并备份")}
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) run(() => restore(file));
                    }}
                  />
                </label>
                <button
                  onClick={() =>
                    run(async () => {
                      if (confirm(t("清空阅读历史和进度？"))) {
                        await api("/reading-history", undefined, "DELETE");
                        clearProgress();
                        changed();
                      }
                    })
                  }
                >
                  {t("清空阅读历史")}
                </button>
                <h3>{t("修改密码")}</h3>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    run(async () => {
                      if (f.get("confirm") !== f.get("newPassword"))
                        throw Error(t("两次新密码不一致"));
                      f.delete("confirm");
                      await api("/library/password", {
                        currentPassword: String(f.get("currentPassword")),
                        newPassword: String(f.get("newPassword")),
                      });
                      location.replace("/login");
                    });
                  }}
                >
                  <input
                    type="password"
                    name="currentPassword"
                    required
                    autoComplete="current-password"
                    placeholder={t("当前密码")}
                  />
                  <input
                    type="password"
                    name="newPassword"
                    required
                    minLength={9}
                    maxLength={128}
                    autoComplete="new-password"
                    placeholder={t("新密码（9 至 128 位）")}
                  />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    name="confirm"
                    placeholder={t("再输入一次新密码")}
                  />
                  <small>
                    {t("修改后所有设备将退出登录，MCP 令牌随之撤销。")}
                  </small>
                  <button className="primary">{t("修改密码")}</button>
                </form>
              </>
            )}
            {tab === t("AI 模型") && !demo && <Provider run={run} />}
            {tab === t("MCP 连接") && (
              <>
                <code>{location.origin}/mcp</code>
                <p>
                  {t("使用 Bearer 令牌连接。")}
                  {mcp.data?.access
                    ? mcp.data.access.writable
                      ? t("已启用读写")
                      : t("已启用只读")
                    : t("未连接")}
                </p>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const writable = new FormData(e.currentTarget).has("write");
                    if (confirm(t("生成新令牌并撤销旧令牌？")))
                      run(async () => {
                        reveal((await api("/library/mcp", { writable })).token);
                        await mcp.refetch();
                      });
                  }}
                >
                  <label>
                    {t("允许写入")}
                    <input type="checkbox" name="write" />
                  </label>
                  <button className="primary">{t("生成令牌")}</button>
                </form>
                {token && (
                  <p>
                    {t("仅显示一次")}
                    <br />
                    <code>{token}</code>
                  </p>
                )}
                <button
                  disabled={!mcp.data?.access}
                  onClick={() => {
                    if (confirm(t("撤销令牌？")))
                      run(async () => {
                        await api("/library/mcp", undefined, "DELETE");
                        reveal("");
                        await mcp.refetch();
                      });
                  }}
                >
                  {t("撤销令牌")}
                </button>
              </>
            )}
            {tab === t("关于") && (
              <>
                <h3>Leaflow</h3>
                <p>
                  {t(
                    "自有代码采用 MIT 许可证，不提供任何担保。第三方组件遵循各自许可。",
                  )}
                </p>
                {[
                  ["NOTICE.txt", t("版权与署名")],
                  ["LICENSE.txt", t("MIT 许可证")],
                  ["THIRD_PARTY_NOTICES.txt", t("第三方许可")],
                ].map(([file, name]) => (
                  <p key={file}>
                    <a href={"/assets/" + file}>{name}</a>
                  </p>
                ))}
              </>
            )}
          </fieldset>
        </div>
        <footer>
          {demo ? (
            <a
              href="https://github.com/bhwa233/leaflow-reader"
              target="_blank"
              rel="noopener noreferrer"
            >
              Leaflow on GitHub ↗
            </a>
          ) : (
            <button
              onClick={() =>
                run(async () => {
                  if (
                    config() &&
                    (await hasPending()) &&
                    !confirm(
                      tr(
                        "仍有未同步的修改，退出会丢弃这些修改。继续吗？",
                        "Discard pending changes and sign out?",
                      ),
                    )
                  )
                    return;
                  await api("/better-auth/sign-out", {});
                  clearSaved();
                  clearProgress();
                  localStorage.removeItem("leaflow.scope");
                  localStorage.removeItem("leaflow.folds");
                  for (const key of Object.keys(sessionStorage))
                    if (
                      key.startsWith("leaflow.last.") ||
                      key.startsWith("leaflow.offset.")
                    )
                      sessionStorage.removeItem(key);
                  location.replace("/login");
                })
              }
            >
              {t("退出登录")}
            </button>
          )}
          <output>{busy ? t("处理中…") : note}</output>
        </footer>
      </div>
    </dialog>
  );
}
