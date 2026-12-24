import { useEffect, useState } from "react";
import { t } from "./i18n";

const system = 'system-ui, "PingFang SC", sans-serif';
const fonts = [
  { id: "system-ui", label: t("系统默认"), family: system },
  {
    id: "Microsoft YaHei",
    label: t("微软雅黑"),
    local: ["Microsoft YaHei", "微软雅黑"],
  },
  { id: "PingFang SC", label: t("苹方"), local: ["PingFang SC", "苹方-简"] },
  {
    id: "Source Han Sans SC",
    label: t("思源黑体"),
    local: ["Source Han Sans SC", "思源黑体", "Source Han Sans SC VF"],
    web: "sans",
  },
  {
    id: "Source Han Serif SC",
    label: t("思源宋体"),
    local: ["Source Han Serif SC", "思源宋体", "Source Han Serif SC VF"],
    web: "serif",
    fallback: "serif",
  },
  {
    id: "SimSun",
    label: t("宋体"),
    local: ["SimSun", "宋体", "Songti SC"],
    fallback: "serif",
  },
  {
    id: "KaiTi",
    label: t("楷体"),
    local: ["KaiTi", "楷体", "Kaiti SC"],
    fallback: "serif",
  },
  {
    id: "FangSong",
    label: t("仿宋"),
    local: ["FangSong", "仿宋", "STFangsong"],
    fallback: "serif",
  },
  { id: "Georgia", label: "Georgia", local: ["Georgia"], fallback: "serif" },
  { id: "Arial", label: "Arial", local: ["Arial"] },
  // Keep existing generic preferences until the user picks a named font.
  { id: "sans-serif", label: t("黑体"), family: "sans-serif" },
  { id: "serif", label: t("衬线体"), family: "serif" },
];
function lookup(id: string) {
  return fonts.find((f) => f.id === id) ?? fonts[0];
}
export function fontFamily(id: string) {
  const f = lookup(id);
  if (f.family) return f.family;
  return [
    ...(f.local ?? []).map((name) => '"' + name + '"'),
    ...(f.web ? ['"Leaflow-' + f.web + '"'] : []),
    f.fallback ?? system,
  ].join(", ");
}

// Measure against two baselines. If canvas metrics are unavailable, omit the hint.
function installed(names: string[]) {
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return undefined;
    const width = (family: string) => {
      ctx.font = "32px " + family;
      return ctx.measureText("Leaflow iWm 123 阅读排版").width;
    };
    const a = width("monospace"),
      b = width("serif");
    if (!a || a === b) return undefined;
    return names.some(
      (name) =>
        width('"' + name + '", monospace') !== a ||
        width('"' + name + '", serif') !== b,
    );
  } catch {
    return undefined;
  }
}

export function useWebFont(id: string) {
  useEffect(() => {
    const f = lookup(id);
    if (!f.web || !f.local || installed(f.local)) return;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "/assets/han-" + f.web + "/font.css";
    document.head.append(link);
    return () => link.remove();
  }, [id]);
}

export function FontPicker({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [missing, setMissing] = useState<string[]>([]);
  function check() {
    setMissing(
      fonts
        .filter((f) => f.local && !f.web && installed(f.local) === false)
        .map((f) => f.id),
    );
  }
  return (
    <select
      className="font-picker"
      aria-label={label}
      value={lookup(value).id}
      style={{ fontFamily: fontFamily(value) }}
      onFocus={check}
      onChange={(e) => onChange(e.target.value)}
    >
      {fonts
        .filter((f) => !f.family || f.id === "system-ui" || f.id === value)
        .map((f) => (
          <option
            key={f.id}
            value={f.id}
            style={{ fontFamily: fontFamily(f.id) }}
          >
            {f.label}
            {missing.includes(f.id) ? " · " + t("未安装") : ""}
          </option>
        ))}
    </select>
  );
}
