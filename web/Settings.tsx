import { SettingChoice } from "./SettingChoice";
import { exportData } from "./exportData";
import {
  Automation,
  autoTab,
  useAutomation,
  confirmDiscard,
} from "./Automation";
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
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import {
  Download,
  Upload,
  Palette,
  Languages,
  UserRound,
  Bot,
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
import { SettingsCenter, type Section } from "./SettingsCenter";
function RulesOverview() {
  const { data } = useAutomation();
  return (
    <span>{data ? data.rules.length + tr(" 条规则", " rules") : autoTab}</span>
  );
}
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
  const [editor, openEditor] = useState(
    modal === t("订阅管理") || modal === autoTab ? modal : "",
  );
  const [dirty, setDirty] = useState(false);
  const [note, say] = useState(""),
    [busy, working] = useState(false),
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
    enabled: !demo,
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
  const changes = useMutation({
    scope: { id: "settings-prefs" },
    mutationKey: ["settings-prefs"],
    mutationFn: ({
      area,
      value,
    }: {
      area: "general" | "ai";
      value: Partial<Prefs>;
    }) =>
      api(
        ("/settings/" + area) as "/settings/general" | "/settings/ai",
        value,
        "PATCH",
      ),
    onError: (e) => say(message(e)),
    onSettled: () => {
      if (client.isMutating({ mutationKey: ["settings-prefs"] }) === 1)
        return client.invalidateQueries({ queryKey: ["prefs"] });
    },
  });
  function patch(area: "general" | "ai", value: Partial<Prefs>) {
    void client.cancelQueries({ queryKey: ["prefs"] });
    client.setQueryData<Prefs>(["prefs"], (prev) => ({
      ...(prev ?? p),
      ...value,
    }));
    changes.mutate({ area, value });
  }
  function saveOptions(value: Partial<NonNullable<typeof options.data>>) {
    if (!options.data) return;
    const o = { ...options.data, ...value };
    if (
      o.days &&
      !("oldest" in value) &&
      !confirm(t("自动清理会永久删除超期文章，收藏除外。确认保存？"))
    )
      return;
    void run(async () => {
      await api("/library/options", o, "PATCH");
      client.setQueryData(["options"], o);
      await client.invalidateQueries();
    });
  }
  const personal = tr("个人偏好", "Personal"),
    subscriptions = tr("订阅", "Subscriptions"),
    storage = tr("数据与存储", "Data & storage");
  const opml = (
    <>
      <a href="/subscriptions/export" download>
        <Download />
        {t("导出 OPML")}
      </a>
      <label className="upload-action">
        <Upload />
        {t("导入 OPML")}
        <input
          type="file"
          accept=".opml,.xml"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file)
              run(async () => {
                const form = new FormData();
                form.append("file", file);
                const { data: d } = await api("/subscriptions/import", form);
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
    </>
  );
  const sections: Section[] = [
    {
      group: personal,
      name: tr("账号", "Account"),
      icon: UserRound,
      body: (
        <>
          <div className="setting-actions">
            <span>{tr("当前登录账号", "Current session")}</span>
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
          </div>
          <details className="password-box">
            <summary>{t("修改密码")}</summary>{" "}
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
              <small>{t("修改后所有设备将退出登录，MCP 令牌随之撤销。")}</small>
              <button className="primary">{t("修改密码")}</button>
            </form>
          </details>
        </>
      ),
    },
    {
      group: personal,
      name: tr("外观", "Appearance"),
      icon: Palette,
      public: true,
      description: tr(
        "调整界面与文章排版，修改会自动保存。",
        "Changes to display and reading styles are saved automatically.",
      ),
      body: (
        <>
          <label>
            {t("正文字号 ·")} {p.contentFontSize}px
            <input
              type="range"
              min="14"
              max="28"
              value={p.contentFontSize}
              onChange={(e) => updateFont({ contentFontSize: +e.target.value })}
            />
          </label>
          <label>
            {t("行距 ·")} {p.contentLineHeight}
            <input
              type="range"
              min="1.3"
              max="2.5"
              step=".05"
              value={p.contentLineHeight}
              onChange={(e) =>
                updateFont({ contentLineHeight: +e.target.value })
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
              onChange={(readerFontFamily) => updateFont({ readerFontFamily })}
            />
          </label>
          <SettingChoice
            label={t("主题")}
            value={p.theme}
            options={[
              ["system", t("跟随系统")],
              ["light", t("浅色")],
              ["dark", t("深色")],
            ]}
            onChange={(theme) => updateFont({ theme })}
          />
          <div className="choice-row">
            <span id="accent-label">{tr("主题色", "Accent color")}</span>
            <div
              className="accent-options"
              role="radiogroup"
              aria-labelledby="accent-label"
            >
              {(
                [
                  ["default", tr("默认 · Leaflow", "Default · Leaflow")],
                  ["teal", tr("青碧", "Teal")],
                  ["blue", tr("海蓝", "Blue")],
                  ["purple", tr("紫罗兰", "Violet")],
                  ["rose", tr("玫红", "Rose")],
                  ["orange", tr("琥珀", "Amber")],
                  ["green", tr("森林绿", "Forest")],
                ] as const
              ).map(([accentColor, name]) => (
                <label key={accentColor} title={name}>
                  <input
                    type="radio"
                    aria-label={name}
                    name="accent-color"
                    value={accentColor}
                    checked={(p.accentColor ?? "default") === accentColor}
                    onChange={() => updateFont({ accentColor })}
                  />
                  <span data-accent={accentColor} aria-hidden="true" />
                </label>
              ))}
            </div>
          </div>
          <SettingChoice<NonNullable<Prefs["interfaceSize"]>>
            label={tr("界面字号", "Interface size")}
            value={p.interfaceSize ?? "standard"}
            options={[
              ["small", tr("小", "Small")],
              ["standard", tr("标准", "Standard")],
              ["large", tr("大", "Large")],
            ]}
            onChange={(interfaceSize) => updateFont({ interfaceSize })}
          />
        </>
      ),
    },
    {
      group: personal,
      name: t("阅读偏好"),
      icon: SlidersHorizontal,
      public: true,
      body: (
        <>
          {(
            [
              ["scrollMarkUnread", t("滚过文章后标为已读")],
              ["hoverMarkUnread", t("鼠标悬停时标为已读")],
              ["renderMarkUnread", t("进入可视区域后标为已读")],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                type="checkbox"
                checked={!!p[k]}
                onChange={(e) => patch("general", { [k]: e.target.checked })}
              />
            </label>
          ))}
          {options.data ? (
            <>
              <label>
                {t("文章排序")}
                <select
                  disabled={!navigator.onLine && !demo}
                  name="oldest"
                  value={options.data.oldest}
                  onChange={(e) => saveOptions({ oldest: +e.target.value })}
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
                    value={options.data.days}
                    onChange={(e) => saveOptions({ days: +e.target.value })}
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
                    checked={!!options.data.keep_unread}
                    onChange={(e) =>
                      saveOptions({ keep_unread: Number(e.target.checked) })
                    }
                  />
                </label>
              )}
            </>
          ) : options.error ? (
            t("读取失败")
          ) : (
            t("加载中…")
          )}
        </>
      ),
    },
    {
      group: subscriptions,
      name: t("添加订阅"),
      icon: Plus,
      body: (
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
      ),
    },
    {
      group: subscriptions,
      name: t("订阅管理"),
      icon: Rss,
      description: tr(
        "编辑订阅源、查看异常或配置 RSSHub。",
        "Edit feeds, check errors or configure RSSHub.",
      ),
      body: (
        <div className="setting-actions">
          <span>
            {feeds.length}
            {tr(" 个订阅源", " feeds")}
          </span>
          <button onClick={() => openEditor(t("订阅管理"))}>
            {tr("管理订阅源", "Manage feeds")}
          </button>
        </div>
      ),
    },
    {
      group: subscriptions,
      name: autoTab,
      icon: Sparkles,
      description: tr(
        "为新文章设置匹配条件、标签和自动操作。",
        "Match new articles, assign tags and run actions.",
      ),
      body: (
        <div className="setting-actions">
          <RulesOverview />
          <button onClick={() => openEditor(autoTab)}>
            {tr("管理规则", "Manage rules")}
          </button>
        </div>
      ),
    },
    {
      group: "AI",
      name: tr("模型与服务", "Models & providers"),
      icon: Bot,
      description: tr(
        "摘要、翻译和自动分类共用此模型。",
        "One model for summaries, translation and automatic tagging.",
      ),
      body: <Provider run={run} />,
    },
    {
      group: "AI",
      name: tr("摘要与翻译", "Summaries & translation"),
      icon: Languages,
      body: (
        <>
          <label>
            {t("打开文章时自动生成 AI 摘要")}
            <input
              type="checkbox"
              checked={p.summary}
              onChange={(e) => patch("ai", { summary: e.target.checked })}
            />
          </label>
          <label>
            {t("摘要和翻译语言")}
            <select
              value={p.actionLanguage}
              onChange={(e) => patch("ai", { actionLanguage: e.target.value })}
            >
              {Object.entries({
                "zh-CN": "简体中文",
                "zh-TW": "繁體中文",
                en: "English",
                ja: "日本語",
                ko: "한국어",
                fr: "Français",
                de: "Deutsch",
                es: "Español",
              }).map(([s, language]) => (
                <option key={s} value={s}>
                  {language}
                </option>
              ))}
            </select>
          </label>
        </>
      ),
    },
    {
      group: storage,
      name: tr("数据与备份", "Data & backups"),
      icon: Database,
      body: (
        <>
          <div className="backup-group">
            <span>{tr("订阅源", "Feeds")}</span>
            {opml}
          </div>
          <div className="backup-group">
            <span>{tr("文章", "Articles")}</span>
            <button onClick={() => run(() => exportData("csv"))}>
              {tr("导出文章 CSV", "Export articles CSV")}
            </button>
            <button onClick={() => run(() => exportData("md"))}>
              {tr("导出 Markdown", "Export Markdown")}
            </button>
          </div>
          <div className="backup-group">
            <span>{tr("完整备份", "Full backup")}</span>
            <button onClick={() => run(() => exportData("json"))}>
              {t("下载 JSON 备份")}
            </button>
            <label className="upload-action">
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
          </div>
          <small>{t("备份含文章及可能携带密钥的订阅地址，请妥善保管。")}</small>
          <button
            className="danger"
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
        </>
      ),
    },
    {
      group: storage,
      name: tr("离线与缓存", "Offline & cache"),
      icon: HardDrive,
      body: <OfflineSettings run={run} />,
    },
    {
      group: tr("开发者", "Developer"),
      name: t("MCP 连接"),
      icon: Plug,
      body: (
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
      ),
    },
    {
      group: tr("其他", "Other"),
      name: t("关于") + " Leaflow",
      icon: Info,
      public: true,
      body: (
        <>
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
          <a
            href="https://github.com/bhwa233/leaflow-reader"
            target="_blank"
            rel="noopener noreferrer"
          >
            Leaflow on GitHub ↗
          </a>
        </>
      ),
    },
  ];
  return (
    <SettingsCenter
      sections={sections.filter((s) => !demo || s.public)}
      initial={modal}
      close={close}
      busy={busy}
      note={note}
      editor={editor}
      openEditor={(name) => {
        say("");
        openEditor(name);
      }}
      canLeave={() => !dirty || confirmDiscard()}
      back={() => {
        openEditor("");
        say("");
      }}
    >
      {editor === autoTab ? (
        <Automation {...{ feeds, run, changed, setDirty }} />
      ) : (
        <FeedManager {...{ feeds, changed, run, opml }} />
      )}
    </SettingsCenter>
  );
}
