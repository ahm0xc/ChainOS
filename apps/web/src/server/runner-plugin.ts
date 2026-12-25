import { definePlugin } from "nitro";
import { fetchViteEnv } from "nitro/vite/runtime";

import { startRunnerPath } from "./start-runner-path";

// Nitro bundles this file apart from the app, so importing the runner here would load a second
// copy of the engine and every plugin. The app starts its own copy when it gets this request.
export default definePlugin(() => {
  void fetchViteEnv("ssr", new URL(startRunnerPath, "http://localhost")).catch((error: unknown) => {
    console.error("Could not start the run worker", error);
    if (!import.meta.dev) process.exit(1);
  });
});
