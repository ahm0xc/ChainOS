import { createLoopsProvider } from "./loops/client";
import { createResendProvider } from "./resend/client";

export type EmailMessage = { subject: string; text: string; html: string };

export type EmailProvider = {
  send: (to: string, message: EmailMessage) => Promise<void>;
};

const provider = createLoopsProvider() ?? createResendProvider();

export const emailEnabled = Boolean(provider);

export async function sendEmail(to: string, message: EmailMessage) {
  if (!provider) throw new Error("Email is not configured.");
  await provider.send(to, message);
}
