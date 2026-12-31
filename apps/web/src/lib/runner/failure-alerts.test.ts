import { beforeAll, describe, expect, mock, test } from "bun:test";

import type { EmailMessage } from "~/lib/email/client";

import "./test-database";

function fakeTemplate(kind: string) {
  return (input: unknown): EmailMessage => ({
    subject: kind,
    text: JSON.stringify(input),
    html: "",
  });
}

void mock.module("../email/templates/run-failure", () => ({
  runFailedEmail: fakeTemplate("failed"),
  stillFailingEmail: fakeTemplate("still"),
  recoveredEmail: fakeTemplate("recovered"),
  alertsPausedEmail: fakeTemplate("paused"),
  failingSummaryEmail: fakeTemplate("summary"),
}));

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { dueAlert, failureAlertLimits, trackFailureAlerts } = await import("./failure-alerts");

const hour = 60 * 60_000;
const start = Date.UTC(2026, 0, 1);

type Sent = { to: string; kind: string; input: Record<string, unknown> };

async function createOwner(failureEmails?: boolean) {
  const userId = uuidv7();
  const email = `alerts-${userId}@example.com`;
  await db.insert(schema.user).values({ id: userId, name: "Test", email });
  if (failureEmails !== undefined) {
    await db.insert(schema.userSettings).values({ userId, failureEmails });
  }
  const projectId = uuidv7();
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Alerts", slug: `alerts-${projectId}` });
  const sent: Sent[] = [];
  let now = start;
  const deps = {
    enabled: true,
    now: () => now,
    send: async (to: string, message: EmailMessage) => {
      sent.push({ to, kind: message.subject, input: JSON.parse(message.text) });
    },
  };
  async function createWorkflow(name = "Sync orders") {
    const workflowId = uuidv7();
    await db
      .insert(schema.workflow)
      .values({ id: workflowId, projectId, name, draftGraph: { nodes: [], edges: [] } });
    return workflowId;
  }
  function finish(
    workflowId: string,
    status: "error" | "success" | "canceled",
    extra: { trigger?: "schedule" | "manual" | "mcp" | "error"; parentRunId?: string } = {},
  ) {
    return trackFailureAlerts(
      {
        id: uuidv7(),
        workflowId,
        trigger: extra.trigger ?? "schedule",
        parentRunId: extra.parentRunId ?? null,
      },
      status,
      status === "error" ? { message: "No orders", nodeId: null } : null,
      deps,
    );
  }
  return {
    userId,
    email,
    sent,
    createWorkflow,
    finish,
    at: (time: number) => {
      now = time;
    },
  };
}

async function incidentOf(workflowId: string) {
  const [row] = await db
    .select()
    .from(schema.failureIncident)
    .where(eq(schema.failureIncident.workflowId, workflowId));
  return row ?? null;
}

beforeAll(async () => {
  await applyMigrations();
});

describe("dueAlert", () => {
  test("first alert, reminders by offset and nothing after the last", () => {
    const offsets = failureAlertLimits.reminderOffsetsMs;
    const alertedAt = new Date(start);
    expect(dueAlert({ alertedAt: null, remindersSent: 0 }, start)).toEqual({ kind: "first" });
    expect(dueAlert({ alertedAt, remindersSent: 0 }, start + offsets[0]! - 1)).toBeNull();
    expect(dueAlert({ alertedAt, remindersSent: 0 }, start + offsets[0]!)).toEqual({
      kind: "reminder",
      final: false,
    });
    expect(dueAlert({ alertedAt, remindersSent: offsets.length - 1 }, start + 1000 * hour)).toEqual(
      { kind: "reminder", final: true },
    );
    expect(dueAlert({ alertedAt, remindersSent: offsets.length }, start + 1000 * hour)).toBeNull();
  });
});

