import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import { updateSettingsInput } from "./schemas";
import * as service from "./service";

export const getSettings = defineHandler({
  method: "GET",
  handler: async () => {
    const user = await requireUser();
    return service.getSettings(user.id);
  },
});

export const updateSettings = defineHandler({
  input: updateSettingsInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.updateSettings(user.id, data);
  },
});
