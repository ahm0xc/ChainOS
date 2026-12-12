import { and, eq, isNull } from "drizzle-orm";

import { db } from "~/lib/db";
import { project } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { slugify } from "~/lib/slug";

export async function availableSlug(ownerId: string, name: string, exceptId?: string) {
  const base = slugify(name);
  const taken = await db
    .select({ id: project.id, slug: project.slug })
    .from(project)
    .where(and(eq(project.ownerId, ownerId), isNull(project.deletedAt)));
  const slugs = new Set(taken.filter((row) => row.id !== exceptId).map((row) => row.slug));
  if (!slugs.has(base)) return base;
  let suffix = 2;
  while (slugs.has(`${base}-${suffix}`)) suffix++;
  return `${base}-${suffix}`;
}

export async function ensureDefaultProject(ownerId: string) {
  const [existing] = await db
    .select({ id: project.id })
    .from(project)
    .where(and(eq(project.ownerId, ownerId), isNull(project.deletedAt)))
    .limit(1);
  if (existing) return;
  await db
    .insert(project)
    .values({ id: uuidv7(), ownerId, name: "Personal", slug: "personal" })
    .onConflictDoNothing();
}
