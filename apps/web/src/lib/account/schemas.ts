import { z } from "zod";

export const passwordLimits = { min: 8, max: 128 };

const newPassword = z
  .string()
  .min(passwordLimits.min, `Use at least ${passwordLimits.min} characters.`)
  .max(passwordLimits.max, `Use at most ${passwordLimits.max} characters.`);

export const updateNameInput = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(80, "Use at most 80 characters."),
});

export const changeEmailInput = z.object({
  email: z.email("Enter a valid email address.").trim().toLowerCase(),
  password: z.string().optional(),
});

export const changePasswordInput = z.object({
  currentPassword: z.string().min(1, "Enter your current password."),
  newPassword,
});

export const setPasswordInput = z.object({ newPassword });

export const socialProviderInput = z.object({ provider: z.enum(["github", "google"]) });

export const revokeSessionInput = z.object({ sessionId: z.string().min(1) });

export type SocialProvider = z.infer<typeof socialProviderInput>["provider"];
export type ChangeEmailInput = z.infer<typeof changeEmailInput>;
export type ChangePasswordInput = z.infer<typeof changePasswordInput>;
