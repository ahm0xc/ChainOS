import { and, eq, inArray, isNull, ne, sql } from "drizzle-orm";

import { env } from "~/env";
import { db } from "~/lib/db";
import {
  failureAlertWindow,
  failureIncident,
  project,
  user,
  userSettings,
  workflow,
} from "~/lib/db/schema";
import type { RunError, RunStatus, RunTrigger } from "~/lib/db/schema";
import { emailEnabled, sendEmail } from "~/lib/email/client";
import type { EmailMessage } from "~/lib/email/client";
import {
  alertsPausedEmail,
  failingSummaryEmail,
  recoveredEmail,
  runFailedEmail,
  stillFailingEmail,
} from "~/lib/email/templates/run-failure";

import { sendsErrorWorkflow } from "./error-workflow";

const hour = 60 * 60_000;

export const failureAlertLimits = {
  reminderOffsetsMs: [1, 6, 24, 48, 72, 96, 120, 144, 168].map((hours) => hours * hour),
  emailsPerWindow: 5,
  windowMs: 60 * 60_000,
};

export type FailureAlertDeps = {
  now?: () => number;
  send?: (to: string, message: EmailMessage) => Promise<void>;
  enabled?: boolean;
};

type FinishedRun = {
  id: string;
  workflowId: string;
  trigger: RunTrigger;
  parentRunId: string | null;
};

type IncidentState = { alertedAt: Date | null; remindersSent: number };

export type DueAlert = { kind: "first" } | { kind: "reminder"; final: boolean } | null;

export function dueAlert(incident: IncidentState, now: number): DueAlert {
  if (!incident.alertedAt) return { kind: "first" };
  const offsets = failureAlertLimits.reminderOffsetsMs;
  const offset = offsets[incident.remindersSent];
  if (offset === undefined || now < incident.alertedAt.getTime() + offset) return null;
  return { kind: "reminder", final: incident.remindersSent === offsets.length - 1 };
}

function appUrl(path: string) {
  return new URL(path, env.BETTER_AUTH_URL).toString();
}

const settingsUrl = () => appUrl("/settings");
const workflowUrl = (projectSlug: string, workflowId: string) =>
  appUrl(`/p/${projectSlug}/${workflowId}`);

async function ownerOf(workflowId: string) {
  const [owner] = await db
    .select({
      workflowName: workflow.name,
      projectSlug: project.slug,
      userId: project.ownerId,
      email: user.email,
      failureEmails: userSettings.failureEmails,
    })
    .from(workflow)
    .innerJoin(project, eq(project.id, workflow.projectId))
    .innerJoin(user, eq(user.id, project.ownerId))
    .leftJoin(userSettings, eq(userSettings.userId, project.ownerId))
    .where(eq(workflow.id, workflowId));
  if (!owner || owner.failureEmails === false) return null;
  return owner;
}

async function claimCapSlot(userId: string, now: number) {
  const expired = sql`${failureAlertWindow.startedAt} <= ${now - failureAlertLimits.windowMs}`;
  const [window] = await db
    .insert(failureAlertWindow)
    .values({ userId, startedAt: new Date(now), emailsSent: 1 })
    .onConflictDoUpdate({
      target: failureAlertWindow.userId,
      set: {
        startedAt: sql`case when ${expired} then ${now} else ${failureAlertWindow.startedAt} end`,
        emailsSent: sql`case when ${expired} then 1 else ${failureAlertWindow.emailsSent} + 1 end`,
      },
    })
    .returning({ emailsSent: failureAlertWindow.emailsSent });
  return window?.emailsSent ?? Number.POSITIVE_INFINITY;
}

async function deliver(
  send: NonNullable<FailureAlertDeps["send"]>,
  to: string,
  message: EmailMessage,
) {
  await send(to, message).catch((failure: unknown) => {
    console.error(`Could not send the failure alert "${message.subject}"`, failure);
  });
}

