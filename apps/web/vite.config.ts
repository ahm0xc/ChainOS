import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  server: { allowedHosts: true },
  define: { __CHAINOS_VERSION__: JSON.stringify(process.env.CHAINOS_VERSION ?? "dev") },
  plugins: [
    devtools(),
    nitro({
      plugins: ["./src/server/runner-plugin.ts"],
      rollupConfig: { external: [/^@sentry\//] },
      compressPublicAssets: true,
      minify: true,
    }),
    tailwindcss(),
    // Page skeletons share code with their pages. Splitting them out together keeps
    // that code, and the plugin registry it imports, out of the first download.
    tanstackStart({
      router: {
        codeSplittingOptions: {
          defaultBehavior: [
            ["component", "pendingComponent"],
            ["errorComponent"],
            ["notFoundComponent"],
          ],
        },
      },
    }),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
});

export default config;
