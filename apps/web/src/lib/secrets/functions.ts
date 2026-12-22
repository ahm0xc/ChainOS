import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { deleteSecretInput, listSecretsInput, setSecretInput, setSecretsInput } from "./schemas";
import * as service from "./service";

export { secretNamePattern } from "./schemas";

export const listSecrets = createServerFn({ method: "GET" })
  .validator(listSecretsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listSecrets(user.id, data.projectId);
  });

export const setSecret = createServerFn({ method: "POST" })
  .validator(setSecretInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.setSecret(user.id, data);
  });

export const setSecrets = createServerFn({ method: "POST" })
  .validator(setSecretsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.setSecrets(user.id, data);
  });

export const deleteSecret = createServerFn({ method: "POST" })
  .validator(deleteSecretInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.deleteSecret(user.id, data.secretId);
  });
