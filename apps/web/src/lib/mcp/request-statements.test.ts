import { afterAll, beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { mcpHandler } = await import("./handler");

const userId = uuidv7();
const clientId = "statement-count-client";
const client = db.$client;
const original = {
  execute: client.execute,
  batch: client.batch,
  transaction: client.transaction,
};
let statements = 0;

function counted<Method extends (...args: never[]) => unknown>(method: Method) {
  return ((...args: Parameters<Method>) => {
    statements++;
    return method.apply(client, args);
  }) as Method;
}

beforeAll(async () => {
  await applyMigrations();
  await db
    .insert(schema.user)
    .values({ id: userId, name: "Test", email: "mcp-statements@example.com" });
  client.execute = counted(original.execute);
  client.batch = counted(original.batch);
  client.transaction = counted(original.transaction);
});

afterAll(() => {
  Object.assign(client, original);
});

async function statementsFor(method: string, params: Record<string, unknown>) {
  const request = new Request("http://localhost:5690/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "Mcp-Protocol-Version": "2025-06-18",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const before = statements;
  const response = await mcpHandler.fetch(request, {
    authInfo: {
      token: "",
      clientId,
      scopes: ["chainos:read"],
      resource: new URL("http://localhost:5690/mcp"),
      extra: { userId },
    },
  });
  const body = await response.text();
  expect(response.status).toBe(200);
  expect(body).not.toContain('"error":{');
  expect(body).not.toContain('"isError":true');
  return statements - before;
}

function initialize() {
  return statementsFor("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "statement-count", version: "1.0.0" },
  });
}

function listProjects() {
  return statementsFor("tools/call", { name: "list_projects", arguments: {} });
}

function recorded() {
  return db
    .select({ tool: schema.mcpActivity.tool, status: schema.mcpActivity.status })
    .from(schema.mcpActivity)
    .where(eq(schema.mcpActivity.userId, userId));
}

async function setActivityLog(enabled: boolean) {
  await db
    .insert(schema.userSettings)
    .values({ userId, mcpActivityLog: enabled })
    .onConflictDoUpdate({ target: schema.userSettings.userId, set: { mcpActivityLog: enabled } });
}

test("requests that call no tool do not read the database", async () => {
  const counts = [await initialize(), await statementsFor("tools/list", {})];
  expect(counts).toEqual([0, 0]);
  expect(await recorded()).toEqual([]);
});

test("a tool call reads the activity setting once and records the call", async () => {
  await setActivityLog(true);
  await listProjects();
  expect(await listProjects()).toBe(3);
  expect(await recorded()).toEqual([
    { tool: "list_projects", status: "success" },
    { tool: "list_projects", status: "success" },
  ]);
});

test("a tool call records nothing when the activity log is off", async () => {
  await setActivityLog(false);
  expect(await listProjects()).toBe(2);
  expect(await recorded()).toHaveLength(2);
});
