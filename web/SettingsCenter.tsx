import { ReleaseNotes } from "./Guides";
import { version } from "../package.json";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Menu, Search, X, type LucideIcon } from "lucide-react";
import { t } from "./i18n";
import { tr } from "./ReaderTools";

export type Section = {
  group: string;
  name: string;
  icon: LucideIcon;
  body: ReactNode;
  public?: boolean;
  description?: string;
};
type Hit = { title: string; target: HTMLElement; section: string };
function findSettings(root: HTMLElement | null, query: string) {
  const hits: Hit[] = [];
  if (!root || !query.trim()) return hits;
  for (const block of root.querySelectorAll<HTMLElement>("[data-section]")) {
    const section = block.dataset.section!;
    for (const el of block.querySelectorAll<HTMLElement>(
      "h2,.choice-row > span,label,summary,button,a,input[placeholder]",
    )) {
      const title =
        el instanceof HTMLInputElement
          ? el.placeholder
          : el.tagName === "LABEL"
            ? Array.from(el.childNodes)
                .filter(
                  (n) => n.nodeType === Node.TEXT_NODE || n.nodeName === "SPAN",
                )
                .map((n) => n.textContent)
                .join("")
                .trim()
            : el.textContent?.trim();
      if (
        title?.toLowerCase().includes(query.trim().toLowerCase()) &&
        !hits.some((h) => h.title === title && h.section === section)
      )
        hits.push({ title, target: el, section });
    }
  }
  return hits;
}

