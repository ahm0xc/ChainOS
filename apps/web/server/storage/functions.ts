import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import { listStorageInput, storageKeyInput } from "./schemas";
import * as service from "./service";

export const listStorageEntries = defineHandler({
  method: "GET",
  input: listStorageInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.listStorageEntries(user.id, data.projectId);
  },
});

export const deleteStorageEntry = defineHandler({
  input: storageKeyInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.deleteStorageEntry(user.id, data.projectId, data.key);
  },
});
