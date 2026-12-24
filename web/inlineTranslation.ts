import type { Part } from "./offlineCache";

// Match the server's plain text against the sanitized DOM, ignoring whitespace
// around inline elements. Never pass model output to an HTML parser.
export function insertTranslations(
  fragment: DocumentFragment,
  parts: Part[],
  bilingual: boolean,
) {
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const nodes: { node: Text; start: number; end: number; offsets: number[] }[] =
    [];
  let text = "";
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const start = text.length;
    const offsets: number[] = [];
    for (let i = 0; i < node.length; i++)
      if (!/\s/.test(node.data[i])) {
        offsets.push(i);
        text += node.data[i];
      }
    if (offsets.length) nodes.push({ node, start, end: text.length, offsets });
  }
  let cursor = 0,
    index = 0;
  const matches: {
    first: number;
    last: number;
    start: number;
    end: number;
    translation: string;
  }[] = [];
  for (const part of parts) {
    const source = part.source?.replace(/\s/g, "");
    if (!source) continue;
    const start = text.indexOf(source, cursor);
    if (start < 0) continue;
    cursor = start + source.length;
    while (nodes[index].end <= start) index++;
    const first = index;
    while (nodes[index].end < cursor) index++;
    matches.push({
      first,
      last: index,
      start,
      end: cursor,
      translation: part.text,
    });
  }
  // Reverse traversal preserves offsets when multiple paragraphs share one node.
  for (const { first, last, start, end, translation } of matches.reverse()) {
    const tail = nodes[last];
    const endOffset = tail.offsets[end - 1 - tail.start] + 1;
    const line = document.createElement("span");
    line.className = "translated-line";
    line.textContent = translation;
    const anchor = tail.node;
    if (anchor.data.slice(endOffset).trim()) anchor.splitText(endOffset);
    let after: Node = anchor;
    while (
      after.parentElement &&
      /^(A|EM|STRONG|B|I|CODE|SPAN|MARK|SMALL|U|S)$/.test(
        after.parentElement.tagName,
      ) &&
      !after.nextSibling
    )
      after = after.parentElement;
    after.parentNode!.insertBefore(line, after.nextSibling);
    if (!bilingual) {
      for (let i = first; i <= last; i++) {
        const item = nodes[i];
        const from = i === first ? item.offsets[start - item.start] : 0;
        const to = i === last ? endOffset : item.node.length;
        item.node.deleteData(from, to - from);
      }
    }
  }
  return matches.length;
}
