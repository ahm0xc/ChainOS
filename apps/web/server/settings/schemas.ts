import { z } from "zod";

import { settingLimits } from "#shared/settings/limits.ts";
import type { SettingName } from "#shared/settings/limits.ts";

function bounded(name: SettingName) {
  return z.number().int().min(settingLimits[name].min).max(settingLimits[name].max);
}

export const updateSettingsInput = z.object({
  runRetentionDays: bounded("runRetentionDays"),
  maxRunsPerWorkflow: bounded("maxRunsPerWorkflow"),
  stepPayloadLimitKb: bounded("stepPayloadLimitKb"),
  trashRetentionDays: bounded("trashRetentionDays"),
});

export const patchSettingsInput = updateSettingsInput.partial();

export type UpdateSettingsInput = z.infer<typeof updateSettingsInput>;
export type PatchSettingsInput = z.infer<typeof patchSettingsInput>;
