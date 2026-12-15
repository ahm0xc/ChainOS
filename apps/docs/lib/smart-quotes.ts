import type { ContentEntry } from "@hamur/content";
import type { MdNode } from "hamur/markdown";

const verbatim = new Set(["code", "pre", "code-block", "html"]);
const blocks = new Set(["p", "li", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote"]);
const opening = /[\s([{—–-]/;

function educate(text: string, before: string) {
  let out = "";
  let previous = before;
  for (const char of text) {
    const opens = previous === "" || opening.test(previous);
    if (char === "'") out += opens ? "‘" : "’";
    else if (char === '"') out += opens ? "“" : "”";
    else out += char;
    previous = char;
  }
  return out;
}

function walk(node: MdNode, state: { previous: string }): MdNode {
  if (typeof node === "string") {
    const out = educate(node, state.previous);
    if (node) state.previous = node.at(-1)!;
    return out;
  }
  const [tag, props, ...children] = node;
  if (verbatim.has(tag)) {
    state.previous = "x";
    return node;
  }
  if (blocks.has(tag)) state.previous = "";
  return [tag, props, ...children.map((child) => walk(child, state))];
}

export function smartQuotes(entry: ContentEntry) {
  if (!Array.isArray(entry.body)) return entry;
  const state = { previous: "" };
  return { ...entry, body: walk(entry.body as MdNode, state) };
}
