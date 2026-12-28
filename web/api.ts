import { localAPI, forgetAccount, scopedHeaders } from "./offlineCache";
import type {
  Repair,
  Hub,
  SyncRequest,
  SyncPage,
  Progress,
} from "../contracts";
import type {
  Feed,
  Prefs,
  Row,
  TimelineInput,
  ReaderRequest,
  ReaderOptions,
  FeedBackup,
  ItemBackup,
  BackupSettings,
  FeedStatus,
  MCPAccess,
  HistoryPage,
  SearchPage,
  TimelinePage,
} from "../models";
export type { Feed, Prefs, Row } from "../models";

import { t, language } from "./i18n";
import { QueryClient } from "@tanstack/react-query";
export const demo = document.documentElement.dataset.demo === "true";
export const client = new QueryClient({
  defaultOptions: {
    mutations: { networkMode: "always" },
    queries: {
      networkMode: "always",
      retry: false,
      staleTime: 20000,
      refetchOnWindowFocus: false,
    },
  },
});
export function request(
  path: "/ai/reader",
  body: import("../models").ReaderBody,
  method: "POST",
  signal: AbortSignal,
): Promise<Response>;
export function request(
  path: string,
  body?: unknown,
  method?: string,
): Promise<Response>;
export async function request(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
  signal?: AbortSignal,
) {
  const form = body instanceof FormData;
  const r = await fetch(path, {
    method,
    signal,
    cache: "no-store",
    keepalive: path === "/reads" && !!body,
    headers: {
      ...scopedHeaders(),
      ...(!form && body ? { "Content-Type": "application/json" } : {}),
      ...(path === "/library/provider" || path === "/library/provider/test"
        ? { "X-Leaflow-BYOK": "1" }
        : {}),
      ...(path === "/library/mcp" ? { "X-Folo-MCP": "1" } : {}),
    },
    body: form ? body : body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 409 && r.headers.get("X-Leaflow-Reset")) {
    await forgetAccount();
    location.replace("/login");
  }
  if (r.status === 401) location.replace("/login");
  if (!r.ok && path.startsWith("/library/automation")) {
    if (r.status === 409)
      throw Error(
        language === "en"
          ? "Settings changed. Refresh before saving."
          : "配置已在其他页面修改，请刷新后再保存。",
      );
    if (r.status === 400)
      throw Error(
        language === "en"
          ? "Check conditions, actions and HTTPS webhook URL."
          : "请检查条件值、正则和 HTTPS 地址，并至少选择一项动作。",
      );
  }
  if (
    !r.ok &&
    path === "/library/provider" &&
    r.status === 502 &&
    body &&
    typeof body === "object" &&
    "enabled" in body &&
    !body.enabled
  )
    throw Error(
      language === "en"
        ? "Model test failed. Previous settings kept."
        : "模型测试失败，已保留原配置。",
    );
  if (!r.ok)
    throw Error(
      path === "/library/provider"
        ? t("配置或连接失败，请检查接口地址、模型和密钥")
        : path === "/library/password"
          ? t("请检查当前密码和新密码长度")
          : path.includes("discover")
            ? t("未找到订阅，请输入直接订阅地址")
            : t("操作未完成，请稍后重试"),
    );
  return r;
}

type Queries = {
  "/library/provider": import("../models").AISettings;
  "/library/hub": Hub;
  "/subscriptions": { data: Feed[] };
  "/settings": {
    settings: Partial<Record<"general" | "appearance" | "ai", Partial<Prefs>>>;
  };
  "/reads": { data: Record<string, number> };
  "/library/options": ReaderOptions;
  "/library/feeds": { data: FeedStatus[] };
  "/library/mcp": { access: MCPAccess | null };
  "/library/backup/settings": BackupSettings;
  [path: `/entries?id=${string}`]: { data: Row | null };
  [path: `/entries/readability?id=${string}`]: { data: { content: string } };
  [path: `/library/progress/${string}`]: { value: number; at?: number };
  [path: `/reading-history?before=${string}`]: HistoryPage;
  [path: `/library/search?q=${string}`]: SearchPage;
  [path: `/feeds/refresh?id=${string}`]: {
    data: { jobId: string; status: "completed" };
  };
  [path: `/library/backup/feeds?after=${string}`]: { data: FeedBackup[] };
  [path: `/library/backup/items?after=${string}`]: { data: ItemBackup[] };
};
type Actions = {
  "/library/provider": [import("../models").AIChange, Success];
  "/library/repair": [Repair, Success];
  "/library/sync": [SyncRequest, SyncPage];
  "/entries": [TimelineInput, TimelinePage];
  "/library/discover": [{ url: string }, { title: string; url: string }];
  "/library/mcp": [{ writable: boolean }, { token: string }];
  "/library/refresh": [
    { start: boolean; feedIds?: string[] },
    { remaining: number; failed: number },
  ];
  "/subscriptions/import": [
    FormData,
    {
      data: {
        successfulItems: string[];
        conflictItems: string[];
        parsedErrorItems: string[];
      };
    },
  ];
};
type Success = { ok: true };
type Ack = { code: 0 };
type Updates = {
  [path: `/library/rules/${string}`]: [import("../contracts").Rules, Success];
  "/reads/undo": [{ undo: string }, Ack];
  "/library/hub": [Hub, Success];
  "/subscriptions": [
    ReaderRequest,
    Ack & { feed?: Feed["feeds"]; data?: Feed | null },
  ];
  "/subscriptions/batch": [{ feedIds: string[]; category: string | null }, Ack];
  "/reads": [{ entryIds: string[] }, Ack];
  "/reads/all": [
    TimelineInput,
    Ack & { data: { read: Record<string, number>; undo: string } | null },
  ];
  "/collections": [{ entryId: string }, Ack];
  "/reading-history": [{ entryId: string }, Ack];
  "/library/options": [ReaderOptions | Pick<ReaderOptions, "oldest">, Success];
  "/library/password": [
    { currentPassword: string; newPassword: string },
    Success,
  ];
  "/better-auth/sign-out": [
    Record<string, never>,
    { success: boolean } | Success,
  ];
  [path: `/library/progress/${string}`]: [Progress, Success];
  [path: `/library/restore/${string}`]: [
    { data: unknown[] | BackupSettings },
    Success,
  ];
  [path: `/settings/${string}`]: [Partial<Prefs>, Ack];
};
export function api<P extends keyof Queries>(path: P): Promise<Queries[P]>;
export function api<P extends keyof Actions>(
  path: P,
  body: Actions[P][0],
): Promise<Actions[P][1]>;
export function api<P extends keyof Updates>(
  path: P,
  body: Updates[P][0],
  method?: "PATCH" | "POST" | "DELETE" | "PUT",
): Promise<Updates[P][1]>;
export function api(
  path: "/reading-history" | "/library/mcp" | "/library/provider",
  body: undefined,
  method: "DELETE",
): Promise<Ack | Success>;
export async function api(
  path: string,
  body?: unknown,
  method?: string,
): Promise<unknown> {
  if (demo)
    return (await import("./demo")).demoApi(
      path,
      body,
      method ?? (body ? "POST" : "GET"),
    );
  if (path === "/better-auth/sign-out" || path === "/library/password") {
    const r = await request(path, body, method);
    if (!demo) await forgetAccount();
    return r.json();
  }
  return localAPI(path, body, method ?? (body ? "POST" : "GET"), async () =>
    (await request(path, body, method)).json(),
  );
}
export const defaults: Prefs = {
  listMode: "article",
  scrollMarkUnread: true,
  hoverMarkUnread: false,
  renderMarkUnread: false,
  summary: false,
  actionLanguage: "zh-CN",
  unreadOnly: false,
  contentFontSize: 16,
  contentLineHeight: 1.75,
  theme: "system",
  interfaceFontFamily: "system-ui",
  readerFontFamily: "system-ui",
  readerWidth: "standard",
};
export const message = (e: unknown) =>
  e instanceof Error ? e.message : t("操作失败");
export const date = (s: string | number) =>
  new Date(s).toLocaleString(language, {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
export const safe = (url: string | null | undefined) =>
  typeof url === "string" && /^https?:\/\//i.test(url) ? url : undefined;
export async function restore(file: File) {
  const b: {
    format: string;
    feeds: unknown[];
    items: unknown[];
    settings: BackupSettings;
  } = JSON.parse(await file.text());
  if (
    !["Leaflow/2", "Leaflow/1", "Folo-CF/1"].includes(b.format) ||
    !Array.isArray(b.feeds) ||
    !Array.isArray(b.items) ||
    !b.settings
  )
    throw Error(t("文件格式不正确"));
  if (
    !confirm(
      (b.settings.automation
        ? (language === "en"
            ? "Rules import disabled. Existing settings win. Rules: "
            : "导入规则默认停用，保留已有配置。规则数 ") +
          b.settings.automation.rules.length +
          " · "
        : "") +
        t("确认合并 ") +
        b.feeds.length +
        t(" 个订阅和 ") +
        b.items.length +
        t(" 篇文章？"),
    )
  )
    return;
  for (const k of ["feeds", "items"] as const) {
    let data: unknown[] = [],
      bytes = 0;
    const send = async () => {
      await api(`/library/restore/${k}`, { data });
      data = [];
      bytes = 0;
    };
    for (const r of b[k]) {
      const size = new Blob([JSON.stringify(r)]).size;
      if (data.length && (data.length >= 20 || bytes + size > 850000))
        await send();
      data.push(r);
      bytes += size;
    }
    if (data.length) await send();
  }
  if (
    b.settings.hub &&
    !confirm(
      (language === "en"
        ? "Restore trusted RSSHub address if unset? "
        : "若未配置 RSSHub，是否恢复此可信实例？ ") + b.settings.hub,
    )
  )
    delete b.settings.hub;
  await api("/library/restore/settings", { data: b.settings });
  location.reload();
}
