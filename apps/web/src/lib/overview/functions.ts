import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import * as service from "./service";

export const getOverviewPage = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.getOverviewPage(user.id);
});
