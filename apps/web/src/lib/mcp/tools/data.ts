import { jsonSchema } from "@repo/engine/graph";
import { z } from "zod";

import { resolveProject } from "~/lib/mcp/context";
import { defineTool } from "~/lib/mcp/define-tool";
import { secretNameSchema } from "~/lib/secrets/schemas";
import * as secrets from "~/lib/secrets/service";
import { storageKeySchema } from "~/lib/storage/schemas";
import * as storage from "~/lib/storage/service";

import { destructive, idempotent, projectRef, readOnly } from "./shared";

export const dataTools = [
  defineTool({
    name: "list_secrets",
    title: "List secrets",
    description:
      "List the secret names in a project. Values are never shown. Workflows read them as {{ secrets.NAME }}.",
    scope: "chainos:read",
    input: z.object({ project: projectRef }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const rows = await secrets.listSecrets(context.userId, found.id);
      return { secrets: rows.map((row) => ({ name: row.name, updatedAt: row.updatedAt })) };
    },
  }),
  defineTool({
    name: "set_secret",
    title: "Set a secret",
    description:
      "Add a secret to a project, or replace its value. Names use capital letters, digits and underscores. The value is stored encrypted and cannot be read back.",
    scope: "chainos:secrets",
    input: z.object({
      project: projectRef,
      name: secretNameSchema,
      value: z.string().min(1).max(8192),
    }),
    annotations: idempotent,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      await secrets.setSecret(context.userId, {
        projectId: found.id,
        name: args.name,
        value: args.value,
      });
      return { saved: true, name: args.name };
    },
  }),
  defineTool({
    name: "set_secrets",
    title: "Set several secrets",
    description:
      "Add up to 200 secrets to a project in one call, replacing the value of any that already exist. All are saved or none are. The values are stored encrypted and cannot be read back.",
    scope: "chainos:secrets",
    input: z.object({
      project: projectRef,
      secrets: z
        .array(z.object({ name: secretNameSchema, value: z.string().min(1).max(8192) }))
        .min(1)
        .max(200),
    }),
    annotations: idempotent,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      await secrets.setSecrets(context.userId, { projectId: found.id, secrets: args.secrets });
      return { saved: true, names: args.secrets.map((secret) => secret.name) };
    },
  }),
  defineTool({
    name: "delete_secret",
    title: "Delete a secret",
    description:
      "Delete a secret from a project. Workflows that read it will fail until it is set again.",
    scope: "chainos:secrets",
    input: z.object({ project: projectRef, name: secretNameSchema }),
    annotations: destructive,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      await secrets.deleteSecretByName(context.userId, found.id, args.name);
      return { deleted: true, name: args.name };
    },
  }),
  defineTool({
    name: "list_storage",
    title: "List stored values",
    description:
      "List keys kept by Storage nodes in a project, with a short preview of each value. Filter by key prefix and page with the cursor.",
    scope: "chainos:read",
    input: z.object({
      project: projectRef,
      prefix: z.string().optional(),
      cursor: z.string().optional(),
      limit: z.number().int().min(1).max(200).default(50),
    }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      return storage.listStorageKeys(context.userId, {
        projectId: found.id,
        prefix: args.prefix,
        cursor: args.cursor,
        limit: args.limit,
      });
    },
  }),
  defineTool({
    name: "get_storage_value",
    title: "Read a stored value",
    description: "Read the full value stored under a key in a project.",
    scope: "chainos:read",
    input: z.object({ project: projectRef, key: storageKeySchema }),
    annotations: readOnly,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      const entry = await storage.getStorageValue(context.userId, found.id, args.key);
      return entry ?? { key: args.key, exists: false };
    },
  }),
  defineTool({
    name: "set_storage_value",
    title: "Store a value",
    description:
      "Store any JSON value under a key in a project, replacing what was there. Storage nodes in workflows read it. At most 256 KB.",
    scope: "chainos:write",
    input: z.object({ project: projectRef, key: storageKeySchema, value: jsonSchema }),
    annotations: idempotent,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      await storage.setStorageValue(context.userId, {
        projectId: found.id,
        key: args.key,
        value: args.value,
      });
      return { saved: true, key: args.key };
    },
  }),
  defineTool({
    name: "delete_storage_key",
    title: "Delete a stored value",
    description: "Delete the value stored under a key in a project.",
    scope: "chainos:write",
    input: z.object({ project: projectRef, key: storageKeySchema }),
    annotations: destructive,
    run: async (context, args) => {
      const found = await resolveProject(context.userId, args.project);
      await storage.deleteStorageEntry(context.userId, found.id, args.key);
      return { deleted: true, key: args.key };
    },
  }),
];
