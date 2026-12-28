import { z } from "zod";

import type { McpScope } from "~/lib/mcp/scopes";

export const apiKeyScopes = [
  "chainos:read",
  "chainos:write",
  "chainos:run",
] as const satisfies readonly McpScope[];

export type ApiKeyScope = (typeof apiKeyScopes)[number];

export const requiredApiKeyScope: ApiKeyScope = "chainos:read";

export const apiKeyPrefix = "chn_";
export const maxApiKeysPerUser = 50;
export const maxApiKeyProjects = 100;

export const apiKeyNameSchema = z.string().trim().min(1).max(60);

export const createApiKeyInput = z.object({
  name: apiKeyNameSchema,
  scopes: z
    .array(z.enum(apiKeyScopes))
    .refine(
      (scopes) => scopes.includes(requiredApiKeyScope),
      "Every key needs the read permission.",
    ),
  projectIds: z.array(z.string().min(1)).min(1).max(maxApiKeyProjects).nullable(),
  expiresAt: z.number().int().nullable(),
});

export const deleteApiKeyInput = z.object({ keyId: z.string().min(1) });

export type CreateApiKeyInput = z.infer<typeof createApiKeyInput>;
