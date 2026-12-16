import { buildSearchIndex } from "./search-index.ts";
import type { SidebarSection } from "./sidebar.ts";

export async function writeSearchIndex(root: string, base: string, sidebar: SidebarSection[]) {
  const index = await buildSearchIndex(`${root}/content`, base, sidebar);
  await Bun.write(`${root}/public/search-index.json`, JSON.stringify(index));
}
