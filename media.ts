import type { Attachment } from "./contracts.ts";
export function attachments(node: Record<string, unknown>, base: string) {
  const result = new Map<string, Attachment>();
  function add(input: unknown, kind = "") {
    for (const item of Array.isArray(input) ? input : [input]) {
      if (!item || typeof item !== "object") continue;
      if (kind === "link" && item["@rel"] !== "enclosure") continue;
      const raw = item["@url"] ?? item["@href"] ?? item.url;
      if (typeof raw !== "string" || !raw.trim()) continue;
      const url = URL.parse(raw, base);
      if (
        !url ||
        !/^https?:$/.test(url.protocol) ||
        url.username ||
        url.password ||
        url.href.length > 2048
      )
        continue;
      const type = String(
        item["@type"] ?? item.mime_type ?? item["@medium"] ?? kind,
      )
        .slice(0, 120)
        .toLowerCase();
      const rawTime =
        item.duration_in_seconds ??
        item["@duration"] ??
        node["itunes:duration"];
      const duration = String(rawTime)
        .split(":")
        .reduce((sum, n) => sum * 60 + Number(n), 0);
      result.set(url.href, {
        url: url.href,
        type,
        ...(Number.isFinite(duration) && duration >= 0 ? { duration } : {}),
      });
    }
  }
  add(node.enclosure);
  add(node.link, "link");
  add(node.attachments);
  add(node["media:content"]);
  add(node["media:thumbnail"], "image");
  const groups = node["media:group"];
  for (const g of Array.isArray(groups) ? groups : [groups])
    if (g && typeof g === "object") {
      add(g["media:content"]);
      add(g["media:thumbnail"], "image");
    }
  return [...result.values()].slice(0, 24);
}

export function imageAttachment({ url, type }: Attachment) {
  return (
    type.startsWith("image") || /\.(png|jpg|jpeg|webp|gif)([?#]|$)/i.test(url)
  );
}
