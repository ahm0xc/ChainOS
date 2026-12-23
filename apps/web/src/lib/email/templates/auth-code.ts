import type { EmailMessage } from "../client";
import { emailLayout } from "./layout";

const purposes = {
  "sign-in": "sign in to ChainOS",
  "email-verification": "verify your email for ChainOS",
  "forget-password": "reset your ChainOS password",
  "change-email": "change your ChainOS email",
} as const;

export type AuthCodePurpose = keyof typeof purposes;

export function authCodeEmail({
  otp,
  type,
  expiresInSeconds,
}: {
  otp: string;
  type: AuthCodePurpose;
  expiresInSeconds: number;
}): EmailMessage {
  const purpose = purposes[type];
  const note = `It expires in ${expiresInSeconds / 60} minutes. If you didn’t ask for it, you can ignore this email.`;
  return {
    subject: `${otp} is your ChainOS code`,
    text: `Use this code to ${purpose}: ${otp}\n\n${note}`,
    html: emailLayout(
      `<p>Use this code to ${purpose}:</p><p style="font-size:28px;font-weight:600;letter-spacing:6px">${otp}</p><p style="color:#666">${note}</p>`,
    ),
  };
}
