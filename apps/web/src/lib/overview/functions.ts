import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import * as service from "./service";

export const getOverview = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.getOverview(user.id);
});
