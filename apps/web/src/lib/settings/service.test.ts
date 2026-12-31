import { beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { eq } = await import("drizzle-orm");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { getFailureEmails, patchSettings, setFailureEmails, updateSettings } =
  await import("./service");

const graph = { nodes: [], edges: [] };

async function addUser(label: string) {
  const id = `settings-${label}-${uuidv7()}`;
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.com` });
  return id;
}

async function addIncident(userId: string) {
  const projectId = uuidv7();
  const workflowId = uuidv7();
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Alerts", slug: `alerts-${projectId}` });
  await db
    .insert(schema.workflow)
    .values({ id: workflowId, projectId, name: "Failing", draftGraph: graph });
  await db
    .insert(schema.failureIncident)
    .values({ workflowId, userId, lastRunId: uuidv7(), openedAt: new Date() });
}

function incidentsOf(userId: string) {
  return db.select().from(schema.failureIncident).where(eq(schema.failureIncident.userId, userId));
}

const limits = {
  runRetentionDays: 7,
  maxRunsPerWorkflow: 100,
  stepPayloadLimitKb: 32,
  trashRetentionDays: 10,
};

beforeAll(async () => {
  await applyMigrations();
});

test("failure emails are on when the user has no settings row", async () => {
  const userId = await addUser("default");
  expect((await getFailureEmails(userId)).enabled).toBe(true);
});

test("turning failure emails off is read back", async () => {
  const userId = await addUser("off");
  await setFailureEmails(userId, false);
  expect((await getFailureEmails(userId)).enabled).toBe(false);
  await setFailureEmails(userId, true);
  expect((await getFailureEmails(userId)).enabled).toBe(true);
});

test("turning failure emails off deletes only that user's incidents", async () => {
  const userId = await addUser("incidents");
  const otherId = await addUser("bystander");
  await addIncident(userId);
  await addIncident(userId);
  await addIncident(otherId);
  await setFailureEmails(userId, true);
  expect(await incidentsOf(userId)).toHaveLength(2);
  await setFailureEmails(userId, false);
  expect(await incidentsOf(userId)).toHaveLength(0);
  expect(await incidentsOf(otherId)).toHaveLength(1);
});

test("saving the limits leaves failure emails as they were", async () => {
  const userId = await addUser("limits");
  await setFailureEmails(userId, false);
  await updateSettings(userId, limits);
  await updateSettings(userId, { ...limits, failureEmails: true } as typeof limits);
  expect((await getFailureEmails(userId)).enabled).toBe(false);
  const [row] = await db
    .select()
    .from(schema.userSettings)
    .where(eq(schema.userSettings.userId, userId));
  expect(row).toMatchObject(limits);
});

test("patching settings changes only the fields given", async () => {
  const userId = await addUser("patch");
  await updateSettings(userId, limits);
  const afterLimit = await patchSettings(userId, { runRetentionDays: 30 });
  expect(afterLimit).toMatchObject({ ...limits, runRetentionDays: 30, failureEmails: true });
  const afterEmails = await patchSettings(userId, { failureEmails: false });
  expect(afterEmails).toMatchObject({ ...limits, runRetentionDays: 30, failureEmails: false });
});
