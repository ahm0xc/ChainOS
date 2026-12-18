import type { models } from "@polar-sh/sdk/2026-10";
import { ingestEvents } from "@polar-sh/sdk/2026-10/services/events";

import { usageEventName } from "./plans";
import { polarClient } from "./polar";

type PendingEvent = {
  event: models.EventCreateExternalCustomer;
  retried: boolean;
};

type UsageEventState = {
  buffer: PendingEvent[];
  timer: ReturnType<typeof setTimeout> | null;
  flushing: boolean;
};

const batchSize = 100;
const flushDelayMs = 5_000;
const maxBuffered = 10_000;

const holder = globalThis as typeof globalThis & { __chainosUsageEvents?: UsageEventState };

export const usageEventState: UsageEventState = (holder.__chainosUsageEvents ??= {
  buffer: [],
  timer: null,
  flushing: false,
});

function trimBuffer() {
  const excess = usageEventState.buffer.length - maxBuffered;
  if (excess <= 0) return;
  usageEventState.buffer.splice(0, excess);
  console.warn(`Dropped ${excess} usage events because the buffer for Polar is full.`);
}

function armFlush() {
  if (usageEventState.timer) return;
  usageEventState.timer = setTimeout(() => void flushUsageEvents(), flushDelayMs);
  usageEventState.timer.unref?.();
}

export function queueUsageEvent(userId: string, runId: string) {
  if (!polarClient) return;
  usageEventState.buffer.push({
    event: {
      name: usageEventName,
      external_customer_id: userId,
      external_id: runId,
      timestamp: new Date().toISOString(),
    },
    retried: false,
  });
  trimBuffer();
  if (usageEventState.buffer.length >= batchSize) void flushUsageEvents();
  else armFlush();
}

export async function flushUsageEvents() {
  if (usageEventState.timer) clearTimeout(usageEventState.timer);
  usageEventState.timer = null;
  if (!polarClient || usageEventState.flushing) return;
  usageEventState.flushing = true;
  try {
    while (usageEventState.buffer.length > 0) {
      const batch = usageEventState.buffer.splice(0, batchSize);
      try {
        await ingestEvents(polarClient)({ events: batch.map((pending) => pending.event) });
      } catch (error) {
        const retry = batch.filter((pending) => !pending.retried);
        const dropped = batch.length - retry.length;
        console.error(
          `Could not send ${batch.length} usage events to Polar.${dropped > 0 ? ` ${dropped} of them already failed once and were dropped.` : ""}`,
          error,
        );
        usageEventState.buffer.unshift(...retry.map((pending) => ({ ...pending, retried: true })));
        trimBuffer();
        break;
      }
    }
  } finally {
    usageEventState.flushing = false;
  }
  if (usageEventState.buffer.length > 0) armFlush();
}
