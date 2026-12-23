import { notFound } from "@tanstack/react-router";
import { and, asc, desc, eq, inArray, lt } from "drizzle-orm";

import { db } from "~/lib/db";
import { template, templateVersion, user } from "~/lib/db/schema";

import { missingNodeTypesOf } from "./compatibility";
import { latestPendingPerTemplate } from "./review-selection";
import type { DecideTemplateReviewInput } from "./schemas";
import { forgetDirectoryIndex } from "./service";

async function approvedVersionsOf(templateIds: string[]) {
  const approved = new Map<string, number>();
  if (templateIds.length === 0) return approved;
  const rows = await db
    .select({ templateId: templateVersion.templateId, version: templateVersion.version })
    .from(templateVersion)
    .where(
      and(
        inArray(templateVersion.templateId, templateIds),
        eq(templateVersion.reviewStatus, "approved"),
      ),
    )
    .orderBy(desc(templateVersion.version));
  for (const row of rows) {
    if (!approved.has(row.templateId)) approved.set(row.templateId, row.version);
  }
  return approved;
}

export async function listTemplateReviews() {
  const rows = await db
    .select({
      versionId: templateVersion.id,
      templateId: templateVersion.templateId,
      version: templateVersion.version,
      name: templateVersion.name,
      summary: templateVersion.summary,
      category: templateVersion.category,
      creatorName: templateVersion.creatorName,
      createdAt: templateVersion.createdAt,
      ownerName: user.name,
      ownerEmail: user.email,
    })
    .from(templateVersion)
    .innerJoin(template, eq(template.id, templateVersion.templateId))
    .innerJoin(user, eq(user.id, template.ownerId))
    .where(and(eq(templateVersion.reviewStatus, "pending"), eq(template.wantsListing, true)))
    .orderBy(asc(templateVersion.createdAt));
  const pending = latestPendingPerTemplate(rows);
  const approved = await approvedVersionsOf(pending.map((row) => row.templateId));
  return pending.map((row) => ({
    versionId: row.versionId,
    version: row.version,
    name: row.name,
    summary: row.summary,
    category: row.category,
    creatorName: row.creatorName,
    ownerName: row.ownerName,
    ownerEmail: row.ownerEmail,
    approvedVersion: approved.get(row.templateId) ?? null,
    createdAt: row.createdAt.getTime(),
  }));
}

export async function getTemplateReview(versionId: string) {
  const [row] = await db
    .select({ version: templateVersion, template, ownerName: user.name, ownerEmail: user.email })
    .from(templateVersion)
    .innerJoin(template, eq(template.id, templateVersion.templateId))
    .innerJoin(user, eq(user.id, template.ownerId))
    .where(eq(templateVersion.id, versionId));
  if (!row) throw notFound();
  const approved = await approvedVersionsOf([row.template.id]);
  return {
    versionId: row.version.id,
    version: row.version.version,
    name: row.version.name,
    summary: row.version.summary,
    description: row.version.description,
    category: row.version.category,
    creatorName: row.version.creatorName,
    graph: row.version.graph,
    requirements: row.version.requirements,
    requirementNotes: row.version.requirementNotes,
    missingNodeTypes: missingNodeTypesOf(row.version.graph, row.version.requirements),
    reviewStatus: row.version.reviewStatus,
    reviewNote: row.version.reviewNote,
    wantsListing: row.template.wantsListing,
    isShared: row.template.isShared,
    ownerName: row.ownerName,
    ownerEmail: row.ownerEmail,
    approvedVersion: approved.get(row.template.id) ?? null,
    createdAt: row.version.createdAt.getTime(),
  };
}

export async function decideTemplateReview(input: DecideTemplateReviewInput) {
  const [row] = await db
    .select({
      id: templateVersion.id,
      templateId: templateVersion.templateId,
      version: templateVersion.version,
    })
    .from(templateVersion)
    .where(eq(templateVersion.id, input.versionId));
  if (!row) throw notFound();
  await db.transaction(async (tx) => {
    const decided = await tx
      .update(templateVersion)
      .set({
        reviewStatus: input.decision,
        reviewNote: input.decision === "rejected" ? input.note : null,
        reviewedAt: new Date(),
        reviewEmailedAt: null,
      })
      .where(and(eq(templateVersion.id, row.id), eq(templateVersion.reviewStatus, "pending")))
      .returning({ id: templateVersion.id });
    if (decided.length === 0) {
      throw new Error("This version is no longer waiting for review.");
    }
    await tx
      .update(templateVersion)
      .set({ reviewStatus: "none" })
      .where(
        and(
          eq(templateVersion.templateId, row.templateId),
          eq(templateVersion.reviewStatus, "pending"),
          lt(templateVersion.version, row.version),
        ),
      );
    if (input.decision !== "approved") return;
    const [listed] = await tx
      .select({ id: templateVersion.id })
      .from(templateVersion)
      .where(
        and(
          eq(templateVersion.templateId, row.templateId),
          eq(templateVersion.reviewStatus, "approved"),
        ),
      )
      .orderBy(desc(templateVersion.version))
      .limit(1);
    await tx
      .update(template)
      .set({ listedVersionId: listed?.id ?? null })
      .where(eq(template.id, row.templateId));
  });
  forgetDirectoryIndex();
  return { decision: input.decision };
}
