import { beforeAll, expect, test } from "bun:test";

import "~/lib/runner/test-database";

const { eq } = await import("drizzle-orm");
const { decryptSecret } = await import("~/lib/crypto");
const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { setSecrets } = await import("./service");

const userId = uuidv7();

beforeAll(async () => {
  await applyMigrations();
  await db.insert(schema.user).values({ id: userId, name: "Test", email: `${userId}@example.com` });
});

async function createProject() {
  const projectId = uuidv7();
  await db
    .insert(schema.project)
    .values({ id: projectId, ownerId: userId, name: "Test", slug: `secrets-${projectId}` });
  return projectId;
}

async function savedSecrets(projectId: string) {
  const rows = await db
    .select()
    .from(schema.secret)
    .where(eq(schema.secret.projectId, projectId))
    .orderBy(schema.secret.name);
  return rows.map((row) => ({ ...row, value: decryptSecret(row.valueEncrypted) }));
}

function numbered(count: number, value = "value") {
  return Array.from({ length: count }, (_, index) => ({
    name: `SECRET_${String(index).padStart(3, "0")}`,
    value: `${value}-${index}`,
  }));
}

// A round trip is one request to a remote database: a statement or batch on the client, or a
// statement, batch or commit inside an interactive transaction.
async function countRoundTrips(run: () => Promise<unknown>) {
  const client = db.$client;
  const { execute, batch, transaction } = client;
  const counts = { reads: 0, writes: 0 };
  const count = (statement: unknown) => {
    const text = typeof statement === "string" ? statement : (statement as { sql: string }).sql;
    if (/^\s*select/i.test(text)) counts.reads++;
    else counts.writes++;
  };
  client.execute = ((...args: Parameters<typeof execute>) => {
    count(args[0]);
    return execute(...args);
  }) as typeof execute;
  client.batch = ((...args: Parameters<typeof batch>) => {
    counts.writes++;
    return batch(...args);
  }) as typeof batch;
  client.transaction = (async (...args: Parameters<typeof transaction>) => {
    const started = await transaction(...args);
    return {
      ...started,
      execute: (statement: Parameters<typeof started.execute>[0]) => {
        count(statement);
        return started.execute(statement);
      },
      batch: (statements: Parameters<typeof started.batch>[0]) => {
        counts.writes++;
        return started.batch(statements);
      },
      commit: () => {
        counts.writes++;
        return started.commit();
      },
    };
  }) as typeof transaction;
  try {
    await run();
  } finally {
    Object.assign(client, { execute, batch, transaction });
  }
  return { ...counts, total: counts.reads + counts.writes };
}

test("new names are inserted and existing names are updated", async () => {
  const projectId = await createProject();
  await setSecrets(userId, {
    projectId,
    secrets: [
      { name: "KEEP", value: "kept" },
      { name: "CHANGE", value: "before" },
    ],
  });
  const [before] = await savedSecrets(projectId);
  await db
    .update(schema.secret)
    .set({ createdAt: new Date(1000), updatedAt: new Date(1000) })
    .where(eq(schema.secret.projectId, projectId));

  await setSecrets(userId, {
    projectId,
    secrets: [
      { name: "CHANGE", value: "after" },
      { name: "NEW", value: "added" },
    ],
  });

  const saved = await savedSecrets(projectId);
  expect(saved.map((row) => [row.name, row.value])).toEqual([
    ["CHANGE", "after"],
    ["KEEP", "kept"],
    ["NEW", "added"],
  ]);
  const [changed, kept] = saved;
  expect(changed!.id).toBe(before!.id);
  expect(changed!.createdAt.getTime()).toBe(1000);
  expect(changed!.updatedAt.getTime()).toBeGreaterThan(1000);
  expect(kept!.updatedAt.getTime()).toBe(1000);
});

test("the same name twice in one call ends with the last value", async () => {
  const projectId = await createProject();
  await setSecrets(userId, {
    projectId,
    secrets: [
      { name: "TWICE", value: "first" },
      { name: "OTHER", value: "other" },
      { name: "TWICE", value: "last" },
    ],
  });
  expect((await savedSecrets(projectId)).map((row) => [row.name, row.value])).toEqual([
    ["OTHER", "other"],
    ["TWICE", "last"],
  ]);
});

test("an empty list writes nothing", async () => {
  const projectId = await createProject();
  const trips = await countRoundTrips(() => setSecrets(userId, { projectId, secrets: [] }));
  expect(trips.writes).toBe(0);
  expect(await savedSecrets(projectId)).toEqual([]);
});

test("a project that is not owned is refused before anything is written", async () => {
  const projectId = await createProject();
  const attempt = setSecrets(uuidv7(), { projectId, secrets: numbered(2) });
  expect(attempt).rejects.toMatchObject({ isNotFound: true });
  await attempt.catch(() => undefined);
  expect(await savedSecrets(projectId)).toEqual([]);
});

test("nothing is saved when one secret of a large list fails", async () => {
  const projectId = await createProject();
  await setSecrets(userId, { projectId, secrets: [{ name: "SECRET_000", value: "original" }] });
  await db.$client.execute(
    `create trigger secret_test_refusal before insert on secret
     when new.project_id = '${projectId}' and new.name = 'SECRET_199'
     begin select raise(abort, 'refused'); end`,
  );
  try {
    const attempt = setSecrets(userId, { projectId, secrets: numbered(200, "replaced") });
    expect(attempt).rejects.toThrow();
    await attempt.catch(() => undefined);
  } finally {
    await db.$client.execute("drop trigger secret_test_refusal");
  }
  expect((await savedSecrets(projectId)).map((row) => [row.name, row.value])).toEqual([
    ["SECRET_000", "original"],
  ]);
});

test("setting 30 secrets is one read and one write", async () => {
  const projectId = await createProject();
  const trips = await countRoundTrips(() =>
    setSecrets(userId, { projectId, secrets: numbered(30) }),
  );
  expect(trips).toEqual({ reads: 1, writes: 1, total: 2 });
  expect(await savedSecrets(projectId)).toHaveLength(30);
});

test("setting the largest list of 200 secrets is still one write", async () => {
  const projectId = await createProject();
  const secrets = numbered(200);
  const trips = await countRoundTrips(() => setSecrets(userId, { projectId, secrets }));
  expect(trips).toEqual({ reads: 1, writes: 1, total: 2 });
  const saved = await savedSecrets(projectId);
  expect(saved.map((row) => row.value)).toEqual(secrets.map((entry) => entry.value));
});
