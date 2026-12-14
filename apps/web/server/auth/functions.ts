import { defineHandler } from "hamur/server";

import { socialProviders } from "./index";
import { currentSession } from "./session";

export const getSession = defineHandler({
  method: "GET",
  handler: () => currentSession(),
});

export const getSocialProviders = defineHandler({
  method: "GET",
  handler: () => socialProviders,
});
