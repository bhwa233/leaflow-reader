import { useEffect, type RefObject } from "react";
import { scopedHeaders, waitingHistory } from "./offlineCache";
import { api, demo } from "./api";
import { t } from "./i18n";
import type { Progress } from "../contracts";

const prefix = "leaflow.pending.";
const keys = () =>
  Object.keys(localStorage).filter((k) => k.startsWith(prefix));
export function clearProgress() {
  for (const k of keys()) localStorage.removeItem(k);
}
const inflight = new Set<string>();
async function deliver(id: string, body: string, notify?: (e: Error) => void) {
  const key = prefix + id;
  if (!navigator.onLine || (await waitingHistory(id))) return;
  if (inflight.has(key + body)) return;
  inflight.add(key + body);
  try {
    const r = await fetch("/library/progress/" + encodeURIComponent(id), {
      method: "PUT",
      body,
      keepalive: true,
      headers: { ...scopedHeaders(), "Content-Type": "application/json" },
    });
    if (
      !r.ok &&
      r.status !== 400 &&
      (r.status !== 404 || Date.now() - Number(JSON.parse(body).at) < 60000)
    )
      throw Error();
    if (localStorage.getItem(key) === body) localStorage.removeItem(key);
  } catch {
    notify?.(Error(t("进度已暂存，将自动重试")));
  } finally {
    inflight.delete(key + body);
  }
}
export function useRetries() {
  useEffect(() => {
    if (demo) return;
    function retry() {
      if (!navigator.onLine || document.hidden) return;
      for (const key of keys().slice(0, 10)) {
        const body = localStorage.getItem(key);
        if (body) void deliver(key.slice(prefix.length), body);
      }
    }
    retry();
    const timer = setInterval(retry, 30000);
    window.addEventListener("online", retry);
    window.addEventListener("leaflow-replayed", retry);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", retry);
      window.removeEventListener("leaflow-replayed", retry);
    };
  }, []);
}
export function useProgress(
  scroll: RefObject<HTMLDivElement | null>,
  id: string,
  ready: boolean,
  fail: (e: Error) => void,
) {
  useEffect(() => {
    const node = scroll.current;
    if (!node || !ready) return;
    const el = node;
    let active = true,
      touched = false,
      restored = -1,
      timer = 0,
      dirty: Progress | undefined;
    const key = prefix + id;
    function save() {
      if (!dirty) return;
      const value = dirty;
      dirty = undefined;
      if (demo) {
        void api(`/library/progress/${id}`, value, "PUT");
        return;
      }
      const body = JSON.stringify(value);
      localStorage.setItem(key, body);
      void deliver(id, body, fail);
    }
    function move() {
      if (Math.abs(el.scrollTop - restored) < 1 && !touched) return;
      touched = true;
      const range = el.scrollHeight - el.clientHeight;
      if (range <= 0) return;
      dirty = {
        value: Math.min(1, Math.max(0, el.scrollTop / range)),
        at: Date.now(),
      };
      clearTimeout(timer);
      timer = window.setTimeout(save, 450);
    }
    let ratio = 0;
    function restore() {
      if (!active || touched || !ratio) return;
      el.scrollTop = ratio * (el.scrollHeight - el.clientHeight);
      restored = el.scrollTop;
    }
    const observer = new ResizeObserver(restore);
    const article = el.querySelector("article");
    if (article) observer.observe(article);
    const pending: Progress | null = demo
      ? null
      : JSON.parse(localStorage.getItem(key) || "null");
    if (pending) {
      ratio = pending.value;
      restore();
    }
    api(`/library/progress/${id}`)
      .then(({ value, at }) => {
        if (!pending || (at ?? 0) >= (pending.at ?? 0)) {
          ratio = value;
          restore();
        }
      })
      .catch(() => {});
    el.addEventListener("scroll", move);
    window.addEventListener("pagehide", save);
    return () => {
      active = false;
      observer.disconnect();
      el.removeEventListener("scroll", move);
      window.removeEventListener("pagehide", save);
      clearTimeout(timer);
      save();
    };
  }, [id, ready]);
}
