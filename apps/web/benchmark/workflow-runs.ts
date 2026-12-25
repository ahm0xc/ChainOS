import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import type { GraphNode, JsonValue, WorkflowGraph } from "@repo/engine/graph";

const { values: flags } = parseArgs({
  options: {
    rounds: { type: "string", default: "15" },
    "db-latency": { type: "string", default: "0" },
    only: { type: "string" },
    json: { type: "string" },
  },
});
const rounds = Number(flags.rounds);
const dbLatencyMs = Number(flags["db-latency"]);

const directory = mkdtempSync(join(tmpdir(), "chainos-benchmark-"));
process.on("exit", () => rmSync(directory, { recursive: true, force: true }));

Object.assign(process.env, {
  DATABASE_URL: `file:${join(directory, "benchmark.db")}`,
  AUTO_MIGRATE: "true",
  MIGRATIONS_DIR: join(import.meta.dirname, "../drizzle"),
  BETTER_AUTH_SECRET: "benchmark-secret-benchmark-secret-1234",
  BETTER_AUTH_URL: "http://localhost:5690",
  SCHEDULER: "external",
  UPDATE_CHECK: "false",
  ALLOW_PRIVATE_NETWORK: "true",
});

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { subscribeToRun } = await import("~/lib/runner/events");
const { enqueueRunWithId } = await import("~/lib/runner/queue");
const { graphHash } = await import("~/lib/runner/snapshots");

type Statement = { sql?: string } | string;
let statements = 0;

function meterDatabase() {
  const client = db.$client;
  const { execute, batch } = client;
  const pause = () =>
    dbLatencyMs > 0 ? new Promise((resolve) => setTimeout(resolve, dbLatencyMs)) : null;
  client.execute = (async (...args: Parameters<typeof execute>) => {
    statements++;
    await pause();
    return execute(...args);
  }) as typeof execute;
  client.batch = (async (list: Statement[], ...rest: unknown[]) => {
    statements++;
    await pause();
    return (batch as (...args: unknown[]) => unknown)(list, ...rest);
  }) as typeof batch;
}

function node(id: string, type: string, config: Record<string, JsonValue> = {}): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

function chain(...nodes: GraphNode[]): WorkflowGraph {
  return {
    nodes,
    edges: nodes.slice(1).map((target, index) => ({
      id: `${nodes[index]!.id}->${target.id}`,
      source: nodes[index]!.id,
      sourceHandle: "out",
      target: target.id,
    })),
  };
}

function repeat(length: number, build: (id: string, previous: string) => GraphNode) {
  const nodes = [node("start", "manual_trigger")];
  for (let index = 1; index <= length; index++) {
    nodes.push(build(`n${index}`, index === 1 ? "trigger" : `nodes.n${index - 1}`));
  }
  return chain(...nodes);
}

function setNode(id: string, previous: string) {
  return node(id, "set", {
    mode: "fields",
    fields: [
      { key: "count", value: `{{ (${previous}.count ?? 0) + 1 }}` },
      { key: "name", value: `Hello {{ ${previous}.name }}`.slice(0, 200) },
      { key: "email", value: `{{ trigger.email }}` },
    ],
  });
}

function codeNode(id: string, previous: string) {
  return node(id, "code", { code: `return { count: (${previous}.count ?? 0) + 1 };` });
}

function passNode(id: string, previous: string) {
  return node(id, "code", { code: `return ${previous};` });
}

const server = createServer((_request, response) => {
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ ok: true }));
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address() as AddressInfo;

function httpNode(id: string) {
  return node(id, "http_request", { method: "GET", url: `http://127.0.0.1:${port}/${id}` });
}

