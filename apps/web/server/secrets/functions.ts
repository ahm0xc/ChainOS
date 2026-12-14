import { defineHandler } from "hamur/server";

import { deleteSecretInput, listSecretsInput, setSecretInput } from "#shared/secrets/schemas.ts";

import { requireUser } from "../auth/session";
import * as service from "./service";

export const listSecrets = defineHandler({
  method: "GET",
  input: listSecretsInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.listSecrets(user.id, data.projectId);
  },
});

export const setSecret = defineHandler({
  input: setSecretInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.setSecret(user.id, data);
  },
});

export const deleteSecret = defineHandler({
  input: deleteSecretInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.deleteSecret(user.id, data.secretId);
  },
});
