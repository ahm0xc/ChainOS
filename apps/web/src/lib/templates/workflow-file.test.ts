import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { eq } from "drizzle-orm";

import "../runner/test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { encryptSecret } = await import("~/lib/crypto");
const { uuidv7 } = await import("~/lib/id");
const { createWorkflow } = await import("~/lib/workflows/service");
const { exportWorkflowFile, importTemplatePayload } = await import("./service");
const { templatePayloadOf } = await import("./payload");

const userId = uuidv7();
const otherUserId = uuidv7();
const projectId = uuidv7();
const targetProjectId = uuidv7();
const installId = uuidv7();
const targetInstallId = uuidv7();
const secretValue = "a-long-secret-value-1234567890";

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function graphOf(code: string, extra: GraphNode[] = []): WorkflowGraph {
  return {
    nodes: [
      node("hook", "webhook_trigger"),
      node("step", "code", { code: `return { value: "${code}" }` }),
      ...extra,
    ],
    edges: [{ id: "hook->step", source: "hook", sourceHandle: "out", target: "step" }],
  };
}

function discordNode(plugin: string) {
  return node("send", "discord.send_message", { plugin, channelId: "1", content: "hi" });
}

async function workflowOf(name: string, graph: WorkflowGraph) {
  const created = await createWorkflow(userId, { projectId, name, graph });
  return created.id;
}

beforeAll(async () => {
  await applyMigrations();
  await db.insert(schema.user).values([
    { id: userId, name: "File Owner", email: `${userId}@example.com`, emailVerified: true },
    { id: otherUserId, name: "Someone", email: `${otherUserId}@example.com`, emailVerified: true },
  ]);
  await db.insert(schema.project).values([
    { id: projectId, ownerId: userId, name: "Source", slug: `source-${projectId}` },
    { id: targetProjectId, ownerId: userId, name: "Target", slug: `target-${targetProjectId}` },
  ]);
  await db.insert(schema.secret).values({
    id: uuidv7(),
    projectId,
    name: "API_KEY",
    valueEncrypted: encryptSecret(secretValue),
  });
  await db.insert(schema.installedPlugin).values([
    {
      id: installId,
      projectId,
      plugin: "discord",
      type: "bot",
      name: "Discord",
      valuesEncrypted: encryptSecret(JSON.stringify({ token: "bot-token-value-1234567890" })),
    },
    {
      id: targetInstallId,
      projectId: targetProjectId,
      plugin: "discord",
      type: "bot",
      name: "Discord",
      valuesEncrypted: encryptSecret(JSON.stringify({ token: "other-bot-token-1234567890" })),
    },
  ]);
});

describe("exportWorkflowFile", () => {
  test("exports the draft of an unpublished workflow", async () => {
    const workflowId = await workflowOf("Unpublished", graphOf("one"));
    const payload = await exportWorkflowFile(userId, { workflowId });
    expect(payload).toMatchObject({
      format: "chainos-workflow",
      formatVersion: 1,
      name: "Unpublished",
      requirements: { plugins: [], secrets: [], nodeTypes: ["webhook_trigger", "code"] },
    });
    expect(payload.graph.nodes.map((item) => item.id)).toEqual(["hook", "step"]);
  });

  test("replaces plugin installs with slots", async () => {
    const workflowId = await workflowOf("With plugin", graphOf("one", [discordNode(installId)]));
    const payload = await exportWorkflowFile(userId, { workflowId });
    const send = payload.graph.nodes.find((item) => item.id === "send");
    expect(send?.config.plugin).toBe("$slot:discord:bot:1");
    expect(JSON.stringify(payload)).not.toContain(installId);
    expect(payload.requirements.plugins).toEqual([
      { slot: "discord:bot:1", plugin: "discord", type: "bot", label: "Discord bot" },
    ]);
  });

  test("refuses a draft holding a known secret value", async () => {
    const workflowId = await workflowOf("Leaky", graphOf(secretValue));
    await expect(exportWorkflowFile(userId, { workflowId })).rejects.toThrow(
      "step still contains a secret value. Remove it before exporting this workflow.",
    );
    await expect(
      exportWorkflowFile(userId, { workflowId, acknowledgeWarnings: true }),
    ).rejects.toThrow("still contains a secret value");
  });

  test("refuses a workflow whose name holds a known secret value", async () => {
    const workflowId = await workflowOf(`Demo ${secretValue}`, graphOf("plain"));
    await expect(
      exportWorkflowFile(userId, { workflowId, acknowledgeWarnings: true }),
    ).rejects.toThrow("still contains a secret value");
  });

  test("needs acknowledgement for a credential warning", async () => {
    const workflowId = await workflowOf("Warned", graphOf("ghp_abcdefghijklmnopqrstuv"));
    await expect(exportWorkflowFile(userId, { workflowId })).rejects.toThrow(
      "confirm you want to continue",
    );
    const payload = await exportWorkflowFile(userId, { workflowId, acknowledgeWarnings: true });
    expect(payload.format).toBe("chainos-workflow");
  });

  test("refuses a workflow owned by someone else", async () => {
    const workflowId = await workflowOf("Private", graphOf("one"));
    await expect(exportWorkflowFile(otherUserId, { workflowId })).rejects.toThrow();
  });
});

describe("importTemplatePayload", () => {
  test("imports a workflow file and fills its plugin slot", async () => {
    const workflowId = await workflowOf("Round trip", graphOf("one", [discordNode(installId)]));
    const payload = await exportWorkflowFile(userId, { workflowId });
    const created = await importTemplatePayload(userId, { payload, projectId: targetProjectId });
    expect(created.missing).toEqual({ plugins: [], secrets: [] });
    const [imported] = await db
      .select({ name: schema.workflow.name, draftGraph: schema.workflow.draftGraph })
      .from(schema.workflow)
      .where(eq(schema.workflow.id, created.id));
    expect(imported?.name).toBe("Round trip");
    const send = imported?.draftGraph.nodes.find((item) => item.id === "send");
    expect(send?.config.plugin).toBe(targetInstallId);
  });

  test("imports a template file", async () => {
    const payload = templatePayloadOf({
      name: "From template",
      summary: "Returns a value.",
      description: "",
      category: null,
      creatorName: "Ada",
      graph: graphOf("one"),
      requirements: {
        plugins: [],
        secrets: [],
        nodeTypes: ["webhook_trigger", "code"],
        hosts: [],
        codeNodeCount: 1,
        needsWorkflowChoice: 0,
      },
      requirementNotes: { plugins: {}, secrets: {} },
    });
    const created = await importTemplatePayload(userId, {
      payload,
      projectId: targetProjectId,
      name: "Renamed",
    });
    const [imported] = await db
      .select({ name: schema.workflow.name })
      .from(schema.workflow)
      .where(eq(schema.workflow.id, created.id));
    expect(imported?.name).toBe("Renamed");
    expect(created.requirements.codeNodeCount).toBe(1);
  });
});
