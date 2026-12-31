import { isTimeZone } from "@repo/engine/schedule";
import { z } from "zod";

import { slugMaxLength, slugPattern } from "~/lib/slug";

export const projectNameSchema = z.string().trim().min(1).max(60);

export const projectSlugSchema = z.string().trim().min(1).max(slugMaxLength).regex(slugPattern);

export const timeZoneSchema = z
  .string()
  .trim()
  .refine(isTimeZone, "Use an IANA time zone name such as Europe/Berlin.");

export const createProjectInput = z.object({
  name: projectNameSchema,
  timezone: timeZoneSchema.optional(),
});

export const updateProjectInput = z.object({
  projectId: z.string(),
  name: projectNameSchema,
  slug: projectSlugSchema,
  timezone: timeZoneSchema.optional(),
});

export const timeZoneInput = z.object({ timezone: timeZoneSchema });

export const projectIdInput = z.object({ projectId: z.string() });

export const projectSlugInput = z.object({ slug: z.string() });

export type CreateProjectInput = z.infer<typeof createProjectInput>;
export type UpdateProjectInput = z.infer<typeof updateProjectInput>;