async function onFailure(
  row: FinishedRun,
  error: RunError | null,
  now: number,
  send: NonNullable<FailureAlertDeps["send"]>,
) {
  const owner = await ownerOf(row.workflowId);
  if (!owner) return;
  const [incident] = await db
    .insert(failureIncident)
    .values({
      workflowId: row.workflowId,
      userId: owner.userId,
      lastRunId: row.id,
      openedAt: new Date(now),
      failuresSinceEmail: 1,
    })
    .onConflictDoUpdate({
      target: failureIncident.workflowId,
      set: {
        userId: owner.userId,
        lastRunId: row.id,
        failuresSinceEmail: sql`${failureIncident.failuresSinceEmail} + 1`,
      },
    })
    .returning();
  if (!incident) return;
  const due = dueAlert(incident, now);
  if (!due) return;

  const slot = await claimCapSlot(owner.userId, now);
  if (slot === failureAlertLimits.emailsPerWindow + 1) {
    await deliver(
      send,
      owner.email,
      alertsPausedEmail({
        pausedMinutes: Math.round(failureAlertLimits.windowMs / 60_000),
        appUrl: env.BETTER_AUTH_URL,
        settingsUrl: settingsUrl(),
      }),
    );
    return;
  }
  if (slot > failureAlertLimits.emailsPerWindow) return;

  const at = new Date(now);
  const runUrl = appUrl(`/p/${owner.projectSlug}/${row.workflowId}/runs/${row.id}`);
  const errorMessage = error?.message ?? "The run failed.";

  if (due.kind === "reminder") {
    const [claimed] = await db
      .update(failureIncident)
      .set({ remindersSent: incident.remindersSent + 1, lastEmailAt: at, failuresSinceEmail: 0 })
      .where(
        and(
          eq(failureIncident.workflowId, row.workflowId),
          eq(failureIncident.remindersSent, incident.remindersSent),
        ),
      )
      .returning({ workflowId: failureIncident.workflowId });
    if (!claimed) return;
    await deliver(
      send,
      owner.email,
      stillFailingEmail({
        workflowName: owner.workflowName,
        errorMessage,
        runUrl,
        failingForMs: now - incident.openedAt.getTime(),
        failures: incident.failuresSinceEmail,
        final: due.final,
        settingsUrl: settingsUrl(),
      }),
    );
    return;
  }

  const [claimed] = await db
    .update(failureIncident)
    .set({ alertedAt: at, lastEmailAt: at, failuresSinceEmail: 0 })
    .where(and(eq(failureIncident.workflowId, row.workflowId), isNull(failureIncident.alertedAt)))
    .returning({ workflowId: failureIncident.workflowId });
  if (!claimed) return;

  const waiting = await db
    .select({
      workflowId: failureIncident.workflowId,
      failures: failureIncident.failuresSinceEmail,
      name: workflow.name,
      projectSlug: project.slug,
    })
    .from(failureIncident)
    .innerJoin(workflow, eq(workflow.id, failureIncident.workflowId))
    .innerJoin(project, eq(project.id, workflow.projectId))
    .where(
      and(
        eq(failureIncident.userId, owner.userId),
        isNull(failureIncident.alertedAt),
        isNull(workflow.deletedAt),
        ne(failureIncident.workflowId, row.workflowId),
      ),
    );
  const others =
    waiting.length === 0
      ? []
      : await db
          .update(failureIncident)
          .set({ alertedAt: at, lastEmailAt: at, failuresSinceEmail: 0 })
          .where(
            and(
              inArray(
                failureIncident.workflowId,
                waiting.map((entry) => entry.workflowId),
              ),
              isNull(failureIncident.alertedAt),
            ),
          )
          .returning({ workflowId: failureIncident.workflowId });

  if (others.length === 0) {
    await deliver(
      send,
      owner.email,
      runFailedEmail({
        workflowName: owner.workflowName,
        errorMessage,
        runUrl,
        settingsUrl: settingsUrl(),
      }),
    );
    return;
  }
  const claimedIds = new Set(others.map((entry) => entry.workflowId));
  await deliver(
    send,
    owner.email,
    failingSummaryEmail({
      workflows: [
        {
          name: owner.workflowName,
          url: workflowUrl(owner.projectSlug, row.workflowId),
          failures: incident.failuresSinceEmail,
        },
        ...waiting
          .filter((entry) => claimedIds.has(entry.workflowId))
          .map((entry) => ({
            name: entry.name,
            url: workflowUrl(entry.projectSlug, entry.workflowId),
            failures: entry.failures,
          })),
      ],
      settingsUrl: settingsUrl(),
    }),
  );
}

async function onSuccess(
  row: FinishedRun,
  now: number,
  send: NonNullable<FailureAlertDeps["send"]>,
) {
  const [closed] = await db
    .delete(failureIncident)
    .where(eq(failureIncident.workflowId, row.workflowId))
    .returning();
  if (!closed?.alertedAt) return;
  const owner = await ownerOf(row.workflowId);
  if (!owner) return;
  const slot = await claimCapSlot(owner.userId, now);
  if (slot > failureAlertLimits.emailsPerWindow) return;
  await deliver(
    send,
    owner.email,
    recoveredEmail({
      workflowName: owner.workflowName,
      workflowUrl: workflowUrl(owner.projectSlug, row.workflowId),
      failedForMs: now - closed.openedAt.getTime(),
      settingsUrl: settingsUrl(),
    }),
  );
}

export async function trackFailureAlerts(
  row: FinishedRun,
  status: RunStatus,
  error: RunError | null,
  deps: FailureAlertDeps = {},
) {
  if (!(deps.enabled ?? emailEnabled) || !sendsErrorWorkflow(row)) return;
  const now = (deps.now ?? Date.now)();
  const send = deps.send ?? sendEmail;
  if (status === "error") await onFailure(row, error, now, send);
  else if (status === "success") await onSuccess(row, now, send);
}
