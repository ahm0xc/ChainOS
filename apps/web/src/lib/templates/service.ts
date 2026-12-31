import { workflowGraphSchema } from "@repo/engine/graph";
import type { WorkflowGraph } from "@repo/engine/graph";
import { notFound } from "@tanstack/react-router";
import { and, desc, eq, inArray, sql } from "drizzle-orm";

import { ownedProject, ownedWorkflow } from "~/lib/access";
import { billingEnabled } from "~/lib/billing/config";
import { uploadedAvatarUrlOf } from "~/lib/binary-data/avatar-files";
import { decryptSecret } from "~/lib/crypto";
import { db } from "~/lib/db";
import {
  installedPlugin,
  project,
  secret,
  template,
  templateVersion,
  user,
  workflow,
  workflowSnapshot,
} from "~/lib/db/schema";
import type { TemplateReviewStatus } from "~/lib/db/schema";
import { randomToken, uuidv7 } from "~/lib/id";
import { installedPluginOptionsOf } from "~/lib/plugins/service";
import { graphHash } from "~/lib/runner/snapshots";
import { createWorkflow } from "~/lib/workflows/service";

import { assertSupportedTemplate, missingNodeTypesOf } from "./compatibility";
import { publicCreatorName } from "./creator-name";
import { matchesDirectorySearch, pluginIdsOf } from "./directory-search";
import { findLeaks, findTextLeaks } from "./leaks";
import type { TemplateLeak, TemplateTextFields } from "./leaks";
import { templatePayloadOf, workflowFilePayloadOf } from "./payload";
import {
  fromTemplateGraph,
  notesForRequirements,
  prepareImportedTemplate,
  toTemplateGraph,
} from "./sanitize";
import type { TemplateRequirementNotes, TemplateRequirements } from "./sanitize";
import type {
  CreateTemplateInput,
  ExportWorkflowFileInput,
  ImportTemplateInput,
  ImportTemplatePayloadInput,
  ListDirectoryInput,
  UpdateTemplateDetailsInput,
  WorkflowFilePayload,
} from "./schemas";

const emptyNotes: TemplateRequirementNotes = { plugins: {}, secrets: {} };

export const listingOnSelfHostedMessage =
  "Listing in the directory is done from ChainOS Cloud. Download the template file, import it into a Cloud account and submit it there.";

function publishFirst() {
  return new Error("Publish this workflow first. Templates are made from the published version.");
}

async function ownedTemplate(userId: string, templateId: string) {
  const [found] = await db
    .select()
    .from(template)
    .where(and(eq(template.id, templateId), eq(template.ownerId, userId)));
  if (!found) throw notFound();
  return found;
}

async function versionsOf(templateId: string) {
  return db
    .select()
    .from(templateVersion)
    .where(eq(templateVersion.templateId, templateId))
    .orderBy(desc(templateVersion.version));
}

function latestOf<T extends { version: number }>(rows: T[]) {
  return rows[0] ?? null;
}

function latestApprovedOf<T extends { version: number; reviewStatus: TemplateReviewStatus }>(
  rows: T[],
) {
  return rows.find((row) => row.reviewStatus === "approved") ?? null;
}

async function publishedSnapshotOf(workflowId: string, snapshotId: string | null) {
  if (!snapshotId) return null;
  const [published] = await db
    .select({
      hash: workflowSnapshot.hash,
      graph: workflowSnapshot.graph,
    })
    .from(workflowSnapshot)
    .where(and(eq(workflowSnapshot.id, snapshotId), eq(workflowSnapshot.workflowId, workflowId)));
  return published ?? null;
}

function draftMatchesPublished(draft: WorkflowGraph, publishedHash: string) {
  return graphHash(draft) === publishedHash;
}

function decryptedValuesOf(
  secrets: { valueEncrypted: string }[],
  plugins: { valuesEncrypted: string }[],
) {
  const values: string[] = [];
  for (const row of secrets) {
    try {
      values.push(decryptSecret(row.valueEncrypted));
    } catch {
      continue;
    }
  }
  for (const row of plugins) {
    try {
      const parsed = JSON.parse(decryptSecret(row.valuesEncrypted)) as Record<string, unknown>;
      for (const value of Object.values(parsed)) {
        if (typeof value === "string") values.push(value);
      }
    } catch {
      continue;
    }
  }
  return values;
}

function secretCiphertextsOf(projectId: string) {
  return db
    .select({ valueEncrypted: secret.valueEncrypted })
    .from(secret)
    .where(eq(secret.projectId, projectId));
}

