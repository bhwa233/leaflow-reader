import { Schedule } from "./Schedule";
import { tr } from "./ReaderTools";
import { FeedRules } from "./ReaderTools";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, date, type Feed } from "./api";
import { t } from "./i18n";
type Plan = { id: string; url: string; title: string; valid: boolean };
export function FeedManager({
  feeds,
  changed,
  run,
}: {
  feeds: Feed[];
  changed: () => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const status = useQuery({
    queryKey: ["status"],
    queryFn: () => api("/library/feeds"),
  });
  const config = useQuery({
    queryKey: ["hub"],
    queryFn: () => api("/library/hub"),
  });
  const [picked, setPicked] = useState<string[]>([]),
    [failedOnly, setFailed] = useState(false),
    [base, setBase] = useState<string>(),
    [plan, setPlan] = useState<Plan[]>([]),
    [step, setStep] = useState("");
  function pick(ids: string[]) {
    setPicked(ids);
    setPlan([]);
  }
  const byId = new Map(status.data?.data.map((f) => [f.id, f]));
  const failed = feeds.filter((f) => byId.get(f.feedId)?.error);
  const visible = failedOnly ? failed : feeds;
  const target = (base ?? config.data?.base ?? "").trim().replace(/\/+$/, "");
  const routes = feeds.filter(
    (f) =>
      URL.parse(f.feeds.url)?.hostname === "rsshub.app" &&
      (picked.length
        ? picked.includes(f.feedId)
        : !failedOnly || !!byId.get(f.feedId)?.error),
  );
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
    if (plan.some((f) => !f.url.startsWith(target + "/"))) {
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
  async function batch(remove: boolean) {
    const category = remove ? null : prompt(t("移至分组，留空则取消分组"));
    if (!remove && category === null) return t("已取消");
    if (
      remove &&
      !confirm(
        t("退订选中的 ") + picked.length + t(" 个源并永久删除其中未收藏文章？"),
      )
    )
      return t("已取消");
    if (remove) await api("/subscriptions", { feedIdList: picked }, "DELETE");
    else
      await api("/subscriptions/batch", { feedIds: picked, category }, "PATCH");
    pick([]);
    changed();
  }

  return (
    <>
      <Schedule {...{ feeds, picked, run, changed }} select={pick} />
      <details className="hub">
        <summary>RSSHub · {t("实例与批量切换")}</summary>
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
      <button
        aria-pressed={failedOnly}
        className={failedOnly ? "on" : ""}
        onClick={() => {
          setFailed(!failedOnly);
          pick([]);
          setPlan([]);
        }}
      >
        {t("仅看异常")} ({failed.length}/{feeds.length})
      </button>
      {status.isError && (
        <button onClick={() => status.refetch()}>
          {t("加载失败，点击重试")}
        </button>
      )}
      <div className="feed-actions">
        <button
          onClick={() =>
            pick(
              picked.length === visible.length
                ? []
                : visible.map((f) => f.feedId),
            )
          }
        >
          {picked.length === visible.length ? t("取消全选") : t("全选")}
        </button>
        <button
          disabled={!picked.length}
          onClick={() => run(() => batch(false))}
        >
          {t("移动分组 (")}
          {picked.length})
        </button>
        <button
          disabled={!picked.length}
          onClick={() => run(() => batch(true))}
        >
          {t("退订")}
        </button>
      </div>
      {visible.map((f) => {
        const id = f.feedId,
          r = byId.get(id);
        return (
          <div className="feed" key={id}>
            <input
              type="checkbox"
              checked={picked.includes(id)}
              onChange={(e) =>
                pick(
                  e.target.checked
                    ? [...picked, id]
                    : picked.filter((i) => i !== id),
                )
              }
            />
            <details id={"manage-" + id}>
              <summary>
                {f.title || f.feeds.title} · {f.category || t("未分组")}
                {r?.error ? " ⚠ " + r.error : ""}
              </summary>
              <small>
                {r?.fetch_url || f.feeds.url}
                <br />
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
                {t("上次成功")} {r?.last_success ? date(r.last_success) : "—"} ·{" "}
                {r?.checked ? t("上次检查 ") + date(r.checked) : ""}
              </small>
              <button
                onClick={() =>
                  run(async () => {
                    try {
                      await api(`/feeds/refresh?id=${id}`);
                    } finally {
                      await status.refetch();
                    }
                  })
                }
              >
                {t("立即重试")}
              </button>
              <button
                onClick={() =>
                  run(async () => {
                    const url = prompt(
                      t("输入新订阅地址，验证通过后生效"),
                      r?.fetch_url || f.feeds.url,
                    );
                    if (!url) return t("已取消");
                    await api("/library/repair", { id, url, apply: true });
                    changed();
                  })
                }
              >
                {t("修复地址")}
              </button>
              <form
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
                <input
                  name="title"
                  defaultValue={f.title || ""}
                  placeholder={t("显示名称")}
                />
                <input
                  name="category"
                  defaultValue={f.category || ""}
                  placeholder={t("分组")}
                />
                <input
                  type="number"
                  name="minutes"
                  min="1"
                  list="intervals"
                  max="20160"
                  defaultValue={f.refreshIntervalMinutes || ""}
                  placeholder={t("刷新间隔（分钟）")}
                />
                <button className="primary">{t("保存修改")}</button>
              </form>
              <FeedRules f={f} run={run} />
            </details>
          </div>
        );
      })}
    </>
  );
}
