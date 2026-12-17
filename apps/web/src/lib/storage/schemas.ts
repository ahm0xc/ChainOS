import { jsonSchema } from "@repo/engine/graph";
import { z } from "zod";

export const maxStoredValueBytes = 256 * 1024;

export const maxStorageKeyLength = 200;

export const storageKeySchema = z.string().min(1).max(maxStorageKeyLength);

export const listStorageInput = z.object({ projectId: z.string() });

export const storageKeyInput = z.object({ projectId: z.string(), key: z.string() });

export const setStorageValueInput = z.object({
  projectId: z.string(),
  key: storageKeySchema,
  value: jsonSchema,
});

export type SetStorageValueInput = z.infer<typeof setStorageValueInput>;