async function knownSecretValuesOf(projectId: string) {
  const secrets = await secretCiphertextsOf(projectId);
  const plugins = await db
    .select({ valuesEncrypted: installedPlugin.valuesEncrypted })
    .from(installedPlugin)
    .where(eq(installedPlugin.projectId, projectId));
  return decryptedValuesOf(secrets, plugins);
}

function installsWithCiphertextsOf(projectId: string) {
  return db
    .select({
      id: installedPlugin.id,
      name: installedPlugin.name,
      plugin: installedPlugin.plugin,
      type: installedPlugin.type,
      valuesEncrypted: installedPlugin.valuesEncrypted,
    })
    .from(installedPlugin)
    .where(eq(installedPlugin.projectId, projectId))
    .orderBy(installedPlugin.name);
}

async function templateWithVersionsOf(userId: string, workflowId: string) {
  const rows = await db
    .select({
      id: template.id,
      token: template.token,
      name: template.name,
      summary: template.summary,
      isShared: template.isShared,
      wantsListing: template.wantsListing,
      importCount: template.importCount,
      version: templateVersion.version,
      versionName: templateVersion.name,
      versionSummary: templateVersion.summary,
      reviewStatus: templateVersion.reviewStatus,
      sourceHash: templateVersion.sourceHash,
    })
    .from(template)
    .leftJoin(templateVersion, eq(templateVersion.templateId, template.id))
    .where(and(eq(template.workflowId, workflowId), eq(template.ownerId, userId)))
    .orderBy(desc(templateVersion.version));
  const versions = rows.flatMap((row) =>
    row.version === null || row.reviewStatus === null
      ? []
      : [
          {
            version: row.version,
            name: row.versionName,
            summary: row.versionSummary,
            reviewStatus: row.reviewStatus,
            sourceHash: row.sourceHash,
          },
        ],
  );
  return { row: rows[0] ?? null, versions };
}

function assertNoBlockingLeaks(
  leaks: TemplateLeak[],
  acknowledgeWarnings?: boolean,
  action = "saving this template",
) {
  const secretLeak = leaks.find((leak) => leak.kind === "secret-value");
  if (secretLeak) {
    throw new Error(
      `${secretLeak.nodeKey} still contains a secret value. Remove it before ${action}.`,
    );
  }
  const warning = leaks.find((leak) => leak.kind === "token-pattern");
  if (warning && !acknowledgeWarnings) {
    throw new Error(`${warning.message} Remove it, or confirm you want to continue.`);
  }
}

function textLeaksOf(fields: TemplateTextFields, knownSecretValues: string[]) {
  return findTextLeaks(fields, knownSecretValues);
}

async function knownSecretValuesForTemplate(row: typeof template.$inferSelect) {
  if (!row.workflowId) return [];
  const [found] = await db
    .select({ projectId: workflow.projectId })
    .from(workflow)
    .where(eq(workflow.id, row.workflowId));
  if (!found) return [];
  return knownSecretValuesOf(found.projectId);
}

function detailsOf(version: typeof templateVersion.$inferSelect) {
  return {
    name: version.name,
    summary: version.summary,
    description: version.description,
    category: version.category,
    creatorName: version.creatorName,
    requirementNotes: version.requirementNotes,
  };
}

function detailsAwaitingReviewOf(
  wantsListing: boolean,
  latest: { reviewStatus: TemplateReviewStatus } | null,
  approved: { reviewStatus: TemplateReviewStatus } | null,
) {
  return Boolean(wantsListing && latest?.reviewStatus === "pending" && approved);
}

async function sanitisedPublishedOf(userId: string, workflowId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const published = await publishedSnapshotOf(
    found.workflow.id,
    found.workflow.publishedSnapshotId,
  );
  if (!published) throw publishFirst();
  if (!draftMatchesPublished(found.workflow.draftGraph, published.hash)) throw publishFirst();
  const installs = await installedPluginOptionsOf(found.project.id);
  const sanitised = toTemplateGraph(published.graph, installs);
  const leaks = findLeaks(published.graph, await knownSecretValuesOf(found.project.id));
  return { found, published, sanitised, leaks };
}

async function ownerNameOf(userId: string) {
  const [owner] = await db
    .select({ name: user.name, email: user.email })
    .from(user)
    .where(eq(user.id, userId));
  if (!owner) throw notFound();
  return owner;
}

