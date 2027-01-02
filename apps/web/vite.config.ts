import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import { devtools } from "@tanstack/devtools-vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact, { reactCompilerPreset } from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

// Every signed-in page sits inside these two layouts. Split out, the code they share with
// the pages became about sixty small files that each page had to request on its own.
const unsplitRoutes = ["/(app)", "/(app)/_shell"];

const staticFileCache = "public, max-age=604800";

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
      routeRules: {
        "/images/**": { headers: { "cache-control": staticFileCache } },
        "/plugin-icons/**": { headers: { "cache-control": staticFileCache } },
        "/agent-icons/**": { headers: { "cache-control": staticFileCache } },
      },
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
          splitBehavior: ({ routeId }) => (unsplitRoutes.includes(routeId) ? [] : undefined),
        },
      },
    }),
    viteReact(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
});

export default config;
