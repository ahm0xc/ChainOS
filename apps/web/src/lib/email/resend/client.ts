import { Resend } from "resend";

import { env } from "~/env";

import type { EmailProvider } from "../client";

export function createResendProvider(): EmailProvider | undefined {
  const { RESEND_API_KEY: apiKey, RESEND_FROM: from } = env;
  if (!apiKey || !from) return undefined;
  const resend = new Resend(apiKey);
  return {
    async send(to, message) {
      const { error } = await resend.emails.send({ from, to, ...message });
      if (error) throw new Error(`Resend could not send "${message.subject}": ${error.message}`);
    },
  };
}
