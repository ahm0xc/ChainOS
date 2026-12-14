import tailwind from "@hamur/tailwind";
import type { BunPlugin } from "bun";
import { defineConfig } from "hamur";

import { themeInitScript } from "./shared/theme.ts";

// recharts' CommonJS build breaks the split server bundle ("Assignment to constant variable").
const rechartsEsm: BunPlugin = {
  name: "recharts-esm",
  setup(build) {
    build.onResolve({ filter: /^recharts$/ }, () => ({
      path: Bun.resolveSync("recharts/es6/index.js", import.meta.dir),
    }));
  },
};

export default defineConfig({
  framework: "react",
  preset: "node",
  modules: [tailwind],
  experimental: { reactCompiler: true },
  build: { external: ["@libsql/client"], plugins: [rechartsEsm] },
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
