import { notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";

import { requireAdmin, requireUser } from "~/lib/auth/session";

import * as directory from "./directory";
import * as review from "./review";
import {
  createTemplateInput,
  decideTemplateReviewInput,
  exportWorkflowFileInput,
  importTemplateInput,
  importTemplatePayloadInput,
  setTemplateListingInput,
  setTemplateSharedInput,
  templateIdInput,
  previewTemplateTextLeaksInput,
  templateTokenInput,
  templateViewInput,
  templateVersionIdInput,
  updateTemplateDetailsInput,
  updateTemplateVersionInput,
  workflowIdInput,
} from "./schemas";
import * as service from "./service";

export const templateStateOf = createServerFn({ method: "GET" })
  .validator(workflowIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.templateStateOf(user.id, data.workflowId);
  });

export const createTemplate = createServerFn({ method: "POST" })
  .validator(createTemplateInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.createTemplate(user.id, data);
  });

export const updateTemplateVersion = createServerFn({ method: "POST" })
  .validator(updateTemplateVersionInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.updateTemplateVersion(user.id, data.templateId, {
      acknowledgeWarnings: data.acknowledgeWarnings,
    });
  });

export const updateTemplateDetails = createServerFn({ method: "POST" })
  .validator(updateTemplateDetailsInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    const { templateId, ...details } = data;
    return service.updateTemplateDetails(user.id, templateId, details);
  });

export const previewTemplateTextLeaks = createServerFn({ method: "POST" })
  .validator(previewTemplateTextLeaksInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.previewTemplateTextLeaks(user.id, data);
  });

export const setTemplateShared = createServerFn({ method: "POST" })
  .validator(setTemplateSharedInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.setTemplateShared(user.id, data.templateId, data.isShared);
  });

export const regenerateTemplateToken = createServerFn({ method: "POST" })
  .validator(templateIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.regenerateTemplateToken(user.id, data.templateId);
  });

export const deleteTemplate = createServerFn({ method: "POST" })
  .validator(templateIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    await service.deleteTemplate(user.id, data.templateId);
  });

export const setTemplateListing = createServerFn({ method: "POST" })
  .validator(setTemplateListingInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.setTemplateListing(user.id, data.templateId, data.wantsListing);
  });

export const listMyTemplates = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return service.listMyTemplates(user.id);
});

export const getMyTemplate = createServerFn({ method: "GET" })
  .validator(templateIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.getMyTemplate(user.id, data.templateId);
  });

export const getSharedTemplate = createServerFn({ method: "GET" })
  .validator(templateTokenInput)
  .handler(async ({ data }) => {
    const found = await service.getSharedTemplate(data.token);
    if (!found) throw notFound();
    return found;
  });

export const getDirectoryIndex = createServerFn({ method: "GET" }).handler(async () =>
  directory.directoryIndex(),
);

export const getDirectoryTemplate = createServerFn({ method: "GET" })
  .validator(templateTokenInput)
  .handler(async ({ data }) => {
    const found = await directory.loadDirectoryTemplate(data.token);
    if (!found) throw notFound();
    return found;
  });

export const getTemplateView = createServerFn({ method: "GET" })
  .validator(templateViewInput)
  .handler(async ({ data }) => {
    const found = await directory.loadTemplateView(data.token, data.prefer);
    if (!found) throw notFound();
    return found;
  });

export const importTemplate = createServerFn({ method: "POST" })
  .validator(importTemplateInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    if (data.source === "directory") return directory.importDirectoryTemplate(user.id, data);
    return service.importTemplate(user.id, data);
  });

export const exportTemplatePayload = createServerFn({ method: "GET" })
  .validator(templateIdInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.exportTemplatePayload(user.id, data.templateId);
  });

export const exportWorkflowFile = createServerFn({ method: "POST" })
  .validator(exportWorkflowFileInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.exportWorkflowFile(user.id, data);
  });

export const importTemplatePayload = createServerFn({ method: "POST" })
  .validator(importTemplatePayloadInput)
  .handler(async ({ data }) => {
    const user = await requireUser();
    return service.importTemplatePayload(user.id, data);
  });

export const listTemplateReviews = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdmin();
  return review.listTemplateReviews();
});

export const getTemplateReview = createServerFn({ method: "GET" })
  .validator(templateVersionIdInput)
  .handler(async ({ data }) => {
    await requireAdmin();
    return review.getTemplateReview(data.versionId);
  });

export const decideTemplateReview = createServerFn({ method: "POST" })
  .validator(decideTemplateReviewInput)
  .handler(async ({ data }) => {
    await requireAdmin();
    return review.decideTemplateReview(data);
  });
