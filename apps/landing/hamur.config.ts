import fonts from "@hamur/fonts";
import tailwind from "@hamur/tailwind";
import { defineConfig } from "hamur";

const title = "ChainOS: workflow automation in the cloud or self-hosted";
const ogImage = "https://chainos.run/og-image.png";

export default defineConfig(() => ({
  srcDir: "src",
  framework: "react",
  use: [
    tailwind(),
    fonts({
      defaults: { subsets: ["latin"] },
      families: [
        { name: "Geist", weights: ["400 700"] },
        { name: "Geist Mono", weights: ["400 500"] },
      ],
    }),
  ],
  site: { url: "https://chainos.run" },
  app: {
    hydrate: "islands",
    speculationRules: { prefetch: "moderate" },
    head: {
      title,
      htmlAttrs: { lang: "en" },
      bodyAttrs: { "data-hamur-swap": "", "data-hamur-prefetch": "hover tap" },
      meta: [
        { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
        {
          name: "description",
          content:
            "A lightweight n8n alternative, live as ChainOS Cloud at app.chainos.run or hosted by you. Build workflows on a canvas, or let Claude Code, Codex and Cursor build and run them over MCP.",
        },
        { property: "og:type", content: "website" },
        { property: "og:title", content: title },
        {
          property: "og:description",
          content:
            "A lightweight n8n alternative with 13 built-in nodes, 8 plugins and an MCP server for coding agents.",
        },
        { property: "og:image", content: ogImage },
        { property: "og:image:width", content: "1200" },
        { property: "og:image:height", content: "630" },
        { name: "twitter:image", content: ogImage },
        { name: "twitter:card", content: "summary_large_image" },
        { name: "theme-color", content: "#01040b" },
      ],
      link: [{ rel: "icon", href: "/favicon.svg", type: "image/svg+xml" }],
    },
  },
  experimental: { reactCompiler: true, islandLibraries: ["html"] },
  routeRules: {
    "/install.sh": {
      redirect: {
        to: "https://github.com/ahm0xc/ChainOS/releases/latest/download/install.sh",
        status: 307,
      },
    },
    "/schema/workflow/v1.json": {
      redirect: { to: "https://app.chainos.run/schema/workflow/v1.json", status: 307 },
    },
    "/schema/template/v1.json": {
      redirect: { to: "https://app.chainos.run/schema/template/v1.json", status: 307 },
    },
    "/schema/workflow.json": {
      redirect: { to: "https://app.chainos.run/schema/workflow.json", status: 307 },
    },
    "/schema/template.json": {
      redirect: { to: "https://app.chainos.run/schema/template.json", status: 307 },
    },
  },
}));
