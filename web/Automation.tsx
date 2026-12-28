import { useState } from "react";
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
export function Automation({ feeds, run, changed }: Props) {
  const query = useAutomation(),
    data = query.data;
  const [draft, set] = useState<Rule>(),
    [hits, preview] = useState<Hit[]>(),
    [offset, page] = useState(0),
    [more, next] = useState(false),
    [hidden, show] = useState<Hit[]>(),
    [tags, tag] = useState("");
  if (!data)
    return (
      <button onClick={() => query.refetch()}>
        {query.isError ? tr("重试", "Retry") : tr("加载中…", "Loading…")}
      </button>
    );
  const rules = data.rules;
  function edit(r?: Rule) {
    set(r);
    tag(r?.tags.join(", ") || "");
    preview(undefined);
    page(0);
  }
  const patch = (p: Partial<Rule>) => {
    if (draft) set({ ...draft, ...p });
    preview(undefined);
  };
  const save = (list: Rule[]) =>
    run(async () => {
      await saveConfig({ ...data, rules: list } as Config);
      await query.refetch();
      edit();
      changed();
    });
  const move = (i: number, d: number) => {
    const list = [...rules];
    list.splice(i + d, 0, ...list.splice(i, 1));
    return save(list);
  };
  const current = () => ({
    ...draft!,
    tags: tags
      .split(/[,，]/)
      .map((v) => v.trim())
      .filter(Boolean),
  });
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
  const hiddenList = async () =>
    show((await (await request(path + "/hidden")).json()).items);
  if (!draft)
    return (
      <div className="automation">
        <small>
          {tr(
            "新文章按顺序匹配所有已启用规则。标签合并，优先展示第一项 AI 阅读动作。搜索 #标签 可查找文章。",
            "All enabled rules run on new articles in order. Tags merge. The first AI reading action opens by default. Search #tag to find articles.",
          )}
        </small>
        <button className="primary" onClick={() => edit(fresh())}>
          ＋ {tr("新建规则", "New rule")}
        </button>
        {rules.map((r, i) => (
          <div className="rule-box" key={r.id}>
            <label>
              <input
                type="checkbox"
                checked={r.enabled}
                onChange={() =>
                  save(
                    rules.map((x) =>
                      x === r ? { ...r, enabled: !r.enabled } : x,
                    ),
                  )
                }
              />
              <strong>{r.name}</strong>
            </label>
            <small>
              {r.conditions.length} {r.match === "all" ? "AND" : "OR"} →{" "}
              {[
                ...r.actions.map((a) => labels[a]),
                ...r.tags.map((t) => "#" + t),
                r.webhook && "Webhook",
              ]
                .filter(Boolean)
                .join(" · ")}
            </small>
            <div className="feed-actions">
              <button onClick={() => edit(r)}>{tr("编辑", "Edit")}</button>
              <button
                onClick={() =>
                  edit({
                    ...r,
                    id: crypto.randomUUID(),
                    name: r.name + " (2)",
                    enabled: false,
                  })
                }
              >
                {tr("复制", "Duplicate")}
              </button>
              <button disabled={!i} onClick={() => move(i, -1)}>
                ↑
              </button>
              <button
                disabled={i === rules.length - 1}
                onClick={() => move(i, 1)}
              >
                ↓
              </button>
              <button
                onClick={() =>
                  confirm(
                    tr(
                      "删除规则？已执行的动作不会撤回。",
                      "Delete rule? Past actions remain.",
                    ),
                  ) && save(rules.filter((x) => x !== r))
                }
              >
                {tr("删除", "Delete")}
              </button>
            </div>
          </div>
        ))}
        <details
          onToggle={(e) => {
            if (e.currentTarget.open) void run(hiddenList);
          }}
        >
          <summary>
            {tr("隐藏的文章 · 最近 50 篇", "Hidden articles · latest 50")}
          </summary>
          {hidden?.map((h) => (
            <div key={h.id}>
              {h.title}{" "}
              <button
                onClick={() =>
                  run(async () => {
                    await request(path + "/show", { id: h.id });
                    await hiddenList();
                    changed();
                  })
                }
              >
                {tr("恢复显示", "Unhide")}
              </button>
            </div>
          ))}
        </details>
        <details>
          <summary>{tr("最近执行记录", "Recent activity")}</summary>
          <button onClick={() => query.refetch()}>
            {tr("刷新", "Refresh")}
          </button>
          {data.logs.map((l) => (
            <div className="rule-box" key={l.id}>
              <small>
                {date(l.created)} ·{" "}
                {rules.find((r) => r.id === l.rule)?.name || "—"} · {l.kind} ·{" "}
                {l.state}
                {l.error && " · " + l.error + " (" + l.attempts + "/3)"}
              </small>
              {l.title}
            </div>
          ))}
        </details>
      </div>
    );
  const r = draft;
  return (
    <form
      className="automation"
      onSubmit={(e) => {
        e.preventDefault();
        const item = current();
        if (
          item.webhook &&
          !confirm(
            tr(
              "匹配时向此地址发送文章标题、链接、摘要、作者和标签，继续？",
              "Send matched article metadata, excerpts and tags to this URL?",
            ),
          )
        )
          return;
        void save(
          rules.some((x) => x.id === item.id)
            ? rules.map((x) => (x.id === item.id ? item : x))
            : [...rules, item],
        );
      }}
    >
      <input
        autoFocus
        required
        maxLength={80}
        placeholder={tr("规则名称", "Rule name")}
        value={r.name}
        onChange={(e) => patch({ name: e.target.value })}
      />
      <label>
        <input
          type="checkbox"
          checked={r.enabled}
          onChange={(e) => patch({ enabled: e.target.checked })}
        />
        {tr("启用规则", "Enabled")}
      </label>
      <details>
        <summary>
          {r.feeds.length
            ? tr("指定订阅", "Selected feeds") + " · " + r.feeds.length
            : tr("全部订阅", "All feeds")}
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
      <select
        value={r.match}
        onChange={(e) =>
          patch({ match: e.target.value === "all" ? "all" : "any" })
        }
      >
        <option value="all">{tr("满足全部条件", "Match all")} · AND</option>
        <option value="any">{tr("满足任一条件", "Match any")} · OR</option>
      </select>
      {r.conditions.map((c, i) => {
        const update = (v: Partial<Cond>) =>
          patch({
            conditions: r.conditions.map((x, n) =>
              i === n ? { ...x, ...v } : x,
            ),
          });
        const num = ["hours", "length", "published"].includes(c.field);
        return (
          <div key={i} className="condition">
            <select
              value={c.field}
              onChange={(e) =>
                update({
                  field: e.target.value as Cond["field"],
                  op: ["hours", "length", "published"].includes(e.target.value)
                    ? "lt"
                    : "contains",
                  value: "",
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
              value={c.op}
              onChange={(e) => update({ op: e.target.value as Cond["op"] })}
            >
              {entries(ops)
                .filter(([k]) => num === (k === "lt" || k === "gt"))
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
            <input
              required
              maxLength={256}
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
            <button
              type="button"
              disabled={r.conditions.length === 1}
              onClick={() =>
                patch({ conditions: r.conditions.filter((x) => x !== c) })
              }
            >
              ×
            </button>
          </div>
        );
      })}
      <button
        type="button"
        onClick={() => patch({ conditions: [...r.conditions, empty()] })}
      >
        ＋ {tr("添加条件", "Add condition")}
      </button>
      <strong>{tr("执行动作", "Actions")}</strong>
      <div className="feed-actions">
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
      <input
        value={tags}
        onChange={(e) => {
          tag(e.target.value);
          preview(undefined);
        }}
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
            value={r.language}
            onChange={(e) => patch({ language: e.target.value })}
          >
            {["zh-CN", "zh-TW", "en", "ja", "fr-FR"].map((l) => (
              <option key={l}>{l}</option>
            ))}
          </select>
        </>
      )}
      <input
        type="url"
        placeholder="Webhook · https://"
        value={r.webhook}
        onChange={(e) => patch({ webhook: e.target.value.trim() })}
      />
      <small>
        {tr(
          "至少选择一个动作、标签或 Webhook。历史批量执行仅处理已读、收藏、隐藏、全文和标签。",
          "Choose an action, tag or webhook. History only applies read, star, hide, full text and tags.",
        )}
      </small>
      <div className="feed-actions">
        <button className="primary">{tr("保存规则", "Save rule")}</button>
        <button type="button" onClick={() => test(0)}>
          {tr("预览匹配", "Preview")}
        </button>
        <button type="button" onClick={() => edit()}>
          {tr("取消", "Cancel")}
        </button>
      </div>
      {hits && (
        <div className="rule-box">
          <strong>
            {tr("匹配", "Matched")} {hits.length} · {tr("第", "Page ")}
            {1 + offset / 20}
          </strong>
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
                  !r.actions.some((a) =>
                    ["read", "star", "hide", "full"].includes(a),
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
    </form>
  );
}
