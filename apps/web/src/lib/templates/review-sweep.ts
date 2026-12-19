import { and, eq, inArray, isNull } from "drizzle-orm";

import { billingEnabled } from "~/lib/billing/config";
import { db } from "~/lib/db";
import { template, templateVersion, user } from "~/lib/db/schema";
import { emailEnabled, sendEmail } from "~/lib/email/client";
import { templateReviewEmail } from "~/lib/email/templates/template-review";
import { runnerState } from "~/lib/runner/state";

import { versionsAwaitingReviewEmail } from "./review-selection";

const fewMinutes = 5 * 60 * 1000;

export async function sweepTemplateReviews() {
  const rows = await db
    .select({
      id: templateVersion.id,
      version: templateVersion.version,
      reviewStatus: templateVersion.reviewStatus,
      reviewNote: templateVersion.reviewNote,
      reviewEmailedAt: templateVersion.reviewEmailedAt,
      reviewedAt: templateVersion.reviewedAt,
      templateName: templateVersion.name,
      ownerEmail: user.email,
    })
    .from(templateVersion)
    .innerJoin(template, eq(template.id, templateVersion.templateId))
    .innerJoin(user, eq(user.id, template.ownerId))
    .where(
      and(
        inArray(templateVersion.reviewStatus, ["approved", "rejected"]),
        isNull(templateVersion.reviewEmailedAt),
      ),
    );

  for (const row of versionsAwaitingReviewEmail(rows)) {
    try {
      if (!row.reviewedAt) {
        await db
          .update(templateVersion)
          .set({ reviewedAt: new Date() })
          .where(eq(templateVersion.id, row.id));
      }
      if (!emailEnabled) continue;
      await sendEmail(
        row.ownerEmail,
        templateReviewEmail({
          templateName: row.templateName,
          version: row.version,
          status: row.reviewStatus === "approved" ? "approved" : "rejected",
          reviewNote: row.reviewNote,
        }),
      );
      await db
        .update(templateVersion)
        .set({ reviewEmailedAt: new Date() })
        .where(eq(templateVersion.id, row.id));
    } catch (error) {
      console.error(
        `Could not email the review of ${row.templateName} version ${row.version}. ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}

export function startTemplateReviewSweep() {
  if (!billingEnabled) return;
  if (runnerState.reviewSweepTimer) return;
  const tick = () => {
    void sweepTemplateReviews().catch((error: unknown) => {
      console.error("Template review sweep failed", error);
    });
  };
  runnerState.reviewSweepTimer = setInterval(tick, fewMinutes);
  runnerState.reviewSweepTimer.unref?.();
  tick();
}
