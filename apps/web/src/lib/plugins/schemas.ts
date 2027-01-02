import { z } from "zod";

export const pluginNameSchema = z.string().trim().min(1).max(80);

const valuesSchema = z.record(z.string().max(64), z.string().max(8192));

export const listPluginsInput = z.object({ projectId: z.string() });

export const createPluginInput = z.object({
  projectId: z.string(),
  plugin: z.string().min(1).max(64),
  type: z.string().min(1).max(64),
  name: pluginNameSchema,
  values: valuesSchema,
});

export const renamePluginInput = z.object({
  installedPluginId: z.string(),
  name: pluginNameSchema,
});

export const updatePluginInput = z.object({
  installedPluginId: z.string(),
  name: pluginNameSchema.optional(),
  values: valuesSchema.optional(),
  keepSavedSecrets: z.boolean().optional(),
});

const customScopesSchema = z.string().max(4096).optional();

export const startPluginOAuthInput = z.union([
  z.object({
    projectId: z.string(),
    plugin: z.string().min(1).max(64),
    type: z.string().min(1).max(64),
    name: pluginNameSchema,
    values: valuesSchema.optional(),
    importFrom: z.string().optional(),
    useManagedClient: z.boolean().optional(),
    customScopes: customScopesSchema,
    returnTo: z.string().max(2048).optional(),
  }),
  z.object({
    installedPluginId: z.string(),
    customScopes: customScopesSchema,
    returnTo: z.string().max(2048).optional(),
  }),
]);

export const deletePluginInput = z.object({ installedPluginId: z.string() });

export const pluginSettingsInput = z.object({ installedPluginId: z.string() });

export const testPluginInput = z.union([
  z.object({ installedPluginId: z.string(), values: valuesSchema.optional() }),
  z.object({
    projectId: z.string(),
    plugin: z.string().min(1).max(64),
    type: z.string().min(1).max(64),
    values: valuesSchema,
  }),
]);

export type StartPluginOAuthInput = z.infer<typeof startPluginOAuthInput>;
export type CreatePluginInput = z.infer<typeof createPluginInput>;
export type RenamePluginInput = z.infer<typeof renamePluginInput>;
export type UpdatePluginInput = z.infer<typeof updatePluginInput>;
export type TestPluginInput = z.infer<typeof testPluginInput>;
