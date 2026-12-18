import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  define: { __CHAINOS_VERSION__: JSON.stringify(process.env.CHAINOS_VERSION ?? "dev") },
  server: {
    allowedHosts: ["5bdf-103-151-75-240.ngrok-free.app"],
  },
  plugins: [
    devtools(),
    nitro({
      plugins: ["./src/server/runner-plugin.ts"],
      rollupConfig: { external: [/^@sentry\//] },
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
});

export default config;
