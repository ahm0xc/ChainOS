import { beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { and, count, eq, gt, sql } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { smallestUuidv7At, uuidv7 } = await import("~/lib/id");
const { idLeadMargin, runCountsSince } = await import("./service");

const owner = `overview-${uuidv7()}`;
const projectId = uuidv7();
const workflowId = uuidv7();
const snapshotId = uuidv7();
const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
const edge = since.getTime();

function idMadeAt(time: number) {
  return `${smallestUuidv7At(time).slice(0, 13)}${uuidv7().slice(13)}`;
}

// Each run is [when its id was made, when its row was written], both relative to the window's start.
const runsWithinMargin: [number, number][] = [
  [-idLeadMargin, -idLeadMargin],
  [-1, -1],
  [0, 0],
  [1, 1],
  [2, 2],
  [-1, 1],
  [-60_000, 1],
  [1 - idLeadMargin, 1],
  [-idLeadMargin, 1],
  [-idLeadMargin, idLeadMargin],
  [5000, 1],
  [idLeadMargin, idLeadMargin],
];
const runsBeyondMargin: [number, number][] = [
  [-idLeadMargin - 1, 1],
  [-2 * idLeadMargin, 60_000],
];

async function addRuns(offsets: [number, number][]) {
  await db.insert(schema.run).values(
    offsets.map(([made, written], index) => ({
      id: idMadeAt(edge + made),
      workflowId,
      projectId,
      snapshotId,
      trigger: "manual" as const,
      triggerNodeId: "start",
      status: index % 2 === 0 ? ("error" as const) : ("success" as const),
      createdAt: new Date(edge + written),
    })),
  );
}

function countsByCreatedAtAlone() {
  return db
    .select({
      total: count(),
      failed: sql<number>`coalesce(sum(${schema.run.status} = 'error'), 0)`,
    })
    .from(schema.run)
    .where(and(eq(schema.run.projectId, projectId), gt(schema.run.createdAt, since)));
}

beforeAll(async () => {
  await applyMigrations();
  const graph = { nodes: [], edges: [] };
  await db.insert(schema.user).values({ id: owner, name: owner, email: `${owner}@example.com` });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: owner, name: "Edge", slug: "edge" });
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Counted", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: "hash", graph });
  await addRuns(runsWithinMargin);
});

test("runs near the start of the window are counted as they were by created_at alone", async () => {
  const [expected] = await countsByCreatedAtAlone();
  const [counted] = await runCountsSince(owner, since);
  const inWindow = runsWithinMargin.filter(([, written]) => written > 0);
  expect(expected?.total).toBe(inWindow.length);
  expect(counted).toEqual(expected);
});

test("a run whose id was made more than the margin before its row was written is left out", async () => {
  const [before] = await runCountsSince(owner, since);
  await addRuns(runsBeyondMargin);
  const [byCreatedAt] = await countsByCreatedAtAlone();
  const [after] = await runCountsSince(owner, since);
  expect(after).toEqual(before);
  expect(byCreatedAt?.total).toBe((before?.total ?? 0) + runsBeyondMargin.length);
});