const loopGraph: WorkflowGraph = {
  nodes: [
    node("start", "manual_trigger"),
    node("loop", "loop", { items: "{{ trigger.items }}" }),
    node("first", "set", {
      mode: "fields",
      fields: [{ key: "value", value: "{{ loop.item.id * 2 }}" }],
    }),
    node("second", "code", { code: "return { value: nodes.first.value + loop.index };" }),
  ],
  edges: [
    { id: "a", source: "start", sourceHandle: "out", target: "loop" },
    { id: "b", source: "loop", sourceHandle: "each", target: "first" },
    { id: "c", source: "first", sourceHandle: "out", target: "second" },
  ],
};

const person = { email: "a@example.com", name: "Ada", count: 0 };
const list = (length: number) =>
  Array.from({ length }, (_, id) => ({ id, name: `Item ${id}`, email: `item-${id}@example.com` }));

const scenarios: { name: string; graph: WorkflowGraph; input: JsonValue }[] = [
  { name: "10 Set", graph: repeat(10, setNode), input: person },
  { name: "50 Set", graph: repeat(50, setNode), input: person },
  { name: "100 Set", graph: repeat(100, setNode), input: person },
  { name: "10 Code", graph: repeat(10, codeNode), input: person },
  { name: "50 Code", graph: repeat(50, codeNode), input: person },
  { name: "10 HTTP", graph: repeat(10, httpNode), input: person },
  { name: "50 HTTP", graph: repeat(50, httpNode), input: person },
  { name: "10 Code, 200 KB each", graph: repeat(10, passNode), input: list(3_500) },
  { name: "Loop 200 x 2", graph: loopGraph, input: { items: list(200) } },
];

const projectId = uuidv7();
await applyMigrations();
const userId = uuidv7();
await db.insert(schema.user).values({ id: userId, name: "Benchmark", email: "b@example.com" });
await db
  .insert(schema.project)
  .values({ id: projectId, ownerId: userId, name: "Benchmark", slug: "benchmark" });

async function createWorkflow(graph: WorkflowGraph) {
  const workflowId = uuidv7();
  const snapshotId = uuidv7();
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Benchmark", draftGraph: graph });
  await db
    .insert(schema.workflowSnapshot)
    .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
  return { workflowId, snapshotId };
}

async function runOnce(target: { workflowId: string; snapshotId: string }, input: JsonValue) {
  const id = uuidv7();
  const finished = Promise.withResolvers<string>();
  const unsubscribe = subscribeToRun(id, (event) => {
    if (event.type === "finished") finished.resolve(event.run.status);
  });
  statements = 0;
  const from = performance.now();
  await enqueueRunWithId(id, {
    ...target,
    projectId,
    trigger: "manual",
    triggerNodeId: "start",
    input,
  });
  const status = await finished.promise;
  const ms = performance.now() - from;
  const used = statements;
  unsubscribe();
  if (status !== "success") {
    const [row] = await db.select().from(schema.run).where(eq(schema.run.id, id));
    throw new Error(`The run ended with ${status}: ${JSON.stringify(row?.error)}`);
  }
  const steps = await db.select().from(schema.runStep).where(eq(schema.runStep.runId, id));
  return { ms, statements: used, steps: steps.length };
}

meterDatabase();
const results = [];
for (const scenario of scenarios) {
  if (flags.only && !scenario.name.includes(flags.only)) continue;
  const target = await createWorkflow(scenario.graph);
  const first = await runOnce(target, scenario.input);
  const times: number[] = [];
  let last = first;
  for (let round = 0; round < rounds; round++) {
    last = await runOnce(target, scenario.input);
    times.push(last.ms);
  }
  times.sort((a, b) => a - b);
  const at = (share: number) =>
    Number(times[Math.min(times.length - 1, Math.floor(times.length * share))]!.toFixed(2));
  results.push({
    scenario: scenario.name,
    firstMs: Number(first.ms.toFixed(2)),
    medianMs: at(0.5),
    p95Ms: at(0.95),
    statements: last.statements,
    steps: last.steps,
  });
}
console.table(results);
if (flags.json) writeFileSync(flags.json, JSON.stringify(results, null, 2));
process.exit(0);
