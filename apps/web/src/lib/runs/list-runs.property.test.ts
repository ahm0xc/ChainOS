import { beforeAll, expect, test } from "bun:test";

import * as fc from "fast-check";

import type { RunStatus } from "~/lib/db/schema";
import "~/lib/runner/test-database";

const { db } = await import("~/lib/db");
const { applyMigrations } = await import("~/lib/db/migrate");
const schema = await import("~/lib/db/schema");
const { uuidv7 } = await import("~/lib/id");
const { listRuns } = await import("./service");

type Seeded = {
  id: string;
  owner: string;
  slug: string;
  workflowId: string;
  status: RunStatus;
  isHidden: boolean;
};

const owners = [`list-${uuidv7()}`, `list-${uuidv7()}`];
const seeded: Seeded[] = [];
const statuses: RunStatus[] = ["success", "error", "canceled"];

beforeAll(async () => {
  await applyMigrations();
  const workflows: Omit<Seeded, "id" | "status">[] = [];
  const snapshots = new Map<string, string>();
  const projects = new Map<string, string>();
  for (const owner of owners) {
    await db.insert(schema.user).values({ id: owner, name: owner, email: `${owner}@example.com` });
    for (const slug of ["one", "two", "gone"]) {
      const projectId = uuidv7();
      await db.insert(schema.project).values({
        id: projectId,
        ownerId: owner,
        name: slug,
        slug,
        deletedAt: slug === "gone" ? new Date() : null,
      });
      for (const isTrashed of [false, false, true]) {
        const workflowId = uuidv7();
        const snapshotId = uuidv7();
        const graph = { nodes: [], edges: [] };
        await db.insert(schema.workflow).values({
          id: workflowId,
          projectId,
          name: "Listed",
          draftGraph: graph,
          deletedAt: isTrashed ? new Date() : null,
        });
        await db
          .insert(schema.workflowSnapshot)
          .values({ id: snapshotId, workflowId, hash: "hash", graph });
        snapshots.set(workflowId, snapshotId);
        projects.set(workflowId, projectId);
        workflows.push({ owner, slug, workflowId, isHidden: isTrashed || slug === "gone" });
      }
    }
  }
  for (let index = 0; index < 400; index++) {
    const target = workflows[(index * 7 + (index % 5)) % workflows.length]!;
    const status = statuses[index % 11 === 0 ? 1 : index % 3]!;
    const id = uuidv7();
    seeded.push({ ...target, id, status });
    await db.insert(schema.run).values({
      id,
      workflowId: target.workflowId,
      projectId: projects.get(target.workflowId)!,
      snapshotId: snapshots.get(target.workflowId)!,
      trigger: "manual",
      triggerNodeId: "start",
      status,
    });
  }
});

test("following the pages lists every matching run once, newest first", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.constantFrom(...owners),
      fc.option(fc.constantFrom("one", "two"), { nil: undefined }),
      fc.option(fc.nat(17), { nil: undefined }),
      fc.option(fc.constantFrom(...statuses), { nil: undefined }),
      fc.integer({ min: 1, max: 60 }),
      async (owner, projectSlug, workflowIndex, status, limit) => {
        const own = [...new Set(seeded.map((item) => item.workflowId))];
        const workflowId =
          workflowIndex === undefined ? undefined : own[workflowIndex % own.length];
        const expected = seeded
          .filter(
            (item) =>
              item.owner === owner &&
              !item.isHidden &&
              (!projectSlug || item.slug === projectSlug) &&
              (!workflowId || item.workflowId === workflowId) &&
              (!status || item.status === status),
          )
          .map((item) => item.id)
          .reverse();
        const listed: string[] = [];
        let cursor: string | undefined;
        do {
          const page = await listRuns(owner, { projectSlug, workflowId, status, cursor }, limit);
          expect(page.runs.length).toBeLessThanOrEqual(limit);
          listed.push(...page.runs.map((item) => item.id));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        expect(listed).toEqual(expected);
      },
    ),
    { numRuns: 120 },
  );
}, 30_000);
