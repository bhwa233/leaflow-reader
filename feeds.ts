import { attachments } from "./media.ts";
import type { Bindings, FeedRow } from "./types.ts";
import { parseDocument } from "htmlparser2";
import { findAll } from "domutils";
import { render, escapeHTML } from "./rich.ts";
import { decodeHTML } from "entities";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { HTTPException } from "hono/http-exception";
export const MAX_FEED_BYTES = 5_000_000;
export function invalid(message = "Invalid input"): never {
  throw new HTTPException(400, { message });
}
export async function hubBase(env: Pick<Bindings, "DB" | "RSSHUB_BASE">) {
  const base = await env.DB.prepare(
    "SELECT base FROM hub_config",
  ).first<string>("base");
  return (base ?? env.RSSHUB_BASE ?? "").trim().replace(/\/+$/, "") || null;
}
export function rewriteRsshub(url: string, base: string | null | undefined) {
  const target = base?.trim().replace(/\/+$/, "");
  if (!target) return url;
  const parsed = URL.parse(url);
  if (!parsed || parsed.hostname !== "rsshub.app") return url;
  return target + parsed.pathname + parsed.search;
}
async function resolveFetchUrl(url: string, env: Bindings) {
  if (URL.parse(url)?.hostname !== "rsshub.app") return url;
  return rewriteRsshub(url, await hubBase(env));
}
export function source(
  input: unknown,
  env: Pick<Bindings, "FEED_HOSTS" | "RSSHUB_BASE">,
) {
  if (typeof input !== "string" || input.length > 2048)
    invalid("Invalid feed URL");
  let raw = input.trim();
  if (raw.startsWith("rsshub://")) {
    if (!env.RSSHUB_BASE) invalid("RSSHub is disabled");
    raw = env.RSSHUB_BASE.replace(/\/+$/, "") + "/" + raw.slice(9);
  }
  let u;
  try {
    u = new URL(raw);
  } catch {
    invalid("Invalid URL");
  }
  const host = u.hostname;
  if (
    !["https:", "http:"].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port ||
    !/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(host) ||
    /\.(local|internal|localhost|lan|home|arpa)$/.test(host)
  )
    invalid("Public feed URL required");
  if (
    env.FEED_HOSTS &&
    !env.FEED_HOSTS.split(",")
      .map((h) => h.trim())
      .includes(host)
  )
    invalid("Host not allowed");
  u.hash = "";
  return u.href;
}
export const list = <T>(x: T | T[] | null | undefined): T[] =>
  x == null ? [] : Array.isArray(x) ? x : [x];
export function xml<T = unknown>(raw: string): T {
  if (/<!DOCTYPE|<!ENTITY/i.test(raw) || XMLValidator.validate(raw) !== true)
    invalid("Invalid XML");
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@",
    parseTagValue: false,
    removeNSPrefix: false,
  }).parse(raw);
}
type FeedNode = {
  [key: string]: unknown;
  link?: { "@href"?: string; "@rel"?: string }[];
  url?: string;
  author?: { name?: string };
  authors?: { name?: string }[];
};
type Channel = FeedNode & {
  home_page_url?: string;
  item?: FeedNode[];
  entry?: FeedNode[];
  items?: FeedNode[];
};
type DocumentFeed = Channel & { rss?: { channel?: Channel }; feed?: Channel };
const text = (x: unknown) =>
  String(
    (typeof x === "object" && x && "#text" in x ? x["#text"] : undefined) ??
      (typeof x === "string" ? x : ""),
  ).trim();
const strip = (x: unknown) =>
  text(x)
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(?:br\b[^>]*|\/p|\/li|\/h[1-6]|\/div)>/gi, "\n")
    .replace(/<[^>]*>/g, "");
