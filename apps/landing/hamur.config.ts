import tailwind from "@hamur/tailwind";
import { defineConfig } from "hamur";

import { createLandingEnv } from "./env.ts";

const { DOCS_URL } = createLandingEnv(process.env);
const docs = DOCS_URL.replace(/\/$/, "");

export default defineConfig({
  framework: "react",
  modules: [tailwind],
  experimental: { reactCompiler: true, islands: true, islandLibraries: ["html"] },
  app: {
    head: {
      htmlAttrs: { lang: "en" },
      title: "ChainOS: self-hosted workflow automation for developers",
      meta: [
        {
          name: "viewport",
          content: "width=device-width, initial-scale=1, viewport-fit=cover",
        },
        {
          name: "description",
          content:
            "A lightweight n8n alternative you host yourself. Build workflows on a canvas, or let Claude Code, Codex and Cursor build and run them over MCP.",
        },
        { property: "og:type", content: "website" },
        {
          property: "og:title",
          content: "ChainOS: self-hosted workflow automation for developers",
        },
        {
          property: "og:description",
          content:
            "A lightweight n8n alternative with 13 built-in nodes, 8 plugins and an MCP server for coding agents.",
        },
        { property: "og:image", content: "/share.jpg" },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "theme-color", content: "#3652d9" },
      ],
      link: [
        { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
        { rel: "preconnect", href: "https://fonts.googleapis.com" },
        { rel: "preconnect", href: "https://fonts.gstatic.com", crossorigin: "" },
        {
          rel: "stylesheet",
          href: "https://fonts.googleapis.com/css2?family=Geist:wght@400..700&family=Geist+Mono:wght@400..500&family=Caveat:wght@400..700&display=swap",
        },
      ],
    },
  },
  routeRules: {
    "/": { prerender: true },
    "/install.sh": {
      redirect: {
        to: "https://github.com/ahm0xc/ChainOS/releases/latest/download/install.sh",
        status: 302,
      },
    },
    "/docs": { proxy: `${docs}/docs` },
    "/docs/**": { proxy: `${docs}/docs/**` },
  },
});
