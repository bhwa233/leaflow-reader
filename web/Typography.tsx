import { useMutation } from "@tanstack/react-query";
import { t } from "./i18n";
import { RotateCcw } from "lucide-react";
import { client, api, defaults, type Prefs } from "./api";
type ReadingStyle = Pick<
  Prefs,
  "readerFontFamily" | "contentFontSize" | "contentLineHeight" | "readerWidth"
>;
export function Typography({
  p,
  fail,
}: {
  p: Prefs;
  fail: (e: unknown) => void;
}) {
  const { mutate } = useMutation({
    scope: { id: "reading-style" },
    mutationKey: ["reading-style"],
    mutationFn: (patch: Partial<ReadingStyle>) =>
      api("/settings/appearance", patch, "PATCH"),
    onError: fail,
    onSettled: () => {
      if (client.isMutating({ mutationKey: ["reading-style"] }) === 1)
        return client.invalidateQueries({ queryKey: ["prefs"] });
    },
  });
  function update(patch: Partial<ReadingStyle>) {
    void client.cancelQueries({ queryKey: ["prefs"] });
    client.setQueryData<Prefs>(["prefs"], (prev) => ({
      ...(prev ?? p),
      ...patch,
    }));
    mutate(patch);
  }
  return (
    <>
      <button
        className="aa ml-auto"
        title={t("阅读排版")}
        aria-label={t("阅读排版")}
        popoverTarget="typography"
      >
        Aa
      </button>
      <div
        id="typography"
        popover="auto"
        className="typography"
        role="group"
        aria-label={t("阅读排版")}
      >
        <div className="type-line">
          <strong>{t("阅读排版")}</strong>
          <button
            className="reset-type"
            onClick={() =>
              update({
                readerFontFamily: defaults.readerFontFamily,
                readerWidth: defaults.readerWidth,
                contentFontSize: defaults.contentFontSize,
                contentLineHeight: defaults.contentLineHeight,
              })
            }
          >
            <RotateCcw />
            {t("恢复默认")}
          </button>
        </div>
        <div className="type-line">
          <span>{t("字号")}</span>
          <div className="type-options">
            <button
              aria-label={t("减小字号")}
              disabled={p.contentFontSize <= 14}
              onClick={() => update({ contentFontSize: p.contentFontSize - 1 })}
            >
              A−
            </button>
            <output>{p.contentFontSize} px</output>
            <button
              aria-label={t("增大字号")}
              disabled={p.contentFontSize >= 28}
              onClick={() => update({ contentFontSize: p.contentFontSize + 1 })}
            >
              A+
            </button>
          </div>
        </div>
        <div className="type-line">
          <span>{t("字体")}</span>
          <div className="type-options">
            {[
              ["system-ui", t("系统默认")],
              ["sans-serif", t("黑体")],
              ["serif", t("宋体")],
            ].map(([value, label]) => (
              <button
                key={value}
                style={{ fontFamily: value }}
                aria-pressed={p.readerFontFamily === value}
                onClick={() => update({ readerFontFamily: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="type-line">
          <span>{t("行距")}</span>
          <div className="type-options">
            {(
              [
                [1.5, t("紧凑")],
                [1.75, t("标准")],
                [2, t("宽松")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                title={String(value)}
                aria-pressed={p.contentLineHeight === value}
                onClick={() => update({ contentLineHeight: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="type-line">
          <span>{t("宽度")}</span>
          <div className="type-options">
            {(
              [
                ["narrow", t("窄")],
                ["standard", t("标准")],
                ["wide", t("宽")],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                aria-pressed={p.readerWidth === value}
                onClick={() => update({ readerWidth: value })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
