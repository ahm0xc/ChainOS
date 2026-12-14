import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import { beginPluginOAuth, oauthRedirectUri } from "./oauth";
import {
  createPluginInput,
  deletePluginInput,
  listPluginsInput,
  renamePluginInput,
  startPluginOAuthInput,
  testPluginInput,
} from "./schemas";
import * as service from "./service";

export const listPlugins = defineHandler({
  method: "GET",
  input: listPluginsInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.listPlugins(user.id, data.projectId);
  },
});

export const createPlugin = defineHandler({
  input: createPluginInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.createPlugin(user.id, data);
  },
});

export const renamePlugin = defineHandler({
  input: renamePluginInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.renamePlugin(user.id, data);
  },
});

export const deletePlugin = defineHandler({
  input: deletePluginInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.deletePlugin(user.id, data.installedPluginId);
  },
});

export const testPlugin = defineHandler({
  input: testPluginInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.testPlugin(user.id, data);
  },
});

export const startPluginOAuth = defineHandler({
  input: startPluginOAuthInput,
  handler: async (data) => {
    const user = await requireUser();
    return beginPluginOAuth(user.id, data);
  },
});

export const getPluginRedirectUri = defineHandler({
  method: "GET",
  handler: async () => {
    await requireUser();
    return oauthRedirectUri();
  },
});
