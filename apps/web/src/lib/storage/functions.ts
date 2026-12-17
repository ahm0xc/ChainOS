import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { listStorageInput, setStorageValueInput, storageKeyInput } from "./schemas";
import * as service from "./service";

export const listStorageEntries = createServerFn({ method: "GET" })
  .validator(listStorageInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listStorageEntries(user.id, data.projectId);
  });

export const setStorageEntry = createServerFn({ method: "POST" })
  .validator(setStorageValueInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.setStorageValue(user.id, data);
  });

export const deleteStorageEntry = createServerFn({ method: "POST" })
  .validator(storageKeyInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.deleteStorageEntry(user.id, data.projectId, data.key);
  });

export const getStorageEntry = createServerFn({ method: "GET" })
  .validator(storageKeyInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getStorageValue(user.id, data.projectId, data.key);
  });
