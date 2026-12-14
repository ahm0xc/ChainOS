export const settingLimits = {
  runRetentionDays: { min: 1, max: 90, fallback: 14 },
  maxRunsPerWorkflow: { min: 10, max: 5000, fallback: 500 },
  stepPayloadLimitKb: { min: 4, max: 1024, fallback: 64 },
  trashRetentionDays: { min: 1, max: 90, fallback: 30 },
} as const;

export type SettingName = keyof typeof settingLimits;

export type Settings = Record<SettingName, number>;

export const defaultSettings: Settings = {
  runRetentionDays: settingLimits.runRetentionDays.fallback,
  maxRunsPerWorkflow: settingLimits.maxRunsPerWorkflow.fallback,
  stepPayloadLimitKb: settingLimits.stepPayloadLimitKb.fallback,
  trashRetentionDays: settingLimits.trashRetentionDays.fallback,
};
