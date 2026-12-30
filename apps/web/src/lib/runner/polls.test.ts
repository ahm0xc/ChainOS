import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { corePlugin, definePlugin } from "@repo/engine/plugins";
import type { PollContext } from "@repo/engine/plugins";
import { createRegistry } from "@repo/engine/registry";
import { z } from "zod";

import "./test-database";

const { and, eq, sql } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { maxItemsPerPoll } = await import("./polls");
const { runDueSchedules } = await import("./scheduler");
const { liveSchedulesOf, syncSchedules } = await import("./schedules");
const { graphHash } = await import("./snapshots");

type Message = { id: number; subject: string };
type Folder = { folder: string };

const mailbox: Message[] = [];
const calls: PollContext<Folder>[] = [];
let behaviour: "normal" | "throw" | "flood" = "normal";

const inboxPlugin = definePlugin({
  id: "inbox",
  name: "Inbox",
  description: "A plugin used only by these tests.",
  icon: "Flask",
  hosts: [],
  triggers: {
    newMessage: {
      kind: "poll",
      label: "New Message",
      description: "Starts a run for each new message.",
      keyPrefix: "new_message",
      config: z.object({ folder: z.string().default("INBOX") }),
      fields: [],
      sample: { id: 0, subject: "Sample" },
      poll: async (context) => {
        calls.push(context);
        if (behaviour === "throw") throw new Error("The mail server said no.");
        if (behaviour === "flood") {
          return {
            items: Array.from({ length: context.limit + 1 }, (_, id) => ({ id })),
            state: 0,
          };
        }
        const last = mailbox.at(-1)?.id ?? 0;
        if (context.state === null) return { items: [], state: last };
        const after = typeof context.state === "number" ? context.state : 0;
        const items = mailbox.filter((item) => item.id > after).slice(0, context.limit);
        return { items, state: items.at(-1)?.id ?? after };
      },
    },
  },
});

const vaultPlugin = definePlugin({
  id: "vault",
  name: "Vault",
  description: "A plugin used only by these tests.",
  icon: "Flask",
  hosts: [],
  installs: {
    account: {
      label: "Vault account",
      setupGuide: "/plugins/vault/",
      setup: { steps: [] },
      fields: [{ kind: "secret", name: "refreshToken", label: "Refresh token" }],
    },
  },
  triggers: {
    rotated: {
      kind: "poll",
      label: "Rotated",
      description: "Replaces its refresh token on every check.",
      keyPrefix: "rotated",
      install: "account",
      config: z.object({}),
      fields: [],
      poll: async ({ installed, saveInstalled }) => {
        const token = installed?.refreshToken ?? "";
        await saveInstalled?.({ refreshToken: `${token}+` });
        return { items: [], state: token };
      },
    },
  },
});

const registry = createRegistry([corePlugin, inboxPlugin, vaultPlugin]);
const projectId = uuidv7();

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function graphFor(folder: string): WorkflowGraph {
  return { nodes: [node("mail", "inbox.newMessage", { folder })], edges: [] };
}

async function publish(workflowId: string, graph: WorkflowGraph) {
  const snapshotId = uuidv7();
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  await db
    .update(schema.workflow)
    .set({ publishedSnapshotId: snapshotId, isActive: true })
    .where(eq(schema.workflow.id, workflowId));
  await syncSchedules(workflowId, registry);
}

async function createWorkflow(graph: WorkflowGraph) {
  const workflowId = uuidv7();
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Inbox", draftGraph: graph });
  await publish(workflowId, graph);
  return workflowId;
}

async function rowOf(workflowId: string) {
  const [row] = await db
    .select()
    .from(schema.workflowSchedule)
    .where(eq(schema.workflowSchedule.workflowId, workflowId));
  return row ?? null;
}

async function pollRunsOf(workflowId: string) {
  return db
    .select()
    .from(schema.run)
    .where(and(eq(schema.run.workflowId, workflowId), eq(schema.run.trigger, "poll")))
    .orderBy(schema.run.id);
}

let clock = Date.now();

async function tick() {
  clock = Math.max(clock, Date.now()) + 10 * 60_000;
  return runDueSchedules(new Date(clock), registry);
}

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "polls@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "test" });
});

