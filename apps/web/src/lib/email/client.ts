import { Resend } from "resend";

import { env } from "~/env";

const resend = env.RESEND_API_KEY ? new Resend(env.RESEND_API_KEY) : undefined;

export const emailEnabled = Boolean(resend && env.RESEND_FROM);

export type EmailMessage = { subject: string; text: string; html: string };

export async function sendEmail(to: string, message: EmailMessage) {
  if (!resend || !env.RESEND_FROM) throw new Error("Email is not configured.");
  const { error } = await resend.emails.send({ from: env.RESEND_FROM, to, ...message });
  if (error) throw new Error(`Resend could not send "${message.subject}": ${error.message}`);
}