async function uniqueToken() {
  for (let attempt = 0; attempt < 5; attempt++) {
    const token = randomToken(32);
    const [taken] = await db
      .select({ id: template.id })
      .from(template)
      .where(eq(template.token, token));
    if (!taken) return token;
  }
  throw new Error("Could not create a share link. Try again.");
}

async function publicTemplateOf(
  row: typeof template.$inferSelect,
  version: typeof templateVersion.$inferSelect,
) {
  const details = detailsOf(version);
  return {
    token: row.token,
    name: details.name,
    summary: details.summary,
    description: details.description,
    category: details.category,
    creatorName: details.creatorName,
    creatorId: row.ownerId,
    creatorImage: await creatorImageOf(row.ownerId),
    version: version.version,
    graph: version.graph,
    requirements: version.requirements,
    requirementNotes: details.requirementNotes,
    importCount: row.importCount,
    updatedAt: row.updatedAt.getTime() as number | null,
    isReviewed: version.reviewStatus === "approved",
    missingNodeTypes: missingNodeTypesOf(version.graph, version.requirements),
  };
}

export async function templateStateOf(userId: string, workflowId: string) {
  const found = await ownedWorkflow(userId, workflowId);
  const snapshotId = found.workflow.publishedSnapshotId;
  const [{ row, versions }, published, installs, secrets] = await Promise.all([
    templateWithVersionsOf(userId, found.workflow.id),
    publishedSnapshotOf(found.workflow.id, snapshotId),
    snapshotId ? installsWithCiphertextsOf(found.project.id) : [],
    snapshotId ? secretCiphertextsOf(found.project.id) : [],
  ]);
  const latest = latestOf(versions);
  const approved = latestApprovedOf(versions);
  const publishedClean =
    published !== null && draftMatchesPublished(found.workflow.draftGraph, published.hash);

  let blockedReason: string | null = null;
  if (!published)
    blockedReason = "Publish this workflow first. Templates are made from the published version.";
  else if (!publishedClean)
    blockedReason = "Publish this workflow first. Templates are made from the published version.";
  else if (row && latest && latest.sourceHash === published.hash) {
    blockedReason = "This template already matches the published workflow.";
  }

  const canCreate = Boolean(publishedClean && !row);
  const canUpdate = Boolean(
    publishedClean && row && latest && published && latest.sourceHash !== published.hash,
  );

  let preview: { requirements: TemplateRequirements; leaks: TemplateLeak[] } | null = null;
  if (published) {
    preview = {
      requirements: toTemplateGraph(published.graph, installs).requirements,
      leaks: findLeaks(published.graph, decryptedValuesOf(secrets, installs)),
    };
  }

  return {
    template: row
      ? {
          id: row.id,
          token: row.token,
          name: latest?.name ?? row.name,
          summary: latest?.summary ?? row.summary,
          isShared: row.isShared,
          wantsListing: row.wantsListing,
          importCount: row.importCount,
          latestVersion: latest?.version ?? 0,
          latestReviewStatus: latest?.reviewStatus ?? "none",
          approvedVersion: approved?.version ?? null,
          detailsAwaitingReview: detailsAwaitingReviewOf(row.wantsListing, latest, approved),
        }
      : null,
    canCreate,
    canUpdate,
    blockedReason: canCreate || canUpdate ? null : blockedReason,
    preview,
  };
}

export async function createTemplate(userId: string, input: CreateTemplateInput) {
  const { found, published, sanitised, leaks } = await sanitisedPublishedOf(
    userId,
    input.workflowId,
  );
  const [existing] = await db
    .select({ id: template.id })
    .from(template)
    .where(eq(template.workflowId, found.workflow.id));
  if (existing) throw new Error("This workflow already has a template.");
  const owner = await ownerNameOf(userId);
  const notes = notesForRequirements(input.requirementNotes, sanitised.requirements);
  const details = {
    name: input.name ?? found.workflow.name,
    summary: input.summary,
    description: input.description ?? "",
    category: input.category ?? null,
    creatorName: publicCreatorName(input.creatorName, owner),
    requirementNotes: notes,
  };
  assertNoBlockingLeaks(
    [...leaks, ...textLeaksOf(details, await knownSecretValuesOf(found.project.id))],
    input.acknowledgeWarnings,
  );

  const id = uuidv7();
  const token = await uniqueToken();
  await db.transaction(async (tx) => {
    await tx.insert(template).values({
      id,
      ownerId: userId,
      workflowId: found.workflow.id,
      token,
      ...details,
    });
    await tx.insert(templateVersion).values({
      id: uuidv7(),
      templateId: id,
      version: 1,
      graph: sanitised.graph,
      requirements: sanitised.requirements,
      ...details,
      sourceHash: published.hash,
      reviewStatus: "none",
    });
  });
  return getMyTemplate(userId, id);
}

