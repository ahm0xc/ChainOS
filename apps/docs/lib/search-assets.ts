import { buildSearchIndex } from "./search-index.ts";
import type { SidebarSection } from "./sidebar.ts";

const entries = {
  "search.js": `${import.meta.dir}/browser/search-dialog.tsx`,
  "hotkeys.js": `${import.meta.dir}/browser/hotkeys.ts`,
};

async function bundle(entry: string) {
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success) throw new AggregateError(result.logs, `could not bundle ${entry}`);
  return result.outputs[0]!.text();
}

export async function writeSearchAssets(root: string, base: string, sidebar: SidebarSection[]) {
  const [index, ...scripts] = await Promise.all([
    buildSearchIndex(`${root}/content`, base, sidebar),
    ...Object.values(entries).map(bundle),
  ]);
  await Promise.all([
    Bun.write(`${root}/public/search-index.json`, JSON.stringify(index)),
    ...Object.keys(entries).map((name, at) => Bun.write(`${root}/public/${name}`, scripts[at]!)),
  ]);
}
