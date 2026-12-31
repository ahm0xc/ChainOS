import { eq } from "drizzle-orm";

import { db } from "~/lib/db";
import { userSettings } from "~/lib/db/schema";

import { defaultSettings } from "./limits";
import type { Settings } from "./limits";

export async function settingsOf(userId: string): Promise<Settings> {
  const [row] = await db.select().from(userSettings).where(eq(userSettings.userId, userId));
  if (!row) return defaultSettings;
  return {
    runRetentionDays: row.runRetentionDays,
    maxRunsPerWorkflow: row.maxRunsPerWorkflow,
    stepPayloadLimitKb: row.stepPayloadLimitKb,
    trashRetentionDays: row.trashRetentionDays,
  };
}

export async function failureEmailsOf(userId: string) {
  const [row] = await db
    .select({ enabled: userSettings.failureEmails })
    .from(userSettings)
    .where(eq(userSettings.userId, userId));
  return row?.enabled ?? true;
}
