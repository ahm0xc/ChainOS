import { ingestEvents } from "@polar-sh/sdk/2026-10/services/events";
import { asc, inArray } from "drizzle-orm";

import { db } from "~/lib/db";
import { billingUsageEvent } from "~/lib/db/schema";

import { usageEventName } from "./plans";
import { polarClient } from "./polar";

type UsageEventState = {
  timer: ReturnType<typeof setTimeout> | null;
  flushing: boolean;
  flushAgain: boolean;
  failures: number;
};

const batchSize = 100;
const flushDelayMs = 5_000;
const longestBackoffMs = 10 * 60 * 1000;

const holder = globalThis as typeof globalThis & { __chainosUsageEvents?: UsageEventState };

export const usageEventState: UsageEventState = (holder.__chainosUsageEvents ??= {
  timer: null,
  flushing: false,
  flushAgain: false,
  failures: 0,
});

function arm(delayMs: number) {
  if (usageEventState.timer) return;
  usageEventState.timer = setTimeout(() => void flushUsageEvents(), delayMs);
  usageEventState.timer.unref?.();
}

export function kickUsageEvents() {
  if (!polarClient) return;
  arm(flushDelayMs);
}

async function sendBatch() {
  const client = polarClient;
  if (!client) return false;
  const pending = await db
    .select()
    .from(billingUsageEvent)
    .orderBy(asc(billingUsageEvent.createdAt))
    .limit(batchSize);
  if (pending.length === 0) return false;
  await ingestEvents(client)({
    events: pending.map((row) => ({
      name: usageEventName,
      external_customer_id: row.userId,
      external_id: row.runId,
      timestamp: row.createdAt.toISOString(),
    })),
  });
  await db.delete(billingUsageEvent).where(
    inArray(
      billingUsageEvent.runId,
      pending.map((row) => row.runId),
    ),
  );
  return pending.length === batchSize;
}

export async function flushUsageEvents() {
  if (usageEventState.timer) clearTimeout(usageEventState.timer);
  usageEventState.timer = null;
  if (!polarClient) return;
  if (usageEventState.flushing) {
    usageEventState.flushAgain = true;
    return;
  }
  usageEventState.flushing = true;
  try {
    do {
      usageEventState.flushAgain = false;
      while (await sendBatch());
    } while (usageEventState.flushAgain);
    usageEventState.failures = 0;
  } catch (error) {
    usageEventState.failures++;
    const delayMs = Math.min(flushDelayMs * 2 ** usageEventState.failures, longestBackoffMs);
    console.error(
      `Could not send usage events to Polar. Trying again in ${Math.round(delayMs / 1000)} seconds.`,
      error,
    );
    arm(delayMs);
  } finally {
    usageEventState.flushing = false;
  }
}
