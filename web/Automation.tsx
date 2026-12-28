import {
  ArrowDown,
  ArrowUp,
  Bell,
  ChevronDown,
  Copy,
  EyeOff,
  History,
  ListFilter,
  Plus,
  RefreshCw,
  Rss,
  Trash2,
  Workflow,
  Zap,
  Tags,
  Webhook,
  TextCursorInput,
  ScanSearch,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { request, date, type Feed } from "./api";
import { tr } from "./ReaderTools";
import type { Rule, Config } from "../actionSchema";
type Props = {
  feeds: Feed[];
  run: (fn: () => Promise<unknown>) => Promise<void>;
  changed: () => void;
};
type Log = {
  id: number;
  rule: string;
  title: string;
  state: string;
  attempts: number;
  error: string | null;
  kind: string;
  created: number;
};
type Hit = { id: string; title: string; source: string };
type Cond = Rule["conditions"][number];
type Result = Config & { logs: Log[] };
const path = "/library/automation";
export const autoTab = tr("自动化", "Automation");
const fields = {
  status: tr("文章状态", "Status"),
  siteUrl: tr("网站地址", "Website"),
  feedUrl: tr("订阅地址", "Feed URL"),
  mediaCount: tr("媒体数量", "Media count"),
  duration: tr("最长附件（秒）", "Longest attachment (s)"),
  title: tr("标题", "Title"),
  description: tr("摘要", "Description"),
  content: tr("正文", "Body"),
  author: tr("作者", "Author"),
  feed: tr("订阅名称", "Feed"),
  group: tr("分组", "Folder"),
  domain: tr("域名", "Domain"),
  url: tr("链接", "URL"),
  type: tr("媒体类型", "Media type"),
  length: tr("正文长度", "Body length"),
  hours: tr("发布距今小时", "Age (hours)"),
  published: tr("发布时间", "Published"),
  view: tr("视图编号", "View ID"),
  sourceId: tr("订阅 ID", "Feed ID"),
};
const ops = {
  notEquals: tr("不等于", "Not equal"),
  contains: tr("包含", "Contains"),
  excludes: tr("不包含", "Excludes"),
  equals: tr("等于", "Equals"),
  starts: tr("开头为", "Starts with"),
  ends: tr("结尾为", "Ends with"),
  regex: tr("正则", "Regex"),
  lt: tr("小于 / 早于", "Less / before"),
  gt: tr("大于 / 晚于", "Greater / after"),
};
const labels = {
  notify: tr("新文章通知", "Notify devices"),
  original: tr("直接打开原网页", "Open source site"),
  read: tr("标为已读", "Mark read"),
  star: tr("收藏", "Star"),
  hide: tr("隐藏", "Hide"),
  full: tr("打开时提取全文", "Open full text"),
  summary: tr("AI 摘要", "AI summary"),
  translate: tr("AI 翻译", "AI translate"),
  classify: tr("AI 分类", "AI tag"),
};
const entries = <T extends Record<string, string>>(o: T) =>
  Object.entries(o) as [keyof T & string, string][];
const empty = (): Cond => ({ field: "title", op: "contains", value: "" });
const fresh = (): Rule => ({
  id: crypto.randomUUID(),
  enabled: true,
  name: "",
  match: "all",
  feeds: [],
  conditions: [empty()],
  actions: [],
  tags: [],
  webhook: "",
  language: "zh-CN",
});
export function useAutomation() {
  return useQuery({
    queryKey: ["automation"],
    queryFn: async () => (await (await request(path)).json()) as Result,
  });
}
export async function saveConfig(data: Config) {
  const { revision, rules, minutes, capacity } = data;
  await request(path, { revision, rules, minutes, capacity }, "PUT");
}
function DevicePush({ run }: Pick<Props, "run">) {
  const [active, setActive] = useState(false);
  const supported =
    "PushManager" in window &&
    "Notification" in window &&
    "serviceWorker" in navigator;
  useEffect(() => {
    if (supported)
      void navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((s) => setActive(!!s))
        .catch(() => {});
  }, [supported]);
  const toggle = () =>
    run(async () => {
      if (!active && (await Notification.requestPermission()) !== "granted")
        throw Error(
          tr("请允许本站发送通知", "Allow notifications for this site"),
        );
      const manager = (await navigator.serviceWorker.ready).pushManager;
      const endpoint = path + "/push";
      if (active) {
        const sub = await manager.getSubscription();
        if (sub) {
          await request(endpoint, { endpoint: sub.endpoint }, "DELETE");
          await sub.unsubscribe();
        }
        setActive(false);
        return;
      }
      const { key } = await (await request(endpoint)).json();
      const sub = await manager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: key,
      });
      try {
        await request(endpoint, sub.toJSON());
        setActive(true);
      } catch (e) {
        await sub.unsubscribe();
        throw e;
      }
    });
  return supported ? (
    <button type="button" onClick={toggle}>
      <Bell />
      {active
        ? tr("关闭本设备推送", "Disable push on this device")
        : tr("启用本设备推送", "Enable push on this device")}
    </button>
  ) : (
    <small>{tr("当前浏览器不支持 Web Push", "Web Push unavailable")}</small>
  );
}
export function confirmDiscard() {
  return confirm(
    tr("放弃尚未保存的规则修改？", "Discard unsaved changes to this rule?"),
  );
}

