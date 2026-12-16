import { parseMarkdown } from "hamur/markdown";
import type { MdNode } from "hamur/markdown";

import type { SidebarSection } from "./sidebar.ts";

export interface SearchEntry {
  url: string;
  title: string;
  trail: string;
  page: string;
  group: string;
  lead: boolean;
  text: string;
}

const blocks = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "blockquote",
  "ul",
  "ol",
  "li",
  "hr",
  "br",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "note",
  "caution",
  "danger",
  "tabs",
  "tab",
]);
const skipped = new Set(["pre", "html"]);
const splitAt = new Set(["h2", "h3"]);

function collect(node: MdNode, out: string[]) {
  if (typeof node === "string") return void out.push(node);
  const tag = node[0];
  if (skipped.has(tag)) return void out.push(" ");
  const block = blocks.has(tag);
  if (block) out.push(" ");
  for (let at = 2; at < node.length; at++) collect(node[at] as MdNode, out);
  if (block) out.push(" ");
}

function textOf(nodes: MdNode[]) {
  const out: string[] = [];
  for (const node of nodes) collect(node, out);
  return out.join("").replace(/\s+/g, " ").trim();
}

async function entriesOf(
  contentDir: string,
  base: string,
  group: string,
  path: string,
): Promise<SearchEntry[]> {
  const file = `${path.replace(/^\/|\/$/g, "")}.md`;
  const {
    ast,
    title = "",
    description,
  } = await parseMarkdown(await Bun.file(`${contentDir}/${file}`).text(), { file });
  const url = `${base}${path.replace(/^\//, "")}`;
  const page = title;
  const entries: SearchEntry[] = [];
  let current = { title: page, hash: "", trail: "", lead: true, nodes: [] as MdNode[] };
  let parent = "";
  const close = () => {
    const text = textOf(current.nodes);
    const body = current.lead && description ? `${description} ${text}` : text;
    if (current.lead || body) {
      entries.push({
        url: current.hash ? `${url}#${current.hash}` : url,
        title: current.title,
        trail: current.trail,
        page,
        group,
        lead: current.lead,
        text: body,
      });
    }
  };
  for (let at = 2; at < ast.length; at++) {
    const node = ast[at] as MdNode;
    if (typeof node !== "string" && splitAt.has(node[0]) && node[1]?.id) {
      close();
      const heading = textOf(node.slice(2) as MdNode[]);
      if (node[0] === "h2") parent = heading;
      current = {
        title: heading,
        hash: String(node[1].id),
        trail: node[0] === "h3" ? parent : "",
        lead: false,
        nodes: [],
      };
    } else {
      current.nodes.push(node);
    }
  }
  close();
  return entries;
}

export async function buildSearchIndex(
  contentDir: string,
  base: string,
  sidebar: SidebarSection[],
) {
  const pages = sidebar.flatMap((section) =>
    section.groups.flatMap((group) => group.links.map((link) => ({ section, link }))),
  );
  const entries = await Promise.all(
    pages.map(({ section, link }) => entriesOf(contentDir, base, section.label, link.path)),
  );
  return entries.flat();
}
