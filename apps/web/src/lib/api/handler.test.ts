import { beforeAll, describe, expect, test } from "bun:test";

import type { GraphNode, WorkflowGraph } from "@repo/engine/graph";

import type { ApiKeyScope } from "~/lib/api-keys/schemas";
import "~/lib/runner/test-database";

const { eq } = await import("drizzle-orm");
const { createApiKey } = await import("~/lib/api-keys/service");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { endpoints } = await import("./endpoints");
const { handleApiRequest } = await import("./handler");

const owner = `api-${uuidv7()}`;
const stranger = `api-${uuidv7()}`;
const projects = { first: uuidv7(), second: uuidv7(), foreign: uuidv7() };
const allScopes: ApiKeyScope[] = ["chainos:read", "chainos:write", "chainos:run"];

function node(id: string, type: string): GraphNode {
  return { id, type, key: id, position: { x: 0, y: 0 }, config: {}, onError: "stop" };
}

const graph: WorkflowGraph = { nodes: [node("start", "manual_trigger")], edges: [] };

async function keyFor(
  userId: string,
  scopes: ApiKeyScope[],
  projectIds: string[] | null = null,
  expiresAt: number | null = null,
) {
  const created = await createApiKey(userId, { name: "Test key", scopes, projectIds, expiresAt });
  return created.key;
}