function summary(r: Rule) {
  const c = r.conditions[0];
  const value =
    c.field === "status"
      ? c.value === "read"
        ? tr("已读", "Read")
        : tr("已收藏", "Starred")
      : c.value;
  const when =
    [fields[c.field], ops[c.op], value].join(" ") +
    (r.conditions.length > 1 ? " +" + (r.conditions.length - 1) : "");
  const then = [
    ...r.actions.map((a) => labels[a]),
    ...r.tags.map((v) => "#" + v),
    r.rewrites?.length && tr("内容重写", "Rewrite"),
    (r.webhook || r.webhooks?.length) && "Webhook",
  ]
    .filter(Boolean)
    .join(" · ");
  return { when, then };
}

function normalize(rule: Rule): Rule {
  return rule.match === "any"
    ? {
        ...rule,
        match: "all",
        conditions: rule.conditions.map((c, i) => ({ ...c, group: i })),
      }
    : rule;
}

const pages = [
  [tr("规则", "Rules"), Workflow],
  [tr("隐藏的文章", "Hidden articles"), EyeOff],
  [tr("执行记录", "Activity"), History],
] as const;

export function Automation({
  feeds,
  run,
  changed,
  setDirty,
}: Props & { setDirty: (dirty: boolean) => void }) {
  const query = useAutomation();
  const [selected, select] = useState(""),
    [draft, set] = useState<Rule>(),
    [tags, tag] = useState(""),
    [tab, switchTab] = useState(0),
    [collapsed, collapse] = useState(false);
  const [hits, preview] = useState<Hit[]>(),
    [offset, page] = useState(0),
    [more, next] = useState(false);
  const hidden = useQuery({
    queryKey: ["hidden-articles"],
    enabled: tab === 1,
    queryFn: async () =>
      (await (await request(path + "/hidden")).json()).items as Hit[],
  });
  const workspace = useRef<HTMLDivElement>(null);
  const activeId = draft?.id ?? selected;
  useEffect(() => {
    if (activeId)
      workspace.current
        ?.querySelector(".rule-item[aria-current]")
        ?.scrollIntoView({ block: "nearest" });
  }, [activeId, tab]);
  const dirty = !!draft;
  useEffect(() => {
    setDirty(dirty);
    return () => setDirty(false);
  }, [dirty, setDirty]);
  const data = query.data;
  if (!data)
    return (
      <button onClick={() => query.refetch()}>
        {query.isError ? tr("重试", "Retry") : tr("加载中…", "Loading…")}
      </button>
    );
  const rules = data.rules;
  const saved = rules.find((x) => x.id === selected) ?? rules[0];
  const r = draft ?? (saved && normalize(saved));
  const index = rules.findIndex((x) => x.id === r?.id);
  const tagText = draft ? tags : (r?.tags.join(", ") ?? "");
  const list = r && index < 0 ? [...rules, r] : rules;
  const current = (): Rule => ({
    ...r,
    tags: tagText
      .split(/[,，]/)
      .map((v) => v.trim())
      .filter(Boolean),
  });
  function edit(id: string, item?: Rule) {
    select(id);
    set(item);
    tag(item?.tags.join(", ") || "");
    preview(undefined);
    collapse(false);
  }
  function create() {
    if (dirty && !confirmDiscard()) return;
    edit(saved?.id ?? "", fresh());
  }
  function patch(p: Partial<Rule>) {
    if (!draft) tag(tagText);
    set({ ...r, ...p });
    preview(undefined);
  }
  const save = (list: Rule[], id: string) =>
    run(async () => {
      await saveConfig({ ...data, rules: list });
      await query.refetch();
      edit(id);
      changed();
    });
  const move = (d: number) => {
    const list = [...rules];
    list.splice(index + d, 0, ...list.splice(index, 1));
    return save(list, r.id);
  };
  const test = (start: number, ids?: string[]) =>
    run(async () => {
      const res = (await (
        await request(path + "/preview", {
          rule: current(),
          offset: ids ? 0 : start,
          ids,
        })
      ).json()) as { hits: Hit[]; count: number };
      if (ids) {
        changed();
        preview(undefined);
        return;
      }
      preview(res.hits);
      page(start);
      next(res.count === 20);
    });
  const newRule = (
    <button className="primary" onClick={create}>
      <Plus />
      {tr("新建规则", "New rule")}
    </button>
  );
  return (
    <div className="automation">
      <div className="auto-heading">
        <h2>{autoTab}</h2>
        <DevicePush run={run} />
      </div>
      <div className="auto-tabs">
        {pages.map(([title, Icon], i) => (
          <button
            key={title}
            aria-pressed={tab === i}
            onClick={() => switchTab(i)}
          >
            <Icon />
            {title}
            {i === 0 && <span>{rules.length}</span>}
          </button>
        ))}
      </div>
      {tab === 1 ? (
        <div className="auto-history">
          <h3>
            {tr("隐藏的文章 · 最近 50 篇", "Hidden articles · latest 50")}
          </h3>
          {hidden.isError ? (
            <button onClick={() => hidden.refetch()}>
              {tr("重试", "Retry")}
            </button>
          ) : hidden.isPending ? (
            <p>{tr("加载中…", "Loading…")}</p>
          ) : hidden.data.length === 0 ? (
            <p>{tr("暂无隐藏文章", "No hidden articles")}</p>
          ) : (
            hidden.data.map((h) => (
              <div key={h.id}>
                <span>{h.title}</span>
                <button
                  onClick={() =>
                    run(async () => {
                      await request(path + "/show", { id: h.id });
                      await hidden.refetch();
                      changed();
                    })
                  }
                >
                  {tr("恢复显示", "Unhide")}
                </button>
              </div>
            ))
          )}
        </div>
      ) : tab === 2 ? (
        <div className="auto-history">
          <div>
            <h3>{tr("最近执行记录", "Recent activity")}</h3>
            <button onClick={() => query.refetch()}>
              <RefreshCw />
              {tr("刷新", "Refresh")}
            </button>
          </div>
          {!data.logs.length && (
            <p>{tr("暂无执行记录", "No recent activity")}</p>
          )}
          {data.logs.map((l) => (
            <div key={l.id}>
              <span>
                <small>
                  {date(l.created)} ·{" "}
                  {rules.find((x) => x.id === l.rule)?.name || "—"} · {l.kind} ·{" "}
                  {l.state}{" "}
                  {l.error && " · " + l.error + " (" + l.attempts + "/3)"}
                </small>
                {l.title}
              </span>
            </div>
          ))}
        </div>
      ) : !r ? (
        <div className="auto-empty">
          <Workflow />
          <h3>{tr("创建第一条自动化规则", "Create your first rule")}</h3>
          <p>
            {tr(
              "为新文章设置匹配条件，自动收藏、添加标签或生成摘要。",
              "Match new articles to automatically star, tag or summarize them.",
            )}
          </p>
          {newRule}
        </div>
      ) : (
        <div
          ref={workspace}
          className={"rule-workspace" + (collapsed ? " collapsed" : "")}
        >
          <div className="rule-list">
            <div className="rule-add">{newRule}</div>
            {list.map((item, i) => {
              const active = r.id === item.id;
              const rule = active ? current() : item;
              const { when, then } = summary(rule);
              return (
                <button
                  className="rule-item"
                  key={item.id}
                  style={{ order: i * 2 }}
                  aria-current={active ? "true" : undefined}
                  onClick={() => {
                    if (active) {
                      collapse(!collapsed);
                      return;
                    }
                    if (!dirty || confirmDiscard()) edit(item.id);
                  }}
                >
                  <strong>
                    <span
                      className={"rule-dot" + (rule.enabled ? " enabled" : "")}
                      title={
                        rule.enabled
                          ? tr("已启用", "Enabled")
                          : tr("已停用", "Disabled")
                      }
                    />
                    {rule.name || tr("未命名规则", "Untitled rule")}
                    {active && dirty && " *"}
                    <ChevronDown />
                  </strong>
                  <small>{when}</small>
                  <small>
                    → {then || tr("尚未选择动作", "No actions yet")}
                  </small>
                </button>
              );
            })}
            <small className="rule-help">
              {tr(
                "新文章按列表顺序执行所有匹配的规则。标签会合并，优先展示首个 AI 阅读动作。",
                "Rules run in order on new articles. Tags merge. The first AI reading action takes priority.",
              )}
            </small>
          </div>
          <form
            className="rule-editor"
            key={r.id}
            style={{ order: (index < 0 ? rules.length : index) * 2 + 1 }}
            onSubmit={(e) => {
              e.preventDefault();
              const item = current();
              if (
                (item.webhook || item.webhooks?.length) &&
                !confirm(
                  tr(
                    "确认向所填地址发送文章数据？勾选完整数据会包含正文和附件。",
                    "Send matched articles to these endpoints, including content and attachments if selected?",
                  ),
                )
              )
                return;
              void save(
                rules.some((x) => x.id === item.id)
                  ? rules.map((x) => (x.id === item.id ? item : x))
                  : [...rules, item],
                item.id,
              );
            }}
          >
            <div className="rule-toolbar">
              <input
                required
                autoFocus={index < 0}
                maxLength={80}
                aria-label={tr("规则名称", "Rule name")}
                placeholder={tr("规则名称", "Rule name")}
                value={r.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
              <label className="rule-enable">
                <input
                  type="checkbox"
                  role="switch"
                  checked={r.enabled}
                  onChange={(e) => patch({ enabled: e.target.checked })}
                />
                {tr("启用规则", "Enabled")}
              </label>
              {index >= 0 && (
                <div className="rule-commands">
                  <button
                    type="button"
                    title={tr("上移", "Move up")}
                    disabled={dirty || index === 0}
                    onClick={() => move(-1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    title={tr("下移", "Move down")}
                    disabled={dirty || index === rules.length - 1}
                    onClick={() => move(1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    type="button"
                    title={tr("复制", "Duplicate")}
                    disabled={dirty}
                    onClick={() =>
                      edit(r.id, {
                        ...r,
                        id: crypto.randomUUID(),
                        name: r.name.slice(0, 76) + " (2)",
                        enabled: false,
                      })
                    }
                  >
                    <Copy />
                  </button>
                  <button
                    type="button"
                    title={tr("删除", "Delete")}
                    className="rule-delete"
                    onClick={() => {
                      if (
                        confirm(
                          tr(
                            "删除规则？已执行的动作不会撤回。",
                            "Delete rule? Past actions remain.",
                          ),
                        )
                      )
                        void save(
                          rules.filter((x) => x.id !== r.id),
                          rules[index - 1]?.id ?? "",
                        );
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>
              )}
            </div>
            <div className="rule-scroll" hidden={!!hits}>
              <div className="rule-columns">
                <RuleConditions r={r} feeds={feeds} patch={patch} />
                <RuleActions
                  r={r}
                  patch={patch}
                  tagText={tagText}
                  onTags={(value) => {
                    if (!draft) set(r);
                    tag(value);
                    preview(undefined);
                  }}
                />
              </div>{" "}
              <small>
                {tr(
                  "至少选择一个动作、标签或 Webhook。历史批量执行只处理本地动作，不发送通知或 Webhook。",
                  "Choose an action, tag or webhook. History only applies local actions.",
                )}
              </small>
            </div>{" "}
            {hits && (
              <div className="rule-preview">
                <div className="preview-title">
                  <button type="button" onClick={() => preview(undefined)}>
                    <X />
                    {tr("返回编辑", "Back to rule")}
                  </button>
                  <strong>
                    {tr("匹配", "Matched")} {hits.length} · {tr("第", "Page ")}
                    {1 + offset / 20}
                  </strong>
                </div>
                {hits.map((h) => (
                  <p key={h.id}>
                    {h.source} · {h.title}
                  </p>
                ))}
                <div className="feed-actions">
                  <button
                    type="button"
                    disabled={!offset}
                    onClick={() => test(offset - 20)}
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    disabled={!more}
                    onClick={() => test(offset + 20)}
                  >
                    →
                  </button>
                  <button
                    type="button"
                    disabled={
                      !hits.length ||
                      (!current().tags.length &&
                        !r.rewrites?.length &&
                        !r.actions.some((a) =>
                          ["read", "star", "hide", "full", "original"].includes(
                            a,
                          ),
                        ))
                    }
                    onClick={() =>
                      confirm(
                        tr(
                          "仅对本页匹配文章执行本地动作？",
                          "Apply local actions to these matches?",
                        ),
                      ) &&
                      test(
                        0,
                        hits.map((h) => h.id),
                      )
                    }
                  >
                    {tr("对本页执行", "Apply to page")}
                  </button>
                </div>
              </div>
            )}
            <div className="rule-footer">
              <button type="button" onClick={() => test(0)}>
                <ScanSearch />
                {tr("预览匹配", "Preview")}
              </button>
              {dirty && (
                <button type="button" onClick={() => edit(saved?.id || "")}>
                  {tr("取消", "Cancel")}
                </button>
              )}
              <button className="primary" disabled={!dirty}>
                {tr("保存规则", "Save rule")}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

type RuleFields = { r: Rule; patch: (p: Partial<Rule>) => void };
function RuleConditions({ r, feeds, patch }: RuleFields & { feeds: Feed[] }) {
  return (
    <section className="rule-when">
      <h3>
        <ListFilter />
        {tr("匹配条件", "When")}
      </h3>
      <details className="rule-scope">
        <summary>
          <Rss />
          <span>
            {r.feeds.length
              ? tr("指定订阅", "Selected feeds") + " · " + r.feeds.length
              : tr("全部订阅", "All feeds")}
          </span>
          <ChevronDown />
        </summary>
        <button type="button" onClick={() => patch({ feeds: [] })}>
          {tr("清除限制", "Clear selection")}
        </button>
        {feeds.map((f) => (
          <label key={f.feedId}>
            <input
              type="checkbox"
              checked={r.feeds.includes(f.feedId)}
              onChange={(e) =>
                patch({
                  feeds: e.target.checked
                    ? [...r.feeds, f.feedId]
                    : r.feeds.filter((id) => id !== f.feedId),
                })
              }
            />
            {f.title || f.feeds.title}
          </label>
        ))}
      </details>
      <small>
        {tr(
          "同一组内必须全部满足，满足任意一组即可执行。",
          "Match every condition in any one group.",
        )}
      </small>
      {r.conditions.map((c, i) => {
        const update = (v: Partial<Cond>) =>
          patch({
            conditions: r.conditions.map((x, n) =>
              i === n ? { ...x, ...v } : x,
            ),
          });
        const num = [
          "hours",
          "length",
          "published",
          "duration",
          "mediaCount",
        ].includes(c.field);
        return (
          <div key={i} className="condition-block">
            {i > 0 && (
              <small className="rule-join">
                {(c.group ?? 0) === (r.conditions[i - 1].group ?? 0)
                  ? "AND"
                  : "OR"}
              </small>
            )}
            <div className="condition">
              <select
                aria-label={tr("匹配字段", "Field")}
                value={c.field}
                onChange={(e) =>
                  update({
                    field: e.target.value as Cond["field"],
                    op:
                      e.target.value === "status"
                        ? "equals"
                        : [
                              "hours",
                              "length",
                              "published",
                              "duration",
                              "mediaCount",
                            ].includes(e.target.value)
                          ? "lt"
                          : "contains",
                    value: e.target.value === "status" ? "read" : "",
                  })
                }
              >
                {entries(fields).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <select
                aria-label={tr("比较方式", "Operator")}
                value={c.op}
                onChange={(e) => update({ op: e.target.value as Cond["op"] })}
              >
                {entries(ops)
                  .filter(([k]) =>
                    c.field === "status"
                      ? ["equals", "notEquals"].includes(k)
                      : num
                        ? ["equals", "notEquals", "gt", "lt"].includes(k)
                        : k !== "gt" && k !== "lt",
                  )
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </select>
              {c.field === "status" ? (
                <select
                  aria-label={tr("匹配值", "Value")}
                  value={c.value}
                  onChange={(e) => update({ value: e.target.value })}
                >
                  <option value="read">{tr("已读", "Read")}</option>
                  <option value="collected">{tr("已收藏", "Starred")}</option>
                </select>
              ) : (
                <input
                  required
                  maxLength={256}
                  aria-label={tr("匹配值", "Value")}
                  value={c.value}
                  placeholder={
                    c.field === "type"
                      ? "text / image / video / audio"
                      : c.field === "published"
                        ? "2026-01-01"
                        : c.op === "regex"
                          ? "RE2"
                          : tr("匹配值", "Value")
                  }
                  onChange={(e) => update({ value: e.target.value })}
                />
              )}
              <button
                type="button"
                aria-label={tr("删除条件", "Remove condition")}
                disabled={r.conditions.length === 1}
                onClick={() =>
                  patch({
                    conditions: r.conditions.filter((x) => x !== c),
                  })
                }
              >
                ×
              </button>
            </div>
            {(i === r.conditions.length - 1 ||
              (r.conditions[i + 1].group ?? 0) !== (c.group ?? 0)) && (
              <button
                type="button"
                onClick={() =>
                  patch({
                    conditions: [
                      ...r.conditions.slice(0, i + 1),
                      { ...empty(), group: c.group ?? 0 },
                      ...r.conditions.slice(i + 1),
                    ],
                  })
                }
              >
                <Plus /> AND · {tr("添加条件", "Add condition")}
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        onClick={() =>
          patch({
            conditions: [
              ...r.conditions,
              {
                ...empty(),
                group: 1 + (r.conditions.at(-1)?.group ?? 0),
              },
            ],
          })
        }
      >
        <Plus /> OR · {tr("添加条件组", "Add group")}
      </button>
    </section>
  );
}
function RuleActions({
  r,
  patch,
  tagText,
  onTags,
}: RuleFields & { tagText: string; onTags: (value: string) => void }) {
  return (
    <section className="rule-then">
      <h3>
        <Zap />
        {tr("执行动作", "Then")}
      </h3>
      <div className="rule-actions">
        {" "}
        {entries(labels).map(([a, label]) => (
          <label key={a}>
            <input
              type="checkbox"
              checked={r.actions.includes(a)}
              onChange={(e) =>
                patch({
                  actions: e.target.checked
                    ? [...r.actions, a]
                    : r.actions.filter((x) => x !== a),
                })
              }
            />
            {label}
          </label>
        ))}
      </div>
      <label className="rule-tags" htmlFor="rule-tags">
        <Tags />
        {tr("添加标签", "Tags")}
      </label>
      <input
        id="rule-tags"
        value={tagText}
        onChange={(e) => onTags(e.target.value)}
        placeholder={tr("添加标签，用逗号分隔", "Add tags, comma separated")}
      />
      {r.actions.some((a) =>
        ["translate", "summary", "classify"].includes(a),
      ) && (
        <>
          <small>
            {tr(
              "后台调用已配置的 AI 服务，可能产生费用。",
              "Background AI calls may incur charges.",
            )}
          </small>
          <select
            aria-label={tr("AI 语言", "AI language")}
            value={r.language}
            onChange={(e) => patch({ language: e.target.value })}
          >
            {Object.entries({
              "zh-CN": "简体中文",
              "zh-TW": "繁體中文",
              en: "English",
              ja: "日本語",
              "fr-FR": "Français",
            }).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </>
      )}
      <details>
        <summary>
          <TextCursorInput />
          {tr("内容重写", "Rewrite text")} {r.rewrites?.length || ""}
          <ChevronDown />
        </summary>{" "}
        {(r.rewrites || []).map((item, i) => (
          <div className="feed-actions" key={i}>
            {(["from", "to"] as const).map((k) => (
              <input
                key={k}
                style={{ flex: 1, minWidth: 100 }}
                required={k === "from"}
                maxLength={256}
                placeholder={
                  k === "from"
                    ? tr("查找文本", "Find")
                    : tr("替换为（留空删除）", "Replace or leave empty")
                }
                value={item[k]}
                onChange={(e) =>
                  patch({
                    rewrites: r.rewrites?.map((v, n) =>
                      n === i ? { ...v, [k]: e.target.value } : v,
                    ),
                  })
                }
              />
            ))}
            <button
              type="button"
              onClick={() =>
                patch({
                  rewrites: r.rewrites?.filter((x) => x !== item),
                })
              }
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() =>
            patch({
              rewrites: [...(r.rewrites || []), { from: "", to: "" }],
            })
          }
        >
          ＋ {tr("内容重写", "Rewrite text")}
        </button>
      </details>
      <details>
        <summary>
          <Webhook />
          Webhook {(r.webhook ? 1 : 0) + (r.webhooks?.length || 0) || ""}
          <ChevronDown />
        </summary>
        <input
          type="url"
          placeholder="Webhook · https://"
          value={r.webhook}
          onChange={(e) => patch({ webhook: e.target.value.trim() })}
        />
        {r.webhooks?.map((hook, i) => (
          <div className="feed-actions" key={i}>
            <input
              style={{ flex: 1 }}
              type="url"
              required
              placeholder="https://"
              value={hook}
              onChange={(e) =>
                patch({
                  webhooks: r.webhooks?.map((x, n) =>
                    i === n ? e.target.value.trim() : x,
                  ),
                })
              }
            />
            <button
              type="button"
              onClick={() =>
                patch({
                  webhooks: r.webhooks?.filter((_, n) => n !== i),
                })
              }
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => patch({ webhooks: [...(r.webhooks || []), ""] })}
        >
          ＋ Webhook
        </button>
        {(r.webhook || !!r.webhooks?.length) && (
          <label>
            <input
              type="checkbox"
              checked={!!r.extended}
              onChange={(e) => patch({ extended: e.target.checked })}
            />
            {tr(
              "发送正文、附件与来源信息",
              "Include body, attachments and source",
            )}
          </label>
        )}
      </details>
    </section>
  );
}
