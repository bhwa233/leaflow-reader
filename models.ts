import type { Rules, Attachment } from "./contracts";
export interface FeedRow {
  rules: string;
  id: string;
  url: string;
  title: string;
  siteUrl: string | null;
  description: string | null;
  active: number;
  alias: string | null;
  category: string | null;
  view: number;
  created: string;
  minutes: number | null;
  next: number;
  failures: number;
  error: string | null;
  etag: string | null;
  modified: string | null;
  checked: number | null;
  fetch_url: string | null;
  last_success: number | null;
  lease: number;
  queued: number;
}
export interface ItemRow {
  attachments: string;
  id: string;
  feed: string;
  guid: string;
  title: string | null;
  url: string | null;
  author: string | null;
  content: string | null;
  description: string | null;
  published: string;
  inserted: string;
  seen: number;
  star: string | null;
}
export interface TimelineRow extends FeedRow {
  actions: string;
  eid: string;
  files: string;
  headline: string | null;
  link: string | null;
  summary: string | null;
  preview: string | null;
  body: string | null;
  guid: string;
  author: string | null;
  seen: number;
  star: string | null;
  inserted: string;
  published: string;
}
export interface ListingRow {
  id: string;
  feed: string;
  title: string | null;
  source: string;
  description: string | null;
  preview: string | null;
}
export interface PreferenceRow {
  tab: "general" | "appearance" | "ai";
  payload: string;
  updated: string;
}
export interface ReaderOptions {
  oldest: number;
  days: number;
  keep_unread: number;
}
export interface SubscriptionInput {
  category?: string | null;
  title?: string | null;
  view?: number;
  refreshIntervalMinutes?: number | null;
}
export interface TimelineInput {
  query?: string;
  field?: "title" | "content" | "author" | "all";
  fromDate?: string;
  toDate?: string;
  dedup?: boolean;
  ids?: string[];
  isCollection?: boolean;
  view?: number;
  feedId?: string;
  feedIdList?: string[];
  entryId?: string;
  read?: boolean;
  startTime?: number;
  endTime?: number;
  insertedBefore?: number;
  publishedAfter?: string;
  publishedBefore?: string;
  order?: "asc" | "desc";
  limit?: number;
  withContent?: boolean;
}
export interface ReaderRequest extends TimelineInput, SubscriptionInput {
  url?: string;
  ids?: string[];
  entryIds?: string[];
  inboxId?: string;
  listId?: string;
}
export type Field = "content" | "readabilityContent" | "title" | "description";
export type ReaderEvent =
  | {
      text: string;
      index: number;
      total: number;
      source?: string;
      field?: Field;
      excerpt?: boolean;
    }
  | { done: true }
  | { empty: true }
  | { error: true };
export type Feed = {
  rules?: Rules;
  feedId: string;
  title: string | null;
  category: string | null;
  view: number;
  refreshIntervalMinutes: number | null;
  feeds: {
    title: string;
    siteUrl: string | null;
    url: string;
    errorMessage?: string | null;
  };
};
export type Row = {
  entries: {
    original?: boolean;
    categories?: string[];
    ai?: "summary" | "translate";
    language?: string;
    full?: boolean;
    attachments?: Attachment[];
    id: string;
    title: string | null;
    url: string | null;
    publishedAt: string;
    description: string | null;
    thumbnail?: string;
    content?: string | null;
    author: string | null;
  };
  feeds: Feed["feeds"] & { id: string };
  read: boolean;
  collections?: { createdAt?: string };
};
export type Prefs = {
  accentColor?:
    "default" | "teal" | "blue" | "purple" | "rose" | "orange" | "green";
  interfaceSize?: "small" | "standard" | "large";
  tags?: Record<string, string[]>;
  hideEmpty?: boolean;
  dedup?: boolean;
  sortFeeds?: "name" | "count" | "manual";
  feedOrder?: string[];
  groupOrder?: string[];
  listMode: "compact" | "article" | "card";
  scrollMarkUnread: boolean;
  hoverMarkUnread: boolean;
  renderMarkUnread: boolean;
  summary: boolean;
  actionLanguage: string;
  unreadOnly: boolean;
  contentFontSize: number;
  contentLineHeight: number;
  theme: string;
  interfaceFontFamily: string;
  readerFontFamily: string;
  readerWidth: "narrow" | "standard" | "wide";
};

export interface CronRow {
  started: number;
  finished: number;
  attempted: number;
  succeeded: number;
  delay: number;
}
export interface MCPAccess {
  writable: number;
  created: string;
}
export type FeedBackup = Pick<
  FeedRow,
  | "id"
  | "url"
  | "title"
  | "description"
  | "siteUrl"
  | "alias"
  | "minutes"
  | "active"
  | "view"
  | "category"
  | "created"
  | "rules"
  | "fetch_url"
>;
export type ItemBackup = ItemRow & {
  actions?: string;
  opened: number | null;
  progress: number | null;
};
export type BackupSettings = {
  hub?: string | null;
  automation?: import("./actionSchema").Config;
  preferences: PreferenceRow[];
  options: ReaderOptions | null;
};
export type FeedStatus = Pick<
  FeedRow,
  | "created"
  | "id"
  | "title"
  | "category"
  | "view"
  | "checked"
  | "last_success"
  | "fetch_url"
  | "failures"
  | "error"
  | "next"
>;
export type Listing = Omit<ListingRow, "preview"> & { thumbnail?: string };
export type HistoryPage = {
  data: (Listing & { opened: number })[];
  next: string | null;
};
export type SearchPage = {
  data: (Listing & { published: string })[];
  more: boolean;
};
export type TimelinePage = {
  ascending?: boolean;
  data: Row[];
  nextCursor?: string;
};
export type ReaderBody = {
  id: string;
  language?: string;
  summary?: boolean;
  full?: boolean;
};

export type AISettings = {
  workersModel: string;
  fallback: boolean;
  defaultModel: string;
  enabled: boolean;
  endpoint: string;
  model: string;
  configured: boolean;
};
export type AIChange =
  | { enabled: false; workersModel?: string; fallback?: boolean }
  | { enabled: true; endpoint: string; model: string; key?: string };
