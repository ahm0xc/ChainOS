import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { updateSettingsInput } from "./schemas";
import * as service from "./service";

export const getSettings = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.getSettings(user.id);
});

export const updateSettings = createServerFn({ method: "POST" })
  .validator(updateSettingsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.updateSettings(user.id, data);
  });
