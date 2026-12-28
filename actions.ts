import { RE2JS } from "re2js";
import type { Config, Rule } from "./actionSchema.ts";
export type { Config } from "./actionSchema.ts";
import { readable } from "./rich.ts";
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
> & { feed: string; sourceName: string; category: string | null; view: number };
export type Effects = {
  tags?: string[];
  read?: boolean;
  star?: boolean;
  hide?: boolean;
  full?: boolean;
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
    if (r.enabled && !r.actions.length && !r.tags.length && !r.webhook)
      invalid("Choose an action");
    if (
      r.webhook &&
      (!r.webhook.startsWith("https://") ||
        !source(r.webhook, env).startsWith("https://"))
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
        switch (op) {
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
    return { r, scope, tests };
  });
  return (i: Candidate): Effects => {
    if (!list.length) return {};
    const body = needsBody ? readable(i.content || "") : "";
    const types = (JSON.parse(i.attachments || "[]") as { type: string }[]).map(
      (a) => a.type.split("/")[0],
    );
    const fields = {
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
    for (const { r, scope, tests } of list) {
      if (
        !r.enabled ||
        (scope.size && !scope.has(i.feed)) ||
        !(r.match === "all"
          ? tests.every((t) => t(fields))
          : tests.some((t) => t(fields)))
      )
        continue;
      jobs.push({ id: r.id, kind: "local" });
      for (const tag of r.tags) tags.add(tag);
      for (const a of r.actions) {
        if (a === "read" || a === "star" || a === "hide" || a === "full")
          effects[a] = true;
        else if (!queued.has(a)) {
          queued.add(a);
          jobs.push({ id: r.id, kind: a });
          if (a !== "classify" && !effects.ai) {
            effects.ai = a;
            effects.language = r.language;
          }
        }
      }
      if (r.webhook) jobs.push({ id: r.id, kind: "webhook" });
    }
    return jobs.length ? { ...effects, tags: [...tags], jobs } : {};
  };
}
