import { eq } from "drizzle-orm";

import { defaultSettings } from "#shared/settings/limits.ts";
import type { Settings } from "#shared/settings/limits.ts";

import { db } from "../db/index";
import { userSettings } from "../db/schema";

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
