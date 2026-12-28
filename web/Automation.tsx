import { useEffect, useState } from "react";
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
      {active
        ? tr("关闭本设备推送", "Disable push on this device")
        : tr("启用本设备推送", "Enable push on this device")}
    </button>
  ) : (
    <small>{tr("当前浏览器不支持 Web Push", "Web Push unavailable")}</small>
  );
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
    set(
      r?.match === "any"
        ? {
            ...r,
            match: "all",
            conditions: r.conditions.map((c, i) => ({ ...c, group: i })),
          }
        : r,
    );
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
        <DevicePush run={run} />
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
              {r.conditions.length}{" "}
              {r.match === "any"
                ? "OR"
                : r.conditions.some((c) => c.group)
                  ? "AND / OR"
                  : "AND"}{" "}
              →{" "}
              {[
                ...r.actions.map((a) => labels[a]),
                ...r.tags.map((t) => "#" + t),
                (r.webhook || r.webhooks?.length) && "Webhook",
                r.rewrites?.length && tr("内容重写", "Rewrite"),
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
          <div key={i}>
            {i > 0 && (
              <small>
                {(c.group ?? 0) === (r.conditions[i - 1].group ?? 0)
                  ? "AND"
                  : "OR"}
              </small>
            )}
            <div className="condition">
              <select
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
                disabled={r.conditions.length === 1}
                onClick={() =>
                  patch({ conditions: r.conditions.filter((x) => x !== c) })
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
                ＋ AND · {tr("添加条件", "Add condition")}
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
              { ...empty(), group: 1 + (r.conditions.at(-1)?.group ?? 0) },
            ],
          })
        }
      >
        ＋ OR · {tr("添加条件组", "Add group")}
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
              patch({ rewrites: r.rewrites?.filter((x) => x !== item) })
            }
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          patch({ rewrites: [...(r.rewrites || []), { from: "", to: "" }] })
        }
      >
        ＋ {tr("内容重写", "Rewrite text")}
      </button>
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
              patch({ webhooks: r.webhooks?.filter((_, n) => n !== i) })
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
      <small>
        {tr(
          "至少选择一个动作、标签或 Webhook。历史批量执行只处理本地动作，不发送通知或 Webhook。",
          "Choose an action, tag or webhook. History only applies local actions.",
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
                  !r.rewrites?.length &&
                  !r.actions.some((a) =>
                    ["read", "star", "hide", "full", "original"].includes(a),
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
