import { z } from "zod";

import { settingLimits } from "./limits";
import type { SettingName } from "./limits";

function bounded(name: SettingName) {
  return z.number().int().min(settingLimits[name].min).max(settingLimits[name].max);
}

export const updateSettingsInput = z.object({
  runRetentionDays: bounded("runRetentionDays"),
  maxRunsPerWorkflow: bounded("maxRunsPerWorkflow"),
  stepPayloadLimitKb: bounded("stepPayloadLimitKb"),
  trashRetentionDays: bounded("trashRetentionDays"),
});

export const patchSettingsInput = updateSettingsInput.partial().extend({
  failureEmails: z
    .boolean()
    .optional()
    .describe("Email the owner when a workflow started by a trigger fails."),
});

export const setFailureEmailsInput = z.object({ enabled: z.boolean() });

export type UpdateSettingsInput = z.infer<typeof updateSettingsInput>;
export type PatchSettingsInput = z.infer<typeof patchSettingsInput>;
