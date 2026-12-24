import { parseDocument } from "htmlparser2";
import { findOne, findAll, textContent } from "domutils";
const keep = new Set(
  "p b strong em i s del a hr br ul ol li blockquote h1 h2 h3 h4 h5 h6 pre code table thead tbody tr th td figure figcaption sub sup kbd mark".split(
    " ",
  ),
);
const skip = new Set(
  "script style form button input textarea iframe object embed video audio noscript template canvas svg math head nav aside footer dialog".split(
    " ",
  ),
);
export const escapeHTML = (s: unknown) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
function resolveURL(raw: string | undefined, base: string, image = false) {
  if (!raw || raw.length > 2048) return "";
  try {
    const u = new URL(raw, base);
    if (
      u.username ||
      u.password ||
      !(u.protocol === "https:" || (!image && u.protocol === "http:"))
    )
      return "";
    if (
      image &&
      (u.port ||
        !/^([a-z0-9-]+\.)+[a-z][a-z0-9-]+$/.test(u.hostname) ||
        /\.(local|localhost|internal|lan|arpa)$/.test(u.hostname))
    )
      return "";
    return escapeHTML(u.href);
  } catch {
    return "";
  }
}
export function render(
  raw: string,
  base: string,
  article = false,
  images = true,
) {
  const doc = parseDocument(raw);
  let rootChildren = doc.children;
  if (article) {
    const candidates = findAll(
      (n) =>
        ["article", "main"].includes(n.name) ||
        n.attribs.role === "main" ||
        /^(entry-content|post-content|article-content)$/.test(n.attribs.class),
      doc.children,
    );
    const best = candidates
      .slice(0, 30)
      .map((n) => ({
        n,
        score: textContent(n).length * (n.name === "main" ? 0.5 : 1),
      }))
      .sort((a, b) => b.score - a.score)[0]?.n;
    rootChildren = (
      best ||
      findOne((n) => n.name === "body", doc.children) ||
      doc
    ).children;
  }
  const limit = article ? 160000 : 60000;
  let remaining = limit,
    count = 0;
  function emit(s: string) {
    if (s.length > remaining) {
      remaining = 0;
      return "";
    }
    remaining -= s.length;
    return s;
  }
  function visit(n: (typeof doc.children)[number], depth: number): string {
    if (depth > 60 || remaining <= 0) return "";
    if (n.type === "text") return emit(escapeHTML(n.data.slice(0, remaining)));
    if (!("attribs" in n)) return "";
    const tag = n.name,
      a = n.attribs || {};
    if (
      !tag ||
      skip.has(tag) ||
      a.hidden !== undefined ||
      a["aria-hidden"] === "true"
    )
      return "";
    if (tag === "img") {
      if (
        !images ||
        count >= 40 ||
        Number(a.width) <= 2 ||
        Number(a.height) <= 2
      )
        return "";
      const src = resolveURL(a["data-src"] || a.src, base, true);
      if (!src) return "";
      count++;
      const w = Number(a.width),
        h = Number(a.height);
      const size =
        Number.isInteger(w) &&
        Number.isInteger(h) &&
        w > 2 &&
        h > 2 &&
        w < 12000 &&
        h < 12000
          ? ` width="${w}" height="${h}"`
          : "";
      return emit(
        '<img loading="lazy" referrerpolicy="no-referrer" src="' +
          src +
          '"' +
          size +
          ' alt="' +
          escapeHTML((a.alt || "").slice(0, 200)) +
          '">',
      );
    }
    if (tag === "br" || tag === "hr") return emit("<" + tag + ">");
    const inner = (n.children || [])
      .map((child) => visit(child, depth + 1))
      .join("");
    if (!inner.trim()) return inner;
    if (tag === "a") {
      const url = resolveURL(a.href, base);
      return url
        ? emit(
            '<a target="_blank" rel="noopener noreferrer" href="' + url + '">',
          ) +
            inner +
            "</a>"
        : inner;
    }
    if (!keep.has(tag)) return inner;
    return emit("<" + tag + ">") + inner + "</" + tag + ">";
  }
  return rootChildren
    .map((n) => visit(n, 0))
    .join("")
    .trim();
}
export const readable = (html: string) =>
  textContent(parseDocument(html))
    .replace(/[^\S\n]+/g, " ")
    .trim();
