import type { JsonValue } from "@repo/engine/graph";
import type { RegisteredNode } from "@repo/engine/registry";
import { pollIntervalOf } from "@repo/engine/schedule";

function intervalLabel(minutes: number) {
  if (minutes === 1) return "every minute";
  if (minutes < 60) return `every ${minutes} minutes`;
  if (minutes === 60) return "every hour";
  if (minutes === 24 * 60) return "once a day";
  return `every ${minutes / 60} hours`;
}

export function PollNote({
  definition,
  config,
}: {
  definition: RegisteredNode;
  config: Record<string, JsonValue>;
}) {
  const minutes = definition.pollMinutes(config);
  if (minutes === null) return null;
  return (
    <span className="text-fg-tertiary text-[12.5px]/[18px] tracking-[-0.005em]">
      Checked {intervalLabel(pollIntervalOf(minutes))} while the workflow is published and turned
      on. Each new item starts one run, and a check that finds nothing starts none. Items that
      arrived before it was turned on are skipped.
    </span>
  );
}