export async function updateTemplateVersion(
  userId: string,
  templateId: string,
  input: { acknowledgeWarnings?: boolean } = {},
) {
  const row = await ownedTemplate(userId, templateId);
  if (!row.workflowId) {
    throw new Error("The source workflow is gone, so this template cannot be updated.");
  }
  const { found, published, sanitised, leaks } = await sanitisedPublishedOf(userId, row.workflowId);
  const versions = await versionsOf(row.id);
  const latest = latestOf(versions);
  if (latest && latest.sourceHash === published.hash) {
    throw new Error("This template already matches the published workflow.");
  }
  const version = (latest?.version ?? 0) + 1;
  const notes = notesForRequirements(
    latest?.requirementNotes ?? row.requirementNotes,
    sanitised.requirements,
  );
  const details = {
    name: latest?.name ?? row.name,
    summary: latest?.summary ?? row.summary,
    description: latest?.description ?? row.description,
    category: latest?.category ?? row.category,
    creatorName: latest?.creatorName ?? row.creatorName,
    requirementNotes: notes,
  };
  assertNoBlockingLeaks(
    [...leaks, ...textLeaksOf(details, await knownSecretValuesOf(found.project.id))],
    input.acknowledgeWarnings,
  );
  await db.transaction(async (tx) => {
    await tx.insert(templateVersion).values({
      id: uuidv7(),
      templateId: row.id,
      version,
      graph: sanitised.graph,
      requirements: sanitised.requirements,
      ...details,
      sourceHash: published.hash,
      reviewStatus: row.wantsListing ? "pending" : "none",
    });
    await tx
      .update(template)
      .set({ ...details, updatedAt: new Date() })
      .where(eq(template.id, row.id));
  });
  return { version };
}

export async function updateTemplateDetails(
  userId: string,
  templateId: string,
  input: UpdateTemplateDetailsInput,
) {
  const row = await ownedTemplate(userId, templateId);
  const owner = await ownerNameOf(userId);
  const versions = await versionsOf(row.id);
  const latest = latestOf(versions);
  if (!latest) throw new Error("This template has no versions.");
  const notes = input.requirementNotes
    ? notesForRequirements(input.requirementNotes, latest.requirements)
    : latest.requirementNotes;
  const details = {
    name: input.name ?? latest.name,
    summary: input.summary ?? latest.summary,
    description: input.description ?? latest.description,
    category: input.category === undefined ? latest.category : input.category,
    creatorName:
      input.creatorName === undefined
        ? latest.creatorName
        : publicCreatorName(input.creatorName, owner),
    requirementNotes: notes ?? emptyNotes,
  };
  assertNoBlockingLeaks(
    textLeaksOf(details, await knownSecretValuesForTemplate(row)),
    input.acknowledgeWarnings,
  );

  const listedApproved = row.wantsListing && latest.reviewStatus === "approved";
  await db.transaction(async (tx) => {
    await tx
      .update(template)
      .set({ ...details, updatedAt: new Date() })
      .where(eq(template.id, row.id));
    if (listedApproved) {
      await tx.insert(templateVersion).values({
        id: uuidv7(),
        templateId: row.id,
        version: latest.version + 1,
        graph: latest.graph,
        requirements: latest.requirements,
        ...details,
        sourceHash: latest.sourceHash,
        reviewStatus: "pending",
      });
      return;
    }
    const nextStatus =
      row.wantsListing && latest.reviewStatus !== "approved" ? "pending" : latest.reviewStatus;
    await tx
      .update(templateVersion)
      .set({ ...details, reviewStatus: nextStatus })
      .where(eq(templateVersion.id, latest.id));
  });
  return getMyTemplate(userId, row.id);
}

export async function setTemplateShared(userId: string, templateId: string, isShared: boolean) {
  const row = await ownedTemplate(userId, templateId);
  await db.update(template).set({ isShared }).where(eq(template.id, row.id));
  forgetDirectoryIndex();
  return { isShared };
}

