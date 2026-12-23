import { z } from "zod";

import { templatePayloadSchema, templateRequirementsSchema } from "./schemas";

const directoryListItemSchema = z.object({
  token: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
  summary: z.string().min(1).max(160),
  description: z.string().max(20_000),
  category: z.string().nullable(),
  creatorName: z.string().min(1).max(80),
  creatorId: z.string().min(1).max(128).optional(),
  creatorImage: z.string().max(2_000).nullish(),
  version: z.number().int().positive(),
  requirements: templateRequirementsSchema,
  requirementNotes: z.object({
    plugins: z.record(z.string(), z.string()),
    secrets: z.record(z.string(), z.string()),
  }),
  importCount: z.number().int().nonnegative(),
  updatedAt: z.number(),
  isReviewed: z.boolean(),
});

export const directoryListResponseSchema = z.object({
  items: z.array(directoryListItemSchema),
  nextCursor: z.string().nullable(),
});

const directoryCardSchema = z.object({
  token: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
  summary: z.string().min(1).max(160),
  category: z.string().nullable(),
  creatorName: z.string().min(1).max(80),
  creatorId: z.string().min(1).max(128),
  creatorImage: z.string().max(2_000).nullable(),
  plugins: z.array(z.string().min(1).max(64)),
  importCount: z.number().int().nonnegative(),
  updatedAt: z.number(),
});

export const directoryIndexResponseSchema = z.object({
  items: z.array(directoryCardSchema),
});

export const directoryPayloadResponseSchema = templatePayloadSchema.extend({
  creatorId: z.string().min(1).max(128).optional(),
  creatorImage: z.string().max(2_000).nullish(),
  updatedAt: z.number().nullish(),
  version: z.number().int().positive(),
  importCount: z.number().int().nonnegative(),
  isReviewed: z.boolean(),
});

export type DirectoryListResponse = z.infer<typeof directoryListResponseSchema>;
export type DirectoryCard = z.infer<typeof directoryCardSchema>;
export type DirectoryPayloadResponse = z.infer<typeof directoryPayloadResponseSchema>;

export function parseDirectoryListResponse(value: unknown) {
  return directoryListResponseSchema.parse(value);
}

export function parseDirectoryIndexResponse(value: unknown) {
  return directoryIndexResponseSchema.parse(value);
}

export function parseDirectoryPayloadResponse(value: unknown) {
  return directoryPayloadResponseSchema.parse(value);
}
