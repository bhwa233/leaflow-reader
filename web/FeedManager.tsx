import type { FeedStatus } from "../models";
import { Schedule } from "./Schedule";
import { FeedIcon } from "./FeedIcon";
import {
  Search,
  ArrowUp,
  ArrowDown,
  Pencil,
  Settings2,
  X,
  ChevronDown,
  Server,
  FolderInput,
  CircleAlert,
  Trash2,
  RefreshCw,
  Wrench,
  SlidersHorizontal,
} from "lucide-react";
import { tr, FeedRules } from "./ReaderTools";
import { useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, date, type Feed } from "./api";
import { t } from "./i18n";
type Plan = { id: string; url: string; title: string; valid: boolean };
const columns = {
  name: tr("名称", "Name"),
  group: t("分组"),
  created: tr("订阅日期", "Subscribed"),
  interval: tr("刷新间隔", "Interval"),
  status: tr("状态", "Status"),
};
type SortField = keyof typeof columns;
const fields = Object.keys(columns) as SortField[];
const isHub = (f: Feed) =>
  URL.parse(f.feeds.url)?.hostname === "rsshub.app" ||
  f.feeds.url.startsWith("rsshub://");
const stateLabels = {
  error: tr("异常", "Error"),
  paused: tr("已暂停", "Paused"),
  ok: tr("正常", "Active"),
  pending: tr("待检查", "Pending"),
};
function feedState(f: Feed, r?: FeedStatus) {
  return r?.error
    ? "error"
    : f.rules?.paused
      ? "paused"
      : r?.last_success
        ? "ok"
        : "pending";
}
export function FeedManager({
  opml,
  feeds,
  changed,
  run,
}: {
  opml: ReactNode;
  feeds: Feed[];
  changed: () => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const status = useQuery({
    queryKey: ["status"],
    queryFn: () => api("/library/feeds"),
  });
  const config = useQuery({
    queryKey: ["hub"],
    queryFn: () => api("/library/hub"),
  });
  const [source, setSource] = useState("all"),
    [tools, showTools] = useState(false);
  const [sort, order] = useState<{ field: SortField; descending: boolean }>({
    field: "name",
    descending: false,
  });
  const [search, setSearch] = useState(""),
    [group, setGroup] = useState(""),
    [moving, move] = useState(false);
  const [picked, setPicked] = useState<string[]>([]),
    [failedOnly, setFailed] = useState(false),
    [base, setBase] = useState<string>(),
    [plan, setPlan] = useState<Plan[]>([]),
    [step, setStep] = useState("");
  function pick(ids: string[]) {
    setPicked(ids);
    move(false);
    setPlan([]);
  }
  function resetList() {
    pick([]);
    if (scroll.current) scroll.current.scrollTop = 0;
  }
  const byId = new Map(status.data?.data.map((f) => [f.id, f]));
  const groups = [...new Set(feeds.map((f) => f.category || ""))].sort();
  const groupFilter = groups.includes(group.slice(1)) ? group : "";
  const term = search.trim().toLowerCase();
  const matching = feeds.filter(
    (f) =>
      (source === "all" || isHub(f)) &&
      (!groupFilter || groupFilter === "g" + (f.category || "")) &&
      (!term ||
        [
          f.title,
          f.feeds.title,
          f.feeds.url,
          byId.get(f.feedId)?.fetch_url,
        ].some((value) => value?.toLowerCase().includes(term))),
  );
  const failed = matching.filter((f) => byId.get(f.feedId)?.error);
  function value(f: Feed) {
    const r = byId.get(f.feedId);
    switch (sort.field) {
      case "name":
        return f.title || f.feeds.title;
      case "group":
        return f.category || t("未分组");
      case "created":
        return r?.created || "";
      case "interval":
        return f.refreshIntervalMinutes || 0;
      case "status":
        return stateLabels[feedState(f, r)];
    }
  }
  const collator = new Intl.Collator(tr("zh-CN", "en"), {
    numeric: true,
    sensitivity: "base",
  });
  const visible = (failedOnly ? failed : matching).sort((a, b) => {
    const left = value(a),
      right = value(b);
    const compare =
      typeof left === "number" && typeof right === "number"
        ? left - right
        : collator.compare(String(left), String(right));
    return sort.descending ? -compare : compare;
  });
  const selected = new Set(picked);
  const active = visible
    .filter((f) => selected.has(f.feedId))
    .map((f) => f.feedId);
  const all = visible.length > 0 && active.length === visible.length;
  const target = (base ?? config.data?.base ?? "").trim().replace(/\/+$/, "");
  const routes = visible.filter(
    (f) =>
      (!active.length || selected.has(f.feedId)) &&
      URL.parse(f.feeds.url)?.hostname === "rsshub.app",
  );
  function resetFilters() {
    setSource("all");
    setSearch("");
    setGroup("");
    setFailed(false);
    pick([]);
  }
  async function check(apply: boolean) {
    const u = URL.parse(target);
    if (
      !u ||
      u.protocol !== "https:" ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      u.port
    )
      throw Error(t("请输入有效的 HTTPS 实例地址"));
    if (
      apply &&
      plan.some(
        (f) =>
          !routes.some((route) => route.feedId === f.id) ||
          !f.url.startsWith(target + "/"),
      )
    ) {
      setPlan([]);
      return t("已取消");
    }
    const jobs = apply
      ? plan.filter((f) => f.valid)
      : routes.map((f) => {
          const url = new URL(f.feeds.url);
          return {
            id: f.feedId,
            title: f.title || f.feeds.title,
            url: target + url.pathname + url.search,
          };
        });
    if (
      !confirm(
        (apply
          ? t("切换通过检查的订阅源")
          : t("向此实例发送订阅路径进行检查")) +
          " (" +
          jobs.length +
          ") · " +
          target,
      )
    )
      return t("已取消");
    const results: Plan[] = [];
    try {
      for (let i = 0; i < jobs.length; i += 3) {
        setStep(i + " / " + jobs.length);
        results.push(
          ...(await Promise.all(
            jobs.slice(i, i + 3).map(async (job) => {
              const { id, url } = job;
              try {
                await api("/library/repair", { id, url, apply });
                return { ...job, valid: true };
              } catch {
                return { ...job, valid: false };
              }
            }),
          )),
        );
      }
      setPlan(apply ? results.filter((f) => !f.valid) : results);
      if (apply) changed();
      return (
        (apply ? t("已切换") : t("可用")) +
        " " +
        results.filter((f) => f.valid).length +
        " / " +
        jobs.length
      );
    } finally {
      setStep("");
    }
  }
  async function batch(category?: string) {
    if (category === undefined) {
      if (
        !confirm(
          t("退订选中的 ") +
            active.length +
            t(" 个源并永久删除其中未收藏文章？"),
        )
      )
        return t("已取消");
      await api("/subscriptions", { feedIdList: active }, "DELETE");
    } else
      await api("/subscriptions/batch", { feedIds: active, category }, "PATCH");
    pick([]);
    changed();
  }

  return (
    <div className="feed-manager">
      <datalist id="feed-groups">
        {groups.filter(Boolean).map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      <div className="feed-heading">
        <h2>
          {t("订阅管理")}
          <small>{visible.length}</small>
        </h2>
        <div
          className="feed-source"
          role="group"
          aria-label={tr("订阅来源", "Feed source")}
        >
          {["all", "rsshub"].map((key) => (
            <button
              key={key}
              aria-pressed={source === key}
              onClick={() => {
                setSource(key);
                resetList();
              }}
            >
              {key === "all" ? t("全部") : "RSSHub"}
            </button>
          ))}
        </div>
      </div>
      <div className="feed-filters">
        <div className="feed-search">
          <Search />
          <input
            type="search"
            aria-label={tr("搜索订阅源", "Search feeds")}
            placeholder={tr("搜索名称或订阅地址", "Search by name or URL")}
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetList();
            }}
          />
        </div>
        <select
          aria-label={tr("筛选分组", "Filter by group")}
          value={groupFilter}
          onChange={(e) => {
            setGroup(e.target.value);
            resetList();
          }}
        >
          <option value="">{tr("全部分组", "All groups")}</option>
          {groups.map((g) => (
            <option key={g} value={"g" + g}>
              {g || t("未分组")}
            </option>
          ))}
        </select>
        <button
          aria-pressed={failedOnly}
          onClick={() => {
            setFailed(!failedOnly);
            resetList();
          }}
        >
          <CircleAlert />
          {t("仅看异常")} <span>{status.data ? failed.length : "—"}</span>
        </button>
        <button
          title={tr("管理工具", "Tools")}
          aria-label={tr("管理工具", "Tools")}
          aria-expanded={tools}
          onClick={() => {
            showTools(!tools);
            if (scroll.current) scroll.current.scrollTop = 0;
          }}
        >
          <Settings2 />
        </button>
      </div>
      <div className="feed-scroll" ref={scroll}>
        <div hidden={!tools}>
          <div className="feed-tools">
            <div className="feed-shortcuts">{opml}</div>
            <Schedule
              feeds={feeds}
              picked={active}
              run={run}
              changed={changed}
              visible={visible}
              select={pick}
            />
            <details className="hub">
              <summary>
                <Server /> RSSHub · {t("实例与批量切换")}
                <ChevronDown className="disclosure" />
              </summary>
              <small>
                {t(
                  "保存后会自动用于新增的 rsshub:// 订阅及未单独修改抓取地址的 rsshub.app 订阅。检查会将所选 rsshub.app 路径发送至此实例，未勾选时检查当前筛选范围。",
                )}
              </small>
              <input
                type="url"
                aria-label="RSSHub"
                value={base ?? config.data?.base ?? ""}
                placeholder="https://rsshub.example.com"
                onChange={(e) => {
                  setBase(e.target.value);
                  setPlan([]);
                }}
              />
              <div className="feed-actions">
                <button
                  onClick={() =>
                    run(async () => {
                      await api("/library/hub", { base: target }, "PUT");
                      await config.refetch();
                    })
                  }
                >
                  {t("保存实例")}
                </button>
                <button
                  disabled={!routes.length || !target}
                  onClick={() => run(() => check(false))}
                >
                  {t("检查地址")} ({routes.length})
                </button>
                <button
                  disabled={!plan.some((f) => f.valid)}
                  onClick={() => run(() => check(true))}
                >
                  {t("切换可用源")}
                </button>
              </div>
              {step && <small>{step}</small>}
              {plan.map((f) => (
                <div key={f.id}>
                  {f.valid ? "✓" : "×"} {f.title}
                </div>
              ))}
            </details>
          </div>
        </div>
        {status.isError && (
          <button onClick={() => status.refetch()}>
            {t("加载失败，点击重试")}
          </button>
        )}
        <div className="feed-list">
          <div className="feed-header feed-columns">
            <input
              aria-label={all ? t("取消全选") : t("全选")}
              type="checkbox"
              checked={all}
              ref={(el) => {
                if (el) el.indeterminate = !!active.length && !all;
              }}
              disabled={!visible.length}
              onChange={() => pick(all ? [] : visible.map((f) => f.feedId))}
            />
            {fields.map((field) => (
              <button
                key={field}
                className={"sort-" + field}
                aria-pressed={sort.field === field}
                onClick={() => {
                  if (scroll.current) scroll.current.scrollTop = 0;
                  order({
                    field,
                    descending: sort.field === field && !sort.descending,
                  });
                }}
              >
                {columns[field]}
                {sort.field === field &&
                  (sort.descending ? <ArrowDown /> : <ArrowUp />)}
              </button>
            ))}
            <select
              className="mobile-sort"
              aria-label={tr("排序方式", "Sort by")}
              value={sort.field}
              onChange={(e) =>
                order({ field: e.target.value as SortField, descending: false })
              }
            >
              {fields.map((k) => (
                <option key={k} value={k}>
                  {columns[k]}
                </option>
              ))}
            </select>
            <button
              className="mobile-sort"
              aria-label={tr("切换排序方向", "Reverse order")}
              onClick={() => order({ ...sort, descending: !sort.descending })}
            >
              {sort.descending ? <ArrowDown /> : <ArrowUp />}
            </button>
          </div>
          {!visible.length && (
            <div className="feed-empty">
              <p>
                {!feeds.length
                  ? tr("还没有订阅源", "No subscriptions yet")
                  : status.isPending && failedOnly
                    ? t("加载中…")
                    : tr("没有符合条件的订阅源", "No matching feeds")}
              </p>
              {!!feeds.length && (
                <button onClick={resetFilters}>
                  {tr("清除筛选", "Clear filters")}
                </button>
              )}
            </div>
          )}
          {visible.map((f) => (
            <FeedRow
              key={f.feedId}
              f={f}
              r={byId.get(f.feedId)}
              checked={selected.has(f.feedId)}
              toggle={(checked) =>
                pick(
                  checked
                    ? [...active, f.feedId]
                    : active.filter((i) => i !== f.feedId),
                )
              }
              changed={changed}
              run={run}
              refresh={() => status.refetch()}
            />
          ))}
        </div>
      </div>
      {!!active.length && (
        <div className="feed-selection">
          <div className="feed-bulk">
            <span aria-live="polite">
              {tr("已选 " + active.length, active.length + " selected")}
            </span>{" "}
            <button onClick={() => pick([])}>
              <X />
              {tr("清除选择", "Clear")}
            </button>
            <button aria-expanded={moving} onClick={() => move(!moving)}>
              <FolderInput />
              {tr("移动分组", "Move")}
            </button>
            <button className="remove-feed" onClick={() => run(() => batch())}>
              <Trash2 />
              {t("退订")}
            </button>
          </div>
          {moving && (
            <form
              className="feed-inline"
              onSubmit={(e) => {
                e.preventDefault();
                const category = String(
                  new FormData(e.currentTarget).get("category") || "",
                );
                void run(() => batch(category));
              }}
            >
              <input
                name="category"
                list="feed-groups"
                maxLength={160}
                aria-label={t("分组")}
                placeholder={t("移至分组，留空则取消分组")}
              />
              <button className="primary">
                {tr("确认移动", "Move feeds")}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function FeedRow({
  f,
  r,
  checked,
  toggle,
  changed,
  run,
  refresh,
}: {
  f: Feed;
  r?: FeedStatus;
  checked: boolean;
  toggle: (value: boolean) => void;
  changed: () => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  refresh: () => Promise<unknown>;
}) {
  const id = f.feedId;
  const [visited, setVisited] = useState(false),
    [repair, setRepair] = useState(false);
  const title = f.title || f.feeds.title;
  const url = r?.fetch_url || f.feeds.url;
  const state = feedState(f, r);
  return (
    <div className="feed-row">
      <label className="feed-columns">
        <input
          type="checkbox"
          aria-label={tr("选择 ", "Select ") + title}
          checked={checked}
          onChange={(e) => toggle(e.target.checked)}
        />
        <span className="feed-identity">
          <FeedIcon f={f.feeds} />
          <span className="feed-name" title={title + " · " + url}>
            <strong>{title}</strong>
            {f.title && f.title !== f.feeds.title && (
              <small>{f.feeds.title}</small>
            )}
          </span>
          {isHub(f) && <span className="hub-badge">RSSHub</span>}
        </span>
        <span className="feed-group">{f.category || t("未分组")}</span>
        <span className="feed-created">
          {r?.created
            ? new Date(r.created).toLocaleDateString(tr("zh-CN", "en"), {
                year: "numeric",
                month: "2-digit",
                day: "2-digit",
              })
            : "—"}
        </span>
        <span className="feed-interval">
          {f.refreshIntervalMinutes
            ? f.refreshIntervalMinutes + tr(" 分钟", " min")
            : tr("默认", "Default")}
        </span>
        <span className={"feed-state " + state}>{stateLabels[state]}</span>
      </label>
      <details
        id={"manage-" + id}
        onToggle={(e) => {
          if (e.currentTarget.open) setVisited(true);
        }}
      >
        <summary
          title={tr("编辑订阅", "Edit feed")}
          aria-label={tr("编辑订阅 ", "Edit feed ") + title}
        >
          <Pencil />
        </summary>
        {visited && (
          <div className="feed-editor">
            <div className="feed-health">
              {r?.error && (
                <div className="feed-error">
                  <CircleAlert />
                  {r.error}
                </div>
              )}
              <div className="feed-url">{url}</div>
              <small>
                {r && !r.error && !f.rules?.paused && (
                  <>
                    {tr("下次抓取", "Next refresh")}{" "}
                    {r.next ? date(r.next) : "—"}{" "}
                    {r.next > 0 &&
                      r.next < Date.now() - 60000 &&
                      tr("延迟", "Late") +
                        " " +
                        Math.floor((Date.now() - r.next) / 60000) +
                        " min"}
                    <br />
                  </>
                )}
                {r?.error && (
                  <>
                    {t("连续失败")} {r.failures} · {t("下次重试")}{" "}
                    {date(r.next)}
                    <br />
                  </>
                )}
                {t("上次成功")} {r?.last_success ? date(r.last_success) : "—"}
                {r?.checked ? " · " + t("上次检查 ") + date(r.checked) : ""}
              </small>
            </div>
            <div className="feed-actions">
              <button
                onClick={() =>
                  run(async () => {
                    try {
                      await api(`/feeds/refresh?id=${id}`);
                    } finally {
                      await refresh();
                    }
                  })
                }
              >
                <RefreshCw />
                {t("立即重试")}
              </button>
              <button aria-expanded={repair} onClick={() => setRepair(!repair)}>
                <Wrench />
                {t("修复地址")}
              </button>
            </div>
            {repair && (
              <form
                className="feed-inline"
                onSubmit={(e) => {
                  e.preventDefault();
                  const url = String(
                    new FormData(e.currentTarget).get("url"),
                  ).trim();
                  void run(async () => {
                    await api("/library/repair", { id, url, apply: true });
                    setRepair(false);
                    changed();
                  });
                }}
              >
                <input
                  required
                  name="url"
                  type="url"
                  aria-label={t("输入新订阅地址，验证通过后生效")}
                  defaultValue={url}
                />
                <button className="primary">
                  {tr("验证并保存", "Verify and save")}
                </button>
              </form>
            )}
            <form
              className="feed-fields"
              onSubmit={(e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                run(async () => {
                  await api(
                    "/subscriptions",
                    {
                      feedId: id,
                      title: String(data.get("title") || "") || null,
                      category: String(data.get("category") || "") || null,
                      refreshIntervalMinutes:
                        Number(data.get("minutes")) || null,
                    },
                    "PATCH",
                  );
                  changed();
                });
              }}
            >
              <label>
                {t("显示名称")}
                <input
                  name="title"
                  defaultValue={f.title || ""}
                  placeholder={f.feeds.title}
                />
              </label>
              <label>
                {t("分组")}
                <input
                  list="feed-groups"
                  name="category"
                  defaultValue={f.category || ""}
                  placeholder={t("未分组")}
                />
              </label>
              <label>
                {t("刷新间隔（分钟）")}
                <input
                  type="number"
                  name="minutes"
                  min="1"
                  list="intervals"
                  max="20160"
                  defaultValue={f.refreshIntervalMinutes || ""}
                  placeholder={tr("跟随默认", "Default")}
                />
              </label>
              <button className="primary">{t("保存修改")}</button>
            </form>
            <details className="feed-reading">
              <summary>
                <SlidersHorizontal />
                {tr("阅读规则", "Reading rules")}
                <ChevronDown className="disclosure" />
              </summary>
              <FeedRules f={f} run={run} />
            </details>
          </div>
        )}
      </details>
    </div>
  );
}