export async function regenerateTemplateToken(userId: string, templateId: string) {
  const row = await ownedTemplate(userId, templateId);
  const token = await uniqueToken();
  await db.update(template).set({ token }).where(eq(template.id, row.id));
  forgetDirectoryIndex();
  return { token };
}

export async function deleteTemplate(userId: string, templateId: string) {
  const row = await ownedTemplate(userId, templateId);
  await db.delete(template).where(eq(template.id, row.id));
  forgetDirectoryIndex();
}

export async function setTemplateListing(
  userId: string,
  templateId: string,
  wantsListing: boolean,
) {
  const row = await ownedTemplate(userId, templateId);
  if (wantsListing && !billingEnabled) throw new Error(listingOnSelfHostedMessage);
  const versions = await versionsOf(row.id);
  const latest = latestOf(versions);
  if (wantsListing) {
    if (!latest?.category) throw new Error("Choose a category before listing this template.");
    if (!latest.description.trim()) {
      throw new Error("Add a description before listing this template.");
    }
  }
  await db.transaction(async (tx) => {
    await tx.update(template).set({ wantsListing }).where(eq(template.id, row.id));
    if (
      wantsListing &&
      latest &&
      (latest.reviewStatus === "none" || latest.reviewStatus === "rejected")
    ) {
      await tx
        .update(templateVersion)
        .set({ reviewStatus: "pending" })
        .where(eq(templateVersion.id, latest.id));
    }
    if (!wantsListing) {
      await tx
        .update(templateVersion)
        .set({ reviewStatus: "none" })
        .where(
          and(eq(templateVersion.templateId, row.id), eq(templateVersion.reviewStatus, "pending")),
        );
    }
  });
  forgetDirectoryIndex();
  return { wantsListing };
}

