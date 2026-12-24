// Public sandbox. Only the UI and its static assets are available.
import { publicAssets } from "./pwa.ts";
import { parse } from "./feeds.ts";
import { escapeHTML } from "./rich.ts";
const blog = "https://blog.cloudflare.com/rss/";

async function news(origin: string, ctx: ExecutionContext) {
  const key = new Request(origin + "/demo/news");
  const cache = caches.default;
  const cached = await cache.match(key);
  if (cached) return cached;
  try {
    const response = await fetch(blog, {
      redirect: "manual",
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok || !response.body) throw Error("Feed unavailable");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let raw = "",
      size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1500000) {
        await reader.cancel();
        throw Error("Feed too large");
      }
      raw += decoder.decode(value, { stream: true });
    }
    // Publish only the RSS summaries, with the original link on each title.
    const xml = (raw + decoder.decode()).replace(
      /<content:encoded>[\s\S]*?<\/content:encoded>/gi,
      "",
    );
    const entries = parse(xml, blog, false)
      .items.filter(
        (item) =>
          item.url.startsWith("https://blog.cloudflare.com/") &&
          item.description,
      )
      .slice(0, 5)
      .map(({ title, url, author, publishedAt, description }) => ({
        id:
          "cf-" +
          btoa(url)
            .replaceAll("+", "-")
            .replaceAll("/", "_")
            .replace(/=+$/, ""),
        title,
        url,
        author,
        publishedAt,
        description,
        content: "<p>" + escapeHTML(description) + "</p>",
      }));
    if (!entries.length) throw Error("Empty feed");
    const result = Response.json(entries, {
      headers: { "Cache-Control": "public, max-age=900" },
    });
    ctx.waitUntil(cache.put(key, result.clone()));
    return result;
  } catch {
    return Response.json([], { headers: { "Cache-Control": "no-store" } });
  }
}
export default {
  async fetch(
    request: Request,
    env: { ASSETS: Fetcher },
    ctx: ExecutionContext,
  ) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (!["GET", "HEAD"].includes(request.method))
      return new Response(null, { status: 405 });
    if (path === "/demo/news" && request.method === "GET")
      return news(url.origin, ctx);
    if (path === "/login") return Response.redirect(url.origin + "/", 302);
    if (publicAssets.has(path) || path.startsWith("/assets/"))
      return env.ASSETS.fetch(request);
    if (path !== "/") return new Response(null, { status: 404 });
    const asset = await env.ASSETS.fetch(request);
    if (!asset.ok) return asset;
    const html = (await asset.text()).replace(
      "<html ",
      '<html data-demo="true" ',
    );
    return new Response(request.method === "HEAD" ? null : html, {
      headers: {
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
        "Content-Type": "text/html; charset=utf-8",
      },
    });
  },
};
