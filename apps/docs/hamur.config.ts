import content from "@hamur/content";
import { defineConfig } from "hamur";

import { releases } from "../landing/src/changelog.ts";
import { copyPluginIcons } from "./src/lib/copy-plugin-icons.ts";
import { resolveSidebar } from "./src/lib/sidebar.ts";
import { writePageIcons } from "./src/lib/write-page-icons.ts";
import { writeRawPages } from "./src/lib/write-raw-pages.ts";
import { writeSearchIndex } from "./src/lib/write-search-index.ts";

const base = "/";
const sidebar = await resolveSidebar(`${import.meta.dir}/content`);

await Promise.all([
  writeSearchIndex(import.meta.dir, base, sidebar),
  writeRawPages(import.meta.dir, sidebar),
  writePageIcons(import.meta.dir, sidebar),
  copyPluginIcons(import.meta.dir),
]);

export default defineConfig(() => ({
  srcDir: "src",
  serverDir: "src/server",
  framework: "react",
  dir: { layouts: "components/layouts" },
  use: [content({ prerender: true })],
  site: {
    url: "https://docs.chainos.run",
    name: "ChainOS",
    description:
      "Documentation for ChainOS, the self-hosted workflow automation tool you run on your own server.",
  },
  app: {
    baseURL: base,
    trailingSlash: "always",
    speculationRules: { prefetch: "moderate" },
    head: {
      htmlAttrs: { lang: "en", dir: "ltr" },
      link: [
        { rel: "sitemap", href: `${base}sitemap.xml` },
        { rel: "shortcut icon", href: `${base}favicon.svg`, type: "image/svg+xml" },
      ],
    },
  },
  runtimeConfig: { public: { sidebar, release: `v${releases[0]!.version}` } },
  markdown: { highlight: false },
  routeRules: {
    "/": { redirect: "/guides/getting-started/introduction/" },
    "/guides": { redirect: "/guides/getting-started/introduction/" },
    "/plugins": { redirect: "/plugins/overview/" },
    "/cloud": { redirect: "/cloud/overview/" },
    "/self-hosted": { redirect: "/self-hosted/overview/" },
  },
  prerender: { routes: ["/sitemap.xml"] },
}));
