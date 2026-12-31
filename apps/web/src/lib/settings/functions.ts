import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { setFailureEmailsInput, updateSettingsInput } from "./schemas";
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

export const getFailureEmails = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.getFailureEmails(user.id);
});

export const setFailureEmails = createServerFn({ method: "POST" })
  .validator(setFailureEmailsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.setFailureEmails(user.id, data.enabled);
  });
