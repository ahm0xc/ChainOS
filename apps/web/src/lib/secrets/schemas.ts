import { z } from "zod";

export const secretNamePattern = /^[A-Z_][A-Z0-9_]*$/;

export const secretNameSchema = z.string().trim().min(1).max(64).regex(secretNamePattern);

export const listSecretsInput = z.object({ projectId: z.string() });

export const setSecretInput = z.object({
  projectId: z.string(),
  name: secretNameSchema,
  value: z.string().min(1).max(8192),
});

export const setSecretsInput = z.object({
  projectId: z.string(),
  secrets: z
    .array(z.object({ name: secretNameSchema, value: z.string().min(1).max(8192) }))
    .min(1)
    .max(200),
});

export const deleteSecretInput = z.object({ secretId: z.string() });

export const revealSecretInput = z.object({ secretId: z.string() });

export const updateSecretInput = z.object({
  secretId: z.string(),
  value: z.string().min(1).max(8192),
});

export type SetSecretInput = z.infer<typeof setSecretInput>;
export type SetSecretsInput = z.infer<typeof setSecretsInput>;
export type UpdateSecretInput = z.infer<typeof updateSecretInput>;