describe("failure alerts", () => {
  test("the first failure sends one email and repeats send none", async () => {
    const owner = await createOwner();
    const workflowId = await owner.createWorkflow();
    await owner.finish(workflowId, "error");
    owner.at(start + 10 * 60_000);
    await owner.finish(workflowId, "error");
    await owner.finish(workflowId, "error");
    expect(owner.sent.map((mail) => mail.kind)).toEqual(["failed"]);
    expect(owner.sent[0]!.to).toBe(owner.email);
    expect(owner.sent[0]!.input.runUrl).toContain(`/${workflowId}/runs/`);
    expect((await incidentOf(workflowId))?.failuresSinceEmail).toBe(2);
  });

  test("reminders follow the offsets, the last is final, then silence", async () => {
    const owner = await createOwner();
    const workflowId = await owner.createWorkflow();
    await owner.finish(workflowId, "error");
    const offsets = failureAlertLimits.reminderOffsetsMs;
    for (const [index, offset] of offsets.entries()) {
      owner.at(start + offset - 60_000);
      await owner.finish(workflowId, "error");
      expect(owner.sent).toHaveLength(index + 1);
      owner.at(start + offset);
      await owner.finish(workflowId, "error");
      expect(owner.sent).toHaveLength(index + 2);
      const reminder = owner.sent.at(-1)!;
      expect(reminder.kind).toBe("still");
      expect(reminder.input.final).toBe(index === offsets.length - 1);
      expect(reminder.input.failures).toBe(2);
      expect(reminder.input.failingForMs).toBe(offset);
    }
    owner.at(start + 1000 * hour);
    await owner.finish(workflowId, "error");
    expect(owner.sent).toHaveLength(offsets.length + 1);
  });

  test("success closes the incident and sends recovered only if alerted", async () => {
    const owner = await createOwner();
    const alerted = await owner.createWorkflow();
    await owner.finish(alerted, "error");
    owner.at(start + 2 * hour);
    await owner.finish(alerted, "success");
    expect(owner.sent.map((mail) => mail.kind)).toEqual(["failed", "recovered"]);
    expect(owner.sent.at(-1)!.input.failedForMs).toBe(2 * hour);
    expect(await incidentOf(alerted)).toBeNull();

    await owner.finish(alerted, "success");
    expect(owner.sent).toHaveLength(2);

    const other = await createOwner(false);
    const quiet = await other.createWorkflow();
    await other.finish(quiet, "error");
    expect(await incidentOf(quiet)).toBeNull();
  });

  test("an unalerted incident closes without a recovered email", async () => {
    const owner = await createOwner();
    const workflowId = await owner.createWorkflow();
    await db.insert(schema.failureIncident).values({
      workflowId,
      userId: owner.userId,
      lastRunId: uuidv7(),
      openedAt: new Date(start),
      failuresSinceEmail: 3,
    });
    await owner.finish(workflowId, "success");
    expect(owner.sent).toHaveLength(0);
    expect(await incidentOf(workflowId)).toBeNull();
  });

  test("quiet triggers, child runs and canceled runs are ignored", async () => {
    const owner = await createOwner();
    const workflowId = await owner.createWorkflow();
    await owner.finish(workflowId, "error", { trigger: "manual" });
    await owner.finish(workflowId, "error", { trigger: "mcp" });
    await owner.finish(workflowId, "error", { trigger: "error" });
    await owner.finish(workflowId, "error", { parentRunId: uuidv7() });
    await owner.finish(workflowId, "canceled");
    expect(owner.sent).toHaveLength(0);
    expect(await incidentOf(workflowId)).toBeNull();
  });

  test("nothing is sent when the setting is off or email is not configured", async () => {
    const owner = await createOwner(false);
    const workflowId = await owner.createWorkflow();
    await owner.finish(workflowId, "error");
    expect(owner.sent).toHaveLength(0);

    const unconfigured = await createOwner();
    const other = await unconfigured.createWorkflow();
    const sent: EmailMessage[] = [];
    await trackFailureAlerts(
      { id: uuidv7(), workflowId: other, trigger: "schedule", parentRunId: null },
      "error",
      null,
      { enabled: false, send: async (_to, message) => void sent.push(message) },
    );
    expect(sent).toHaveLength(0);
    expect(await incidentOf(other)).toBeNull();
  });

  test("the cap pauses alerts and a summary reports what was held back", async () => {
    const owner = await createOwner();
    const workflows = [];
    for (let index = 0; index < 8; index++) {
      workflows.push(await owner.createWorkflow(`Workflow ${index}`));
    }
    for (const workflowId of workflows) await owner.finish(workflowId, "error");
    expect(owner.sent.map((mail) => mail.kind)).toEqual([
      "failed",
      "failed",
      "failed",
      "failed",
      "failed",
      "paused",
    ]);
    expect(owner.sent.at(-1)!.input.pausedMinutes).toBe(60);

    owner.at(start + 30 * 60_000);
    await owner.finish(workflows[6]!, "error");
    expect(owner.sent).toHaveLength(6);

    owner.at(start + 61 * 60_000);
    await owner.finish(workflows[5]!, "error");
    expect(owner.sent).toHaveLength(7);
    const summary = owner.sent.at(-1)!;
    expect(summary.kind).toBe("summary");
    const listed = summary.input.workflows as { name: string; failures: number }[];
    expect(listed.map((entry) => entry.name).sort()).toEqual([
      "Workflow 5",
      "Workflow 6",
      "Workflow 7",
    ]);
    expect(listed.find((entry) => entry.name === "Workflow 5")?.failures).toBe(2);
    expect(listed.find((entry) => entry.name === "Workflow 6")?.failures).toBe(2);

    for (const workflowId of workflows.slice(5)) {
      expect((await incidentOf(workflowId))?.alertedAt).not.toBeNull();
    }
  });

  test("two concurrent failures of a new incident send one email", async () => {
    const owner = await createOwner();
    const workflowId = await owner.createWorkflow();
    await Promise.all([owner.finish(workflowId, "error"), owner.finish(workflowId, "error")]);
    expect(owner.sent.map((mail) => mail.kind)).toEqual(["failed"]);
    expect((await incidentOf(workflowId))?.alertedAt).not.toBeNull();
  });

  test("a send that throws does not fail and is not retried", async () => {
    const owner = await createOwner();
    const workflowId = await owner.createWorkflow();
    const error = console.error;
    console.error = () => undefined;
    try {
      await trackFailureAlerts(
        { id: uuidv7(), workflowId, trigger: "schedule", parentRunId: null },
        "error",
        null,
        {
          enabled: true,
          now: () => start,
          send: async () => {
            throw new Error("Provider down");
          },
        },
      );
    } finally {
      console.error = error;
    }
    await owner.finish(workflowId, "error");
    expect(owner.sent).toHaveLength(0);
    expect((await incidentOf(workflowId))?.alertedAt).not.toBeNull();
  });
});