describe("poll triggers", () => {
  test("a published poll trigger records a starting point, then starts one run per new item", async () => {
    mailbox.push({ id: 1, subject: "Old" });
    const workflowId = await createWorkflow(graphFor("INBOX"));

    const armed = await rowOf(workflowId);
    expect(armed?.cron).toBe("*/5 * * * *");
    expect(armed?.timezone).toBe("UTC");
    expect(armed?.poll?.state).toBeNull();
    expect(armed!.nextRunAt.getTime()).toBeLessThanOrEqual(Date.now());

    expect((await runDueSchedules(new Date(), registry)).started).toBe(0);
    expect(calls.at(-1)?.state).toBeNull();
    expect(calls.at(-1)?.config).toEqual({ folder: "INBOX" });
    expect(calls.at(-1)?.limit).toBeGreaterThan(0);
    expect(calls.at(-1)?.limit).toBeLessThanOrEqual(maxItemsPerPoll);
    expect((await rowOf(workflowId))?.poll).toMatchObject({ state: 1, error: null });
    expect(await pollRunsOf(workflowId)).toEqual([]);

    const quiet = calls.length;
    expect((await tick()).started).toBe(0);
    expect(calls.length).toBe(quiet + 1);
    expect(await pollRunsOf(workflowId)).toEqual([]);

    mailbox.push({ id: 2, subject: "Hello" }, { id: 3, subject: "Invoice" });
    expect((await tick()).started).toBe(2);
    const runs = await pollRunsOf(workflowId);
    expect(runs.map((item) => item.input)).toEqual([
      { id: 2, subject: "Hello" },
      { id: 3, subject: "Invoice" },
    ]);
    expect(runs.every((item) => item.triggerNodeId === "mail")).toBe(true);
    expect((await rowOf(workflowId))?.poll?.state).toBe(3);
    expect(await liveSchedulesOf(workflowId)).toMatchObject([
      { nodeId: "mail", kind: "poll", lastError: null },
    ]);
  });

  test("a failing check keeps its place and records the error", async () => {
    const workflowId = await createWorkflow(graphFor("INBOX"));
    await runDueSchedules(new Date(), registry);
    const before = (await rowOf(workflowId))?.poll?.state;

    behaviour = "throw";
    await tick();
    expect((await rowOf(workflowId))?.poll).toMatchObject({
      state: before,
      error: "The mail server said no.",
    });

    behaviour = "flood";
    await tick();
    expect((await rowOf(workflowId))?.poll?.state).toBe(before);
    expect((await rowOf(workflowId))?.poll?.error).toContain("at most");
    expect(await pollRunsOf(workflowId)).toEqual([]);

    behaviour = "normal";
    mailbox.push({ id: 4, subject: "Again" });
    expect((await tick()).started).toBeGreaterThanOrEqual(1);
    expect((await rowOf(workflowId))?.poll).toMatchObject({ state: 4, error: null });
  });

  test("a check that stops partway starts each item exactly once", async () => {
    const workflowId = await createWorkflow(graphFor("INBOX"));
    await runDueSchedules(new Date(), registry);
    await db.run(
      sql`create trigger fail_poll_run before insert on run when new.input like '%Refused%' begin select raise(abort, 'no room'); end`,
    );
    mailbox.push({ id: 5, subject: "First" }, { id: 6, subject: "Refused" });
    mailbox.push({ id: 7, subject: "Last" });

    await tick();
    expect((await pollRunsOf(workflowId)).map((item) => item.input)).toEqual([
      { id: 5, subject: "First" },
    ]);
    expect((await rowOf(workflowId))?.poll).toMatchObject({ state: 7 });
    expect((await rowOf(workflowId))?.poll?.error).toBeTruthy();

    await db.run(sql`drop trigger fail_poll_run`);
    const before = calls.length;
    await tick();
    expect((await pollRunsOf(workflowId)).map((item) => (item.input as Message).id).sort()).toEqual(
      [5, 6, 7],
    );
    expect(calls.length).toBe(before);
    expect((await rowOf(workflowId))?.poll).toEqual({
      key: expect.any(String),
      state: 7,
      error: null,
    });
    mailbox.splice(-3);
  });

  test("changing the trigger starts over from a new starting point", async () => {
    const workflowId = await createWorkflow(graphFor("INBOX"));
    await runDueSchedules(new Date(), registry);
    expect((await rowOf(workflowId))?.poll?.state).toBe(4);

    const graph = graphFor("INBOX");
    await publish(workflowId, { ...graph, nodes: [...graph.nodes, node("other", "set")] });
    expect((await rowOf(workflowId))?.poll?.state).toBe(4);

    await publish(workflowId, graphFor("Work"));
    const reset = await rowOf(workflowId);
    expect(reset?.poll?.state).toBeNull();
    expect(reset!.nextRunAt.getTime()).toBeLessThanOrEqual(Date.now());

    await db
      .update(schema.workflow)
      .set({ isActive: false })
      .where(eq(schema.workflow.id, workflowId));
    await syncSchedules(workflowId, registry);
    expect(await rowOf(workflowId)).toBeNull();
  });

  test("a check can save a credential the service replaced", async () => {
    const { installedValuesOf, saveConnectedPlugin } = await import("~/lib/plugins/service");
    const install = registry.nodeOf("vault.rotated")!.install;
    const { id } = await saveConnectedPlugin({
      projectId,
      installedPluginId: null,
      plugin: "vault",
      type: "account",
      name: "Vault",
      values: { refreshToken: "first" },
    });
    const workflowId = await createWorkflow({
      nodes: [node("vault", "vault.rotated", { plugin: id })],
      edges: [],
    });
    await runDueSchedules(new Date(), registry);
    expect((await rowOf(workflowId))?.poll).toMatchObject({ state: "first", error: null });
    expect(await installedValuesOf(projectId, install, id)).toEqual({ refreshToken: "first+" });
    await tick();
    expect((await rowOf(workflowId))?.poll?.state).toBe("first+");
    expect(await installedValuesOf(projectId, install, id)).toEqual({ refreshToken: "first++" });
  });
});
