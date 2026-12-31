import { and, count, desc, eq, isNull } from "drizzle-orm";

import { ownedProject, ownedProjectBySlug } from "~/lib/access";
import { db } from "~/lib/db";
import { project, workflow } from "~/lib/db/schema";
import { uuidv7 } from "~/lib/id";
import { syncPluginWebhooksOfProject } from "~/lib/runner/plugin-webhooks";
import { syncSchedulesOfProject } from "~/lib/runner/schedules";

import { availableSlug, ensureDefaultProject } from "./default-project";
import type { CreateProjectInput, UpdateProjectInput } from "./schemas";

export function timeZoneOf(found: { timezone: string | null }) {
  return found.timezone ?? "UTC";
}

function projectsOf(userId: string) {
  return db
    .select({
      id: project.id,
      name: project.name,
      slug: project.slug,
      timezone: project.timezone,
      createdAt: project.createdAt,
      workflowCount: count(workflow.id),
    })
    .from(project)
    .leftJoin(workflow, and(eq(workflow.projectId, project.id), isNull(workflow.deletedAt)))
    .where(and(eq(project.ownerId, userId), isNull(project.deletedAt)))
    .groupBy(project.id)
    .orderBy(desc(project.createdAt));
}

export async function listProjects(userId: string) {
  const projects = await projectsOf(userId);
  if (projects.length > 0) return projects;
  await ensureDefaultProject(userId);
  return projectsOf(userId);
}

export async function getProjectBySlug(userId: string, slug: string) {
  const found = await ownedProjectBySlug(userId, slug);
  return { id: found.id, name: found.name, slug: found.slug, timezone: timeZoneOf(found) };
}

export async function createProject(userId: string, input: CreateProjectInput) {
  const slug = await availableSlug(userId, input.name);
  const id = uuidv7();
  const timezone = input.timezone ?? null;
  await db.insert(project).values({ id, ownerId: userId, name: input.name, slug, timezone });
  return { id, name: input.name, slug, timezone: timeZoneOf({ timezone }) };
}

export async function updateProject(userId: string, input: UpdateProjectInput) {
  const current = await ownedProject(userId, input.projectId);
  if (input.slug !== current.slug) {
    const free = await availableSlug(userId, input.slug, current.id);
    if (free !== input.slug) {
      throw new Error(`Another project already uses the address ${input.slug}.`);
    }
  }
  const timezone = input.timezone ?? current.timezone;
  await db
    .update(project)
    .set(
      input.timezone !== undefined
        ? { name: input.name, slug: input.slug, timezone: input.timezone }
        : { name: input.name, slug: input.slug },
    )
    .where(eq(project.id, current.id));
  return {
    id: current.id,
    name: input.name,
    slug: input.slug,
    timezone: timeZoneOf({ timezone }),
  };
}

export async function adoptTimeZone(userId: string, timezone: string) {
  await db
    .update(project)
    .set({ timezone })
    .where(and(eq(project.ownerId, userId), isNull(project.timezone)));
}

export async function trashProject(userId: string, projectId: string) {
  const current = await ownedProject(userId, projectId);
  const [remaining] = await db
    .select({ total: count() })
    .from(project)
    .where(and(eq(project.ownerId, userId), isNull(project.deletedAt)));
  if ((remaining?.total ?? 0) <= 1) {
    throw new Error(
      "You need at least one project. Create another before moving this one to the trash.",
    );
  }
  await db.update(project).set({ deletedAt: new Date() }).where(eq(project.id, current.id));
  await db.update(workflow).set({ isActive: false }).where(eq(workflow.projectId, current.id));
  await syncSchedulesOfProject(current.id);
  await syncPluginWebhooksOfProject(current.id);
}
