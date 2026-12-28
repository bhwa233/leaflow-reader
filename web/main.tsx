import { syncMinutes } from "./syncInterval";
import "./register";
import { fontFamily, useWebFont } from "./Fonts";
import {
  config,
  startCaching,
  warmStart,
  needNetwork,
  localList,
} from "./offlineCache";
import {
  MenuLayer,
  SearchPanel,
  emptySearch,
  saveOffline,
  shortcuts,
  tr,
  highlight,
  updateFeed,
  type Popup,
  type Action,
} from "./ReaderTools";
import { articleQuery } from "./sync";
import type { TimelineInput, Row } from "../models";
import { safe } from "./api";
import {
  Globe,
  Keyboard,
  ArrowDownWideNarrow,
  ExternalLink,
  SlidersHorizontal,
  ArrowDown,
  ArrowUp,
  SkipForward,
  Ellipsis,
} from "lucide-react";

import { clearProgress, useRetries } from "./progress";
import { t, language, switchLanguage } from "./i18n";
import {
  useLayoutEffect,
  useCallback,
  useMemo,
  useState,
  useRef,
  useEffect,
  useEffectEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  QueryClientProvider,
  useQuery,
  useInfiniteQuery,
} from "@tanstack/react-query";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  List,
  Rows3,
  PanelsTopLeft,
  Bookmark,
  History,
  Files,
  Settings as Gear,
  Search,
  Plus,
  RefreshCw,
  Menu,
  CircleCheck,
  Circle,
  Check,
  Trash2,
  Rss,
  BookOpen,
  Waves,
  X,
  ChevronRight,
} from "lucide-react";
import {
  client,
  api,
  demo,
  date,
  message,
  defaults,
  type Feed,
  type Prefs,
} from "./api";
import { Article } from "./Article";
import { Settings } from "./Settings";
import "./style.css";
import "./settings.css";
import { type Item, markRead, useSync } from "./sync";
const hasExcerpt = (i: Item) => !!i.description && i.description !== i.title;
function age(value: string | number) {
  const minutes = Math.floor((Date.now() - new Date(value).getTime()) / 60000);
  if (minutes < 1) return t("刚刚");
  if (minutes < 60) return minutes + t(" 分钟前");
  if (minutes < 1440) return Math.floor(minutes / 60) + t(" 小时前");
  if (minutes < 43200) return Math.floor(minutes / 1440) + t(" 天前");
  return date(value).split(" ")[0];
}
const modes = [
  ["compact", t("紧凑"), List],
  ["article", t("文章"), Rows3],
  ["card", t("卡片"), PanelsTopLeft],
] as const;
const nav = [
  ["all", t("全部文章"), Files, t("全部")],
  ["stars", t("收藏"), Bookmark, t("收藏")],
  ["history", t("阅读历史"), History, t("历史")],
] as const;
function Icon({ f }: { f: Feed["feeds"] }) {
  const [bad, set] = useState(false);
  const url = URL.parse(f.siteUrl || f.url);
  return bad || !url ? (
    <Rss />
  ) : (
    <img
      loading="lazy"
      width="16"
      height="16"
      alt=""
      onError={() => set(true)}
      src={"/site-icon?domain=" + encodeURIComponent(url.hostname)}
    />
  );
}
function timelineItems(rows: Row[]): Item[] {
  return rows.map((row) => ({
    row,
    thumbnail: row.entries.thumbnail,
    description: row.entries.description,
    id: row.entries.id,
    title: row.entries.title,
    source: row.feeds.title,
    published: row.entries.publishedAt,
  }));
}
function App() {
  useRetries();
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    if (demo) return;
    const sync = (force: boolean) => {
      if (navigator.onLine && !document.hidden)
        void startCaching(force).catch(fail);
    };
    const reconnect = () => {
      setOffline(false);
      sync(true);
    };
    const otherTab = (e: StorageEvent) => {
      if (e.key === "leaflow.offline" && e.oldValue && !e.newValue)
        location.reload();
    };
    window.addEventListener("storage", otherTab);
    const disconnected = () => {
      setOffline(true);
      if (config()) void client.invalidateQueries({ queryKey: ["list"] });
    };
    const focus = () => sync(false);
    const refresh = () => {
      void client.invalidateQueries();
    };
    const warn = () =>
      tell(
        tr(
          "缓存空间不足或不可用，请检查缓存设置",
          "Storage unavailable. Check cache settings.",
        ),
      );
    window.addEventListener("online", reconnect);
    window.addEventListener("offline", disconnected);
    window.addEventListener("leaflow-replayed", refresh);
    window.addEventListener("leaflow-cache-error", warn);
    document.addEventListener("visibilitychange", focus);
    let timer: number;
    const schedule = () => {
      clearInterval(timer);
      timer = window.setInterval(() => {
        if (document.hidden || !navigator.onLine) return;
        sync(false);
        void client.invalidateQueries({ queryKey: ["list"] });
        void client.invalidateQueries({ queryKey: ["counts"] });
      }, syncMinutes() * 60000);
    };
    schedule();
    window.addEventListener("leaflow-schedule", schedule);
    focus();
    return () => {
      window.removeEventListener("storage", otherTab);
      clearInterval(timer);
      window.removeEventListener("leaflow-schedule", schedule);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("offline", disconnected);
      window.removeEventListener("leaflow-replayed", refresh);
      window.removeEventListener("leaflow-cache-error", warn);
      document.removeEventListener("visibilitychange", focus);
    };
  }, []);
  const [searching, setSearching] = useState(false);
  const [scope, setScope] = useState(
      () => localStorage.getItem("leaflow.scope") || "all",
    ),
    [id, select] = useState(""),
    [pane, show] = useState("list"),
    [modal, settings] = useState(""),
    [query, search] = useState(""),
    [notice, tell] = useState(""),
    [busy, setBusy] = useState(false);
  const [options, setOptions] = useState(emptySearch),
    [popup, setPopup] = useState<Popup | null>(null),
    [action, setAction] = useState(""),
    [undo, setUndo] = useState(""),
    [width, resize] = useState(
      () => Number(localStorage.getItem("leaflow.width")) || 255,
    );
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(""), 8000);
    return () => clearTimeout(timer);
  }, [undo]);
  const input = useRef<HTMLInputElement>(null);
  const feeds = useQuery<Feed[]>({
    queryKey: ["feeds"],
    queryFn: async () => (await api("/subscriptions")).data,
  });
  const counts = useQuery<Record<string, number>>({
    queryKey: ["counts"],
    queryFn: async () => (await api("/reads")).data,
    refetchInterval: 120000,
  });
  const prefs = useQuery<Prefs>({
    queryKey: ["prefs"],
    queryFn: async () => {
      const s = (await api("/settings")).settings;
      return { ...defaults, ...s.general, ...s.appearance, ...s.ai };
    },
    refetchOnWindowFocus: true,
  });
  const p = prefs.data || defaults;
  useWebFont(p.interfaceFontFamily);
  useWebFont(p.readerFontFamily);
  const [categoryDraft, setCategoryDraft] = useState("");
  const scale =
    p.interfaceSize === "small" ? -1 : p.interfaceSize === "large" ? 1 : 0;
  const [restored, setRestored] = useState(false);
  const skipRead = useRef(new Set<string>());
  const pendingRestore = useRef(true);
  const pinned = useRef<{ scope: string; item: Item; index: number } | null>(
    null,
  );
  const lastKey = (k: string) => "leaflow.last." + k;

  const groups = new Map<string, Feed[]>();
  for (const f of feeds.data || []) {
    const k = f.category || t("未分组");
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(f);
  }
  // Selection never changes disclosure state.
  const [folds, fold] = useState<Record<string, boolean>>(() => {
    try {
      return JSON.parse(localStorage.getItem("leaflow.folds") || "{}") ?? {};
    } catch {
      return {};
    }
  });
  useEffect(() => {
    if (
      !feeds.data ||
      scope === "history" ||
      scope === "stars" ||
      scope.startsWith("q:")
    )
      return;
    if (
      scope !== "all" &&
      !feeds.data.some((f) => f.feedId === scope) &&
      !groups.has(scope.slice(6))
    ) {
      select("");
      setScope("all");
      return;
    }
    localStorage.setItem("leaflow.scope", scope);
  }, [scope, feeds.data]);
  const feed = feeds.data?.find((f) => f.feedId === scope),
    group = scope.startsWith("group:") ? scope.slice(6) : "";
  const term = scope.startsWith("q:") ? scope.slice(2) : "",
    history = scope === "history";
  const keyword = term === "* " ? "" : term.trim();
  const title = term
    ? term === "* "
      ? tr("筛选结果", "Filtered articles")
      : t("搜索 · ") + term
    : group ||
      feed?.title ||
      feed?.feeds.title ||
      nav.find((n) => n[0] === scope)?.[1];
  const filter = group
    ? { feedIdList: groups.get(group)?.map((f) => f.feedId) || [] }
    : feed
      ? { feedId: scope }
      : scope === "stars"
        ? { isCollection: true }
        : {};
  const unread = p.unreadOnly && !term && !history;
  const key = [
    "list",
    scope,
    unread,
    options,
    p.dedup,
    p.tags,
    filter,
  ] as const;
  // Show a cached first page while the authenticated timeline request is running.
  useEffect(() => {
    if (
      !navigator.onLine ||
      !config() ||
      !title ||
      !prefs.data ||
      term ||
      history ||
      client.getQueryData(key)
    )
      return;
    let active = true;
    void localList({
      ...filter,
      dedup: p.dedup,
      read: unread ? false : undefined,
      limit: 40,
    })
      .then((r) => {
        if (!active || client.getQueryData(key) || !r.data.length) return;
        client.setQueryData(
          key,
          {
            pages: [
              {
                items: timelineItems(r.data),
                ascending: r.ascending,
                next: r.nextCursor,
              },
            ],
            pageParams: [""],
          },
          { updatedAt: 1 },
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [scope, title, prefs.data, unread, feeds.data]);
  const list = useInfiniteQuery({
    queryKey: key,
    enabled: !!prefs.data && !!title,
    initialPageParam: "",
    queryFn: async ({
      pageParam: after,
    }): Promise<{
      ascending?: boolean;
      items: Item[];
      next?: string;
      since?: string;
    }> => {
      if (history) {
        const r = await api(`/reading-history?before=${after}`);
        return {
          items: r.data.map((i) => ({
            ...i,
            published: new Date(i.opened).toISOString(),
          })),
          next: r.next ?? undefined,
        };
      }
      if (term && demo) {
        const r = await api(
          `/library/search?q=${encodeURIComponent(term)}&offset=${after || 0}`,
        );
        return {
          items: r.data,
          next: r.more ? String(Number(after) + 30) : undefined,
        };
      }
      const since = new Date().toISOString();
      const extra: TimelineInput = term
        ? {
            query: term === "* " ? undefined : term,
            field: options.field,
            order: options.order,
            read:
              options.status === "read"
                ? true
                : options.status === "unread"
                  ? false
                  : undefined,
            isCollection: options.status === "star",
            fromDate: options.start
              ? new Date(options.start + "T00:00:00").toISOString()
              : undefined,
            toDate: options.end
              ? new Date(
                  +new Date(options.end + "T23:59:59.999") + 1,
                ).toISOString()
              : undefined,
            ids: options.tag
              ? Object.entries(p.tags ?? {})
                  .filter(([, tags]) => tags.includes(options.tag))
                  .map(([id]) => id)
              : undefined,
            ...(options.scope.startsWith("group:")
              ? {
                  feedIdList:
                    groups.get(options.scope.slice(6))?.map((f) => f.feedId) ??
                    [],
                }
              : options.scope !== "all"
                ? { feedId: options.scope }
                : {}),
          }
        : { dedup: p.dedup };
      const r = await api("/entries", {
        ...filter,
        read: unread ? false : undefined,
        ...extra,
        limit: 40,
        publishedAfter: after || undefined,
      });
      const items = timelineItems(r.data);
      return {
        items,
        ascending: r.ascending,
        next: r.nextCursor,
        since: term ? undefined : since,
      };
    },
    getNextPageParam: (last) => last.next,
  });
  const loaded = useMemo(
    () => list.data?.pages.flatMap((page) => page.items) || [],
    [list.data],
  );

  const items = useMemo(() => {
    const saved = pinned.current;
    if (
      !unread ||
      !saved ||
      saved.scope !== scope ||
      saved.item.id !== id ||
      loaded.some((i) => i.id === id)
    )
      return loaded;
    const copy = [...loaded];
    copy.splice(saved.index, 0, saved.item);
    return copy;
  }, [loaded, id, scope, unread]);
  useEffect(() => {
    if (!pendingRestore.current || list.isLoading || !list.data || !title)
      return;
    pendingRestore.current = false;
    const url = new URL(location.href),
      article = url.searchParams.get("article");
    if (article && /^[0-9]{18}$/.test(article)) {
      url.searchParams.delete("article");
      window.history.replaceState(null, "", url);
      select(article);
      show("article");
      return;
    }
    if (term || history || unread) return;
    const last = sessionStorage.getItem(lastKey(scope));
    if (last && items.some((i) => i.id === last)) {
      setRestored(true);
      select(last);
    }
  }, [scope, items, list.isLoading, list.data, title, term, history, unread]);
  useEffect(() => {
    const index = loaded.findIndex((i) => i.id === id);
    if (unread && index >= 0 && loaded[index].row?.read)
      pinned.current = { scope, index, item: loaded[index] };
  }, [unread, loaded, scope, id]);
  const scroller = useRef<HTMLDivElement>(null);
  const [mode, modeLabel, ModeIcon] =
    modes.find(
      ([value]) =>
        value ===
        (feed?.rules?.mode && feed.rules.mode !== "inherit"
          ? feed.rules.mode
          : p.listMode),
    ) ?? modes[1];
  const [expanded, expand] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    function dismiss(e: Event) {
      if (!picker.current?.contains(e.target as Node)) expand(false);
    }
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
    };
  }, [expanded]);
  const [savingMode, setSavingMode] = useState(false);
  async function switchMode(listMode: Prefs["listMode"]) {
    if (savingMode || listMode === mode) return;
    if (feed?.rules?.mode && feed.rules.mode !== "inherit") {
      try {
        await updateFeed(feed, { mode: listMode });
      } catch (e) {
        fail(e);
      }
      return;
    }
    setSavingMode(true);
    try {
      await api("/settings/appearance", { listMode }, "PATCH");
      await client.cancelQueries({ queryKey: ["prefs"] });
      client.setQueryData<Prefs>(["prefs"], (prev) => ({
        ...(prev || defaults),
        listMode,
      }));
    } catch (e) {
      fail(e);
    } finally {
      setSavingMode(false);
    }
  }
  const getItemKey = useCallback(
    (index: number) => scale + ":" + mode + ":" + items[index].id,
    [scale, mode, items],
  );
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    getItemKey,
    estimateSize: (index) => {
      const i = items[index];
      if (mode === "compact") return 36 + scale * 2;
      if (mode === "article")
        return i.thumbnail || hasExcerpt(i) ? 108 + scale * 6 : 74 + scale * 4;
      return (i.thumbnail ? 276 : 166) + scale * 6 - (hasExcerpt(i) ? 0 : 38);
    },
    overscan: 5,
  });
  const rows = virtual.getVirtualItems(),
    last = rows.at(-1)?.index ?? -1;
  const added = useSync(
    scope,
    items,
    { ...filter, dedup: p.dedup, read: unread ? false : undefined },
    list.data?.pages[0]?.since,
    id,
    tell,
    rows[0]?.index ?? 0,
  );
  // A new feed or refresh starts a new reading session. Only subscribe
  // to scrolling after the viewport has settled, ignoring all earlier motion.
  const loading = list.isLoading || list.isRefetching || busy;
  const [ready, setReady] = useState(false);
  const paused = loading || !ready || !!modal || !!popup || !!expanded;
  useEffect(() => {
    setReady(false);
    if (loading) return;
    const timer = window.setTimeout(() => setReady(true), 1000);
    return () => window.clearTimeout(timer);
  }, [loading, scope, unread, mode, scale]);
  const crossed = useEffectEvent((from: number, to: number) => {
    if (!document.hidden && !paused) auto(from, to);
  });
  useEffect(() => {
    const node = scroller.current;
    if (!node || paused) return;
    let offset = Math.max(0, node.scrollTop);
    function track() {
      const top = Math.max(0, node!.scrollTop);
      const first = virtual.getVirtualItemForOffset(offset);
      offset = top;
      // Only rows whose bottom passed the top edge count as read.
      if (first && top >= first.end)
        crossed(
          first.index,
          virtual.getVirtualItemForOffset(top)?.index ?? first.index + 1,
        );
    }
    node.addEventListener("scroll", track, { passive: true });
    return () => node.removeEventListener("scroll", track);
  }, [paused, p.scrollMarkUnread, scope, unread, mode, virtual]);
  useEffect(() => {
    if (
      last >= items.length - 3 &&
      list.hasNextPage &&
      !list.isFetching &&
      !list.error
    )
      void list.fetchNextPage();
  }, [last, items.length, list.hasNextPage, list.isFetching, list.error]);
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || list.isLoading) return;
    if (term) {
      node.scrollTop = 0;
      return;
    }
    const position = "leaflow.offset." + JSON.stringify([scope, unread]);
    const anchor = sessionStorage.getItem(position + ".anchor");
    const index = items.findIndex((i) => i.id === anchor);
    const offset =
      index >= 0 ? virtual.getOffsetForIndex(index, "start")?.[0] : undefined;
    node.scrollTop =
      offset === undefined
        ? Number(sessionStorage.getItem(position)) || 0
        : offset +
          Math.min(
            32,
            Number(sessionStorage.getItem(position + ".shift")) || 0,
          );
    let frame = 0;
    const save = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          sessionStorage.setItem(position, String(node.scrollTop));
          const first = virtual.getVirtualItemForOffset(node.scrollTop);
          if (first) {
            const row = String(first.key);
            sessionStorage.setItem(
              position + ".anchor",
              row.slice(row.lastIndexOf(":") + 1),
            );
            sessionStorage.setItem(
              position + ".shift",
              String(node.scrollTop - first.start),
            );
          }
        });
    };
    node.addEventListener("scroll", save, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      node.removeEventListener("scroll", save);
    };
  }, [scope, unread, mode, scale, list.isLoading]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => tell(""), 4500);
    return () => clearTimeout(t);
  }, [notice]);
  function focusSearch() {
    setSearching(true);
    show("nav");
    requestAnimationFrame(() => input.current?.select());
  }
  function change(k: string) {
    setSearching(false);
    if (k === scope && !k.startsWith("q:")) {
      show("list");
      return;
    }
    skipRead.current.clear();
    pinned.current = null;
    pendingRestore.current = true;
    setAction("");
    setScope(k);
    select("");
    show("list");
    if (!k.startsWith("q:")) search("");
  }
  function fail(e: unknown) {
    tell(message(e));
  }
  function mark(ids: string[], read = true) {
    for (const key of ids)
      if (read) skipRead.current.delete(key);
      else skipRead.current.add(key);
    markRead(items, ids, read, tell);
  }
  function open(i: Item, command = "") {
    if (id === i.id && !command) {
      show("article");
      return;
    }
    setRestored(false);
    pendingRestore.current = false;
    const r = ruleFor(i);
    const external =
      navigator.onLine &&
      !command &&
      (i.row?.entries.original || r?.reading === "original") &&
      safe(i.row?.entries.url);
    if (external) window.open(external, "_blank", "noopener,noreferrer");
    else {
      setAction(command);
      if (!term && !history) sessionStorage.setItem(lastKey(scope), i.id);
      select(i.id);
      show("article");
    }
    if (r?.mark !== "off" && !skipRead.current.has(i.id)) void mark([i.id]);
    api("/reading-history", { entryId: i.id })
      .then(() =>
        client.invalidateQueries({
          queryKey: ["list", "history"],
          refetchType: "none",
        }),
      )
      .catch(fail);
  }
  function auto(
    start: number,
    end: number,
    kind: "scroll" | "hover" | "visible" = "scroll",
  ) {
    void mark(
      items
        .slice(start, end)
        .filter((i) => {
          const flag = ruleFor(i)?.mark;
          return (
            i.row &&
            !i.row.read &&
            !skipRead.current.has(i.id) &&
            (flag && flag !== "inherit"
              ? flag === kind
              : kind === "scroll"
                ? p.scrollMarkUnread
                : kind === "hover"
                  ? p.hoverMarkUnread
                  : p.renderMarkUnread)
          );
        })
        .map((i) => i.id),
    );
  }
  useEffect(() => {
    if (
      paused ||
      modal ||
      document.hidden ||
      (pane !== "list" && innerWidth <= 750)
    )
      return;
    const timer = setTimeout(() => {
      const r = virtual.range;
      if (r && !document.hidden) auto(r.startIndex, r.endIndex + 1, "visible");
    }, 600);
    return () => clearTimeout(timer);
  }, [
    paused,
    p.renderMarkUnread,
    virtual.range?.startIndex,
    virtual.range?.endIndex,
    scope,
    pane,
  ]);
  const activeItem = items.find((i) => i.id === id);
  const ruleFor = (i?: Item) =>
    feeds.data?.find((f) => f.feedId === (i?.row?.feeds.id || i?.feed))?.rules;
  const count = (f: Feed) => counts.data?.[f.feedId] ?? 0;
  function sortByOrder(a: string, b: string, order: string[] = []) {
    return (
      (order.includes(a) ? order.indexOf(a) : Infinity) -
      (order.includes(b) ? order.indexOf(b) : Infinity)
    );
  }
  const sorted = [...groups]
    .sort(([a], [b]) => sortByOrder(a, b, p.groupOrder))
    .map(
      ([g, fs]) =>
        [
          g,
          fs
            .filter((f) => !p.hideEmpty || count(f) || f.feedId === scope)
            .sort(
              (a, b) =>
                Number(!!b.rules?.pinned) - Number(!!a.rules?.pinned) ||
                (p.sortFeeds === "count"
                  ? count(b) - count(a)
                  : p.sortFeeds === "name"
                    ? (a.title || a.feeds.title).localeCompare(
                        b.title || b.feeds.title,
                      )
                    : sortByOrder(a.feedId, b.feedId, p.feedOrder)),
            ),
        ] as const,
    )
    .filter(([, fs]) => fs.length);
  async function preference(patch: Partial<Prefs>) {
    await api("/settings/general", patch, "PATCH");
    await prefs.refetch();
  }
  function jumpFeed() {
    const fs = sorted.flatMap(([, v]) => v);
    const n = fs.findIndex(
      (f) => f.feedId === (feed?.feedId ?? activeItem?.row?.feeds.id),
    );
    const f = [...fs.slice(n + 1), ...fs.slice(0, Math.max(0, n))].find(count);
    if (f) change(f.feedId);
    else tell(tr("没有其他未读订阅", "No other unread feed"));
  }
  async function jump(delta: number, only = false) {
    let pool = items,
      n = pool.findIndex((i) => i.id === id);
    if (n < 0 && delta < 0) n = pool.length;
    let more = list.hasNextPage;
    while (true) {
      n += delta;
      if (n < 0) break;
      if (n >= pool.length && more && delta > 0) {
        const next = await list.fetchNextPage();
        pool = next.data?.pages.flatMap((page) => page.items) ?? [];
        more = next.hasNextPage;
      }
      const i = pool[n];
      if (!i) break;
      if (only && i.row?.read) continue;
      open(i);
      requestAnimationFrame(() => virtual.scrollToIndex(n, { align: "auto" }));
      return;
    }
    tell(tr("已到列表边界", "End of list"));
  }
  async function bulk(options: TimelineInput = filter) {
    if (demo) {
      await api("/reads/all", options);
      await client.invalidateQueries();
      return;
    }
    const r = await api("/reads/all", options);
    if (r.data && Object.keys(r.data.read).length) {
      setUndo(r.data.undo);
      tell(tr("已标为已读", "Marked read"));
    } else tell(tr("没有未读文章", "No unread articles"));
    await client.invalidateQueries();
  }
  function confirmAll() {
    if (confirm(t("将「") + title + t("」全部标为已读？"))) return bulk();
  }
  function menuAt(
    e: { clientX: number; clientY: number },
    actions: Action[],
    body?: React.ReactNode,
  ) {
    setPopup({ x: e.clientX, y: e.clientY, actions, body });
  }
  function help() {
    menuAt({ clientX: innerWidth / 2 - 140, clientY: 80 }, [], shortcuts());
  }
  function bulkMenu(e: React.MouseEvent) {
    if (demo) {
      void confirmAll()?.catch(fail);
      return;
    }
    const visible = items
      .slice(virtual.range?.startIndex ?? 0, (virtual.range?.endIndex ?? 0) + 1)
      .map((i) => i.id);
    menuAt(e, [
      [t("全部标为已读"), confirmAll],
      ...[1, 3, 7, 30].map((d): Action => [
        d + tr(" 天前标为已读", " days ago and older"),
        () =>
          bulk({
            ...filter,
            toDate: new Date(Date.now() - 86400000 * d).toISOString(),
          }),
      ]),
      [
        tr("标记可见文章", "Mark visible"),
        () => bulk({ ...filter, ids: visible }),
      ],
    ]);
  }
  function sidebar(e: React.MouseEvent) {
    const all = (open: boolean) =>
      fold(() => {
        const next = Object.fromEntries(
          [...groups.keys()].map((g) => [g, open]),
        );
        localStorage.setItem("leaflow.folds", JSON.stringify(next));
        return next;
      });
    menuAt(e, [
      [
        p.hideEmpty
          ? tr("显示所有订阅", "Show all feeds")
          : tr("隐藏无未读订阅", "Hide read feeds"),
        () => preference({ hideEmpty: !p.hideEmpty }),
      ],
      [
        tr("按名称排序", "Sort by name"),
        () => preference({ sortFeeds: "name" }),
      ],
      [
        tr("按未读数排序", "Sort by unread"),
        () => preference({ sortFeeds: "count" }),
      ],
      [
        tr("自定义顺序", "Manual order"),
        () => preference({ sortFeeds: "manual" }),
      ],
      [tr("展开全部", "Expand all"), () => all(true)],
      [tr("折叠全部", "Collapse all"), () => all(false)],
      ...(!demo
        ? [
            [
              p.dedup
                ? tr("显示重复链接", "Show duplicate links")
                : tr("全部文章合并相同链接", "Deduplicate links in All"),
              () => preference({ dedup: !p.dedup }),
            ] as Action,
          ]
        : []),
      [tr("下个未读源", "Next unread feed"), jumpFeed],
      [tr("快捷键", "Shortcuts"), help],
    ]);
  }
  async function copy(text: string) {
    await navigator.clipboard.writeText(text);
    tell(tr("已复制", "Copied"));
  }
  function toggleFolder(name: string) {
    fold((prev) => {
      const next = { ...prev, [name]: !prev[name] };
      localStorage.setItem("leaflow.folds", JSON.stringify(next));
      return next;
    });
  }
  function folderMenu(
    e: Pick<React.MouseEvent, "clientX" | "clientY" | "preventDefault">,
    name: string,
  ) {
    e.preventDefault();
    clearTimeout(hold.current);
    if (demo) return;
    const fs = groups.get(name) ?? [];
    const feedIds = fs.map((f) => f.feedId);
    if (!feedIds.length) return;
    const ungrouped = name === t("未分组");
    async function rename(category: string | null) {
      if (category === name) return;
      if (
        category &&
        groups.has(category) &&
        !confirm(tr("合并到已有分类？", "Merge into existing folder?"))
      )
        return;
      await api("/subscriptions/batch", { feedIds, category }, "PATCH");
      await client.invalidateQueries();
      if (group === name) change("group:" + (category || t("未分组")));
    }
    const actions: Action[] = [
      [tr("刷新分类", "Refresh folder"), () => refresh(name)],
      [
        t("全部标为已读"),
        () => {
          if (confirm(t("将「") + name + t("」全部标为已读？")))
            return bulk({ feedIdList: feedIds });
        },
      ],
      [
        tr("重命名分类", "Rename folder"),
        () => {
          const v = prompt(tr("分类名称", "Folder name"), name)?.trim();
          if (v && v !== t("未分组")) return rename(v);
        },
      ],
      [
        t("添加订阅"),
        () => {
          setCategoryDraft(ungrouped ? "" : name);
          settings(t("添加订阅"));
        },
      ],
    ];
    if (!ungrouped)
      actions.push([
        tr("取消分组", "Ungroup"),
        () => {
          if (
            confirm(
              tr(
                "保留所有订阅并取消分组？",
                "Keep all feeds and remove folder?",
              ),
            )
          )
            return rename(null);
        },
      ]);
    actions.push([
      tr("退订整个分类", "Unsubscribe folder"),
      async () => {
        if (
          !confirm(
            name +
              " · " +
              feedIds.length +
              tr(" 个订阅。确定全部退订？", " feeds. Unsubscribe all?"),
          )
        )
          return;
        if (
          !confirm(
            tr(
              "未收藏文章将被永久删除，确认退订？",
              "Unstarred articles will be deleted permanently. Continue?",
            ),
          )
        )
          return;
        await api("/subscriptions", { feedIdList: feedIds }, "DELETE");
        if (group === name || feedIds.includes(scope)) change("all");
        await client.invalidateQueries();
      },
    ]);
    menuAt(e, actions);
  }
  async function sortList(oldest: 0 | 1) {
    await api("/library/options", { oldest }, "PATCH");
    await client.invalidateQueries({ queryKey: ["options"] });
    sessionStorage.removeItem(
      "leaflow.offset." + JSON.stringify([scope, unread]) + ".anchor",
    );
    sessionStorage.removeItem(
      "leaflow.offset." + JSON.stringify([scope, unread]),
    );
    if (scroller.current) scroller.current.scrollTop = 0;
    await client.invalidateQueries({ queryKey: ["list"] });
  }
  async function original(i: Item) {
    if (demo) return;
    const url =
      safe(i.row?.entries.url) ||
      (i.row
        ? undefined
        : safe((await client.fetchQuery(articleQuery(i.id))).entries.url));
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  }
  async function moveFeed(f: Feed, category: string | null) {
    await api(
      "/subscriptions/batch",
      { feedIds: [f.feedId], category },
      "PATCH",
    );
    await client.invalidateQueries();
  }
  function feedMenu(
    e: Pick<React.MouseEvent, "clientX" | "clientY" | "preventDefault">,
    f: Feed,
  ) {
    if (demo) return;
    e.preventDefault();
    const fid = f.feedId,
      site = safe(f.feeds.siteUrl);
    menuAt(e, [
      [
        t("刷新当前订阅"),
        async () => {
          await api(`/feeds/refresh?id=${fid}`);
          await client.invalidateQueries();
        },
      ],
      [
        t("全部标为已读"),
        () => {
          if (confirm(t("全部标为已读") + "?")) return bulk({ feedId: fid });
        },
      ],
      ...(site
        ? [
            [
              tr("打开网站", "Website"),
              () => window.open(site, "_blank", "noopener,noreferrer"),
            ] as Action,
          ]
        : []),
      [tr("复制订阅地址", "Copy feed URL"), () => copy(f.feeds.url)],
      [
        tr("重命名", "Rename"),
        async () => {
          const title = prompt(t("显示名称"), f.title || f.feeds.title);
          if (title !== null) {
            await api(
              "/subscriptions",
              {
                feedId: fid,
                title: title || null,
                category: f.category,
                refreshIntervalMinutes: f.refreshIntervalMinutes,
              },
              "PATCH",
            );
            await client.invalidateQueries();
          }
        },
      ],
      [
        tr("移动至分组", "Move to folder"),
        () => {
          const g = prompt(t("移至分组，留空则取消分组"), f.category || "");
          if (g !== null) return moveFeed(f, g || null);
        },
      ],
      [
        tr("编辑订阅", "Edit feed"),
        () => {
          settings(t("订阅管理"));
          setTimeout(() => {
            const d = document.getElementById(
              "manage-" + fid,
            ) as HTMLDetailsElement | null;
            if (d) {
              d.open = true;
              d.scrollIntoView({ block: "center" });
            }
          }, 100);
        },
      ],
      [
        f.rules?.pinned ? tr("取消置顶", "Unpin") : tr("置顶", "Pin"),
        () => updateFeed(f, { pinned: !f.rules?.pinned }),
      ],
      [
        f.rules?.paused ? tr("恢复更新", "Resume") : tr("暂停更新", "Pause"),
        () => updateFeed(f, { paused: !f.rules?.paused }),
      ],
      [
        t("退订"),
        async () => {
          if (
            confirm(
              t("退订选中的 ") + "1" + t(" 个源并永久删除其中未收藏文章？"),
            )
          ) {
            await api("/subscriptions", { feedIdList: [fid] }, "DELETE");
            await client.invalidateQueries();
          }
        },
      ],
    ]);
  }
  function drop(e: React.DragEvent, g: string, target?: Feed) {
    e.preventDefault();
    e.stopPropagation();
    const reorder = (keys: string[], src: string, dst: string) => {
      const a = keys.filter((k) => k !== src);
      a.splice(a.indexOf(dst), 0, src);
      return a;
    };
    if (demo) return;
    const src = e.dataTransfer.getData("leaf-feed"),
      folder = e.dataTransfer.getData("leaf-folder");
    const f = feeds.data?.find((i) => i.feedId === src);
    if (f) {
      if ((f.category || t("未分组")) !== g)
        void moveFeed(f, g === t("未分组") ? null : g).catch(fail);
      if (target && src !== target.feedId)
        void preference({
          sortFeeds: "manual",
          feedOrder: reorder(
            sorted.flatMap(([, fs]) => fs.map((x) => x.feedId)),
            src,
            target.feedId,
          ),
        }).catch(fail);
    } else if (folder && groups.has(folder) && g !== folder)
      void preference({
        groupOrder: reorder(
          sorted.map(([k]) => k),
          folder,
          g,
        ),
      }).catch(fail);
  }
  async function starItem(i: Item) {
    const row =
      client.getQueryData<Row>(["article", i.id]) ??
      i.row ??
      (await client.fetchQuery(articleQuery(i.id)));
    if (!row) return;
    await api(
      "/collections",
      { entryId: i.id },
      row.collections ? "DELETE" : "POST",
    );
    const next = row.collections
      ? undefined
      : { createdAt: new Date().toISOString() };
    client.setQueryData<Row>(
      ["article", i.id],
      (old) => old && { ...old, collections: next },
    );
    await client.invalidateQueries({ queryKey: ["list"] });
  }
  function articleMenu(e: { clientX: number; clientY: number }, i: Item) {
    const link = safe(i.row?.entries.url),
      tags = p.tags?.[i.id] ?? [];
    const actions: Action[] = [
      [tr("复制标题", "Copy title"), () => copy(i.title || "")],
      [
        i.row?.read ? t("标为未读") : t("标为已读"),
        () => mark([i.id], !i.row?.read),
      ],
      [i.row?.collections ? t("取消收藏") : t("收藏文章"), () => starItem(i)],
    ];
    if (!demo) {
      const get = () => client.fetchQuery(articleQuery(i.id));
      const url = async () => link || safe((await get()).entries.url) || "";
      actions.unshift(
        [
          t("打开原文"),
          async () => {
            const u = await url();
            if (u) window.open(u, "_blank", "noopener,noreferrer");
          },
        ],
        [tr("复制链接", "Copy link"), async () => copy(await url())],
        [
          tr("分享", "Share"),
          async () => {
            const u = await url();
            return navigator.share
              ? navigator.share({ title: i.title || "", url: u })
              : copy(u);
          },
        ],
      );
      if (
        !term &&
        !history &&
        i.row &&
        (scope !== "stars" || i.row.collections?.createdAt)
      ) {
        const stamp =
          scope === "stars" ? i.row.collections?.createdAt : i.published;
        const cursor = btoa(JSON.stringify({ publishedAt: stamp, id: i.id }))
          .replaceAll("+", "-")
          .replaceAll("/", "_")
          .replace(/=+$/, "");
        const asc = !!list.data?.pages[0]?.ascending;
        const part = (above: boolean) =>
          bulk({
            ...filter,
            [above !== asc ? "publishedBefore" : "publishedAfter"]: cursor,
          });
        actions.push(
          [tr("标记上方已读", "Mark above read"), () => part(true)],
          [tr("标记下方已读", "Mark below read"), () => part(false)],
        );
      }
      actions.push(
        [
          tr("标签", "Tags"),
          () => {
            const v = prompt(
              tr("标签，逗号分隔", "Comma-separated tags"),
              tags.join(", "),
            );
            if (v !== null)
              return preference({
                tags: {
                  [i.id]: v
                    .split(/[,，]/)
                    .map((x) => x.trim())
                    .filter(Boolean),
                },
              });
          },
        ],
        [t("提取全文"), () => open(i, "full")],
        ["AI " + tr("摘要", "Summary"), () => open(i, "summary")],
        [t("翻译"), () => open(i, "translate")],
        [
          tr("离线保存", "Save offline"),
          async () => {
            const s = saveOffline(await get());
            if (s) tell(s);
          },
        ],
      );
    }
    menuAt(e, actions);
  }
  const origin = useRef({ x: 0, y: 0 }),
    hold = useRef(0),
    blocked = useRef(0);
  useEffect(() => () => clearTimeout(hold.current), []);
  function gestures(item?: Item, f?: Feed, folder?: string) {
    return {
      onTouchStart(e: React.TouchEvent) {
        clearTimeout(hold.current);
        const a = e.touches[0];
        const x = a.clientX,
          y = a.clientY;
        origin.current = { x, y };
        if (e.touches.length === 1)
          hold.current = window.setTimeout(() => {
            blocked.current = Date.now() + 500;
            const point = { clientX: x, clientY: y, preventDefault() {} };
            if (item) articleMenu(point, item);
            else if (f) feedMenu(point, f);
            else if (folder) folderMenu(point, folder);
          }, 520);
      },
      onTouchMove(e: React.TouchEvent) {
        const { x, y } = origin.current;
        const a = e.touches[0];
        if (Math.hypot(a.clientX - x, a.clientY - y) > 10)
          clearTimeout(hold.current);
      },
      onTouchCancel() {
        clearTimeout(hold.current);
      },
      onTouchEnd(e: React.TouchEvent) {
        const { x, y } = origin.current;
        clearTimeout(hold.current);
        const a = e.changedTouches[0],
          dx = a.clientX - x;
        if (
          item &&
          !popup &&
          Math.abs(dx) > 65 &&
          Math.abs(a.clientY - y) < 30
        ) {
          blocked.current = Date.now() + 450;
          if (dx > 0) mark([item.id], !item.row?.read);
          else void starItem(item).catch(fail);
        }
      },
      onClickCapture(e: React.MouseEvent) {
        if (Date.now() < blocked.current) e.stopPropagation();
      },
    };
  }
  function searchPanel(e: React.MouseEvent) {
    menuAt(
      e,
      [],
      <SearchPanel
        value={
          term
            ? options
            : { ...emptySearch, scope: group || feed ? scope : "all" }
        }
        tags={[...new Set(Object.values(p.tags ?? {}).flat())]}
        term={term === "* " ? "" : term}
        groups={[...groups.keys()]}
        feeds={feeds.data || []}
        apply={(q, s) => {
          setPopup(null);
          setOptions(s);
          change("q:" + (q || "* "));
        }}
      />,
    );
  }

  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (popup) {
        if (e.key === "Escape") setPopup(null);
        return;
      }
      const preview =
        document.querySelector<HTMLButtonElement>("button.lightbox");
      if (preview) {
        if (e.key === "Escape") preview.click();
        return;
      }
      if (
        modal ||
        document.querySelector("dialog[open], .typography:popover-open") ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        e.target instanceof HTMLInputElement
      )
        return;

      if (
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      if (e.key === "?") help();
      if (e.key === "n" || e.key === "p")
        void jump(e.key === "n" ? 1 : -1, true).catch(fail);
      if (e.key === "]") jumpFeed();
      if (e.key === "v")
        void switchMode(
          modes[(modes.findIndex(([k]) => k === mode) + 1) % 3][0],
        );
      if (e.key === "r" && !busy && !demo) void refresh();
      if (e.key === "A" && !term && !history) void confirmAll()?.catch(fail);
      if (["m", "s", "o", "t", "f"].includes(e.key))
        document.querySelector<HTMLElement>(`[data-key="${e.key}"]`)?.click();
      if (e.key === "/") {
        e.preventDefault();
        focusSearch();
      }
      if (e.key === "Escape") show("list");
      if (["j", "k"].includes(e.key))
        void jump(e.key === "j" ? 1 : -1).catch(fail);
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  async function refresh(folder?: string) {
    if (!navigator.onLine) return fail(needNetwork());
    if (busy) return;
    setBusy(true);
    try {
      if (!folder && (term || history || scope === "stars")) {
        await list.refetch();
        return;
      }
      const feedIds =
        folder || group
          ? (groups.get(folder || group)?.map((f) => f.feedId) ?? [])
          : undefined;
      if (!folder && feed) await api(`/feeds/refresh?id=${feed.feedId}`);
      else {
        let start = true,
          failed = 0;
        for (;;) {
          const r = await api("/library/refresh", { start, feedIds });
          start = false;
          failed += r.failed;
          if (!r.remaining) break;
          tell(t("正在刷新，剩余 ") + r.remaining + t(" 个订阅"));
        }
        tell(failed ? failed + t(" 个订阅刷新失败") : t("已刷新"));
      }
      await client.invalidateQueries({ queryKey: ["list"] });
      void counts.refetch();
      void feeds.refetch();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main
      style={
        {
          fontFamily: fontFamily(p.interfaceFontFamily),
          "--nav-width": width + "px",
        } as React.CSSProperties
      }
      data-size={p.interfaceSize || "standard"}
      data-theme={p.theme}
      className={"pane-" + pane}
    >
      <aside>
        <div
          role="separator"
          aria-label={tr("调整侧栏", "Resize sidebar")}
          className="nav-grip"
          onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              const w = Math.max(195, Math.min(400, e.clientX));
              resize(w);
              localStorage.setItem("leaflow.width", String(w));
            }
          }}
        />
        <div className="brand">
          <Waves />
          Leaflow
          {offline && (
            <small className="offline-indicator">{tr("离线", "Offline")}</small>
          )}
          {demo ? (
            <small className="ml-auto">{t("公开演示")}</small>
          ) : (
            <button
              className="ml-auto"
              aria-label={t("添加订阅")}
              title={t("添加订阅")}
              onClick={() => settings(t("添加订阅"))}
            >
              <Plus />
            </button>
          )}
          <button
            className="mobile"
            aria-label={t("返回列表")}
            onClick={() => show("list")}
          >
            <ChevronRight />
          </button>
        </div>
        <div
          className="shortcuts"
          style={demo ? { gridTemplateColumns: "repeat(4,1fr)" } : undefined}
        >
          {nav.map(([k, label, I, shortLabel]) => (
            <button
              key={k}
              title={label}
              aria-label={label}
              className={!searching && scope === k ? "on" : ""}
              onClick={() => change(k)}
            >
              <I />
              {shortLabel}
            </button>
          ))}
          <button
            title={t("搜索 (/)")}
            className={searching || term ? "on" : ""}
            onClick={focusSearch}
          >
            <Search />
            {t("搜索")}
          </button>
        </div>
        {searching && (
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault();
              if (query.trim()) {
                setOptions(emptySearch);
                change("q:" + query.trim());
              }
            }}
          >
            <Search />
            <input
              ref={input}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.stopPropagation();
                  setSearching(false);
                }
              }}
              maxLength={120}
              placeholder={t("搜索全部文章…")}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <button
              type="button"
              aria-label={t("关闭搜索")}
              onClick={() => setSearching(false)}
            >
              <X />
            </button>
          </form>
        )}
        <div className="groups">
          <button
            className="manage-nav"
            title={tr("侧栏选项", "Sidebar options")}
            onClick={sidebar}
          >
            <Ellipsis />
          </button>
          <button className="section-label" onClick={() => change("all")}>
            {t("文章")}
            <small className="ml-auto">
              {Object.values(counts.data || {}).reduce((s, n) => s + n, 0)}
            </small>
          </button>
          {sorted.map(([g, fs]) => (
            <div
              className="folder"
              key={g}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => drop(e, g)}
            >
              <div
                className={"folder-row" + (group === g ? " on" : "")}
                onContextMenu={(e) => folderMenu(e, g)}
              >
                <button
                  className="fold"
                  aria-label={
                    (folds[g]
                      ? tr("折叠 ", "Collapse ")
                      : tr("展开 ", "Expand ")) + g
                  }
                  aria-expanded={!!folds[g]}
                  onClick={() => toggleFolder(g)}
                >
                  <ChevronRight />
                </button>
                <button
                  className="folder-name"
                  draggable={!demo}
                  onDragStart={(e) => e.dataTransfer.setData("leaf-folder", g)}
                  {...gestures(undefined, undefined, g)}
                  title={g}
                  aria-current={group === g ? "page" : undefined}
                  onClick={() => change("group:" + g)}
                  onDoubleClick={() => toggleFolder(g)}
                >
                  <span className="truncate">{g}</span>
                  <small>
                    {fs.reduce(
                      (n, f) => n + (counts.data?.[f.feedId] || 0),
                      0,
                    ) || ""}
                  </small>
                </button>
              </div>
              {folds[g] &&
                fs.map((f) => (
                  <button
                    key={f.feedId}
                    draggable={!demo}
                    onDragStart={(e) =>
                      e.dataTransfer.setData("leaf-feed", f.feedId)
                    }
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => drop(e, g, f)}
                    {...gestures(undefined, f)}
                    onContextMenu={(e) => feedMenu(e, f)}
                    title={[f.title || f.feeds.title, f.feeds.errorMessage]
                      .filter(Boolean)
                      .join(" · ")}
                    className={"feed-link " + (scope === f.feedId ? "on" : "")}
                    aria-current={scope === f.feedId ? "page" : undefined}
                    onClick={() => change(f.feedId)}
                  >
                    <Icon f={f.feeds} />
                    {f.feeds.errorMessage && (
                      <span aria-label={tr("更新异常", "Refresh failed")}>
                        ⚠
                      </span>
                    )}
                    {f.rules?.paused ? "Ⅱ" : f.rules?.pinned ? "↑" : ""}
                    <span className="truncate">{f.title || f.feeds.title}</span>
                    <small className="ml-auto">
                      {counts.data?.[f.feedId] || ""}
                    </small>
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className="sidebar-foot flex items-center justify-between">
          <div className="sidebar-actions">
            <button
              title={t("设置")}
              aria-label={t("设置")}
              onClick={() => settings(t("阅读偏好"))}
            >
              <Gear aria-hidden="true" />
              <span>{t("设置")}</span>
            </button>
            <button
              title={tr("快捷键（?）", "Shortcuts (?)")}
              aria-label={tr("快捷键", "Shortcuts")}
              aria-keyshortcuts="?"
              onClick={help}
            >
              <Keyboard aria-hidden="true" />
            </button>
          </div>
          <button
            onClick={switchLanguage}
            title={language === "en" ? "切换至简体中文" : "Switch to English"}
          >
            <Globe aria-hidden="true" />
            {language === "en" ? "简体中文" : "English"}
          </button>
        </div>
      </aside>
      <section className="timeline">
        <header>
          <button
            aria-label={t("菜单")}
            className="mobile"
            onClick={() => show("nav")}
          >
            <Menu />
          </button>
          <strong className="truncate mr-auto">{title}</strong>
          {offline && <small className="mobile">{tr("离线", "Offline")}</small>}
          {!demo && (
            <button
              title={tr("搜索筛选", "Search filters")}
              onClick={searchPanel}
            >
              <SlidersHorizontal />
            </button>
          )}
          {!demo && (
            <button
              title={
                feed
                  ? t("刷新当前订阅")
                  : group
                    ? tr("刷新分类", "Refresh folder")
                    : term || history || scope === "stars"
                      ? tr("刷新列表", "Reload list")
                      : t("刷新全部订阅")
              }
              disabled={busy || offline}
              onClick={() => void refresh()}
            >
              <RefreshCw className={busy ? "animate-spin" : ""} />
            </button>
          )}
          {!history && !term && (
            <button
              title={t("文章排序")}
              onClick={(e) =>
                menuAt(
                  e,
                  ([0, 1] as const).map((n) => [
                    (!!n === !!list.data?.pages[0]?.ascending ? "✓ " : "") +
                      t(n ? "最早优先" : "最新优先"),
                    () => sortList(n),
                  ]),
                )
              }
            >
              <ArrowDownWideNarrow />
            </button>
          )}
          <div
            className="picker"
            ref={picker}
            onKeyDown={(e) => {
              if (expanded && e.key === "Escape") {
                e.stopPropagation();
                expand(false);
                trigger.current?.focus();
              }
            }}
          >
            <button
              ref={trigger}
              title={t("切换视图 · ") + modeLabel}
              aria-label={t("切换视图")}
              aria-expanded={expanded}
              aria-controls="view-options"
              disabled={savingMode || !prefs.data}
              onClick={() => expand(!expanded)}
            >
              <ModeIcon />
            </button>
            <div
              id="view-options"
              hidden={!expanded}
              className="modes"
              role="group"
              aria-label={t("列表视图")}
            >
              {modes.map(([value, label, Symbol]) => (
                <button
                  key={value}
                  aria-pressed={value === mode}
                  onClick={() => {
                    expand(false);
                    trigger.current?.focus();
                    void switchMode(value);
                  }}
                >
                  <Symbol />
                  {label}
                  {value === mode && <Check className="ml-auto" />}
                </button>
              ))}
            </div>
          </div>
          {history ? (
            <button
              title={t("清空历史")}
              onClick={() => {
                if (confirm(t("清空阅读历史和进度？")))
                  api("/reading-history", undefined, "DELETE")
                    .then(() => {
                      clearProgress();
                      return list.refetch();
                    })
                    .catch(fail);
              }}
            >
              <Trash2 />
            </button>
          ) : (
            !term && (
              <>
                {" "}
                <button
                  title={t("仅未读")}
                  aria-label={t("仅未读")}
                  aria-pressed={unread}
                  onClick={() =>
                    api("/settings/general", { unreadOnly: !unread }, "PATCH")
                      .then(() => prefs.refetch())
                      .catch(fail)
                  }
                >
                  <Circle fill={unread ? "currentColor" : "none"} />
                </button>
                <button
                  title={t("全部标为已读")}
                  disabled={!title || offline}
                  onClick={bulkMenu}
                >
                  <CircleCheck />
                </button>
              </>
            )
          )}
        </header>
        {added > 0 && (
          <button
            className="updates"
            onClick={() => {
              scroller.current?.scrollTo(0, 0);
              void list.refetch();
            }}
          >
            {added} {t("篇新文章")} ↑
          </button>
        )}
        <div className={"scroll " + mode} ref={scroller}>
          <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
            {rows.map((v) => {
              const i = items[v.index];
              const source =
                i.row?.feeds ??
                feeds.data?.find((f) => f.feedId === i.feed)?.feeds;
              return (
                <div
                  key={v.key}
                  className="entry-row"
                  style={{
                    top: v.start,
                    height: v.size - (mode === "card" ? 10 : 0),
                  }}
                >
                  <button
                    onContextMenu={(e) => {
                      e.preventDefault();
                      clearTimeout(hold.current);
                      articleMenu(e, i);
                    }}
                    {...gestures(i)}
                    className={
                      "item " +
                      (id === i.id ? "selected " : "") +
                      (i.row?.read ? "read" : "")
                    }
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        void original(i).catch(fail);
                        return;
                      }
                      if (e.detail < 2) open(i);
                    }}
                    onAuxClick={(e) => {
                      if (e.button === 1) {
                        e.preventDefault();
                        void original(i).catch(fail);
                      }
                    }}
                    onDoubleClick={() => {
                      if (
                        !i.row?.entries.original &&
                        ruleFor(i)?.reading !== "original"
                      )
                        void original(i).catch(fail);
                    }}
                    onMouseEnter={() => {
                      if (!paused) auto(v.index, v.index + 1, "hover");
                    }}
                  >
                    {mode !== "compact" && i.thumbnail && (
                      <img
                        className="preview"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        alt=""
                        src={i.thumbnail}
                        onError={(e) => {
                          const el = e.currentTarget;
                          el.dataset.error = "";
                          el.removeAttribute("src");
                          el.alt = t("图片加载失败");
                        }}
                      />
                    )}
                    <small>
                      {mode !== "compact" && (
                        <span className="truncate">{i.source}</span>
                      )}
                      {mode !== "compact" && "·"}
                      <time title={date(i.opened || i.published)}>
                        {age(i.opened || i.published)}
                      </time>
                      {i.row?.entries.categories?.length ? (
                        <span className="truncate">
                          #{i.row.entries.categories.join(" #")}
                        </span>
                      ) : null}
                      {i.row && !i.row.read && <b />}
                    </small>
                    <span className="headline" title={i.title ?? undefined}>
                      {source ? <Icon key={source.url} f={source} /> : <Rss />}
                      {highlight(i.title || t("无标题"), keyword)}
                    </span>
                    {mode !== "compact" && hasExcerpt(i) && (
                      <span className="excerpt">
                        {highlight(i.description ?? "", keyword)}
                      </span>
                    )}
                  </button>
                  {i.row && (
                    <div className="entry-actions">
                      <button
                        aria-label={
                          i.row.collections ? t("取消收藏") : t("收藏文章")
                        }
                        onClick={() => void starItem(i).catch(fail)}
                      >
                        <Bookmark
                          fill={i.row.collections ? "currentColor" : "none"}
                        />
                      </button>
                      <button
                        aria-label={i.row.read ? t("标为未读") : t("标为已读")}
                        onClick={() => mark([i.id], !i.row?.read)}
                      >
                        <CircleCheck />
                      </button>
                      {!demo && safe(i.row.entries.url) && (
                        <button
                          aria-label={t("打开原文")}
                          onClick={() => void original(i).catch(fail)}
                        >
                          <ExternalLink />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {list.error || feeds.error || prefs.error ? (
            <button onClick={() => client.invalidateQueries()}>
              {t("加载失败，点击重试")}
            </button>
          ) : list.isFetching ? (
            <p>{t("加载中…")}</p>
          ) : (
            !items.length && <p>{t("暂无文章")}</p>
          )}
        </div>
      </section>
      {id ? (
        <Article
          restored={restored}
          goFeed={(fid) => {
            if (groups.size && feeds.data?.some((f) => f.feedId === fid))
              change(fid);
          }}
          key={id + action}
          term={keyword}
          rules={ruleFor(activeItem)}
          action={action}
          notify={tell}
          extra={
            <>
              <button
                title={tr("上一篇未读", "Previous unread")}
                onClick={() => void jump(-1, true).catch(fail)}
              >
                <ArrowUp />
              </button>
              <button
                title={tr("下一篇未读", "Next unread")}
                onClick={() => void jump(1, true).catch(fail)}
              >
                <ArrowDown />
              </button>
              <button title={tr("下个未读源", "Next feed")} onClick={jumpFeed}>
                <SkipForward />
              </button>
              {activeItem && (
                <button
                  title={tr("更多", "More")}
                  onClick={(e) => articleMenu(e, activeItem)}
                >
                  <Ellipsis />
                </button>
              )}
            </>
          }
          {...{ id, p, mark, fail }}
          back={() => show("list")}
        />
      ) : (
        <section className="empty">
          <BookOpen />
          <h2>{t("我们从哪里开始？")}</h2>
          <button onClick={focusSearch}>
            <Search />
            {t("搜索文章")}
          </button>
          <button onClick={() => change("stars")}>
            <Bookmark />
            {t("浏览收藏")}
          </button>
          {demo ? (
            <small>{t("示例数据仅保存在此浏览器")}</small>
          ) : (
            <button onClick={() => settings(t("添加订阅"))}>
              <Plus />
              {t("添加订阅")}
            </button>
          )}
        </section>
      )}
      {modal && (
        <Settings
          {...{ modal, p }}
          feeds={feeds.data || []}
          categoryDraft={categoryDraft}
          close={() => {
            settings("");
            setCategoryDraft("");
          }}
          changed={() => {
            if (categoryDraft) change("group:" + categoryDraft);
            else change("all");
            void client.invalidateQueries();
          }}
        />
      )}
      {popup && (
        <MenuLayer popup={popup} close={() => setPopup(null)} fail={fail} />
      )}
      {(notice || undo) && (
        <output className="toast">
          {notice || tr("已标为已读", "Marked read")}
          {undo && (
            <button
              onClick={() =>
                void api("/reads/undo", { undo })
                  .then(() => {
                    setUndo("");
                    tell(tr("已撤销", "Undone"));
                    return client.invalidateQueries();
                  })
                  .catch(fail)
              }
            >
              {tr("撤销", "Undo")}
            </button>
          )}
        </output>
      )}
    </main>
  );
}
async function start() {
  if (!demo && config()) {
    const saved = await warmStart().catch(() => undefined);
    if (saved?.feeds)
      client.setQueryData(["feeds"], saved.feeds, { updatedAt: 1 });
    const p = saved?.prefs;
    if (p)
      client.setQueryData(
        ["prefs"],
        { ...defaults, ...p.general, ...p.appearance, ...p.ai },
        { updatedAt: 1 },
      );
    if (saved?.counts)
      client.setQueryData(["counts"], saved.counts, { updatedAt: 1 });
  }
  createRoot(document.getElementById("app")!).render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}
void start();
