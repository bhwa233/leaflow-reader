import { api } from "./api";
import type { ItemBackup } from "../models";

function csv(value: unknown) {
  let s = String(value ?? "");
  if (/^[\s]*[=+@-]/.test(s)) s = "'" + s;
  return '"' + s.replaceAll('"', '""') + '"';
}
function line(i: ItemBackup, format: string) {
  const tags: string[] = JSON.parse(i.actions || "{}").tags || [];
  if (format === "csv")
    return (
      [
        i.title,
        i.url,
        i.author,
        i.published,
        i.feed,
        i.seen,
        i.star,
        tags.join(", "),
        i.description,
      ]
        .map(csv)
        .join(",") + "\r\n"
    );
  const doc = new DOMParser().parseFromString(i.content || "", "text/html");
  const plain = (s: string) =>
    s.replace(/[\\*_[\]<>#|!~\x60]/g, "\\$&").replace(/\s+/g, " ");
  return (
    "## " +
    plain(i.title || "—") +
    "\n\n" +
    i.published +
    " · " +
    plain(i.author || "") +
    " · " +
    tags.map((t) => "#" + plain(t)).join(" ") +
    "\n\n" +
    (i.url && /^https?:\/\//.test(i.url)
      ? "<" + encodeURI(i.url) + ">\n\n"
      : "") +
    plain(doc.body.textContent || i.description || "") +
    "\n\n---\n\n"
  );
}
export async function exportData(format: "json" | "csv" | "md") {
  const parts: BlobPart[] = [];
  if (format === "json") {
    const settings = await api("/library/backup/settings");
    parts.push(
      '{"format":"Leaflow/2","settings":',
      JSON.stringify(settings),
      ',"feeds":[',
    );
    let after = "";
    for (;;) {
      const { data } = await api(
        ("/library/backup/feeds?after=" +
          after) as `/library/backup/feeds?after=${string}`,
      );
      if (!data.length) break;
      parts.push(
        new Blob([
          (after ? "," : "") + data.map((f) => JSON.stringify(f)).join(","),
        ]),
      );
      after = data[data.length - 1].id;
    }
    parts.push('],"items":[');
  } else if (format === "csv")
    parts.push(
      "\uFEFFtitle,url,author,published,feed,read,starred,tags,description\r\n",
    );
  else parts.push("# Leaflow\n\n");
  let after = "";
  for (;;) {
    const { data } = await api(
      ("/library/backup/items?after=" +
        after) as `/library/backup/items?after=${string}`,
    );
    if (!data.length) break;
    parts.push(
      new Blob([
        format === "json"
          ? (after ? "," : "") + data.map((i) => JSON.stringify(i)).join(",")
          : data.map((i) => line(i, format)).join(""),
      ]),
    );
    after = data[data.length - 1].id;
  }
  if (format === "json") parts.push("]}");
  const a = document.createElement("a");
  a.download =
    "Leaflow-" + new Date().toISOString().slice(0, 10) + "." + format;
  a.href = URL.createObjectURL(
    new Blob(parts, {
      type:
        format === "json"
          ? "application/json"
          : format === "csv"
            ? "text/csv"
            : "text/markdown",
    }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