const plain = (x: unknown) => decodeHTML(strip(x)).replace(/\s+/g, " ").trim();
function link(raw: string | undefined, base: string) {
  try {
    const url = new URL(raw || base, base);
    return ["https:", "http:"].includes(url.protocol) ? url.href : base;
  } catch {
    return base;
  }
}
function href(node: FeedNode, base: string) {
  const a = list(node.link).find(
    (l) => !l["@rel"] || l["@rel"] === "alternate",
  );
  return link(node.url || a?.["@href"] || text(a), base);
}
export function parse(raw: string, url: string, images = true) {
  const doc: DocumentFeed = raw.trimStart().startsWith("{")
    ? JSON.parse(raw)
    : xml<DocumentFeed>(raw);
  const channel =
    doc.rss?.channel ?? doc.feed ?? (Array.isArray(doc.items) ? doc : null);
  if (!channel) invalid("RSS, Atom or JSON Feed required");
  const siteUrl = link(channel.home_page_url || href(channel, url), url);
  const feed = {
    url,
    siteUrl,
    title: plain(channel.title).slice(0, 300) || new URL(url).hostname,
    description: plain(channel.description || channel.subtitle).slice(0, 500),
  };
  const items = list(channel.item ?? channel.entry ?? channel.items)
    .slice(0, 35)
    .map((i) => {
      const target = href(i, siteUrl),
        title = plain(i.title).slice(0, 500) || "Untitled";
      const date = Date.parse(
        text(
          i.pubDate ||
            i.published ||
            i.updated ||
            i.date_published ||
            i["dc:date"],
        ),
      );
      const content =
        i["content:encoded"] ||
        i.content ||
        i.content_html ||
        i.content_text ||
        i.description ||
        i.summary;
      return {
        attachments: attachments(i, siteUrl),
        guid: (
          text(i.guid || i.id) || (target === siteUrl ? title : target)
        ).slice(0, 2048),
        title,
        url: target,
        author: plain(
          i.author?.name || i.author || i.authors?.[0]?.name || i["dc:creator"],
        ).slice(0, 200),
        description: plain(i.description || i.summary || content).slice(0, 400),
        content:
          i.content_text && !i.content_html
            ? "<p>" + escapeHTML(text(i.content_text)).slice(0, 60000) + "</p>"
            : render(text(content), target, false, images),
        publishedAt: Number.isFinite(date)
          ? new Date(date).toISOString()
          : new Date().toISOString(),
      };
    });
  return { feed, items };
}
export async function fetchFeed(
  url: string,
  env: Bindings,
  previous: Pick<FeedRow, "etag" | "modified"> | null = null,
) {
  const headers = new Headers({
    Accept:
      "application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, application/json, */*",
  });
  if (previous?.etag) headers.set("If-None-Match", previous.etag);
  if (previous?.modified) headers.set("If-Modified-Since", previous.modified);
  const fetchUrl = await resolveFetchUrl(url, env);
  const result = await load(fetchUrl, env, headers, !!previous);
  if (!result) return null;
  const parsed = parse(result.raw, result.target, env.SHOW_IMAGES !== "false");
  parsed.feed.url = url;
  return { ...parsed, etag: result.etag, modified: result.modified };
}
export async function load(
  url: string,
  env: Bindings,
  initialHeaders: Headers,
  conditional = false,
) {
  let target = source(url, env);
  const headers = new Headers(initialHeaders);
  headers.set(
    "User-Agent",
    "Leaflow/1.0 (+https://github.com/bhwa233/leaflow-reader)",
  );
  const signal = AbortSignal.timeout(12000);
  for (let hop = 0; hop <= 3; hop++) {
    const r = await fetch(target, { headers, redirect: "manual", signal });
    if (r.status === 304 && conditional) return null;
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      await r.body?.cancel();
      target = source(new URL(r.headers.get("location")!, target).href, env);
      continue;
    }
    if (!r.ok || !r.body) invalid("Feed HTTP " + r.status);
    let size = 0,
      raw = "";
    const decoder = new TextDecoder();
    for await (const chunk of r.body) {
      size += chunk.length;
      if (size > MAX_FEED_BYTES) invalid("Feed exceeds size limit");
      raw += decoder.decode(chunk, { stream: true });
    }
    return {
      raw: raw + decoder.decode(),
      target,
      etag: r.headers.get("etag"),
      modified: r.headers.get("last-modified"),
    };
  }
  invalid("Too many redirects");
}

// Check the response before parsing it as a feed. Only follow advertised
// alternatives, using the same URL and redirect policy as direct feeds.
export async function discover(url: string, env: Bindings) {
  const fetchUrl = await resolveFetchUrl(url, env);
  const page = await load(
    fetchUrl,
    env,
    new Headers({
      Accept:
        "application/rss+xml,application/atom+xml,application/feed+json,text/html,*/*",
    }),
  );
  if (!page) invalid();
  if (
    !/<(?:!doctype\s+html|html\b|head\b|link\s[^>]*rel=["']?alternate)/i.test(
      page.raw.slice(0, 4000),
    ) ||
    /^\s*(?:\{|(?:<\?xml[^>]*>\s*)?<(?:rss|feed)\b)/i.test(page.raw)
  ) {
    return {
      ...parse(page.raw, page.target, env.SHOW_IMAGES !== "false"),
      feedUrl: url,
      etag: page.etag,
      modified: page.modified,
    };
  }
  const doc = parseDocument(page.raw);
  const links = findAll(
    (n) =>
      n.name === "link" &&
      /\balternate\b/i.test(n.attribs.rel) &&
      /^(application\/(rss\+xml|atom\+xml|feed\+json|json|xml)|text\/xml)\b/i.test(
        n.attribs.type,
      ) &&
      !!n.attribs.href,
    doc.children,
  );
  for (const n of links.slice(0, 4)) {
    try {
      const feedUrl = source(new URL(n.attribs.href, page.target).href, env);
      const data = await fetchFeed(feedUrl, env);
      if (data) return { ...data, feedUrl };
    } catch {
      /* try the next declared source */
    }
  }
  invalid("No RSS, Atom or JSON feed found");
}

export async function subscriptionUrl(input: unknown, env: Bindings) {
  if (typeof input !== "string" || !input.trim().startsWith("rsshub://"))
    return source(input, env);
  const base = await hubBase(env);
  return source(input, base ? { ...env, RSSHUB_BASE: base } : env);
}
