import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import { managedClientKeys } from "./managed-clients";
import { beginPluginOAuth, oauthRedirectUri } from "./oauth";
import {
  createPluginInput,
  deletePluginInput,
  listPluginsInput,
  pluginSettingsInput,
  renamePluginInput,
  startPluginOAuthInput,
  testPluginInput,
  updatePluginInput,
} from "./schemas";
import * as service from "./service";

export const listPlugins = createServerFn({ method: "GET" })
  .validator(listPluginsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.listPlugins(user.id, data.projectId);
  });

export const createPlugin = createServerFn({ method: "POST" })
  .validator(createPluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.createPlugin(user.id, data);
  });

export const renamePlugin = createServerFn({ method: "POST" })
  .validator(renamePluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.renamePlugin(user.id, data);
  });

export const getPluginSettings = createServerFn({ method: "GET" })
  .validator(pluginSettingsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.pluginSettingsOf(user.id, data.installedPluginId);
  });

export const updatePlugin = createServerFn({ method: "POST" })
  .validator(updatePluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.updatePlugin(user.id, { ...data, keepSavedSecrets: true });
  });

export const deletePlugin = createServerFn({ method: "POST" })
  .validator(deletePluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.deletePlugin(user.id, data.installedPluginId);
  });

export const testPlugin = createServerFn({ method: "POST" })
  .validator(testPluginInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.testPlugin(user.id, data);
  });

export const startPluginOAuth = createServerFn({ method: "POST" })
  .validator(startPluginOAuthInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return beginPluginOAuth(user.id, data);
  });

export const getPluginRedirectUri = createServerFn({ method: "GET" }).handler(async () => {
  await requireUser();
  return oauthRedirectUri();
});

export const getManagedClients = createServerFn({ method: "GET" }).handler(async () => {
  await requireUser();
  return managedClientKeys();
});
