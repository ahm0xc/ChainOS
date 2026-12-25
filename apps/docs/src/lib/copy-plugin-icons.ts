import { cp, rm } from "node:fs/promises";

import { pageLogos } from "./page-logos.ts";

const iconDir = "/plugin-icons/";

export async function copyPluginIcons(root: string) {
  await rm(`${root}/public${iconDir}`, { recursive: true, force: true });
  const icons = Object.values(pageLogos).filter((logo) => logo.src.startsWith(iconDir));
  await Promise.all(
    icons.map(({ src }) => cp(`${root}/../web/public${src}`, `${root}/public${src}`)),
  );
}
