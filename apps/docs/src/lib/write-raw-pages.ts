import { rm } from "node:fs/promises";

import { parseMarkdown } from "hamur/markdown";

import { rawPathOf } from "./page-links.ts";
import type { SidebarSection } from "./sidebar.ts";

const frontmatter = /^---\n[\s\S]*?\n---\n/;

async function writeRawPage(root: string, path: string) {
  const file = `${path.replace(/^\/|\/$/g, "")}.md`;
  const source = await Bun.file(`${root}/content/${file}`).text();
  const { title, description } = await parseMarkdown(source, { file });
  const lead = description ? `> ${description}\n\n` : "";
  const body = source.replace(frontmatter, "").trimStart();
  await Bun.write(`${root}/public${rawPathOf(path)}`, `# ${title}\n\n${lead}${body}`);
}

export async function writeRawPages(root: string, sidebar: SidebarSection[]) {
  await rm(`${root}/public/raw`, { recursive: true, force: true });
  const links = sidebar.flatMap((section) => section.groups.flatMap((group) => group.links));
  await Promise.all(links.map((link) => writeRawPage(root, link.path)));
}
