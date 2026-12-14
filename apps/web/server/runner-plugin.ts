import { definePlugin } from "hamur/server";

import { startRunner } from "./runner/worker";

export const runnerPlugin = definePlugin(() => {
  startRunner();
});
