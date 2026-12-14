import { defineHandler } from "hamur/server";

import { auth } from "../auth/index";

export const authRoute = defineHandler({
  route: "/api/auth/**:path",
  method: "*",
  raw: true,
  handler: (_, { event }) => auth.handler(event.request),
});