export async function listMyTemplates(userId: string) {
  const rows = await db
    .select()
    .from(template)
    .where(eq(template.ownerId, userId))
    .orderBy(desc(template.updatedAt));
  if (rows.length === 0) return [];
  const versions = await db
    .select()
    .from(templateVersion)
    .where(
      inArray(
        templateVersion.templateId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(desc(templateVersion.version));
  const workflowIds = rows.map((row) => row.workflowId).filter((id): id is string => Boolean(id));
  const sources =
    workflowIds.length === 0
      ? []
      : await db
          .select({
            id: workflow.id,
            name: workflow.name,
            projectSlug: project.slug,
            draftGraph: workflow.draftGraph,
            publishedSnapshotId: workflow.publishedSnapshotId,
            deletedAt: workflow.deletedAt,
            projectDeletedAt: project.deletedAt,
          })
          .from(workflow)
          .innerJoin(project, eq(project.id, workflow.projectId))
          .where(inArray(workflow.id, workflowIds));
  const sourceById = new Map(sources.map((item) => [item.id, item]));
  const publishedIds = sources
    .map((item) => item.publishedSnapshotId)
    .filter((id): id is string => Boolean(id));
  const snapshots =
    publishedIds.length === 0
      ? []
      : await db
          .select({ id: workflowSnapshot.id, hash: workflowSnapshot.hash })
          .from(workflowSnapshot)
          .where(inArray(workflowSnapshot.id, publishedIds));
  const hashBySnapshot = new Map(snapshots.map((item) => [item.id, item.hash]));

  return rows.map((row) => {
    const own = versions.filter((item) => item.templateId === row.id);
    const latest = latestOf(own);
    const approved = latestApprovedOf(own);
    const source = row.workflowId ? sourceById.get(row.workflowId) : undefined;
    const publishedHash = source?.publishedSnapshotId
      ? hashBySnapshot.get(source.publishedSnapshotId)
      : undefined;
    const canUpdate = Boolean(
      source &&
      !source.deletedAt &&
      !source.projectDeletedAt &&
      publishedHash &&
      draftMatchesPublished(source.draftGraph, publishedHash) &&
      latest &&
      latest.sourceHash !== publishedHash,
    );
    return {
      id: row.id,
      token: row.token,
      name: latest?.name ?? row.name,
      summary: latest?.summary ?? row.summary,
      isShared: row.isShared,
      wantsListing: row.wantsListing,
      importCount: row.importCount,
      latestVersion: latest?.version ?? 0,
      latestReviewStatus: latest?.reviewStatus ?? "none",
      latestReviewNote: latest?.reviewNote ?? null,
      approvedVersion: approved?.version ?? null,
      detailsAwaitingReview: detailsAwaitingReviewOf(row.wantsListing, latest, approved),
      workflowId: source ? source.id : null,
      workflowName: source ? source.name : null,
      projectSlug: source ? source.projectSlug : null,
      canUpdate,
      updatedAt: row.updatedAt.getTime(),
    };
  });
}

export async function getMyTemplate(userId: string, templateId: string) {
  const row = await ownedTemplate(userId, templateId);
  const versions = await versionsOf(row.id);
  const latest = latestOf(versions);
  if (!latest) throw new Error("This template has no versions.");
  const approved = latestApprovedOf(versions);
  let source: {
    id: string;
    name: string;
    projectSlug: string;
    draftGraph: WorkflowGraph;
    publishedSnapshotId: string | null;
    deletedAt: Date | null;
    projectDeletedAt: Date | null;
  } | null = null;
  if (row.workflowId) {
    const [found] = await db
      .select({
        id: workflow.id,
        name: workflow.name,
        projectSlug: project.slug,
        draftGraph: workflow.draftGraph,
        publishedSnapshotId: workflow.publishedSnapshotId,
        deletedAt: workflow.deletedAt,
        projectDeletedAt: project.deletedAt,
      })
      .from(workflow)
      .innerJoin(project, eq(project.id, workflow.projectId))
      .where(eq(workflow.id, row.workflowId));
    source = found ?? null;
  }
  const publishedHash = source?.publishedSnapshotId
    ? (await publishedSnapshotOf(source.id, source.publishedSnapshotId))?.hash
    : undefined;
  const canUpdate = Boolean(
    source &&
    !source.deletedAt &&
    !source.projectDeletedAt &&
    publishedHash &&
    draftMatchesPublished(source.draftGraph, publishedHash) &&
    latest.sourceHash !== publishedHash,
  );
  const details = detailsOf(latest);
  return {
    id: row.id,
    token: row.token,
    name: details.name,
    summary: details.summary,
    description: details.description,
    category: details.category,
    creatorName: details.creatorName,
    requirementNotes: details.requirementNotes,
    isShared: row.isShared,
    wantsListing: row.wantsListing,
    importCount: row.importCount,
    workflowId: source?.id ?? null,
    workflowName: source?.name ?? null,
    projectSlug: source?.projectSlug ?? null,
    latestVersion: latest.version,
    latestReviewStatus: latest.reviewStatus,
    latestReviewNote: latest.reviewNote,
    approvedVersion: approved?.version ?? null,
    detailsAwaitingReview: detailsAwaitingReviewOf(row.wantsListing, latest, approved),
    graph: latest.graph,
    requirements: latest.requirements,
    sourceHash: latest.sourceHash,
    canUpdate,
    canListInDirectory: billingEnabled,
    createdAt: row.createdAt.getTime(),
    updatedAt: row.updatedAt.getTime(),
  };
}

export async function getSharedTemplate(token: string) {
  const [row] = await db.select().from(template).where(eq(template.token, token));
  if (!row || !row.isShared) return null;
  const latest = latestOf(await versionsOf(row.id));
  if (!latest) return null;
  return publicTemplateOf(row, latest);
}

async function creatorImageOf(ownerId: string) {
  const [owner] = await db
    .select({ id: user.id, image: user.image })
    .from(user)
    .where(eq(user.id, ownerId));
  return owner ? uploadedAvatarUrlOf(owner) : null;
}

const directoryIndexCacheMs = 30_000;

let directoryIndexCache: {
  expiresAt: number;
  entries: Promise<DirectoryIndexEntry[]>;
} | null = null;

export function forgetDirectoryIndex() {
  directoryIndexCache = null;
}

const listedVersionJoin = and(
  eq(templateVersion.id, template.listedVersionId),
  eq(templateVersion.templateId, template.id),
  eq(templateVersion.reviewStatus, "approved"),
);

function listedFilters() {
  return [eq(template.isShared, true), eq(template.wantsListing, true)];
}

function creatorImagesOf(rows: { ownerId: string; ownerImage: string | null }[]) {
  const images = new Map<string, Promise<string | null>>();
  for (const row of rows) {
    if (!images.has(row.ownerId)) {
      images.set(row.ownerId, uploadedAvatarUrlOf({ id: row.ownerId, image: row.ownerImage }));
    }
  }
  return async (ownerId: string) => (await images.get(ownerId)) ?? null;
}

async function loadDirectoryIndex() {
  const rows = await db
    .select({
      id: template.id,
      token: template.token,
      ownerId: template.ownerId,
      ownerImage: user.image,
      importCount: template.importCount,
      updatedAt: template.updatedAt,
      name: templateVersion.name,
      summary: templateVersion.summary,
      category: templateVersion.category,
      creatorName: templateVersion.creatorName,
      requirements: templateVersion.requirements,
    })
    .from(template)
    .innerJoin(templateVersion, listedVersionJoin)
    .innerJoin(user, eq(user.id, template.ownerId))
    .where(and(...listedFilters()))
    .orderBy(desc(template.id));
  const imageOf = creatorImagesOf(rows);
  return Promise.all(
    rows.map(async (row) => ({
      id: row.id,
      card: {
        token: row.token,
        name: row.name,
        summary: row.summary,
        category: row.category,
        creatorName: row.creatorName,
        creatorId: row.ownerId,
        creatorImage: await imageOf(row.ownerId),
        plugins: pluginIdsOf(row.requirements),
        importCount: row.importCount,
        updatedAt: row.updatedAt.getTime(),
      },
    })),
  );
}

type DirectoryIndexEntry = Awaited<ReturnType<typeof loadDirectoryIndex>>[number];

function directoryIndexEntries() {
  const cached = directoryIndexCache;
  if (cached && cached.expiresAt > Date.now()) return cached.entries;
  const entries = loadDirectoryIndex();
  const entry = { expiresAt: Date.now() + directoryIndexCacheMs, entries };
  directoryIndexCache = entry;
  entries.catch(() => {
    if (directoryIndexCache === entry) directoryIndexCache = null;
  });
  return entries;
}

export async function listDirectoryIndex() {
  return (await directoryIndexEntries()).map((entry) => entry.card);
}

async function directoryListingsOf(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      token: template.token,
      ownerId: template.ownerId,
      ownerImage: user.image,
      importCount: template.importCount,
      updatedAt: template.updatedAt,
      version: templateVersion.version,
      name: templateVersion.name,
      summary: templateVersion.summary,
      description: templateVersion.description,
      category: templateVersion.category,
      creatorName: templateVersion.creatorName,
      requirements: templateVersion.requirements,
      requirementNotes: templateVersion.requirementNotes,
    })
    .from(template)
    .innerJoin(templateVersion, listedVersionJoin)
    .innerJoin(user, eq(user.id, template.ownerId))
    .where(and(...listedFilters(), inArray(template.id, ids)))
    .orderBy(desc(template.id));
  const imageOf = creatorImagesOf(rows);
  return Promise.all(
    rows.map(async (row) => ({
      token: row.token,
      name: row.name,
      summary: row.summary,
      description: row.description,
      category: row.category,
      creatorName: row.creatorName,
      creatorId: row.ownerId,
      creatorImage: await imageOf(row.ownerId),
      version: row.version,
      requirements: row.requirements,
      requirementNotes: row.requirementNotes,
      importCount: row.importCount,
      updatedAt: row.updatedAt.getTime(),
      isReviewed: true,
    })),
  );
}

