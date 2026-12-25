import { createHash } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db } from "~/lib/db";
import { storageEntry } from "~/lib/db/schema";

export const deliveryLifetimeMs = 24 * 60 * 60_000;
export const maxRememberedDeliveries = 1000;

type Delivery = [hash: string, expiresAt: number];

function hashOf(dedupeKey: string) {
  return createHash("sha256").update(dedupeKey).digest("base64url").slice(0, 22);
}

// Kept as one storage entry per trigger, so what a project holds grows with its triggers and not
// with the deliveries they receive.
function changeDeliveries(
  projectId: string,
  triggerId: string,
  change: (seen: Delivery[]) => Delivery[] | null,
) {
  const key = `webhook-deliveries:${triggerId}`;
  return db.transaction(
    async (tx) => {
      const [entry] = await tx
        .select({ value: storageEntry.value })
        .from(storageEntry)
        .where(and(eq(storageEntry.projectId, projectId), eq(storageEntry.key, key)));
      const now = Date.now();
      const seen = Array.isArray(entry?.value) ? (entry.value as Delivery[]) : [];
      const next = change(seen.filter(([, expiresAt]) => expiresAt > now));
      if (!next) return false;
      const value = next.slice(-maxRememberedDeliveries);
      await tx
        .insert(storageEntry)
        .values({ projectId, key, value })
        .onConflictDoUpdate({
          target: [storageEntry.projectId, storageEntry.key],
          set: { value, updatedAt: new Date() },
        });
      return true;
    },
    { behavior: "immediate" },
  );
}

export function claimDelivery(projectId: string, triggerId: string, dedupeKey: string) {
  const hash = hashOf(dedupeKey);
  return changeDeliveries(projectId, triggerId, (seen) =>
    seen.some(([item]) => item === hash)
      ? null
      : [...seen, [hash, Date.now() + deliveryLifetimeMs]],
  );
}

export async function releaseDelivery(projectId: string, triggerId: string, dedupeKey: string) {
  const hash = hashOf(dedupeKey);
  await changeDeliveries(projectId, triggerId, (seen) => seen.filter(([item]) => item !== hash));
}
