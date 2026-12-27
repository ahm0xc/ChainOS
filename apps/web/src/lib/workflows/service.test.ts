import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

import "~/lib/runner/test-database";

const { eq, sql } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { graphHash } = await import("~/lib/runner/snapshots");
const { createWorkflow, getWorkflow, listWorkflows, publishWorkflow, saveDraft } =
  await import("./service");

const owner = `workflows-${uuidv7()}`;
const heavyOwner = `workflows-${uuidv7()}`;
const projectId = uuidv7();
const projectSize = 40;

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function graphOf(...nodes: GraphNode[]): WorkflowGraph {
  return { nodes, edges: [] };
}

function heavyGraph(label: string): WorkflowGraph {
  return graphOf(
    node("start", "manual_trigger"),
    ...Array.from({ length: 9 }, (_, index) =>
      node(`step_${index}`, "set", { label, text: "x".repeat(1000) }),
    ),
  );
}

function bytesOf(value: unknown) {
  if (typeof value === "string") return Buffer.byteLength(value);
  if (typeof value === "number" || typeof value === "bigint") return 8;
  if (value instanceof ArrayBuffer || ArrayBuffer.isView(value)) return value.byteLength;
  return 0;
}

async function bytesReadBy(read: () => Promise<unknown>) {
  const client = db.$client;
  const execute = client.execute;
  let bytes = 0;
  client.execute = (async (...args: Parameters<typeof execute>) => {
    const result = await execute(...args);
    for (const row of result.rows) {
      for (const value of Object.values(row)) bytes += bytesOf(value);
    }
    return result;
  }) as typeof execute;
  try {
    await read();
  } finally {
    client.execute = execute;
  }
  return bytes;
}

async function seedHeavyProject(name: string) {
  const id = uuidv7();
  await db
    .insert(schema.project)
    .values({ id, ownerId: heavyOwner, name, slug: `heavy-${id.slice(-12)}` });
  const workflows = Array.from({ length: projectSize }, (_, index) => {
    const published = heavyGraph(`${name} ${index}`);
    return {
      id: uuidv7(),
      snapshotId: uuidv7(),
      published,
      isPublished: index >= 2,
      draft: index >= 2 && index < 6 ? heavyGraph(`${name} ${index} edited`) : published,
    };
  });
  await db.insert(schema.workflow).values(
    workflows.map((item, index) => ({
      id: item.id,
      projectId: id,
      name: `${name} ${index}`,
      draftGraph: item.draft,
    })),
  );
  const publishedWorkflows = workflows.filter((item) => item.isPublished);
  await db.insert(schema.workflowSnapshot).values(
    publishedWorkflows.map((item) => ({
      id: item.snapshotId,
      workflowId: item.id,
      hash: graphHash(item.published),
      graph: item.published,
      version: 1,
    })),
  );
  for (const item of publishedWorkflows) {
    await db
      .update(schema.workflow)
      .set({ publishedSnapshotId: item.snapshotId })
      .where(eq(schema.workflow.id, item.id));
  }
  return workflows;
}

async function createIn(name: string, graph: WorkflowGraph) {
  const created = await createWorkflow(owner, { projectId, name, graph });
  return created.id;
}

async function listed(workflowId: string) {
  const rows = await listWorkflows(owner);
  return rows.find((row) => row.id === workflowId)!;
}

