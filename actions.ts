import { RE2JS } from "re2js";
import type { Config, Rule } from "./actionSchema.ts";
export type { Config } from "./actionSchema.ts";
import { decodeHTML } from "entities";
import { escapeHTML, readable } from "./rich.ts";
import { source, invalid } from "./feeds.ts";
import type { Bindings, ItemRow } from "./types.ts";

export type Candidate = Pick<
  ItemRow,
  | "title"
  | "description"
  | "content"
  | "author"
  | "url"
  | "published"
  | "attachments"
> & {
  seen?: number;
  star?: string | null;
  siteUrl?: string | null;
  feedUrl?: string;
  feed: string;
  sourceName: string;
  category: string | null;
  view: number;
};
export type Effects = {
  tags?: string[];
  read?: boolean;
  star?: boolean;
  hide?: boolean;
  full?: boolean;
  original?: boolean;
  rewrites?: Rule["rewrites"];
  ai?: "summary" | "translate";
  language?: string;
  jobs?: { id: string; kind: string }[];
};
export async function config(db: D1Database): Promise<Config> {
  const row = await db
    .prepare("SELECT * FROM automation")
    .first<Omit<Config, "rules"> & { rules: string }>();
  if (!row) throw Error("Missing settings");
  return { ...row, rules: JSON.parse(row.rules) };
}
export function compileRules(rules: Rule[], env: Pick<Bindings, "FEED_HOSTS">) {
  const needsBody = rules.some((r) =>
    r.conditions.some((c) => c.field === "content" || c.field === "length"),
  );
  const ids = new Set<string>();
  const list = rules.map((r) => {
    if (ids.has(r.id)) invalid("Duplicate rule");
    ids.add(r.id);
    if (
      r.enabled &&
      !r.actions.length &&
      !r.tags.length &&
      !r.rewrites?.length &&
      !hooks(r).length
    )
      invalid("Choose an action");
    for (const hook of hooks(r))
      if (
        !hook.startsWith("https://") ||
        !source(hook, env).startsWith("https://")
      )
        invalid("HTTPS required");
    const scope = new Set(r.feeds);
    const tests = r.conditions.map(({ field, op, value }) => {
      const needle = value.toLowerCase();
      let regex: RE2JS | undefined;
      if (op === "regex")
        try {
          regex = RE2JS.compile(value, RE2JS.CASE_INSENSITIVE);
        } catch {
          invalid("Invalid RE2 expression");
        }
      const numeric = field === "published" ? Date.parse(value) : Number(value);
      if ((op === "gt" || op === "lt") && !Number.isFinite(numeric))
        invalid("Invalid number or date");
      return (fields: Record<string, string>) => {
        const s = fields[field] || "",
          v = s.toLowerCase();
        if (field === "status") {
          const has = fields[value] === "1";
          return op === "notEquals" ? !has : has;
        }
        switch (op) {
          case "notEquals":
            return v !== needle;
          case "regex":
            return regex!.matcher(s).find();
          case "equals":
            return v === needle;
          case "excludes":
            return !v.includes(needle);
          case "starts":
            return v.startsWith(needle);
          case "ends":
            return v.endsWith(needle);
          case "gt":
          case "lt": {
            const n = field === "published" ? Date.parse(s) : Number(s);
            return op === "gt" ? n > numeric : n < numeric;
          }
          default:
            return v.includes(needle);
        }
      };
    });
    const groups = new Map<number, number[]>();
    r.conditions.forEach((c, n) => {
      const key = r.match === "any" ? n : (c.group ?? 0);
      const indices = groups.get(key) ?? [];
      indices.push(n);
      groups.set(key, indices);
    });
    return {
      r,
      scope,
      matches: (fields: Record<string, string>, event?: string) =>
        [...groups.values()].some(
          (g) =>
            (!event ||
              g.some(
                (n) =>
                  r.conditions[n].field === "status" &&
                  r.conditions[n].value === event,
              )) &&
            g.every((n) => tests[n](fields)),
        ),
    };
  });
  return (i: Candidate, event?: string): Effects => {
    if (!list.length) return {};
    const body = needsBody ? readable(i.content || "") : "";
    const types = (JSON.parse(i.attachments || "[]") as { type: string }[]).map(
      (a) => a.type.split("/")[0],
    );
    const files = JSON.parse(i.attachments || "[]") as {
      duration?: number;
      url: string;
    }[];
    const sources = new Set(files.map((a) => a.url));
    for (const img of (i.content || "").matchAll(/<img [^>]*?src="([^"]+)"/gi))
      sources.add(decodeHTML(img[1]));
    const fields = {
      siteUrl: i.siteUrl || "",
      feedUrl: i.feedUrl || "",
      read: i.seen ? "1" : "0",
      collected: i.star ? "1" : "0",
      mediaCount: String(sources.size),
      duration: String(Math.max(0, ...files.map((x) => x.duration || 0))),
      title: i.title || "",
      description: i.description || "",
      content: body,
      author: i.author || "",
      feed: i.sourceName,
      group: i.category || "",
      url: i.url || "",
      domain: URL.parse(i.url || "")?.hostname || "",
      type: types.includes("video")
        ? "video"
        : types.includes("audio")
          ? "audio"
          : types.includes("image") || i.content?.includes("<img ")
            ? "image"
            : "text",
      hours: String(
        Math.max(0, Date.now() - Date.parse(i.published)) / 3600000,
      ),
      length: String(body.length),
      published: i.published,
      sourceId: i.feed,
      view: String(i.view),
    };
    const effects: Effects = {},
      jobs: { id: string; kind: string }[] = [],
      tags = new Set<string>(),
      queued = new Set<string>();
    for (const { r, scope, matches } of list) {
      if (
        !r.enabled ||
        (scope.size && !scope.has(i.feed)) ||
        !matches(fields, event)
      )
        continue;
      jobs.push({ id: r.id, kind: "local" });
      if (r.rewrites?.length) (effects.rewrites ??= []).push(...r.rewrites);
      for (const tag of r.tags) tags.add(tag);
      for (const a of r.actions) {
        if (
          a === "read" ||
          a === "star" ||
          a === "hide" ||
          a === "full" ||
          a === "original"
        )
          effects[a] = true;
        else if (!queued.has(a)) {
          queued.add(a);
          jobs.push({ id: r.id, kind: a });
          if ((a === "summary" || a === "translate") && !effects.ai) {
            effects.ai = a;
            effects.language = r.language;
          }
        }
      }
      hooks(r).forEach((_, index) =>
        jobs.push({ id: r.id, kind: index ? "webhook:" + index : "webhook" }),
      );
    }
    return jobs.length ? { ...effects, tags: [...tags], jobs } : {};
  };
}
export function hooks(r: Rule) {
  return [...new Set([r.webhook, ...(r.webhooks || [])].filter(Boolean))];
}
export function rewrite(
  value: string | null,
  rules: Rule["rewrites"],
  html = false,
) {
  if (!value || !rules?.length) return value;
  let budget = 200000;
  const replace = (input: string) => {
    let s = html ? decodeHTML(input) : input;
    for (const { from, to } of rules) {
      if (!from || !s.includes(from)) continue;
      const growth = Math.max(0, to.length - from.length);
      if (growth && s.split(from).length * growth > budget) continue;
      const out = s.replaceAll(from, () => to);
      budget -= Math.max(0, out.length - s.length);
      s = out;
    }
    return html ? escapeHTML(s) : s;
  };
  // The stored body has already passed through the HTML sanitizer.
  return html
    ? value
        .split(/(<[^>]*>)/g)
        .map((part, i) => (i % 2 ? part : replace(part)))
        .join("")
    : replace(value);
}