export async function listDirectory(input: ListDirectoryInput = {}) {
  const limit = input.limit ?? 20;
  const matches = (await directoryIndexEntries()).filter(
    (entry) =>
      (!input.cursor || entry.id < input.cursor) && matchesDirectorySearch(entry.card, input),
  );
  const page = matches.slice(0, limit);
  return {
    items: await directoryListingsOf(page.map((entry) => entry.id)),
    nextCursor: matches.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

export async function getDirectoryTemplate(token: string) {
  const [row] = await db.select().from(template).where(eq(template.token, token));
  if (!row || !row.isShared || !row.wantsListing || !row.listedVersionId) return null;
  const [approved] = await db
    .select()
    .from(templateVersion)
    .where(
      and(
        eq(templateVersion.id, row.listedVersionId),
        eq(templateVersion.templateId, row.id),
        eq(templateVersion.reviewStatus, "approved"),
      ),
    );
  if (!approved) return null;
  return publicTemplateOf(row, approved);
}

async function secretNamesOf(projectId: string) {
  const rows = await db
    .select({ name: secret.name })
    .from(secret)
    .where(eq(secret.projectId, projectId));
  return new Set(rows.map((row) => row.name));
}

function missingPluginsOf(templateGraph: WorkflowGraph, imported: WorkflowGraph) {
  const missing = new Set<string>();
  const importedById = new Map(imported.nodes.map((item) => [item.id, item]));
  for (const node of templateGraph.nodes) {
    const slot = typeof node.config.plugin === "string" ? node.config.plugin : "";
    if (!slot.startsWith("$slot:")) continue;
    const importedNode = importedById.get(node.id);
    const value = importedNode?.config.plugin;
    if (!value) missing.add(slot.slice("$slot:".length));
  }
  return [...missing];
}

async function importSanitisedGraph(
  userId: string,
  input: {
    projectId: string;
    name?: string;
    graph: WorkflowGraph;
    fallbackName: string;
  },
) {
  await ownedProject(userId, input.projectId);
  const prepared = prepareImportedTemplate(workflowGraphSchema.parse(input.graph));
  assertSupportedTemplate(prepared.graph, prepared.requirements);
  const installs = await installedPluginOptionsOf(input.projectId);
  const graph = fromTemplateGraph(prepared.graph, installs);
  const created = await createWorkflow(userId, {
    projectId: input.projectId,
    name: input.name ?? input.fallbackName,
    graph,
  });
  const have = await secretNamesOf(input.projectId);
  return {
    id: created.id,
    projectSlug: created.projectSlug,
    requirements: prepared.requirements,
    missing: {
      plugins: missingPluginsOf(prepared.graph, graph),
      secrets: prepared.requirements.secrets.filter((name) => !have.has(name)),
    },
  };
}

export async function importTemplate(userId: string, input: ImportTemplateInput) {
  const source = input.source ?? "link";
  const loaded =
    source === "directory"
      ? await getDirectoryTemplate(input.token)
      : await getSharedTemplate(input.token);
  if (!loaded) throw new Error("This template is not available.");
  const created = await importSanitisedGraph(userId, {
    projectId: input.projectId,
    name: input.name,
    graph: loaded.graph,
    fallbackName: loaded.name,
  });
  await db
    .update(template)
    .set({ importCount: sql`${template.importCount} + 1` })
    .where(eq(template.token, input.token));
  return created;
}

export async function exportTemplatePayload(userId: string, templateId: string) {
  const details = await getMyTemplate(userId, templateId);
  return templatePayloadOf({
    name: details.name,
    summary: details.summary,
    description: details.description,
    category: details.category,
    creatorName: details.creatorName,
    graph: details.graph,
    requirements: details.requirements,
    requirementNotes: details.requirementNotes,
  });
}

export async function exportWorkflowFile(
  userId: string,
  input: ExportWorkflowFileInput,
): Promise<WorkflowFilePayload> {
  const found = await ownedWorkflow(userId, input.workflowId);
  const draftGraph = found.workflow.draftGraph;
  const installs = await installedPluginOptionsOf(found.project.id);
  const sanitised = toTemplateGraph(draftGraph, installs);
  const knownSecretValues = await knownSecretValuesOf(found.project.id);
  assertNoBlockingLeaks(
    [
      ...findLeaks(draftGraph, knownSecretValues),
      ...textLeaksOf({ name: found.workflow.name }, knownSecretValues),
    ],
    input.acknowledgeWarnings,
    "exporting this workflow",
  );
  return workflowFilePayloadOf({
    name: found.workflow.name,
    graph: sanitised.graph,
    requirements: sanitised.requirements,
  });
}

export async function importTemplatePayload(userId: string, input: ImportTemplatePayloadInput) {
  return importSanitisedGraph(userId, {
    projectId: input.projectId,
    name: input.name,
    graph: input.payload.graph,
    fallbackName: input.payload.name,
  });
}

export async function previewTemplateTextLeaks(
  userId: string,
  input: { workflowId?: string; templateId?: string } & TemplateTextFields,
) {
  if (input.workflowId) {
    const found = await ownedWorkflow(userId, input.workflowId);
    return textLeaksOf(input, await knownSecretValuesOf(found.project.id));
  }
  if (input.templateId) {
    const row = await ownedTemplate(userId, input.templateId);
    return textLeaksOf(input, await knownSecretValuesForTemplate(row));
  }
  throw new Error("Choose a workflow or a template to check.");
}

export async function addTemplateVersionAfterPublish(
  userId: string,
  workflowId: string,
  acknowledgeWarnings?: boolean,
) {
  const [row] = await db
    .select({ id: template.id })
    .from(template)
    .where(and(eq(template.workflowId, workflowId), eq(template.ownerId, userId)));
  if (!row) return null;
  const result = await updateTemplateVersion(userId, row.id, { acknowledgeWarnings });
  return result.version;
}
