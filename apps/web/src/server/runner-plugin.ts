import { definePlugin } from "nitro";

import { startRunner } from "~/lib/runner/worker";

export default definePlugin(() => {
  startRunner();
});
