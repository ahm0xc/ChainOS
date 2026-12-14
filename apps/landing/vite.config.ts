import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

import { createLandingEnv } from "./env.ts";

export default defineConfig(({ mode }) => {
  const { DOCS_URL } = createLandingEnv(loadEnv(mode, process.cwd(), ""));
  const proxy = { "/docs": { target: DOCS_URL, changeOrigin: true } };

  return {
    plugins: [
      tanstackRouter(),
      tailwindcss(),
      react(),
      babel({ presets: [reactCompilerPreset()] }),
    ],
    build: { assetsDir: "build" },
    server: { proxy },
    preview: { proxy },
  };
});
