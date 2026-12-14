import { db } from "~/lib/db";
import { userSettings } from "~/lib/db/schema";

import { settingsOf } from "./queries";
import type { PatchSettingsInput, UpdateSettingsInput } from "./schemas";

export function getSettings(userId: string) {
  return settingsOf(userId);
}

export async function updateSettings(userId: string, input: UpdateSettingsInput) {
  await db
    .insert(userSettings)
    .values({ userId, ...input })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { ...input, updatedAt: new Date() },
    });
  return input;
}

export async function patchSettings(userId: string, input: PatchSettingsInput) {
  const current = await settingsOf(userId);
  return updateSettings(userId, { ...current, ...input });
}
