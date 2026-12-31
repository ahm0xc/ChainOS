import { eq } from "drizzle-orm";

import { db } from "~/lib/db";
import { failureIncident, userSettings } from "~/lib/db/schema";
import { emailEnabled } from "~/lib/email/client";

import { settingLimits } from "./limits";
import type { SettingName, Settings } from "./limits";
import { failureEmailsOf, settingsOf } from "./queries";
import type { PatchSettingsInput, UpdateSettingsInput } from "./schemas";

const settingNames = Object.keys(settingLimits) as SettingName[];

function limitsOf(input: UpdateSettingsInput): Settings {
  return Object.fromEntries(settingNames.map((name) => [name, input[name]])) as Settings;
}

export function getSettings(userId: string) {
  return settingsOf(userId);
}

export async function updateSettings(userId: string, input: UpdateSettingsInput) {
  const limits = limitsOf(input);
  await db
    .insert(userSettings)
    .values({ userId, ...limits })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { ...limits, updatedAt: new Date() },
    });
  return limits;
}

export async function getFailureEmails(userId: string) {
  return { enabled: await failureEmailsOf(userId), emailEnabled };
}

export async function setFailureEmails(userId: string, enabled: boolean) {
  const save = db
    .insert(userSettings)
    .values({ userId, failureEmails: enabled })
    .onConflictDoUpdate({
      target: userSettings.userId,
      set: { failureEmails: enabled, updatedAt: new Date() },
    });
  if (enabled) await save;
  else await db.batch([save, db.delete(failureIncident).where(eq(failureIncident.userId, userId))]);
  return { enabled, emailEnabled };
}

export async function getAccountSettings(userId: string) {
  const [settings, failureEmails] = await Promise.all([
    settingsOf(userId),
    failureEmailsOf(userId),
  ]);
  return { ...settings, failureEmails, emailEnabled };
}

export async function patchSettings(userId: string, input: PatchSettingsInput) {
  const { failureEmails, ...limits } = input;
  if (Object.values(limits).some((value) => value !== undefined)) {
    const current = await settingsOf(userId);
    await updateSettings(userId, { ...current, ...limits });
  }
  if (failureEmails !== undefined) await setFailureEmails(userId, failureEmails);
  return getAccountSettings(userId);
}
