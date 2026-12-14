import tailwind from "@hamur/tailwind";
import { defineConfig } from "hamur";

import { themeInitScript } from "./shared/theme.ts";

export default defineConfig({
  framework: "react",
  preset: "node",
  modules: [tailwind],
  experimental: { reactCompiler: true },
  server: { maxBodySize: 10 * 1024 * 1024 },
  app: {
    head: {
      title: "Chainos",
      htmlAttrs: { lang: "en", class: "dark" },
      link: [{ rel: "icon", type: "image/x-icon", href: "/favicon.ico" }],
      script: [{ innerHTML: themeInitScript }],
    },
  },
});
