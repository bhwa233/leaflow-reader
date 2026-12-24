import { useEffect, useEffectEvent, useState } from "react";
import type { InfiniteData } from "@tanstack/react-query";
import { api, client, demo, message, type Row } from "./api";
import type { TimelineInput } from "../models";
import type { SyncPage } from "../contracts";
import { t } from "./i18n";

export type Item = {
  id: string;
  title: string | null;
  source: string;
  published: string;
  opened?: number;
  feed?: string;
  description?: string | null;
  thumbnail?: string;
  row?: Row;
};
type Page = { items: Item[]; next?: string; since?: string };
type State = { read: boolean; collections?: Row["collections"] };
function patch(states: Map<string, State>) {
  const update = (row: Row) => {
    const change = states.get(row.entries.id);
    return change ? { ...row, ...change } : row;
  };
  client.setQueriesData<InfiniteData<Page>>(
    { queryKey: ["list"] },
    (old) =>
      old && {
        ...old,
        pages: old.pages.map((p) => ({
          ...p,
          items: p.items.map((i) =>
            i.row && states.has(i.id) ? { ...i, row: update(i.row) } : i,
          ),
        })),
      },
  );
  for (const id of states.keys())
    client.setQueryData<Row>(["article", id], (r) => r && update(r));
}
const pending = new Map<
  string,
  { read: boolean; before: boolean; feed?: string }
>();
const sending = new Map<string, boolean>();
let timer = 0,
  busy = false,
  revision = 0;
function adjust(feed: string | undefined, read: boolean) {
  if (feed)
    client.setQueryData<Record<string, number>>(
      ["counts"],
      (prev) =>
        prev && {
          ...prev,
          [feed]: Math.max(0, (prev[feed] ?? 0) + (read ? -1 : 1)),
        },
    );
}
export async function flush(notify: (s: string) => void) {
  if (busy || !pending.size) return;
  busy = true;
  try {
    while (pending.size) {
      const read = pending.values().next().value!.read;
      const group = [...pending]
        .filter(([, v]) => v.read === read)
        .slice(0, 500);
      for (const [id] of group) {
        pending.delete(id);
        sending.set(id, read);
      }
      try {
        await api(
          "/reads",
          { entryIds: group.map(([id]) => id) },
          read ? "POST" : "DELETE",
        );
      } catch (e) {
        const changes = new Map<string, State>();
        for (const [id, v] of group) {
          const next = pending.get(id);
          if (next) next.before = v.before;
          else {
            changes.set(id, { read: v.before });
            if (v.before !== read) adjust(v.feed, v.before);
          }
        }
        patch(changes);
        notify(message(e));
      } finally {
        sending.clear();
        revision++;
      }
    }
  } finally {
    busy = false;
    void client.invalidateQueries({ queryKey: ["counts"] });
    void client.invalidateQueries({ queryKey: ["list"], refetchType: "none" });
  }
}
export function markRead(
  items: Item[],
  ids: string[],
  read: boolean,
  notify: (s: string) => void,
) {
  const byId = new Map(items.map((i) => [i.id, i.row]));
  const changes = new Map<string, State>();
  for (const id of new Set(ids)) {
    const row = byId.get(id) ?? client.getQueryData<Row>(["article", id]);
    const existing = pending.get(id);
    const before = existing?.read ?? sending.get(id) ?? row?.read;
    if (before === read) continue;
    pending.set(id, {
      read,
      before: existing?.before ?? before ?? !read,
      feed: row?.feeds.id,
    });
    changes.set(id, { read });
    adjust(row?.feeds.id, read);
  }
  if (!changes.size) return;
  revision++;
  patch(changes);
  if (!timer)
    timer = window.setTimeout(() => {
      timer = 0;
      void flush(notify);
    }, 160);
}
export function articleQuery(id: string) {
  return {
    queryKey: ["article", id],
    queryFn: async () => {
      const initial = revision;
      const row = (await api(`/entries?id=${id}`)).data;
      if (!row) throw Error(t("文章已删除"));
      return {
        ...row,
        read:
          pending.get(id)?.read ??
          sending.get(id) ??
          (initial === revision
            ? row.read
            : (client.getQueryData<Row>(["article", id])?.read ?? row.read)),
      };
    },
  };
}
export function useSync(
  scope: string,
  items: Item[],
  filter: TimelineInput,
  since: string | undefined,
  id: string,
  notify: (s: string) => void,
  first: number,
) {
  const [added, setAdded] = useState(0);
  const poll = useEffectEvent(async () => {
    if (document.hidden || busy || pending.size) return;
    const start = revision;
    if (!demo && since) {
      const ids = [
        ...new Set([
          ...(id ? [id] : []),
          ...items.slice(first, first + 200).map((i) => i.id),
        ]),
      ].slice(0, 200);
      try {
        const r: SyncPage = await api("/library/sync", {
          ...filter,
          since,
          ids,
        });
        if (start !== revision || !current(scope, since)) return;
        setAdded(r.added);
        patch(
          new Map(
            r.states.map((i) => [
              i.id,
              {
                read: !!i.seen,
                collections: i.star ? { createdAt: i.star } : undefined,
              },
            ]),
          ),
        );
      } catch {
        /* A later focus or poll retries. */
      }
    }
  });
  const current = useEffectEvent(
    (s: string, stamp: string) => scope === s && stamp === since,
  );
  useEffect(() => setAdded(0), [scope, since]);
  useEffect(() => {
    let lastFocus = 0;
    const focus = () => {
      if (document.hidden || Date.now() - lastFocus < 500) return;
      lastFocus = Date.now();
      for (const k of ["counts", "feeds", "prefs"])
        void client.invalidateQueries({ queryKey: [k] });
      void client.invalidateQueries({ queryKey: ["list", "stars"] });
      void client.invalidateQueries({ queryKey: ["list", "history"] });
      if (id) void client.invalidateQueries({ queryKey: ["article", id] });
      void poll();
    };
    const drain = () => void flush(notify);
    const visibility = () => (document.hidden ? drain() : focus());
    const interval = setInterval(() => void poll(), 120000);
    window.addEventListener("focus", focus);
    window.addEventListener("pagehide", drain);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", focus);
      window.removeEventListener("pagehide", drain);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [id]);
  useEffect(() => {
    if (!id || demo || navigator.onLine === false) return;
    const index = items.findIndex((i) => i.id === id);
    if (index < 0) return;
    const next = items[index + 1]?.id,
      prev = items[index - 1]?.id;
    const timer = setTimeout(() => {
      for (const key of [next, prev])
        if (key)
          void client.prefetchQuery({ ...articleQuery(key), staleTime: 60000 });
    }, 350);
    return () => clearTimeout(timer);
  }, [id, items]);
  return added;
}
