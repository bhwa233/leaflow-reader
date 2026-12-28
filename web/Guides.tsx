import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Keyboard,
  X,
  Compass,
  BookOpen,
  Layers,
  MousePointer2,
  type LucideIcon,
} from "lucide-react";
import { tr } from "./ReaderTools";
import { language } from "./i18n";

type Close = { close: () => void };
function Guide({
  title,
  icon,
  children,
  close,
}: Close & { title: string; icon: ReactNode; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      className="reader-guide"
      ref={ref}
      aria-label={title}
      onCancel={(e) => e.stopPropagation()}
      onClose={close}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === ref.current) ref.current.close();
      }}
    >
      <div className="guide-inner">
        <div className="guide-title">
          {icon}
          <h2>{title}</h2>
          <button
            aria-label={tr("关闭", "Close")}
            onClick={() => ref.current?.close()}
          >
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function ShortcutGuide({ demo, close }: Close & { demo: boolean }) {
  const groups: [string, LucideIcon, [string, string][]][] = [
    [
      tr("文章导航", "Navigation"),
      Compass,
      [
        ["J", tr("下一篇", "Next article")],
        ["K", tr("上一篇", "Previous article")],
        ["N", tr("下一篇未读", "Next unread article")],
        ["P", tr("上一篇未读", "Previous unread article")],
      ],
    ],
    [
      tr("阅读操作", "Reading"),
      BookOpen,
      [
        ["S", tr("收藏 / 取消收藏", "Toggle bookmark")],
        ["O", tr("打开原文", "Open original")],
        ["F", tr("提取全文", "Fetch full text")],
        ["T", tr("翻译", "Translate")],
      ],
    ],
    [
      tr("订阅与列表", "Feeds and lists"),
      Layers,
      [
        ["]", tr("下个未读源", "Next unread feed")],
        ["V", tr("切换列表视图", "Cycle list views")],
        ["M", tr("标为已读 / 未读", "Toggle read status")],
        ["Shift A", tr("全部标为已读", "Mark all as read")],
      ],
    ],
    [
      tr("常用操作", "General"),
      MousePointer2,
      [
        ["/", tr("搜索", "Search")],
        ["R", tr("刷新", "Refresh")],
        ["?", tr("查看快捷键", "Show shortcuts")],
        ["Esc", tr("返回 / 关闭", "Back / close")],
      ],
    ],
  ];
  return (
    <Guide
      title={tr("快捷键", "Keyboard shortcuts")}
      icon={<Keyboard />}
      close={close}
    >
      <div className="key-list">
        {groups.map(([title, Icon, rows]) => (
          <section key={title}>
            <h3>
              <Icon />
              {title}
            </h3>
            {rows
              .filter(([key]) => !demo || !["R", "F", "T"].includes(key))
              .map(([key, label]) => (
                <div className="key-row" key={key}>
                  <span>{label}</span>
                  <span>
                    {key.split(" ").map((part, i) => (
                      <span key={part}>
                        {i > 0 && " + "}
                        <kbd>{part}</kbd>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
          </section>
        ))}
      </div>
    </Guide>
  );
}

export function ReleaseNotes({ version, close }: Close & { version: string }) {
  const [en, setEn] = useState(language === "en");
  const heading = en ? "English" : "简体中文";
  const notes: string = import.meta.env.VITE_RELEASE_NOTES;
  const lines = notes
    .split(/^## /m)
    .find((s) => s.startsWith(heading + "\n"))
    ?.trim()
    .split("\n")
    .slice(1)
    .filter(Boolean);
  return (
    <Guide
      title={tr("更新日志", "Release notes")}
      icon={<img src="/assets/tide.png" width="28" alt="" />}
      close={close}
    >
      <div className="release-head">
        <strong>Leaflow v{version}</strong>
        <button onClick={() => setEn(!en)}>
          {en ? "简体中文" : "English"}
        </button>
      </div>
      <div className="release-body" key={heading} lang={en ? "en" : "zh-CN"}>
        {lines?.map((line, i) => {
          const match = line.match(/^- \*\*(.+?)\*\*\s*(?:— )?(.*)$/);
          return match ? (
            <section key={i}>
              <h3>{match[1]}</h3>
              {match[2]}
            </section>
          ) : (
            <p key={i}>{line}</p>
          );
        })}
      </div>
    </Guide>
  );
}
