import { createServerFn } from "@tanstack/react-start";

import { env } from "~/env";
import { requireUser } from "~/lib/auth/session";
import { listProjects } from "~/lib/projects/service";

import { createApiKeyInput, deleteApiKeyInput } from "./schemas";
import * as service from "./service";

export const getApiKeys = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  const [keys, projects] = await Promise.all([service.listApiKeys(user.id), listProjects(user.id)]);
  return {
    apiUrl: new URL("/api/v1", env.BETTER_AUTH_URL).toString(),
    keys,
    projects: projects.map((project) => ({ id: project.id, name: project.name })),
  };
});

export const createApiKey = createServerFn({ method: "POST" })
  .validator(createApiKeyInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.createApiKey(user.id, data);
  });

export const deleteApiKey = createServerFn({ method: "POST" })
  .validator(deleteApiKeyInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.deleteApiKey(user.id, data.keyId);
  });
