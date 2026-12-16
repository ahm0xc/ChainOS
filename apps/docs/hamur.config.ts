import content from "@hamur/content";
import { defineConfig } from "hamur";

import { resolveSidebar } from "./src/lib/sidebar.ts";
import { writeSearchIndex } from "./src/lib/write-search-index.ts";

const base = "/";
const sidebar = await resolveSidebar(`${import.meta.dir}/content`);

await writeSearchIndex(import.meta.dir, base, sidebar);

export default defineConfig({
  srcDir: "src",
  serverDir: "src/server",
  framework: "react",
  dir: { layouts: "components/layouts" },
  modules: [content],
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
  runtimeConfig: { public: { sidebar } },
  markdown: { highlight: false },
  content: { prerender: true },
  routeRules: {
    "/": { redirect: "/general/getting-started/introduction/" },
    "/general": { redirect: "/general/getting-started/introduction/" },
    "/cloud": { redirect: "/cloud/overview/" },
    "/self-hosted": { redirect: "/self-hosted/overview/" },
  },
  prerender: { routes: ["/sitemap.xml"] },
});
