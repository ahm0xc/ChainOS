import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { corePlugin, definePlugin } from "@repo/engine/plugins";
import { createRegistry } from "@repo/engine/registry";
import { z } from "zod";

import "./test-database";

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { activationStateOf, renewPluginWebhooks, syncPluginWebhooks } =
  await import("./plugin-webhooks");
const { graphHash } = await import("./snapshots");

const removed: JsonValue[] = [];
const renewed: JsonValue[] = [];
let isUnreachable = false;
let created = 0;

const remotePlugin = definePlugin({
  id: "remote",
  name: "Remote",
  description: "A plugin used only by these tests.",
  icon: "Flask",
  hosts: [],
  triggers: {
    event: {
      kind: "webhook",
      label: "Event",
      description: "Starts a run for each event.",
      keyPrefix: "event",
      config: z.object({ topic: z.string().default("a") }),
      fields: [],
      parse: () => ({ payload: null }),
      enable: async () => `hook-${++created}`,
      disable: async ({ state }) => {
        if (isUnreachable) throw new Error("The service is down.");
        removed.push(state);
      },
      renew: async ({ state, config }) => {
        if (config.topic === "stuck") await new Promise(() => {});
        renewed.push(state);
        return undefined;
      },
    },
  },
});

const registry = createRegistry([corePlugin, remotePlugin]);
const projectId = uuidv7();

function graphFor(topic: string): WorkflowGraph {
  const node: GraphNode = {
    id: "hook",
    type: "remote.event",
    key: "hook",
    position: { x: 0, y: 0 },
    config: { topic },
    onError: "stop",
  };
  return { nodes: [node], edges: [] };
}

async function publish(workflowId: string, topic: string, isActive = true) {
  const graph = graphFor(topic);
  const snapshotId = uuidv7();
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: `${graphHash(graph)}:${snapshotId}`, graph });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId, isActive })
    .where(eq(schema.workflow.id, workflowId));
  await syncPluginWebhooks(workflowId, registry);
}

async function createWorkflow() {
  const workflowId = uuidv7();
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Remote", draftGraph: graphFor("a") });
  await db
    .insert(schema.workflowTrigger)
    .values({ id: uuidv7(), workflowId, nodeId: "hook", type: "webhook", token: uuidv7() });
  return workflowId;
}

async function turnOff(workflowId: string) {
  await db
    .update(schema.workflow)
    .set({ isActive: false })
    .where(eq(schema.workflow.id, workflowId));
  await syncPluginWebhooks(workflowId, registry);
}

async function activationOf(workflowId: string) {
  const [row] = await db
    .select()
    .from(schema.workflowTrigger)
    .where(eq(schema.workflowTrigger.workflowId, workflowId));
  return row!.activation;
}

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "hooks@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "plugin-webhooks-test" });
});

describe("plugin webhooks", () => {
  test("a webhook that could not be removed is remembered and removed later", async () => {
    const workflowId = await createWorkflow();
    await publish(workflowId, "a");
    const state = activationStateOf(await activationOf(workflowId));

    isUnreachable = true;
    await expect(turnOff(workflowId)).rejects.toThrow("The service is down.");
    expect(activationStateOf(await activationOf(workflowId))).toBe(state);
    await turnOff(workflowId);

    isUnreachable = false;
    await renewPluginWebhooks(registry);
    expect(removed).toContain(state);
    expect(await activationOf(workflowId)).toBeNull();
  });

  test("a new webhook replaces one that could not be removed, which is kept for later", async () => {
    const workflowId = await createWorkflow();
    await publish(workflowId, "a");
    const first = activationStateOf(await activationOf(workflowId));

    isUnreachable = true;
    await expect(publish(workflowId, "b")).rejects.toThrow("The service is down.");
    const second = activationStateOf(await activationOf(workflowId));
    expect(second).not.toBe(first);
    expect(await activationOf(workflowId)).toMatchObject({ retired: [{ config: { topic: "a" } }] });

    isUnreachable = false;
    removed.length = 0;
    await turnOff(workflowId);
    expect(removed).toEqual([second, first]);
    expect(await activationOf(workflowId)).toBeNull();
  });

  test("a renewal that hangs does not hold up the others", async () => {
    const stuck = await createWorkflow();
    await publish(stuck, "stuck");
    const healthy = await createWorkflow();
    await publish(healthy, "a");

    renewed.length = 0;
    await renewPluginWebhooks(registry, 50);
    expect(renewed).toContain(activationStateOf(await activationOf(healthy)));
    await turnOff(stuck);
    await turnOff(healthy);
  });
});
