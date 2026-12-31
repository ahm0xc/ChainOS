import { createServerFn } from "@tanstack/react-start";

import { requireUser } from "~/lib/auth/session";

import {
  createProjectInput,
  projectIdInput,
  projectSlugInput,
  timeZoneInput,
  updateProjectInput,
} from "./schemas";
import * as service from "./service";

export const listProjects = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.listProjects(user.id);
});

export const getProject = createServerFn({ method: "GET" })
  .validator(projectSlugInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getProjectBySlug(user.id, data.slug);
  });

export const createProject = createServerFn({ method: "POST" })
  .validator(createProjectInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.createProject(user.id, data);
  });

export const updateProject = createServerFn({ method: "POST" })
  .validator(updateProjectInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.updateProject(user.id, data);
  });

export const adoptTimeZone = createServerFn({ method: "POST" })
  .validator(timeZoneInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.adoptTimeZone(user.id, data.timezone);
  });

export const trashProject = createServerFn({ method: "POST" })
  .validator(projectIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.trashProject(user.id, data.projectId);
  });
