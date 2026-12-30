import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac, createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { JsonValue, WorkflowGraph } from "@repo/engine/graph";
import { eq } from "drizzle-orm";

import "./test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { encryptSecret } = await import("~/lib/crypto");
const { handleWebhook } = await import("./webhook");
const { isAllowedIp } = await import("./webhook-access");
const { armTestListener, hasTestListener } = await import("./held-requests");
const { graphHash } = await import("./snapshots");
const { env } = await import("~/env");

const projectId = uuidv7();
const filesRoot = await mkdtemp(join(tmpdir(), "chainos-webhook-files-"));
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
const megabyte = 1024 * 1024;
const made = (): string => randomUUID();

const secrets = {
  HOOK_USER: "service",
  HOOK_PASSWORD: made(),
  HOOK_KEY: made(),
  JWT_SECRET: made(),
  JWT_PUBLIC: rsa.publicKey.export({ type: "spki", format: "pem" }).toString(),
  SIGNING_SECRET: made(),
};

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "options@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Options", slug: "webhook-options-test" });
  await db.insert(schema.secret).values(
    Object.entries(secrets).map(([name, value]) => ({
      id: uuidv7(),
      projectId,
      name,
      valueEncrypted: encryptSecret(value),
    })),
  );
});

afterAll(() => rm(filesRoot, { recursive: true, force: true }));

type Node = WorkflowGraph["nodes"][number];

function nodeOf(id: string, type: string, config: Record<string, JsonValue>): Node {
  return { id, type, key: id, position: { x: 0, y: 0 }, config, onError: "stop" };
}

async function hookOf(
  token: string,
  config: Record<string, JsonValue>,
  then: Node[] = [],
  isPublished = true,
) {
  const workflowId = uuidv7();
  const nodes = [nodeOf("hook", "webhook_trigger", config), ...then];
  const graph: WorkflowGraph = {
    nodes,
    edges: nodes.slice(1).map((node, index) => ({
      id: `e${index}`,
      source: nodes[index]!.id,
      sourceHandle: "out",
      target: node.id,
    })),
  };
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: token, draftGraph: graph });
  if (isPublished) {
    const snapshotId = uuidv7();
    await db
      .insert(schema.workflowSnapshot)
      .values({ id: snapshotId, workflowId, hash: graphHash(graph), graph, version: 1 });
    await db
      .update(schema.workflow)
      .set({ publishedSnapshotId: snapshotId, isActive: true })
      .where(eq(schema.workflow.id, workflowId));
  }
  await db
    .insert(schema.workflowTrigger)
    .values({ id: uuidv7(), workflowId, nodeId: "hook", type: "webhook", token });
  const url = `http://localhost:5690/api/hooks/${token}`;
  return {
    url,
    send: (init: RequestInit = {}, options = {}) =>
      handleWebhook(new Request(url, { method: "POST", ...init }), token, "live", options),
    test: (init: RequestInit = {}) =>
      handleWebhook(new Request(url, { method: "POST", ...init }), token, "test"),
    runs: () => db.select().from(schema.run).where(eq(schema.run.workflowId, workflowId)),
  };
}

async function finishedRunOf(hook: { runs: () => Promise<(typeof schema.run.$inferSelect)[]> }) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const [row] = await hook.runs();
    if (row && ["success", "error", "canceled"].includes(row.status)) return row;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("The run did not finish.");
}

