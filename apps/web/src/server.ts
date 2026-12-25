import type { ServerEntry } from "@tanstack/react-start/server-entry";

import { startRunner } from "~/lib/runner/worker";
import { startRunnerPath } from "~/server/start-runner-path";

// The page handler brings React and the router with it, so it waits for the first real request.
const entry: ServerEntry = {
  async fetch(request, options) {
    if (new URL(request.url).pathname === startRunnerPath) {
      startRunner();
      return new Response(null, { status: 204 });
    }
    const { default: handler } = await import("@tanstack/react-start/server-entry");
    return handler.fetch(request, options);
  },
};

export default entry;