beforeAll(async () => {
  await applyMigrations();
  for (const id of [owner, heavyOwner]) {
    await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com` });
  }
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: owner, name: "Workflows", slug: `workflows-${projectId}` });
});

describe("hasUnpublishedChanges", () => {
  test("a workflow that was never published has none", async () => {
    const id = await createIn("Never published", graphOf(node("start", "manual_trigger")));
    const row = await listed(id);
    expect(row.isPublished).toBe(false);
    expect(row.hasUnpublishedChanges).toBe(false);
  });

  test("a workflow that was just published has none", async () => {
    const id = await createIn("Published", graphOf(node("start", "manual_trigger")));
    await publishWorkflow(owner, id);
    const row = await listed(id);
    expect(row.isPublished).toBe(true);
    expect(row.hasUnpublishedChanges).toBe(false);
  });

  test("a workflow that was edited after publishing has some", async () => {
    const id = await createIn("Edited", graphOf(node("start", "manual_trigger")));
    await publishWorkflow(owner, id);
    await saveDraft(owner, {
      workflowId: id,
      revision: 0,
      graph: graphOf(node("start", "manual_trigger"), node("next", "set")),
    });
    expect((await listed(id)).hasUnpublishedChanges).toBe(true);
  });

  test("a draft stored differently but equal to the published one has none", async () => {
    const first = node("first", "manual_trigger");
    const second = node("second", "set", { a: 1, b: 2 });
    const id = await createIn("Reordered", graphOf(first, second));
    await publishWorkflow(owner, id);
    await saveDraft(owner, {
      workflowId: id,
      revision: 0,
      graph: graphOf({ ...second, config: { b: 2, a: 1 } }, first),
    });
    expect((await listed(id)).hasUnpublishedChanges).toBe(false);
  });

  test("the last run is reported with its time", async () => {
    const id = await createIn("With runs", graphOf(node("start", "manual_trigger")));
    const published = await publishWorkflow(owner, id);
    expect(await listed(id)).toMatchObject({ lastRunStatus: null, lastRunAt: null });
    for (const [status, createdAt] of [
      ["success", new Date(1_000_000)],
      ["error", new Date(2_000_000)],
    ] as const) {
      await db.insert(schema.run).values({
        id: uuidv7(),
        workflowId: id,
        projectId,
        snapshotId: published.snapshotId,
        status,
        trigger: "manual",
        triggerNodeId: "start",
        createdAt,
      });
    }
    expect(await listed(id)).toMatchObject({ lastRunStatus: "error", lastRunAt: 2_000_000 });
  });
});

describe("hasErrorTrigger", () => {
  test("only siblings with an error trigger report one", async () => {
    const opened = await createIn("Opened", graphOf(node("start", "error_trigger")));
    const plain = await createIn("Plain sibling", graphOf(node("start", "manual_trigger")));
    const handler = await createIn(
      "Error sibling",
      graphOf(node("first", "set"), node("start", "error_trigger")),
    );
    const broken = await createIn("Broken sibling", graphOf(node("start", "error_trigger")));
    await db.run(
      sql`update workflow set draft_graph = '{"nodes":[{"type":"error_trigger"' where id = ${broken}`,
    );
    const odd = await createIn("Odd sibling", graphOf());
    await db.run(
      sql`update workflow set draft_graph = '{"nodes":["error_trigger"]}' where id = ${odd}`,
    );

    const found = await getWorkflow(owner, opened);
    const byId = new Map(found.workflows.map((item) => [item.id, item.hasErrorTrigger]));
    expect(byId.has(opened)).toBe(false);
    expect(byId.get(plain)).toBe(false);
    expect(byId.get(handler)).toBe(true);
    expect(byId.get(broken)).toBe(false);
    expect(byId.get(odd)).toBe(false);

    await db.delete(schema.workflow).where(eq(schema.workflow.id, broken));
    await db.delete(schema.workflow).where(eq(schema.workflow.id, odd));
  });
});

describe("a heavy user", () => {
  test("reads few graphs to list workflows or open one", async () => {
    const [first] = await Promise.all([seedHeavyProject("Alpha"), seedHeavyProject("Beta")]);
    const graphBytes = Buffer.byteLength(JSON.stringify(heavyGraph("Alpha 10")));
    expect(graphBytes).toBeGreaterThan(9000);

    let rows: Awaited<ReturnType<typeof listWorkflows>> = [];
    const listBytes = await bytesReadBy(async () => {
      rows = await listWorkflows(heavyOwner);
    });
    const openBytes = await bytesReadBy(() => getWorkflow(heavyOwner, first[10]!.id));
    if (process.env.MEASURE) {
      process.stdout.write(`${JSON.stringify({ graphBytes, listBytes, openBytes })}\n`);
    }

    expect(rows.length).toBe(projectSize * 2);
    expect(rows.filter((row) => row.isPublished).length).toBe(76);
    expect(rows.filter((row) => row.hasUnpublishedChanges).length).toBe(8);
    expect(listBytes).toBeLessThan(10 * graphBytes);
    expect(openBytes).toBeLessThan(2 * graphBytes);
  });
});
