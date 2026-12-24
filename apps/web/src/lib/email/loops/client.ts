import { LoopsClient } from "loops";

import { env } from "~/env";

import type { EmailProvider } from "../client";

export function createLoopsProvider(): EmailProvider | undefined {
  const { LOOPS_API_KEY: apiKey, LOOPS_TRANSACTIONAL_ID: transactionalId } = env;
  if (!apiKey || !transactionalId) return undefined;
  const loops = new LoopsClient(apiKey);
  return {
    async send(to, { subject, text }) {
      try {
        await loops.sendTransactionalEmail({
          transactionalId,
          email: to,
          dataVariables: { subject, body: text },
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(`Loops could not send "${subject}": ${reason}`, { cause: error });
      }
    },
  };
}
