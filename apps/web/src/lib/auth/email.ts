import { emailEnabled, sendEmail } from "~/lib/email/client";
import { authCodeEmail } from "~/lib/email/templates/auth-code";
import type { AuthCodePurpose } from "~/lib/email/templates/auth-code";

export const otpExpiresInSeconds = 300;

export const emailOtpEnabled = emailEnabled;

export async function sendAuthCode({
  email,
  otp,
  type,
}: {
  email: string;
  otp: string;
  type: AuthCodePurpose;
}) {
  await sendEmail(email, authCodeEmail({ otp, type, expiresInSeconds: otpExpiresInSeconds }));
}