function basic(username: string, password: string) {
  return { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}` };
}

function segment(value: JsonValue) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function hsToken(claims: JsonValue, secret = secrets.JWT_SECRET, algorithm = "HS256") {
  const content = `${segment({ alg: algorithm, typ: "JWT" })}.${segment(claims)}`;
  const hash = `sha${algorithm.slice(2)}`;
  return `${content}.${createHmac(hash, secret).update(content).digest("base64url")}`;
}

function rsToken(claims: JsonValue) {
  const content = `${segment({ alg: "RS256", typ: "JWT" })}.${segment(claims)}`;
  const signature = createSign("sha256").update(content).sign(rsa.privateKey, "base64url");
  return `${content}.${signature}`;
}

function bearer(token: string) {
  return { Authorization: `Bearer ${token}` };
}

const inAnHour = Math.floor(Date.now() / 1000) + 3600;

describe("authentication", () => {
  test("a webhook with no settings accepts any caller, as before", async () => {
    const hook = await hookOf("auth-none", {});
    const response = await hook.send({ body: "{}" });
    expect(response.status).toBe(202);
    expect(Object.keys(await response.json())).toEqual(["runId"]);
  });

  test("basic auth accepts the right pair and refuses the rest without saying why", async () => {
    const hook = await hookOf("auth-basic", {
      auth: "basic",
      authUsername: "{{ secrets.HOOK_USER }}",
      authPassword: "{{ secrets.HOOK_PASSWORD }}",
    });
    const refusals = [
      await hook.send(),
      await hook.send({ headers: basic("service", "wrong") }),
      await hook.send({ headers: basic("other", secrets.HOOK_PASSWORD) }),
      await hook.send({ headers: basic("service", "") }),
      await hook.send({ headers: { Authorization: `Bearer ${secrets.HOOK_PASSWORD}` } }),
    ];
    for (const refusal of refusals) {
      expect(refusal.status).toBe(401);
      expect(await refusal.json()).toEqual({ error: "Unauthorized." });
    }
    expect(await hook.runs()).toHaveLength(0);

    const accepted = await hook.send({ headers: basic("service", secrets.HOOK_PASSWORD) });
    expect(accepted.status).toBe(202);
    const [run] = await hook.runs();
    expect(JSON.stringify(run?.input)).not.toContain("Basic");
  });

  test("a password written into the workflow is refused instead of being used", async () => {
    const typedIn = ["typed", "in", "by", "hand"].join(" ");
    const hook = await hookOf("auth-literal", {
      auth: "basic",
      authUsername: "service",
      authPassword: typedIn,
    });
    expect((await hook.send({ headers: basic("service", typedIn) })).status).toBe(503);
    expect(await hook.runs()).toHaveLength(0);
  });

  test("a secret that does not exist lets nobody in", async () => {
    const hook = await hookOf("auth-missing", {
      auth: "header",
      authHeaderName: "X-Api-Key",
      authHeaderValue: "{{ secrets.NOT_SET }}",
    });
    expect((await hook.send({ headers: { "X-Api-Key": "" } })).status).toBe(401);
    expect((await hook.send()).status).toBe(401);
  });

  test("header auth compares the header and keeps it out of the run", async () => {
    const hook = await hookOf("auth-header", {
      auth: "header",
      authHeaderName: "X-Api-Key",
      authHeaderValue: "{{ secrets.HOOK_KEY }}",
    });
    expect((await hook.send()).status).toBe(401);
    expect(
      (await hook.send({ headers: { "X-Api-Key": secrets.HOOK_KEY.slice(0, -1) } })).status,
    ).toBe(401);
    expect((await hook.send({ headers: { "X-Api-Key": `${secrets.HOOK_KEY}x` } })).status).toBe(
      401,
    );
    expect(await hook.runs()).toHaveLength(0);

    const accepted = await hook.send({
      headers: { "X-Api-Key": secrets.HOOK_KEY, "X-Kept": "yes" },
    });
    expect(accepted.status).toBe(202);
    const [run] = await hook.runs();
    expect(run?.input).toMatchObject({ headers: { "x-kept": "yes" } });
    expect(JSON.stringify(run?.input)).not.toContain(secrets.HOOK_KEY);
  });

  test("JWT accepts a token signed with the shared secret and passes on its claims", async () => {
    const hook = await hookOf("auth-jwt", {
      auth: "jwt",
      jwtKey: "{{ secrets.JWT_SECRET }}",
      jwtIssuer: "billing",
      jwtAudience: "chainos",
    });
    const claims = { sub: "user_1", iss: "billing", aud: ["chainos", "other"], exp: inAnHour };
    const refused = [
      {},
      bearer("not.a.token"),
      bearer(hsToken(claims, "another-secret-entirely")),
      bearer(hsToken(claims, secrets.JWT_SECRET, "HS512")),
      bearer(`${segment({ alg: "none" })}.${segment(claims)}.`),
      bearer(hsToken({ ...claims, exp: Math.floor(Date.now() / 1000) - 5 })),
      bearer(hsToken({ ...claims, nbf: inAnHour })),
      bearer(hsToken({ ...claims, iss: "someone-else" })),
      bearer(hsToken({ ...claims, aud: "other" })),
    ];
    for (const headers of refused) {
      const response = await hook.send({ headers });
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: "Unauthorized." });
    }
    expect(await hook.runs()).toHaveLength(0);

    expect((await hook.send({ headers: bearer(hsToken(claims)) })).status).toBe(202);
    const [run] = await hook.runs();
    expect(run?.input).toMatchObject({ jwt: { sub: "user_1", iss: "billing" } });
    expect(JSON.stringify(run?.input)).not.toContain("Bearer");
  });

  test("JWT with a public key refuses a token signed with that key as a shared secret", async () => {
    const hook = await hookOf("auth-jwt-rsa", {
      auth: "jwt",
      jwtAlgorithm: "RS256",
      jwtKey: "{{ secrets.JWT_PUBLIC }}",
    });
    const claims = { sub: "user_2", exp: inAnHour };
    const confused = hsToken(claims, secrets.JWT_PUBLIC);
    expect((await hook.send({ headers: bearer(confused) })).status).toBe(401);
    const tampered = rsToken(claims).replace(/\.[^.]+\./, `.${segment({ sub: "admin" })}.`);
    expect((await hook.send({ headers: bearer(tampered) })).status).toBe(401);
    expect((await hook.send({ headers: bearer(rsToken(claims)) })).status).toBe(202);
    expect(await hook.runs()).toHaveLength(1);
  });

  test("an HMAC signature is checked against the exact bytes of the body", async () => {
    const hook = await hookOf("auth-hmac", {
      auth: "hmac",
      hmacSecret: "{{ secrets.SIGNING_SECRET }}",
      hmacHeader: "X-Hub-Signature-256",
      hmacPrefix: "sha256=",
      rawBody: "yes",
    });
    const body = '{"event":"paid",  "amount": 12.50}';
    const signature = createHmac("sha256", secrets.SIGNING_SECRET).update(body).digest("hex");
    const signed = (value: string) => ({ "X-Hub-Signature-256": value });

    expect((await hook.send({ body })).status).toBe(401);
    expect((await hook.send({ body, headers: signed(signature) })).status).toBe(401);
    expect((await hook.send({ body, headers: signed(`sha256=${"0".repeat(64)}`) })).status).toBe(
      401,
    );
    const altered = await hook.send({
      body: body.replace("12.50", "99.50"),
      headers: signed(`sha256=${signature}`),
    });
    expect(altered.status).toBe(401);
    expect(await altered.json()).toEqual({ error: "Unauthorized." });
    expect(await hook.runs()).toHaveLength(0);

    const accepted = await hook.send({
      body,
      headers: signed(`sha256=${signature.toUpperCase()}`),
    });
    expect(accepted.status).toBe(202);
    const [run] = await hook.runs();
    expect(run?.input).toMatchObject({ rawBody: body, body: { event: "paid" } });
  });

  test("an HMAC signature can be base64 and SHA-512", async () => {
    const hook = await hookOf("auth-hmac-base64", {
      auth: "hmac",
      hmacSecret: "{{ secrets.SIGNING_SECRET }}",
      hmacHeader: "X-Signature",
      hmacAlgorithm: "sha512",
      hmacEncoding: "base64",
    });
    const body = "plain text";
    const signature = createHmac("sha512", secrets.SIGNING_SECRET).update(body).digest("base64");
    expect((await hook.send({ body, headers: { "X-Signature": signature } })).status).toBe(202);
    expect((await hook.send({ body: "other", headers: { "X-Signature": signature } })).status).toBe(
      401,
    );
  });

  test("the test URL answers 503 for a draft whose settings are unfinished", async () => {
    const drafts: [string, Record<string, JsonValue>][] = [
      ["draft-header", { auth: "header", authHeaderValue: "{{ secrets.HOOK_KEY }}" }],
      ["draft-hmac", { auth: "hmac", hmacSecret: "{{ secrets.SIGNING_SECRET }}" }],
      ["draft-range", { ipAllowlist: "10.0.0.0/" }],
    ];
    for (const [token, config] of drafts) {
      const hook = await hookOf(token, config, [], false);
      void armTestListener(token, 2000);
      const response = await handleWebhook(
        new Request(hook.url, { method: "POST", headers: { "X-Api-Key": secrets.HOOK_KEY } }),
        token,
        "test",
        { trustedProxies: 0, remoteAddress: "8.8.8.8" },
      );
      expect(response.status).toBe(503);
      expect(hasTestListener(token)).toBe(true);
      expect(await hook.runs()).toHaveLength(0);
    }
  });

  test("the test URL makes the same check and a refused request leaves the listener open", async () => {
    const hook = await hookOf(
      "auth-test-url",
      { auth: "header", authHeaderName: "X-Api-Key", authHeaderValue: "{{ secrets.HOOK_KEY }}" },
      [],
      false,
    );
    const heard = armTestListener("auth-test-url", 5000);
    expect((await hook.test({ headers: { "X-Api-Key": "wrong" } })).status).toBe(401);
    expect(hasTestListener("auth-test-url")).toBe(true);
    expect(await hook.runs()).toHaveLength(0);

    const accepted = await hook.test({ headers: { "X-Api-Key": secrets.HOOK_KEY } });
    expect(accepted.status).toBe(202);
    expect(await heard).toBe(((await accepted.json()) as { runId: string }).runId);
  });
});

function formOf(parts: Record<string, string | File>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(parts)) form.append(name, value);
  return form;
}

function patterned(length: number) {
  return Uint8Array.from({ length }, (_, index) => index % 251);
}

async function withFilesystem<T>(maxMb: number, work: () => Promise<T>) {
  const before = {
    BINARY_DATA_MODE: env.BINARY_DATA_MODE,
    BINARY_DATA_DIR: env.BINARY_DATA_DIR,
    BINARY_DATA_MAX_MB: env.BINARY_DATA_MAX_MB,
  };
  Object.assign(env, {
    BINARY_DATA_MODE: "filesystem",
    BINARY_DATA_DIR: filesRoot,
    BINARY_DATA_MAX_MB: maxMb,
  });
  try {
    return await work();
  } finally {
    Object.assign(env, before);
  }
}

async function storedRunFolders() {
  return readdir(join(filesRoot, projectId)).catch(() => []);
}

describe("uploads", () => {
  test("a multipart form is left as text unless files are accepted", async () => {
    const hook = await hookOf("files-off", {});
    const response = await hook.send({ body: formOf({ note: "hello" }) });
    expect(response.status).toBe(202);
    const [run] = await hook.runs();
    const input = run?.input as { body: JsonValue; files?: JsonValue };
    expect(typeof input.body).toBe("string");
    expect(input.files).toBeUndefined();
  });

  test("a multipart form becomes fields and files", async () => {
    const hook = await hookOf("files-form", { files: "yes" }, [
      nodeOf("read", "set", {
        mode: "json",
        json: '{"name":"{{ trigger.files.report.name }}","note":"{{ trigger.body.note }}"}',
      }),
    ]);
    const bytes = patterned(3000);
    const response = await hook.send({
      body: formOf({
        note: "quarterly",
        ["__proto__"]: "kept as a plain field",
        report: new File([bytes], "../../q3 report.pdf", { type: "application/pdf" }),
      }),
    });
    expect(response.status).toBe(202);

    const run = await finishedRunOf(hook);
    expect(run.status).toBe("success");
    const steps = await db.select().from(schema.runStep).where(eq(schema.runStep.runId, run.id));
    expect(steps.find((step) => step.nodeId === "read")?.output).toEqual({
      name: "q3 report.pdf",
      note: "quarterly",
    });
    const trigger = steps.find((step) => step.nodeId === "hook")?.output as {
      body: Record<string, string>;
      files: Record<string, { name: string; mimeType: string; size: number; base64: string }>;
    };
    expect(trigger.body.note).toBe("quarterly");
    expect(Object.keys(trigger.body)).toContain("__proto__");
    expect(trigger.files.report).toMatchObject({
      name: "q3 report.pdf",
      mimeType: "application/pdf",
      size: 3000,
    });
    expect(trigger.files.report?.base64).not.toBe(Buffer.from(bytes).toString("base64"));
    expect(JSON.stringify(run.input)).not.toContain(Buffer.from(bytes).toString("base64"));
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  test("files are stored through the file store, at the limit and not over it", async () => {
    await withFilesystem(1, async () => {
      const hook = await hookOf("files-stored", { files: "yes" });
      const exact = patterned(megabyte);
      const accepted = await hook.send({
        body: formOf({ upload: new File([exact], "exact.bin", { type: "application/x-thing" }) }),
      });
      expect(accepted.status).toBe(202);
      const [run] = await hook.runs();
      const input = run!.input as { files: Record<string, { id: string; size: number }> };
      const file = input.files.upload;
      expect(file?.size).toBe(megabyte);
      expect(file?.id.startsWith(`filesystem:${projectId}/${run?.id}/`)).toBe(true);

      await finishedRunOf(hook);
      const before = await storedRunFolders();
      const over = await hook.send({
        body: formOf({
          first: new File([patterned(megabyte - 10)], "a.bin"),
          second: new File([patterned(11)], "b.bin"),
        }),
      });
      expect(over.status).toBe(413);
      expect(await over.json()).toEqual({
        error: "The files in the request are larger than 1 MB.",
      });
      expect(await hook.runs()).toHaveLength(1);
      expect(await storedRunFolders()).toEqual(before);
    });
  });

  test("a binary body becomes one file, and is cut off as it passes the limit", async () => {
    await withFilesystem(1, async () => {
      const hook = await hookOf("files-binary", { files: "yes" });
      const accepted = await hook.send({
        body: patterned(5000),
        headers: {
          "Content-Type": "image/png",
          "Content-Disposition": 'attachment; filename="shot.png"',
        },
      });
      expect(accepted.status).toBe(202);
      const [run] = await hook.runs();
      expect(run?.input).toMatchObject({
        body: null,
        files: { data: { name: "shot.png", mimeType: "image/png", size: 5000 } },
      });

      await finishedRunOf(hook);
      const before = await storedRunFolders();
      let sent = 0;
      const endless = new ReadableStream<Uint8Array>({
        pull(controller) {
          sent += 64 * 1024;
          controller.enqueue(new Uint8Array(64 * 1024));
        },
      });
      const over = await handleWebhook(
        new Request(hook.url, {
          method: "POST",
          body: endless,
          headers: { "Content-Type": "application/octet-stream" },
          duplex: "half",
        } as RequestInit),
        "files-binary",
        "live",
      );
      expect(over.status).toBe(413);
      expect(sent).toBeLessThan(2 * megabyte);
      expect(await hook.runs()).toHaveLength(1);
      expect(await storedRunFolders()).toEqual(before);
    });
  });

  test("a JSON body is still read as JSON when files are accepted", async () => {
    const hook = await hookOf("files-json", { files: "yes" });
    const response = await hook.send({
      body: '{"a":1}',
      headers: { "Content-Type": "application/json" },
    });
    expect(response.status).toBe(202);
    const [run] = await hook.runs();
    expect(run?.input).toMatchObject({ body: { a: 1 }, files: {} });
  });

  test("too many parts, a long field name and a broken form are refused", async () => {
    const hook = await hookOf("files-hostile", { files: "yes" });
    const many = formOf(
      Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`f${index}`, "x"])),
    );
    expect((await hook.send({ body: many })).status).toBe(413);
    expect((await hook.send({ body: formOf({ ["n".repeat(201)]: "x" }) })).status).toBe(400);
    const cutShort = await hook.send({
      body: '--b\r\nContent-Disposition: form-data; name="a"\r\n\r\nnever ends',
      headers: { "Content-Type": "multipart/form-data; boundary=b" },
    });
    expect(cutShort.status).toBe(400);
    const fields = await hook.send({
      body: formOf({ big: "x".repeat(env.WEBHOOK_BODY_LIMIT_KB * 1024 + 1) }),
    });
    expect(fields.status).toBe(413);
    expect(await hook.runs()).toHaveLength(0);
  });

  test("a signature covers an upload, and a refused one leaves no file behind", async () => {
    await withFilesystem(1, async () => {
      const hook = await hookOf("files-signed", {
        files: "yes",
        auth: "hmac",
        hmacSecret: "{{ secrets.SIGNING_SECRET }}",
        hmacHeader: "X-Signature",
      });
      const body = patterned(20_000);
      const signature = createHmac("sha256", secrets.SIGNING_SECRET).update(body).digest("hex");
      const headers = { "Content-Type": "application/octet-stream" };
      const before = await storedRunFolders();
      const refused = await hook.send({ body, headers: { ...headers, "X-Signature": "00" } });
      expect(refused.status).toBe(401);
      expect(await storedRunFolders()).toEqual(before);
      const accepted = await hook.send({ body, headers: { ...headers, "X-Signature": signature } });
      expect(accepted.status).toBe(202);
    });
  });
});

describe("IP allowlist", () => {
  test("an entry with a broken range allows nobody", () => {
    for (const entry of ["10.0.0.0/", "10.0.0.0/x", "10.0.0.0/ 8", "::/", "10.0.0.0/8/8"]) {
      expect(isAllowedIp("8.8.8.8", [entry])).toBe(false);
      expect(isAllowedIp("10.1.2.3", [entry])).toBe(false);
      expect(isAllowedIp("2001:db8::1", [entry])).toBe(false);
    }
    expect(isAllowedIp("10.1.2.3", ["10.0.0.0/", "10.0.0.0/8"])).toBe(true);
    expect(isAllowedIp("8.8.8.8", ["10.0.0.0/", "10.0.0.0/8"])).toBe(false);
  });

  test("only listed addresses and ranges get in", async () => {
    const hook = await hookOf("ip-direct", {
      ipAllowlist: "203.0.113.7, 198.51.100.0/24\n2001:db8::/32",
    });
    const from = (remoteAddress: string) => hook.send({}, { trustedProxies: 0, remoteAddress });
    expect((await from("203.0.113.7")).status).toBe(202);
    expect((await from("::ffff:203.0.113.7")).status).toBe(202);
    expect((await from("198.51.100.200")).status).toBe(202);
    expect((await from("2001:db8::1")).status).toBe(202);
    const refused = await from("203.0.113.8");
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "Forbidden." });
    expect((await from("2001:db9::1")).status).toBe(403);
    expect((await hook.send({}, { trustedProxies: 0 })).status).toBe(403);
    expect(await hook.runs()).toHaveLength(4);
  });

  test("behind a proxy only the address the proxy added counts", async () => {
    const hook = await hookOf("ip-proxied", { ipAllowlist: "203.0.113.7" });
    const through = (forwarded: string, trustedProxies: number | undefined) =>
      hook.send(
        { headers: { "X-Forwarded-For": forwarded } },
        { trustedProxies, remoteAddress: "10.0.0.2" },
      );
    expect((await through("203.0.113.7", 1)).status).toBe(202);
    expect((await through("203.0.113.7, 198.51.100.9", 1)).status).toBe(403);
    expect((await through("198.51.100.9, 203.0.113.7", 1)).status).toBe(202);
    expect((await through("203.0.113.7, 198.51.100.9, 10.0.0.1", 2)).status).toBe(403);
    expect((await through("198.51.100.9, 203.0.113.7, 10.0.0.1", 2)).status).toBe(202);
    expect((await through("203.0.113.7", 0)).status).toBe(403);
    expect((await through("203.0.113.7", undefined)).status).toBe(403);
  });
});

describe("replies", () => {
  test("an immediate reply can have its own status, headers and body", async () => {
    const hook = await hookOf("reply-custom", {
      responseCode: "200",
      responseHeaders: [
        { key: "X-Accepted", value: "yes" },
        { key: "Set-Cookie", value: "session=stolen" },
      ],
      responseBody: "ok",
    });
    const response = await hook.send();
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("x-accepted")).toBe("yes");
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(await hook.runs()).toHaveLength(1);
  });

  test("a reply when the workflow finishes carries the last node's output", async () => {
    const hook = await hookOf(
      "reply-finished",
      {
        respond: "finished",
        responseCode: "201",
        responseHeaders: [{ key: "X-Mode", value: "f" }],
      },
      [nodeOf("answer", "set", { mode: "json", json: '{"hello":"{{ trigger.body.name }}"}' })],
    );
    const response = await hook.send({ body: '{"name":"Ada"}' });
    expect(response.status).toBe(201);
    expect(response.headers.get("x-mode")).toBe("f");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(await response.json()).toEqual({ hello: "Ada" });
  });

  test("a workflow that fails answers 500 without the reason", async () => {
    const hook = await hookOf("reply-failed", { respond: "finished" }, [
      nodeOf("stop", "stop_and_error", { message: "internal detail" }),
    ]);
    const response = await hook.send();
    expect(response.status).toBe(500);
    const body = (await response.json()) as Record<string, JsonValue>;
    expect(body.status).toBe("error");
    expect(JSON.stringify(body)).not.toContain("internal detail");
  });

  test("a Respond to Webhook node still writes the reply", async () => {
    const hook = await hookOf("reply-node", { respond: "node" }, [
      nodeOf("respond", "respond_webhook", {
        status: "418",
        headers: [{ key: "X-From", value: "node" }],
        body: "teapot",
      }),
    ]);
    const response = await hook.send();
    expect(response.status).toBe(418);
    expect(response.headers.get("x-from")).toBe("node");
    expect(await response.text()).toBe("teapot");
  });

  test("HEAD starts a run only when it is the chosen method, and has no body", async () => {
    const any = await hookOf("head-any", {});
    const refused = await any.send({ method: "HEAD" });
    expect(refused.status).toBe(405);
    expect(refused.headers.get("allow")).toBe("GET, POST, PUT, PATCH, DELETE");
    expect(await any.runs()).toHaveLength(0);

    const head = await hookOf("head-only", { method: "HEAD" });
    const response = await head.send({ method: "HEAD" });
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
    expect((await head.send({ method: "GET" })).status).toBe(405);
    expect(await head.runs()).toHaveLength(1);
  });

  test("a preflight is answered for an allowed origin and starts no run", async () => {
    const hook = await hookOf("cors", {
      method: "POST",
      allowedOrigins: "https://app.example.com, https://admin.example.com",
      auth: "header",
      authHeaderName: "X-Api-Key",
      authHeaderValue: "{{ secrets.HOOK_KEY }}",
    });
    const preflight = await hook.send({
      method: "OPTIONS",
      headers: {
        Origin: "https://app.example.com",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "x-api-key, content-type",
      },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect(preflight.headers.get("access-control-allow-methods")).toBe("POST");
    expect(preflight.headers.get("access-control-allow-headers")).toBe("x-api-key, content-type");
    expect(preflight.headers.get("access-control-allow-credentials")).toBeNull();
    expect(preflight.headers.get("vary")).toBe("Origin");

    const stranger = await hook.send({
      method: "OPTIONS",
      headers: { Origin: "https://evil.example", "Access-Control-Request-Method": "POST" },
    });
    expect(stranger.status).toBe(204);
    expect(stranger.headers.get("access-control-allow-origin")).toBeNull();
    expect(stranger.headers.get("access-control-allow-methods")).toBeNull();

    const call = await hook.send({
      headers: { Origin: "https://app.example.com", "X-Api-Key": secrets.HOOK_KEY },
    });
    expect(call.status).toBe(202);
    expect(call.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    const refused = await hook.send({ headers: { Origin: "https://app.example.com" } });
    expect(refused.status).toBe(401);
    expect(refused.headers.get("access-control-allow-origin")).toBe("https://app.example.com");
    expect(await hook.runs()).toHaveLength(1);
  });

  test("a webhook with no allowed origins sends no CORS headers", async () => {
    const hook = await hookOf("cors-off", {});
    const response = await hook.send({ headers: { Origin: "https://app.example.com" } });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
    expect(response.headers.get("vary")).toBeNull();
  });

  test("link previewers are refused when bots are ignored", async () => {
    const hook = await hookOf("bots", { ignoreBots: "yes", method: "GET" });
    const as = (agent: string) => hook.send({ method: "GET", headers: { "User-Agent": agent } });
    expect((await as("Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)")).status).toBe(
      403,
    );
    expect((await as("WhatsApp/2.23.20.0")).status).toBe(403);
    expect((await as("curl/8.7.1")).status).toBe(202);
    expect(await hook.runs()).toHaveLength(1);
  });
});
