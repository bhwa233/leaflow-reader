import { imageAttachment } from "../media";
import { useState, type ReactNode } from "react";
import { api, client, type Feed, type Row, safe } from "./api";
import type { Rules } from "../contracts";
import { language } from "./i18n";
import { stash, snapshots, clearSaved, removeSaved } from "./offlineStore";
export const tr = (zh: string, en: string) => (language === "en" ? en : zh);
export async function updateFeed(f: Feed, patch: Rules) {
  await api(`/library/rules/${f.feedId}`, { ...f.rules, ...patch }, "PUT");
  await Promise.all(
    ["feeds", "list", "counts"].map((k) =>
      client.invalidateQueries({ queryKey: [k] }),
    ),
  );
}
export function FeedRules({
  f,
  run,
}: {
  f: Feed;
  run: (job: () => Promise<unknown>) => Promise<void>;
}) {
  const r = f.rules ?? {};
  const choices = [
    [
      "mode",
      "列表视图",
      "List",
      ["inherit", "compact", "article", "card"],
      ["跟随全局", "紧凑", "文章", "卡片"],
    ],
    [
      "reading",
      "阅读方式",
      "Open",
      ["feed", "full", "original"],
      ["订阅正文", "提取全文", "原网页"],
    ],
    [
      "ai",
      "自动 AI",
      "Automatic AI",
      ["inherit", "off", "summary", "translate"],
      ["跟随全局", "关闭", "摘要", "翻译"],
    ],
    [
      "mark",
      "自动已读",
      "Mark read",
      ["inherit", "off", "open", "scroll", "hover", "visible"],
      ["跟随全局", "关闭", "打开", "滚过", "悬停", "可见"],
    ],
  ] as const;
  return (
    <form
      className="feed-rules"
      key={JSON.stringify(r)}
      onSubmit={(e) => {
        e.preventDefault();
        const d = new FormData(e.currentTarget);
        void run(() =>
          updateFeed(f, {
            ...Object.fromEntries(d),
            paused: d.has("paused"),
            pinned: d.has("pinned"),
            exclude: String(d.get("exclude"))
              .split(/[,，\n]/)
              .map((v) => v.trim())
              .filter(Boolean),
          }),
        );
      }}
    >
      {choices.map(([k, zh, en, opts, names]) => (
        <label key={k}>
          {tr(zh, en)}
          <select name={k} defaultValue={r[k] ?? opts[0]}>
            {opts.map((o, i) => (
              <option key={o} value={o}>
                {tr(names[i], o)}
              </option>
            ))}
          </select>
        </label>
      ))}
      <label>
        {tr("置顶", "Pin")}
        <input type="checkbox" name="pinned" defaultChecked={r.pinned} />
      </label>
      <label>
        {tr("暂停更新", "Pause refresh")}
        <input type="checkbox" name="paused" defaultChecked={r.paused} />
      </label>
      <input
        name="exclude"
        defaultValue={r.exclude?.join(", ")}
        placeholder={tr(
          "屏蔽标题或摘要关键词，逗号分隔",
          "Exclude title / excerpt keywords, comma separated",
        )}
      />
      <button>{tr("保存阅读规则", "Save feed rules")}</button>
    </form>
  );
}
export function OfflinePanel() {
  const [rows, set] = useState(snapshots);
  return (
    <details className="saved">
      <summary>
        {tr("本机离线文章", "Offline articles")} · {rows.length} ·{" "}
        {Math.ceil(new Blob([JSON.stringify(rows)]).size / 1024)} KB
      </summary>
      {rows.map((r) => (
        <details key={r.id}>
          <summary>{r.title}</summary>
          <p style={{ whiteSpace: "pre-wrap" }}>{r.body}</p>
          <button
            onClick={() => {
              removeSaved(r.id);
              set(snapshots());
            }}
          >
            {tr("移除", "Remove")}
          </button>
        </details>
      ))}
      {!!rows.length && (
        <button
          onClick={() => {
            if (confirm(tr("清空本机离线文章？", "Clear offline articles?"))) {
              clearSaved();
              set([]);
            }
          }}
        >
          {tr("清空缓存", "Clear cache")}
        </button>
      )}
    </details>
  );
}
export function saveOffline(row: Row, html?: string) {
  const key = stash + row.entries.id;
  if (localStorage.getItem(key)) {
    if (confirm(tr("移除离线副本？", "Remove offline copy?")))
      removeSaved(row.entries.id);
    return;
  }
  if (
    !confirm(
      tr(
        "保存纯文本到此设备？离线页面无需登录即可查看，退出账号时清除。",
        "Save text on this device? Available without signing in offline. Cleared on logout.",
      ),
    )
  )
    return;
  const template = document.createElement("template");
  template.innerHTML = (html || row.entries.content || "").replace(
    /<\/?(?:p|div|br|li|h[1-6])\b[^>]*>/gi,
    "\n",
  );
  const body =
    template.content.textContent?.trim() || row.entries.description || "";
  if (!body.trim()) return tr("此文没有可保存的文字", "No text to save");
  localStorage.setItem(
    key,
    JSON.stringify({
      id: row.entries.id,
      title: row.entries.title || row.feeds.title,
      body,
    }),
  );
  return tr("已保存到本机", "Saved on device");
}
export function Media({ row }: { row: Row }) {
  const [selected, show] = useState("");
  return (
    <div className="media">
      {row.entries.attachments?.map(({ url, type }) => {
        if (!safe(url)) return null;
        const v = type.startsWith("video") || /\.(mp4|webm)(\?|$)/i.test(url),
          a = type.startsWith("audio") || /\.(mp3|m4a|ogg)(\?|$)/i.test(url),
          image = imageAttachment({ url, type });
        return (
          <div key={url}>
            {v ? (
              <video controls preload="none" src={url} />
            ) : a ? (
              <audio controls preload="none" src={url} />
            ) : image ? (
              <button onClick={() => show(url)}>
                <img
                  loading="lazy"
                  alt={tr("查看图片", "View image")}
                  referrerPolicy="no-referrer"
                  src={url}
                />
              </button>
            ) : null}
            <a href={url} rel="noreferrer" target="_blank">
              {tr("附件", "Attachment")} · {type || "↗"}
            </a>
          </div>
        );
      })}
      {selected && (
        <button className="lightbox" onClick={() => show("")}>
          <img referrerPolicy="no-referrer" alt="" src={selected} />
        </button>
      )}
    </div>
  );
}
export function highlight(value: string, term: string): ReactNode {
  if (!term) return value;
  return value
    .split(
      new RegExp("(" + term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "gi"),
    )
    .map((s, i) => (i % 2 ? <mark key={i}>{s}</mark> : s));
}
export type SearchOptions = {
  scope: string;
  status: string;
  field: "title" | "author" | "content" | "all";
  start: string;
  end: string;
  order: "asc" | "desc";
  tag: string;
};
export const emptySearch: SearchOptions = {
  scope: "all",
  status: "all",
  field: "all",
  start: "",
  end: "",
  order: "desc",
  tag: "",
};
export function SearchPanel({
  feeds,
  groups,
  value,
  apply,
  tags,
  term,
}: {
  feeds: Feed[];
  groups: string[];
  value: SearchOptions;
  apply: (q: string, s: SearchOptions) => void;
  tags: string[];
  term: string;
}) {
  const [s, set] = useState(value);
  function field(k: keyof SearchOptions, options: string[][]) {
    return (
      <select
        aria-label={k}
        value={s[k]}
        onChange={(e) => set({ ...s, [k]: e.target.value })}
      >
        {options.map(([v, label]) => (
          <option key={v} value={v}>
            {label}
          </option>
        ))}
      </select>
    );
  }
  return (
    <form
      className="advanced"
      onSubmit={(e) => {
        e.preventDefault();
        apply(String(new FormData(e.currentTarget).get("q")).trim(), s);
      }}
    >
      <input
        name="q"
        defaultValue={term}
        maxLength={120}
        placeholder={tr("关键词（可选）", "Keywords (optional)")}
      />
      {field("scope", [
        ["all", tr("全部订阅", "All feeds")],
        ...groups.map((g) => ["group:" + g, "▸ " + g]),
        ...feeds.map((f) => [f.feedId, f.title || f.feeds.title]),
      ])}
      {field("status", [
        ["all", tr("全部状态", "Any state")],
        ["unread", tr("未读", "Unread")],
        ["read", tr("已读", "Read")],
        ["star", tr("收藏", "Saved")],
      ])}
      {field("field", [
        ["all", tr("全部字段", "All fields")],
        ["title", tr("标题", "Title")],
        ["content", tr("正文", "Body")],
        ["author", tr("作者", "Author")],
      ])}
      <div>
        {[1, 7, 30].map((n) => (
          <button
            type="button"
            key={n}
            onClick={() => {
              const d = new Date();
              d.setDate(d.getDate() - n + 1);
              set({
                ...s,
                start: new Date(+d - d.getTimezoneOffset() * 60000)
                  .toISOString()
                  .slice(0, 10),
                end: "",
              });
            }}
          >
            {n === 1 ? tr("今天", "Today") : n + tr(" 天", " days")}
          </button>
        ))}
      </div>
      {(["start", "end"] as const).map((k) => (
        <input
          key={k}
          type="date"
          aria-label={k}
          max={k === "start" ? s.end : undefined}
          value={s[k]}
          onChange={(e) => set({ ...s, [k]: e.target.value })}
        />
      ))}
      {field("order", [
        ["desc", tr("最新优先", "Newest")],
        ["asc", tr("最早优先", "Oldest")],
      ])}
      {field("tag", [
        ["", tr("所有标签", "All tags")],
        ...tags.map((t) => [t, t]),
      ])}
      <button className="primary">{tr("筛选", "Apply")}</button>
    </form>
  );
}
export type Action = [string, () => unknown];
export type Popup = {
  x: number;
  y: number;
  actions: Action[];
  body?: ReactNode;
};
export function MenuLayer({
  popup,
  close,
  fail,
}: {
  popup: Popup;
  close: () => void;
  fail: (e: unknown) => void;
}) {
  return (
    <div
      className="menu-mask"
      onClick={close}
      onContextMenu={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div
        role="menu"
        className="action-sheet"
        style={{
          left: Math.max(
            5,
            Math.min(innerWidth - (popup.body ? 330 : 225), popup.x),
          ),
          top: Math.max(
            8,
            Math.min(
              innerHeight -
                Math.min(
                  innerHeight * 0.8,
                  popup.body ? 520 : popup.actions.length * 34 + 20,
                ),
              popup.y,
            ),
          ),
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {popup.body}
        {popup.actions.map(([name, fn]) => (
          <button
            key={name}
            role="menuitem"
            onClick={() => {
              close();
              try {
                Promise.resolve(fn()).catch(fail);
              } catch (e) {
                fail(e);
              }
            }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}
export function shortcuts() {
  return (
    <div className="key-list">
      {Object.entries({
        "J / K": tr("下一篇 / 上一篇", "Next / previous"),
        "N / P": tr("下篇 / 上篇未读", "Next / previous unread"),
        "]": tr("下个未读源", "Next unread feed"),
        M: tr("已读 / 未读", "Toggle read"),
        S: tr("收藏", "Bookmark"),
        O: tr("打开原文", "Original"),
        V: tr("列表视图", "Layout"),
        R: tr("刷新", "Refresh"),
        F: tr("提取全文", "Full text"),
        T: tr("翻译", "Translate"),
        "Shift A": tr("批量已读", "Mark all read"),
        "/": tr("搜索", "Search"),
        Esc: tr("返回", "Back"),
      }).map(([k, v]) => (
        <div key={k}>
          <kbd>{k}</kbd>
          {v}
        </div>
      ))}
    </div>
  );
}
