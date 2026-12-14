import { defineHandler } from "hamur/server";

import { requireUser } from "../auth/session";
import {
  createProjectInput,
  projectIdInput,
  projectSlugInput,
  updateProjectInput,
} from "./schemas";
import * as service from "./service";

export const listProjects = defineHandler({
  method: "GET",
  handler: async () => {
    const user = await requireUser();
    return service.listProjects(user.id);
  },
});

export const getProject = defineHandler({
  method: "GET",
  input: projectSlugInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.getProjectBySlug(user.id, data.slug);
  },
});

export const createProject = defineHandler({
  input: createProjectInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.createProject(user.id, data);
  },
});

export const updateProject = defineHandler({
  input: updateProjectInput,
  handler: async (data) => {
    const user = await requireUser();
    return service.updateProject(user.id, data);
  },
});

export const trashProject = defineHandler({
  input: projectIdInput,
  handler: async (data) => {
    const user = await requireUser();
    await service.trashProject(user.id, data.projectId);
  },
});
