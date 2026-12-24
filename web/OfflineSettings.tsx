import { useEffect, useState } from "react";
import {
  hasPending,
  config,
  configure,
  defaultsOffline,
  disableCache,
  stats,
  syncNow,
  type Policy,
} from "./offlineCache";
import { tr, OfflinePanel } from "./ReaderTools";
import { client } from "./api";
import { RefreshCw, Trash2 } from "lucide-react";

export function OfflineSettings({
  run,
}: {
  run: (fn: () => Promise<unknown>) => Promise<void>;
}) {
  const [cfg, set] = useState(config);
  const [info, show] = useState<Awaited<ReturnType<typeof stats>>>();
  useEffect(() => {
    const refresh = () => {
      set(config());
      void stats()
        .then(show)
        .catch(() => show(undefined));
    };
    refresh();
    window.addEventListener("leaflow-stats", refresh);
    return () => window.removeEventListener("leaflow-stats", refresh);
  }, []);
  const p = cfg ?? defaultsOffline;
  const update = (fn: () => Promise<void>) =>
    run(async () => {
      try {
        await fn();
      } finally {
        set(config());
        show(await stats());
      }
      await client.invalidateQueries();
    });
  function change(patch: Partial<Policy>) {
    if (
      !cfg &&
      !confirm(
        tr(
          "在这台设备保存订阅、文章和阅读记录？使用此浏览器的人无需登录即可离线阅读。仅在私人设备上启用。",
          "Save feeds, articles and reading history here? Anyone using this browser can read them offline without signing in. Use a private device.",
        ),
      )
    )
      return;
    void update(() => configure({ ...p, ...patch }));
  }
  async function clear() {
    if (await hasPending()) {
      alert(tr("请先联网同步待提交的修改", "Sync pending changes first"));
      return;
    }
    if (
      confirm(
        tr(
          "关闭自动缓存并移除本机自动下载的内容？手动保存的文章会保留。",
          "Disable caching and remove automatic downloads? Manually saved articles will remain.",
        ),
      )
    )
      void update(disableCache);
  }
  return (
    <div className="offline-panel">
      <label>
        {tr("自动缓存", "Automatic caching")}
        <input
          type="checkbox"
          role="switch"
          checked={!!cfg}
          onChange={() => (cfg ? clear() : change({}))}
        />
      </label>
      <small>
        {tr(
          "仅此浏览器。无需登录即可离线阅读，退出账号时清除。",
          "This browser only. Offline copies can be read without signing in and are cleared on sign-out.",
        )}
      </small>
      {cfg && (
        <>
          <label>
            {tr("正文保留时间", "Keep article bodies")}
            <select
              value={p.days}
              onChange={(e) => change({ days: +e.target.value })}
            >
              {[1, 3, 7, 14, 30].map((n) => (
                <option key={n} value={n}>
                  {n}
                  {tr(" 天", " days")}
                </option>
              ))}
            </select>
          </label>
          <label>
            {tr("缓存上限", "Cache limit")}
            <select
              value={p.mb}
              onChange={(e) => change({ mb: +e.target.value })}
            >
              {[50, 100, 200, 500].map((n) => (
                <option key={n} value={n}>
                  {n} MB
                </option>
              ))}
            </select>
          </label>
          <small>
            {tr(
              "保留最近 30 天的列表和最多 1000 篇近期正文。",
              "Keeps 30 days of listings and up to 1,000 recent articles.",
            )}
          </small>
          <hr />
          <label>
            {tr("优先保留收藏文章", "Keep bookmarks beyond expiry")}
            <input
              type="checkbox"
              role="switch"
              checked={p.stars}
              onChange={(e) => change({ stars: e.target.checked })}
            />
          </label>
          <label>
            {tr("自动下载正文图片", "Download inline images")}
            <input
              type="checkbox"
              role="switch"
              checked={p.images}
              onChange={(e) => change({ images: e.target.checked })}
            />
          </label>
          <small>
            {tr(
              "启用后会直接请求图片来源，部分站点不允许缓存。",
              "Downloads contact image hosts directly. Some hosts block caching.",
            )}
          </small>
          <hr />
          <div className="flex justify-between">
            <span>
              {tr("已缓存正文", "Saved articles")} · {info?.count ?? 0}
            </span>
            <span>
              {info?.mb.toFixed(1) ?? 0} / {p.mb} MB
            </span>
          </div>
          <progress max={p.mb} value={info?.mb ?? 0} />
          <small>
            {info?.last
              ? new Date(info.last).toLocaleString()
              : tr("尚未同步", "Not synced")}{" "}
            · {tr("待同步", "Pending")} {info?.pending ?? 0}
          </small>
          <div className="flex">
            <button
              disabled={!navigator.onLine}
              onClick={() => update(() => syncNow())}
            >
              <RefreshCw />
              {tr("立即同步", "Sync now")}
            </button>
            <button onClick={clear}>
              <Trash2 />
              {tr("清理缓存", "Clear cache")}
            </button>
          </div>
        </>
      )}
      <OfflinePanel />
    </div>
  );
}