async function call(
  key: string | null,
  method: string,
  path: string,
  body?: unknown,
  operationId?: string,
) {
  const response = await handleApiRequest(
    new Request(`http://localhost:5690/api/v1${path}`, {
      method,
      headers: {
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  // oxlint-disable-next-line typescript/no-explicit-any
  const json = (await response.json()) as any;
  if (operationId && response.ok) {
    const endpoint = endpoints.find((item) => item.operationId === operationId);
    expect(endpoint?.response.safeParse(json).error?.issues ?? []).toEqual([]);
  }
  return { status: response.status, headers: response.headers, json };
}

let fullKey = "";

beforeAll(async () => {
  await applyMigrations();
  for (const id of [owner, stranger]) {
    await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com` });
  }
  await db.insert(schema.project).values([
    { id: projects.first, ownerId: owner, name: "First", slug: "first" },
    { id: projects.second, ownerId: owner, name: "Second", slug: "second" },
    { id: projects.foreign, ownerId: stranger, name: "Foreign", slug: "foreign" },
  ]);
  fullKey = await keyFor(owner, allScopes);
});

describe("API keys", () => {
  test("a request without a valid key is refused", async () => {
    const missing = await call(null, "GET", "/workflows");
    expect(missing.status).toBe(401);
    expect(missing.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(missing.json.error.code).toBe("unauthorized");
    expect((await call("chn_notarealkey", "GET", "/workflows")).status).toBe(401);
  });

  test("an expired key is refused", async () => {
    const key = await keyFor(owner, allScopes, null, Date.now() + 60_000);
    expect((await call(key, "GET", "/projects")).status).toBe(200);
    await db
      .update(schema.apiKey)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.apiKey.userId, owner));
    expect((await call(key, "GET", "/projects")).status).toBe(401);
    await db.update(schema.apiKey).set({ expiresAt: null }).where(eq(schema.apiKey.userId, owner));
  });

  test("the key is stored hashed and its use is recorded", async () => {
    const key = await keyFor(owner, ["chainos:read"]);
    await call(key, "GET", "/projects");
    const rows = await db.select().from(schema.apiKey).where(eq(schema.apiKey.userId, owner));
    expect(rows.some((row) => row.keyHash === key || row.preview === key)).toBe(false);
    expect(rows.some((row) => row.lastUsedAt !== null)).toBe(true);
  });

  test("the key is accepted in the X-API-Key header", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost:5690/api/v1/projects", { headers: { "X-API-Key": fullKey } }),
    );
    expect(response.status).toBe(200);
  });

  test("a key cannot do what its permissions leave out", async () => {
    const key = await keyFor(owner, ["chainos:read"]);
    expect((await call(key, "GET", "/workflows")).status).toBe(200);
    const refused = await call(key, "POST", "/workflows", { project: "first" });
    expect(refused.status).toBe(403);
    expect(refused.json.error.message).toContain("chainos:write");
  });
});

describe("workflows and runs", () => {
  test("a workflow can be created, changed, published, run and trashed", async () => {
    const created = await call(
      fullKey,
      "POST",
      "/workflows",
      { project: "first", name: "From the API", graph },
      "createWorkflow",
    );
    expect(created.status).toBe(201);
    const id: string = created.json.workflow.id;
    expect(created.json.workflow.project.slug).toBe("first");
    expect(created.json.workflow.published).toBeNull();

    const stale = await call(fullKey, "PATCH", `/workflows/${id}`, { graph, revision: 99 });
    expect(stale.status).toBe(409);
    expect(stale.json.error.code).toBe("conflict");

    const withoutRevision = await call(fullKey, "PATCH", `/workflows/${id}`, { graph });
    expect(withoutRevision.status).toBe(400);
    expect(withoutRevision.json.error.details[0].path).toBe("revision");

    const changed = await call(
      fullKey,
      "PATCH",
      `/workflows/${id}`,
      { name: "Renamed", graph, revision: created.json.workflow.revision },
      "updateWorkflow",
    );
    expect(changed.status).toBe(200);
    expect(changed.json.workflow.name).toBe("Renamed");
    expect(changed.json.workflow.revision).toBe(created.json.workflow.revision + 1);

    const unpublishedRun = await call(fullKey, "POST", `/workflows/${id}/runs`, {});
    expect(unpublishedRun.status).toBe(422);

    const published = await call(
      fullKey,
      "POST",
      `/workflows/${id}/publish`,
      undefined,
      "publishWorkflow",
    );
    expect(published.json.workflow.published).toEqual({ version: 1, hasUnpublishedChanges: false });

    const active = await call(
      fullKey,
      "POST",
      `/workflows/${id}/activate`,
      undefined,
      "activateWorkflow",
    );
    expect(active.json.workflow.isActive).toBe(true);

    const started = await call(
      fullKey,
      "POST",
      `/workflows/${id}/runs`,
      { input: { hello: "world" }, waitSeconds: 10 },
      "runWorkflow",
    );
    expect(started.status).toBe(201);
    expect(started.json.run.status).toBe("success");
    expect(started.json.run.trigger).toBe("api");
    expect(started.json.run.input).toEqual({ hello: "world" });
    expect(started.json.run.version).toBe(1);
    const runId: string = started.json.run.id;

    const listed = await call(
      fullKey,
      "GET",
      `/runs?workflowId=${id}&limit=1`,
      undefined,
      "listRuns",
    );
    expect(listed.json.runs.map((run: { id: string }) => run.id)).toEqual([runId]);

    const read = await call(fullKey, "GET", `/runs/${runId}`, undefined, "getRun");
    expect(read.json.run.steps.length).toBeGreaterThan(0);

    const replayed = await call(
      fullKey,
      "POST",
      `/runs/${runId}/replay`,
      { waitSeconds: 10 },
      "replayRun",
    );
    expect(replayed.status).toBe(201);
    expect(replayed.json.run.replayOf).toBe(runId);

    const summaries = await call(
      fullKey,
      "GET",
      "/workflows?project=first",
      undefined,
      "listWorkflows",
    );
    const summary = summaries.json.workflows.find((item: { id: string }) => item.id === id);
    expect(summary.isPublished).toBe(true);
    expect(summary.lastRun.status).toBe("success");

    const copy = await call(
      fullKey,
      "POST",
      `/workflows/${id}/duplicate`,
      undefined,
      "duplicateWorkflow",
    );
    expect(copy.status).toBe(201);
    expect(copy.json.workflow.isActive).toBe(false);

    const off = await call(
      fullKey,
      "POST",
      `/workflows/${id}/deactivate`,
      undefined,
      "deactivateWorkflow",
    );
    expect(off.json.workflow.isActive).toBe(false);

    const trashed = await call(fullKey, "DELETE", `/workflows/${id}`, undefined, "trashWorkflow");
    expect(trashed.json).toEqual({ id, trashed: true });
    expect((await call(fullKey, "GET", `/workflows/${id}`)).status).toBe(404);
    expect((await call(fullKey, "GET", `/runs/${runId}`)).status).toBe(404);
  });

  test("node types are listed for a project", async () => {
    const listed = await call(
      fullKey,
      "GET",
      "/projects/first/node-types",
      undefined,
      "listNodeTypes",
    );
    expect(listed.status).toBe(200);
    expect(
      listed.json.nodeTypes.some((item: { type: string }) => item.type === "manual_trigger"),
    ).toBe(true);
  });

  test("bad input and unknown paths get clear errors", async () => {
    expect((await call(fullKey, "GET", "/nothing")).status).toBe(404);
    const wrongMethod = await call(fullKey, "DELETE", "/runs");
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("Allow")).toBe("GET");
    const badQuery = await call(fullKey, "GET", "/runs?limit=1000");
    expect(badQuery.status).toBe(400);
    expect(badQuery.json.error.details[0].path).toBe("limit");
    const badJson = await handleApiRequest(
      new Request("http://localhost:5690/api/v1/workflows", {
        method: "POST",
        headers: { Authorization: `Bearer ${fullKey}` },
        body: "{not json",
      }),
    );
    expect(badJson.status).toBe(400);
  });
});

describe("review fixes", () => {
  test("a published run starts from a trigger of the published version", async () => {
    const created = await call(fullKey, "POST", "/workflows", { project: "first", graph });
    const id: string = created.json.workflow.id;
    await call(fullKey, "POST", `/workflows/${id}/publish`);
    const draft: WorkflowGraph = { nodes: [node("later", "manual_trigger")], edges: [] };
    await call(fullKey, "PATCH", `/workflows/${id}`, {
      graph: draft,
      revision: created.json.workflow.revision,
    });

    const published = await call(fullKey, "POST", `/workflows/${id}/runs`, { waitSeconds: 10 });
    expect(published.status).toBe(201);
    expect(published.json.run.triggerNodeId).toBe("start");
    expect(published.json.run.status).toBe("success");

    const drafted = await call(fullKey, "POST", `/workflows/${id}/runs`, {
      mode: "draft",
      waitSeconds: 10,
    });
    expect(drafted.json.run.triggerNodeId).toBe("later");

    const missing = await call(fullKey, "POST", `/workflows/${id}/runs`, { trigger: "later" });
    expect(missing.status).toBe(422);
  });

  test("a bad error workflow is refused before anything is saved", async () => {
    const created = await call(fullKey, "POST", "/workflows", { project: "first", graph });
    const other = await call(fullKey, "POST", "/workflows", { project: "second", graph });
    const id: string = created.json.workflow.id;
    for (const errorWorkflowId of [other.json.workflow.id, "missing"]) {
      const refused = await call(fullKey, "PATCH", `/workflows/${id}`, {
        name: "Should not stick",
        graph,
        revision: created.json.workflow.revision,
        errorWorkflowId,
      });
      expect(refused.status).toBe(422);
    }
    const after = await call(fullKey, "GET", `/workflows/${id}`);
    expect(after.json.workflow.name).toBe(created.json.workflow.name);
    expect(after.json.workflow.revision).toBe(created.json.workflow.revision);

    const limited = await keyFor(owner, allScopes, [projects.first]);
    const outside = await call(limited, "PATCH", `/workflows/${id}`, {
      errorWorkflowId: other.json.workflow.id,
    });
    expect(outside.status).toBe(422);
  });
});

describe("a key limited to projects", () => {
  test("sees and changes only those projects", async () => {
    const inSecond = await call(fullKey, "POST", "/workflows", { project: "second", graph });
    const secondId: string = inSecond.json.workflow.id;
    await call(fullKey, "POST", `/workflows/${secondId}/publish`);
    const secondRun = await call(fullKey, "POST", `/workflows/${secondId}/runs`, {
      waitSeconds: 10,
    });
    const inFirst = await call(fullKey, "POST", "/workflows", { project: "first", graph });
    const firstId: string = inFirst.json.workflow.id;
    await call(fullKey, "POST", `/workflows/${firstId}/publish`);
    const firstRun = await call(fullKey, "POST", `/workflows/${firstId}/runs`, {
      waitSeconds: 10,
    });

    const limited = await keyFor(owner, allScopes, [projects.first]);

    const listedProjects = await call(limited, "GET", "/projects", undefined, "listProjects");
    expect(listedProjects.json.projects.map((item: { slug: string }) => item.slug)).toEqual([
      "first",
    ]);

    const listed = await call(limited, "GET", "/workflows");
    const ids = listed.json.workflows.map((item: { id: string }) => item.id);
    expect(ids).toContain(firstId);
    expect(ids).not.toContain(secondId);

    const runs = await call(limited, "GET", "/runs?limit=100");
    const runIds = runs.json.runs.map((item: { id: string }) => item.id);
    expect(runIds).toContain(firstRun.json.run.id);
    expect(runIds).not.toContain(secondRun.json.run.id);

    expect((await call(limited, "GET", `/workflows/${firstId}`)).status).toBe(200);
    for (const [method, path, body] of [
      ["GET", `/workflows/${secondId}`, undefined],
      ["GET", "/workflows?project=second", undefined],
      ["PATCH", `/workflows/${secondId}`, { name: "Taken" }],
      ["DELETE", `/workflows/${secondId}`, undefined],
      ["POST", `/workflows/${secondId}/publish`, undefined],
      ["POST", `/workflows/${secondId}/activate`, undefined],
      ["POST", `/workflows/${secondId}/duplicate`, undefined],
      ["POST", `/workflows/${secondId}/runs`, {}],
      ["POST", "/workflows", { project: "second" }],
      ["GET", "/projects/second/node-types", undefined],
      ["GET", "/runs?project=second", undefined],
      ["GET", `/runs?workflowId=${secondId}`, undefined],
      ["GET", `/runs/${secondRun.json.run.id}`, undefined],
      ["POST", `/runs/${secondRun.json.run.id}/cancel`, undefined],
      ["POST", `/runs/${secondRun.json.run.id}/replay`, {}],
      ["POST", `/runs/${secondRun.json.run.id}/resume`, {}],
    ] as const) {
      const refused = await call(limited, method, path, body);
      expect(`${method} ${path} ${refused.status}`).toBe(`${method} ${path} 404`);
    }
  });

  test("a key never reaches another account", async () => {
    const outside = await keyFor(stranger, allScopes);
    const mine = await call(fullKey, "POST", "/workflows", { project: "first", graph });
    expect((await call(outside, "GET", `/workflows/${mine.json.workflow.id}`)).status).toBe(404);
    expect((await call(outside, "POST", "/workflows", { project: projects.first })).status).toBe(
      404,
    );
    expect((await call(fullKey, "GET", "/workflows?project=foreign")).status).toBe(404);
  });

  test("a key cannot be limited to a project of another account", async () => {
    await expect(keyFor(owner, allScopes, [projects.foreign])).rejects.toThrow();
  });
});

describe("the OpenAPI file", () => {
  test("describes every endpoint and has no dangling references", async () => {
    const response = await handleApiRequest(
      new Request("http://localhost:5690/api/v1/openapi.json"),
    );
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      paths: Record<string, Record<string, { operationId: string }>>;
      components: { schemas: Record<string, unknown>; responses: Record<string, unknown> };
    };
    for (const endpoint of endpoints) {
      expect(document.paths[endpoint.path]?.[endpoint.method.toLowerCase()]?.operationId).toBe(
        endpoint.operationId,
      );
    }
    expect(new Set(endpoints.map((endpoint) => endpoint.operationId)).size).toBe(endpoints.length);
    const references = [...JSON.stringify(document).matchAll(/"\$ref":"([^"]+)"/g)].map(
      (match) => match[1]!,
    );
    expect(references.length).toBeGreaterThan(0);
    for (const reference of references) {
      const [, , group, name] = reference.split("/");
      expect(reference.startsWith("#/components/")).toBe(true);
      expect(Object.keys(document.components[group as "schemas"] ?? {})).toContain(name!);
    }
  });
});
