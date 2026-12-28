import { Timer, ChevronDown } from "lucide-react";
import { useState } from "react";
import { saveConfig, useAutomation } from "./Automation";
import { tr } from "./ReaderTools";
import { request, type Feed } from "./api";
import { syncMinutes } from "./syncInterval";
export function Schedule({
  feeds,
  visible,
  picked,
  select,
  run,
  changed,
}: {
  feeds: Feed[];
  visible: Feed[];
  picked: string[];
  select: (ids: string[]) => void;
  run: (fn: () => Promise<unknown>) => Promise<void>;
  changed: () => void;
}) {
  const query = useAutomation(),
    cfg = query.data;
  const [minutes, set] = useState<number>(),
    [capacity, limit] = useState<number>(),
    [batch, choose] = useState("");
  if (!cfg) return null;
  const m = minutes ?? cfg.minutes,
    n = capacity ?? cfg.capacity;
  const rate = feeds.reduce(
    (sum, f) =>
      sum +
      (f.rules?.paused
        ? 0
        : 1 /
          ((picked.includes(f.feedId)
            ? Number(batch)
            : f.refreshIntervalMinutes) || m)),
    0,
  );
  return (
    <details className="hub">
      <summary>
        <Timer />
        {tr("刷新调度与批量设置", "Refresh schedule & batch editing")}
        <ChevronDown className="disclosure" />
      </summary>
      <datalist id="intervals">
        {[1, 5, 10, 15, 30, 60, 360, 720, 1440].map((i) => (
          <option key={i} value={i} />
        ))}
      </datalist>
      <form
        className="schedule"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          void run(async () => {
            await saveConfig({ ...cfg, minutes: m, capacity: n });
            await query.refetch();
            localStorage.setItem(
              "leaflow.syncMinutes",
              String(form.get("sync")),
            );
            window.dispatchEvent(new Event("leaflow-schedule"));
            changed();
          });
        }}
      >
        <label>
          {tr("默认间隔（分钟）", "Default interval (min)")}
          <input
            list="intervals"
            required
            type="number"
            min={1}
            max={20160}
            value={m || ""}
            onChange={(e) => set(Number(e.target.value))}
          />
        </label>
        <label>
          {tr("每分钟最多抓取（1–30）", "Feeds per minute (1–30)")}
          <input
            type="number"
            required
            min={1}
            max={30}
            value={n || ""}
            onChange={(e) => limit(Number(e.target.value))}
          />
        </label>
        <label>
          {tr("本设备前台同步（分钟）", "Foreground sync on this device (min)")}
          <input
            name="sync"
            list="intervals"
            type="number"
            required
            min={1}
            max={1440}
            defaultValue={syncMinutes()}
          />
        </label>
        <button>{tr("保存调度", "Save schedule")}</button>
      </form>
      <form
        className="schedule"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await request(
              "/library/automation/interval",
              { ids: picked, minutes: Number(batch) || null },
              "PUT",
            );
            select([]);
            changed();
          });
        }}
      >
        <select
          aria-label={tr("按分组选择", "Select folder")}
          value=""
          onChange={(e) =>
            select(
              visible
                .filter((f) => (f.category || "") === e.target.value.slice(1))
                .map((f) => f.feedId),
            )
          }
        >
          <option value="" disabled>
            {tr("按分组选择", "Select folder")}
          </option>
          {[...new Set(visible.map((f) => f.category || ""))].map((g) => (
            <option key={g} value={"g" + g}>
              {g || tr("未分组", "Ungrouped")}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          max={20160}
          list="intervals"
          placeholder={tr(
            "批量间隔（分钟），留空跟随默认",
            "Batch minutes, blank for default",
          )}
          value={batch}
          onChange={(e) => choose(e.target.value)}
        />
        <small>
          {tr("预计每分钟抓取", "Estimated feeds/min")} {rate.toFixed(2)} / {n}{" "}
          {rate > n &&
            tr("⚠ 超过容量，将排队延迟", "⚠ Over capacity, expect delays")}
        </small>
        <button disabled={!picked.length}>
          {tr("应用到选中订阅", "Apply to selected feeds")} ({picked.length})
        </button>
      </form>
    </details>
  );
}
