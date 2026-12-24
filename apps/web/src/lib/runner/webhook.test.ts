import { beforeAll, describe, expect, test } from "bun:test";

import { installOf } from "@repo/engine/registry";

import "./test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { encryptSecret } = await import("~/lib/crypto");
const { installedValuesOf } = await import("~/lib/plugins/service");
const { responseOf } = await import("./webhook");

const projectId = uuidv7();
const slackId = uuidv7();

beforeAll(async () => {
  await applyMigrations();
  const userId = uuidv7();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: "webhook@example.com" });
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: "webhook-test" });
  await db.insert(schema.installedPlugin).values({
    id: slackId,
    projectId,
    plugin: "slack",
    type: "bot",
    name: "Slack",
    valuesEncrypted: encryptSecret(JSON.stringify({ botToken: "xoxb-1" })),
  });
});

test("a trigger only reads an installed plugin of its own kind", async () => {
  const slackBot = installOf("slack", "bot");
  const slackWebhook = installOf("slack", "webhook");
  const githubToken = installOf("github", "token");
  expect(await installedValuesOf(projectId, slackBot, slackId)).toEqual({ botToken: "xoxb-1" });
  expect(await installedValuesOf(projectId, slackWebhook, slackId)).toBeNull();
  expect(await installedValuesOf(projectId, githubToken, slackId)).toBeNull();
  expect(await installedValuesOf(uuidv7(), slackBot, slackId)).toBeNull();
});

describe("webhook replies", () => {
  test("an HTML reply runs in an origin of its own", async () => {
    const reply = responseOf(200, { "Content-Type": "text/html" }, "<script>1</script>");
    const policy = reply.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("sandbox");
    expect(policy).not.toContain("allow-same-origin");
    expect(reply.headers.get("x-content-type-options")).toBe("nosniff");
    expect(await reply.text()).toBe("<script>1</script>");
  });

  test("a workflow cannot loosen the policy or set cookies", () => {
    const { headers } = responseOf(
      200,
      {
        "content-security-policy": "default-src *",
        "Set-Cookie": "session=stolen",
        "Clear-Site-Data": '"cookies"',
        "X-Custom": "kept",
      },
      { ok: true },
    );
    expect(headers.get("content-security-policy")).toContain("sandbox allow-downloads");
    expect(headers.get("set-cookie")).toBeNull();
    expect(headers.get("clear-site-data")).toBeNull();
    expect(headers.get("x-custom")).toBe("kept");
  });
});
