import {
  localArticle,
  config,
  cachedAI,
  saveAI,
  needNetwork,
  type Part,
} from "./offlineCache";
import { insertTranslations } from "./inlineTranslation";
import { highlight, Media, saveOffline, tr } from "./ReaderTools";
import type { Rules } from "../contracts";
import { fontFamily } from "./Fonts";
import { t } from "./i18n";
import { useRef, useState, useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import DOMPurify from "dompurify";
import {
  ChevronLeft,
  Bookmark,
  CheckCircle,
  ExternalLink,
  Languages,
  Sparkles,
  BookOpen,
  X,
} from "lucide-react";
import {
  client,
  api,
  demo,
  request,
  date,
  safe,
  type Prefs,
  message,
} from "./api";

import { Typography } from "./Typography";
import { useProgress } from "./progress";
import { articleQuery } from "./sync";
function Clean({
  html,
  term = "",
  translations,
  bilingual,
}: {
  html: string;
  term?: string;
  translations?: Part[];
  bilingual?: boolean;
}) {
  const preview = useRef<HTMLDialogElement>(null);
  const [image, setImage] = useState<{ src: string; alt: string }>();
  const gallery = useRef<{ src: string; alt: string }[]>([]);
  const cursor = useRef(0);
  function move(step: number) {
    const all = gallery.current;
    if (all.length < 2) return;
    cursor.current = (cursor.current + step + all.length) % all.length;
    setImage(all[cursor.current]);
  }
  function openImage(img: HTMLImageElement) {
    const nodes = Array.from(
      img.closest(".body")?.querySelectorAll("img") ?? [],
    );
    cursor.current = nodes.indexOf(img);
    gallery.current = nodes.map((i) => ({ src: i.src, alt: i.alt }));
    setImage({ src: img.src, alt: img.alt });
    preview.current?.showModal();
  }
  const content = useMemo(() => {
    const fragment = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      RETURN_DOM_FRAGMENT: true,
      FORBID_TAGS: [
        "style",
        "form",
        "input",
        "button",
        "textarea",
        "select",
        "video",
        "audio",
      ],
      FORBID_ATTR: ["style", "id", "name", "srcset"],
    });
    if (!fragment) return "";
    for (const a of fragment.querySelectorAll("a")) {
      if (!safe(a.getAttribute("href") || "")) a.removeAttribute("href");
      a.target = "_blank";
      a.rel = "noopener noreferrer";
    }
    for (const i of fragment.querySelectorAll("img")) {
      if (!safe(i.getAttribute("src") || "")) i.remove();
      const w = Number(i.getAttribute("width")),
        h = Number(i.getAttribute("height"));
      if (w > 2 && h > 2 && w < 12000 && h < 12000)
        i.style.aspectRatio = "auto " + w + " / " + h;
      i.removeAttribute("width");
      i.removeAttribute("height");
      i.decoding = "async";
      i.tabIndex = 0;
      i.setAttribute("role", "button");
      i.setAttribute("aria-label", i.alt || t("查看原图"));
      i.loading = "lazy";
      i.referrerPolicy = "no-referrer";
    }
    if (translations?.length)
      insertTranslations(fragment, translations, !!bilingual);
    const el = document.createElement("div");
    if (term) {
      const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
      const nodes: Text[] = [];
      while (walker.nextNode()) nodes.push(walker.currentNode as Text);
      const needle = term.toLowerCase();
      for (const node of nodes) {
        const raw = node.data,
          lower = raw.toLowerCase();
        if (!lower.includes(needle) || raw.length !== lower.length) continue;
        const parts = document.createDocumentFragment();
        let start = 0;
        for (
          let pos = lower.indexOf(needle);
          pos >= 0;
          pos = lower.indexOf(needle, start)
        ) {
          const mark = document.createElement("mark");
          mark.textContent = raw.slice(pos, pos + needle.length);
          parts.append(raw.slice(start, pos), mark);
          start = pos + needle.length;
        }
        parts.append(raw.slice(start));
        node.replaceWith(parts);
      }
    }
    el.append(fragment);
    return el.innerHTML;
  }, [html, term, translations, bilingual]);
  return (
    <>
      <div
        className="body"
        onLoadCapture={(e) => {
          if (e.target instanceof HTMLImageElement)
            e.target.dataset.loaded = "1";
        }}
        onErrorCapture={(e) => {
          const img = e.target;
          if (img instanceof HTMLImageElement) {
            const label = document.createElement("small");
            label.textContent = t("图片加载失败") + " " + img.alt;
            img.replaceWith(label);
          }
        }}
        onClick={(e) => {
          if (e.target instanceof HTMLImageElement) {
            e.preventDefault();
            openImage(e.target);
          }
        }}
        onKeyDown={(e) => {
          if (
            e.target instanceof HTMLImageElement &&
            (e.key === "Enter" || e.key === " ")
          ) {
            e.preventDefault();
            openImage(e.target);
          }
        }}
        dangerouslySetInnerHTML={{ __html: content }}
      />
      <dialog
        className="image-preview"
        ref={preview}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            move(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        aria-label={t("图片预览")}
        onClose={() => setImage(undefined)}
        onClick={(e) => {
          if (e.target === e.currentTarget) preview.current?.close();
        }}
      >
        {image && (
          <>
            <div>
              {gallery.current.length > 1 && (
                <>
                  <button
                    aria-label={tr("上一张", "Previous image")}
                    onClick={() => move(-1)}
                  >
                    ←
                  </button>
                  <span>
                    {cursor.current + 1}/{gallery.current.length}
                  </span>
                  <button
                    aria-label={tr("下一张", "Next image")}
                    onClick={() => move(1)}
                  >
                    →
                  </button>
                </>
              )}
              <a href={image.src} target="_blank" rel="noreferrer">
                {t("打开原图")}
              </a>
              <button
                aria-label={t("关闭图片")}
                onClick={() => preview.current?.close()}
              >
                <X />
              </button>
            </div>
            <img src={image.src} alt={image.alt} referrerPolicy="no-referrer" />
          </>
        )}
      </dialog>
    </>
  );
}
function useReaderAI(
  id: string,
  full: boolean,
  language: string,
  mode: string,
) {
  const summary = mode === "summary";
  const [parts, set] = useState<Part[]>([]);
  const [status, note] = useState("");
  useEffect(() => {
    set([]);
    note("");
    if (!mode) return;
    note(t("生成中…"));
    const ac = new AbortController();
    async function read() {
      const key = JSON.stringify([language, summary, full]);
      const parts: Part[] = [];
      if (!navigator.onLine) {
        const saved = await cachedAI(id, key);
        if (ac.signal.aborted) return;
        if (!saved) throw needNetwork();
        set(saved);
        note("");
        return;
      }
      const r = await request(
        "/ai/reader",
        { id, language, summary, full },
        "POST",
        ac.signal,
      );
      const reader = r.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (ac.signal.aborted) return;
        if (done) throw Error(t("生成中断，请重试"));
        const lines = (buf + value).split("\n");
        buf = lines.pop()!;
        for (const line of lines) {
          if (!line.trim()) continue;
          const chunk: import("../models").ReaderEvent = JSON.parse(line);
          if ("done" in chunk) {
            void saveAI(id, key, parts).catch(() => {});
            return note("");
          }
          if ("empty" in chunk || "error" in chunk)
            return note(
              "empty" in chunk ? t("暂无正文") : t("生成失败，请稍后重试"),
            );
          parts.push(chunk);
          set((old) => [...old, chunk]);
        }
      }
    }
    read().catch((e) => {
      if (!ac.signal.aborted) note(message(e));
    });
    return () => ac.abort();
  }, [id, full, language, summary, mode]);
  return { parts, status };
}
export function Article({
  restored,
  goFeed,
  term = "",
  rules,
  action,
  extra,
  notify,
  id,
  p,
  mark,
  back,
  fail,
}: {
  id: string;
  p: Prefs;
  restored: boolean;
  goFeed: (id: string) => void;
  term?: string;
  rules?: Rules;
  action?: string;
  extra: React.ReactNode;
  notify: (v: string) => void;
  mark: (ids: string[], read: boolean) => void;
  back: () => void;
  fail: (e: unknown) => void;
}) {
  const [fullOverride, toggle] = useState<boolean>();
  const [aiOverride, set] = useState<string>();
  const { data: r, error } = useQuery(articleQuery(id));
  const full =
    fullOverride ??
    ((!!r?.entries.full && navigator.onLine && !restored) ||
      action === "full" ||
      (navigator.onLine && !restored && rules?.reading === "full"));
  const ai =
    aiOverride ??
    (restored
      ? ""
      : action === "translate" || action === "summary"
        ? action
        : r?.entries.ai
          ? r.entries.ai
          : rules?.ai && rules.ai !== "inherit"
            ? rules.ai === "off"
              ? ""
              : rules.ai
            : p.summary
              ? "summary"
              : "");
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const key = ["article", id];
    if (!navigator.onLine || !config() || client.getQueryData(key)) return;
    let active = true;
    void localArticle(id)
      .then((row) => {
        if (active && !client.getQueryData(key))
          client.setQueryData(key, row, { updatedAt: 1 });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [id]);
  const body = useQuery({
    queryKey: ["full", id],
    enabled: full,
    queryFn: async () =>
      (await api(`/entries/readability?id=${id}`)).data.content,
  });
  useProgress(scroll, id, !!r, fail);
  const a = r?.entries;
  const translating = ai === "translate";
  const [bilingual, changeMode] = useState(
    () => localStorage.getItem("leaflow.translationMode") !== "translated",
  );
  const { parts, status } = useReaderAI(
    id,
    full,
    a?.language || p.actionLanguage,
    a ? ai : "",
  );
  const title = translating
    ? parts
        .filter(
          (part) =>
            part.field === "title" ||
            (!part.field && part === parts[0] && part.source === a?.title),
        )
        .map((part) => part.text)
        .join(" ")
    : "";
  const translations = useMemo(
    () =>
      translating
        ? parts.filter(
            (part, i) =>
              part.field !== "title" &&
              part.field !== "description" &&
              (part.field || i !== 0 || part.source !== a?.title),
          )
        : undefined,
    [translating, parts, a?.title],
  );
  const heading = (
    <>
      {(!title || bilingual) && highlight(a?.title || "", term)}
      {title && <span className="translated-line">{title}</span>}
    </>
  );
  async function star() {
    await api(
      "/collections",
      { entryId: id },
      r?.collections ? "DELETE" : "POST",
    );
    client.setQueryData(["article", id], {
      ...r,
      collections: r?.collections ? undefined : {},
    });
    void client.invalidateQueries({ queryKey: ["list"] });
  }
  return (
    <section className="reader">
      <header>
        <button className="mobile" onClick={back}>
          <ChevronLeft />
          {t("返回")}
        </button>
        {r && a && (
          <>
            {extra}
            <Typography p={p} fail={fail} />
            <button
              title={r.read ? t("标为未读") : t("标为已读")}
              data-key="m"
              onClick={() => mark([id], !r.read)}
            >
              <CheckCircle className={r.read ? "active" : ""} />
            </button>
            <button
              title={r.collections ? t("取消收藏") : t("收藏文章")}
              data-key="s"
              onClick={() => star().catch(fail)}
            >
              <Bookmark fill={r.collections ? "currentColor" : "none"} />
            </button>
            {safe(a.url) && (
              <a
                data-key="o"
                title={t("打开原文")}
                href={safe(a.url)}
                target="_blank"
                rel="noreferrer"
              >
                <ExternalLink />
              </a>
            )}
          </>
        )}
      </header>
      <div ref={scroll} className="scroll">
        <article className="reading-page" data-width={p.readerWidth}>
          {r && a ? (
            <>
              <h1 style={{ fontFamily: fontFamily(p.readerFontFamily) }}>
                {safe(a.url) ? (
                  <a href={safe(a.url)} target="_blank" rel="noreferrer">
                    {heading}
                  </a>
                ) : (
                  heading
                )}
              </h1>
              <Media row={r} />
              <small>
                <button
                  className="article-source"
                  onClick={() => goFeed(r.feeds.id)}
                >
                  {r.feeds.title}
                </button>
                {a.author && " · " + a.author} · {date(a.publishedAt)}
              </small>
              {!demo && (
                <div className="tools">
                  <button
                    title={tr("离线保存", "Save offline")}
                    onClick={() => {
                      try {
                        const s = saveOffline(r, full ? body.data : undefined);
                        if (s) notify(s);
                      } catch (e) {
                        fail(e);
                      }
                    }}
                  >
                    ↓ {tr("离线", "Offline")}
                  </button>
                  <button
                    className={ai === "summary" ? "on" : ""}
                    onClick={() => set(ai === "summary" ? "" : "summary")}
                  >
                    <Sparkles />
                    {t("AI 摘要")}
                  </button>
                  <button
                    data-key="t"
                    className={ai === "translate" ? "on" : ""}
                    onClick={() => set(ai === "translate" ? "" : "translate")}
                  >
                    <Languages />
                    {t("翻译")}
                  </button>
                  {translating && (
                    <div
                      role="group"
                      className="translation-modes"
                      aria-label={tr("翻译显示方式", "Translation view")}
                    >
                      {[false, true].map((both) => (
                        <button
                          key={String(both)}
                          aria-pressed={both === bilingual}
                          onClick={() => {
                            changeMode(both);
                            localStorage.setItem(
                              "leaflow.translationMode",
                              both ? "bilingual" : "translated",
                            );
                          }}
                        >
                          {both
                            ? tr("双语对照", "Bilingual")
                            : tr("仅译文", "Translation only")}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    data-key="f"
                    className={full ? "on" : ""}
                    onClick={() => toggle(!full)}
                  >
                    <BookOpen />
                    {full ? t("返回订阅正文") : t("提取全文")}
                  </button>
                </div>
              )}{" "}
              {ai === "summary" && (
                <section className="ai">
                  <div className="flex items-center gap-2">
                    <Sparkles />
                    <strong>{t("AI 摘要")}</strong>
                    <button
                      aria-label={t("关闭")}
                      className="ml-auto"
                      onClick={() => set("")}
                    >
                      <X />
                    </button>
                  </div>
                  {parts.map((part, i) => (
                    <p key={i}>{part.text}</p>
                  ))}
                  {status}
                </section>
              )}
              {translating && parts.some((x) => x.field === "description") && (
                <p className="translated-line">
                  {parts
                    .filter((x) => x.field === "description")
                    .map((x) => x.text)
                    .join(" ")}
                </p>
              )}
              {translating && status && <small role="status">{status}</small>}
              <div
                style={{
                  fontSize: p.contentFontSize,
                  lineHeight: p.contentLineHeight,
                  fontFamily: fontFamily(p.readerFontFamily),
                }}
              >
                {full && body.isFetching ? (
                  t("正在提取…")
                ) : full && body.isError ? (
                  <>
                    {" "}
                    {t("提取失败，请打开原文")}
                    <Clean
                      translations={translations}
                      bilingual={bilingual}
                      term={term}
                      html={a.content || ""}
                    />
                  </>
                ) : (full ? body.data : a.content) ? (
                  <Clean
                    translations={translations}
                    bilingual={bilingual}
                    term={term}
                    html={(full ? body.data : a.content) ?? ""}
                  />
                ) : (
                  <div className="body">
                    {translations?.length
                      ? translations.map((part, i) => (
                          <p key={i}>
                            {bilingual && part.source}
                            <span className="translated-line">{part.text}</span>
                          </p>
                        ))
                      : a.description || t("暂无正文，请打开原文。")}
                  </div>
                )}
              </div>
            </>
          ) : error ? (
            message(error)
          ) : (
            t("加载中…")
          )}
        </article>
      </div>
    </section>
  );
}
