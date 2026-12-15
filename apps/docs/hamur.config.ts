import content from "@hamur/content";
import { defineConfig } from "hamur";

import { resolveSidebar } from "./lib/sidebar.ts";
import { serveAtRoot } from "./lib/vercel-root.ts";

const base = "/docs/";

const themeScript = `(() => {
  const storedTheme = typeof localStorage !== "undefined" && localStorage.getItem("starlight-theme");
  const theme = storedTheme || (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark");
  document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
})();`;

export default defineConfig({
  framework: "html",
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
    viewTransition: true,
    link: { prefetchOn: "interaction" },
    head: {
      htmlAttrs: { lang: "en", dir: "ltr" },
      link: [
        { rel: "sitemap", href: `${base}sitemap-index.xml` },
        { rel: "shortcut icon", href: `${base}favicon.svg`, type: "image/svg+xml" },
      ],
      script: [{ innerHTML: themeScript, key: "theme" }],
    },
  },
  runtimeConfig: { public: { sidebar: await resolveSidebar(`${import.meta.dir}/content`) } },
  markdown: { highlight: false },
  content: { prerender: true },
  routeRules: { "/": { prerender: false } },
  hooks: { "build:done": () => serveAtRoot(base) },
  prerender: { routes: ["/sitemap-index.xml", "/sitemap-0.xml"] },
});