export function SettingsCenter({
  sections,
  initial,
  close,
  busy,
  note,
  editor,
  openEditor,
  canLeave,
  back,
  children,
}: {
  sections: Section[];
  initial: string;
  close: () => void;
  busy: boolean;
  note: string;
  editor: string;
  openEditor: (name: string) => void;
  canLeave: () => boolean;
  back: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    content = useRef<HTMLDivElement>(null),
    search = useRef<HTMLInputElement>(null);
  const [active, setActive] = useState(initial),
    [menu, setMenu] = useState(false),
    [query, setQuery] = useState(""),
    [index, setIndex] = useState(0);
  const [notes, setNotes] = useState(false);
  const hits = findSettings(content.current, query);
  const [visible, show] = useState("");
  useEffect(() => {
    show(note);
    if (!note) return;
    const timeout = setTimeout(() => show(""), 5000);
    return () => clearTimeout(timeout);
  }, [note]);
  const status = (
    <output className="settings-status" role="status">
      {busy ? t("处理中…") : visible}
    </output>
  );
  const feedPage = editor === t("订阅管理");
  function navigate(name: string, target?: HTMLElement) {
    setMenu(false);
    setQuery("");
    if (name === editor || !canLeave()) return;
    if (name === t("订阅管理") || name === tr("自动化", "Automation")) {
      openEditor(name);
      return;
    }
    if (editor) {
      back();
      requestAnimationFrame(() => jump(name, target, true));
    } else jump(name, target);
  }
  function jump(name: string, target?: HTMLElement, instant = false) {
    const root = content.current!;
    const block = Array.from(
      root.querySelectorAll<HTMLElement>("[data-section]"),
    ).find((el) => el.dataset.section === name);
    if (!block) return;
    setMenu(false);
    setQuery("");
    setActive(name);
    const el = target?.tagName === "H2" ? block : (target ?? block);
    const details = el.closest("details");
    if (details) details.open = true;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    root.scrollTo({
      top:
        root.scrollTop +
        el.getBoundingClientRect().top -
        root.getBoundingClientRect().top -
        (el === block ? 0 : 60),
      behavior: instant || reduced ? "instant" : "smooth",
    });
    if (target) {
      if (el.tabIndex < 0) el.tabIndex = -1;
      el.focus({ preventScroll: true });
      el.animate(
        [
          { backgroundColor: "rgba(20,184,166,.22)" },
          { backgroundColor: "transparent" },
        ],
        { duration: 1500 },
      );
    }
  }
  useLayoutEffect(() => {
    dialog.current?.showModal();
    jump(initial, undefined, true);
  }, [initial]);

  useEffect(() => {
    document
      .querySelector(".settings-nav [aria-current]")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, menu, editor]);
  function track() {
    const root = content.current!;
    const top = root.getBoundingClientRect().top;
    const current = Array.from(
      root.querySelectorAll<HTMLElement>("[data-section]"),
    )
      .filter((el) => el.getBoundingClientRect().top <= top + 42)
      .pop();
    if (current) setActive(current.dataset.section!);
  }
  const dismiss = tr("关闭", "Close");
  const placeholder = tr("搜索设置", "Search settings");
  return (
    <dialog
      ref={dialog}
      aria-label={t("阅读器设置")}
      className="settings-center"
      onCancel={(e) => {
        e.preventDefault();
        if (query) setQuery("");
        else if (menu) setMenu(false);
        else if (!canLeave()) return;
        else if (editor) back();
        else close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current && canLeave()) close();
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
          e.preventDefault();
          setMenu(false);
          search.current?.select();
          search.current?.focus();
        }
      }}
    >
      <div className="settings-grid">
        <div className="settings-side">
          <div className="settings-title">
            <button
              className="settings-menu"
              aria-expanded={menu}
              aria-label={tr("设置目录", "Settings menu")}
              onClick={() => {
                setQuery("");
                setMenu(!menu);
              }}
            >
              <Menu />
            </button>
            <img width="21" src="/assets/tide.png" alt="" />
            {t("阅读器设置")}
          </div>
          <button
            className="settings-close"
            aria-label={dismiss}
            onClick={() => {
              if (canLeave()) close();
            }}
          >
            <X />
          </button>
          <div className="settings-search">
            <Search />
            <input
              aria-label={placeholder}
              placeholder={placeholder}
              value={query}
              ref={search}
              onFocus={() => setMenu(false)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIndex(0);
              }}
              onKeyDown={(e) => {
                if (!hits.length) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  const hit = hits[index] ?? hits[0];
                  navigate(hit.section, hit.target);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setIndex(
                    (index + (e.key === "ArrowDown" ? 1 : -1) + hits.length) %
                      hits.length,
                  );
                }
              }}
            />
            {query ? (
              <button
                aria-label={tr("清除搜索", "Clear search")}
                onClick={() => setQuery("")}
              >
                <X />
              </button>
            ) : (
              <kbd>Ctrl K</kbd>
            )}
          </div>
          {query.trim() ? (
            <div className="settings-results">
              {!hits.length && (
                <p>{tr("没有匹配的设置", "No matching settings")}</p>
              )}
              {hits.map(({ section, target, title }, i) => (
                <button
                  key={i}
                  className={i === index ? "on" : ""}
                  ref={(el) => {
                    if (el && i === index)
                      el.scrollIntoView({ block: "nearest" });
                  }}
                  onClick={() => navigate(section, target)}
                >
                  {title}
                  {title !== section && <small>{section}</small>}
                </button>
              ))}
            </div>
          ) : null}
          <nav
            className={"settings-nav" + (menu ? " expanded" : "")}
            aria-label={t("阅读器设置")}
          >
            {sections.map(({ name, icon: Icon, group }, i) => (
              <div key={name}>
                {sections[i - 1]?.group !== group && <small>{group}</small>}
                <button
                  aria-current={
                    name === (editor || active) ? "location" : undefined
                  }
                  onClick={() => navigate(name)}
                >
                  <Icon />
                  {name}
                </button>
              </div>
            ))}
          </nav>
          <div className="settings-version">
            <span>Leaflow</span>
            <button
              type="button"
              aria-haspopup="dialog"
              onClick={() => setNotes(true)}
              title={tr("更新日志", "Release notes")}
            >
              v{version}
            </button>
          </div>
        </div>
        <div
          className="settings-content"
          hidden={!!editor}
          ref={content}
          onScroll={track}
          onPointerDown={() => {
            setMenu(false);
            setQuery("");
          }}
        >
          <fieldset disabled={busy}>
            {sections.map(({ name, description, body, icon: Icon }) => (
              <section data-section={name} key={name}>
                <h2>
                  <Icon size={18} />
                  {name}
                </h2>
                {description && (
                  <p className="setting-description">{description}</p>
                )}
                <div className="settings-card">{body}</div>
              </section>
            ))}
          </fieldset>
        </div>
        {editor && (
          <fieldset
            className={feedPage ? "feed-page" : "automation-page"}
            disabled={busy}
            onPointerDown={() => {
              setMenu(false);
              setQuery("");
            }}
          >
            {children}
          </fieldset>
        )}
        {status}
        {notes && (
          <ReleaseNotes version={version} close={() => setNotes(false)} />
        )}
      </div>
    </dialog>
  );
}
