import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { mcpResource } from "~/lib/auth";
import { requireUser } from "~/lib/auth/session";

import { listActivity } from "./activity";
import { clientSummary, listConnections, revokeConnection, setActivityLog } from "./connections";
import { activityLogEnabled } from "./context";

export const getConsentClient = createServerFn({ method: "GET" })
  .validator(z.object({ clientId: z.string().min(1) }))
  .handler(async ({ data }) => {
    await requireUser();
    return clientSummary(data.clientId);
  });

export const getMcpConnections = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  return { serverUrl: mcpResource, connections: await listConnections(user.id) };
});

export const getMcpActivity = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser();
  const [activity, logActivity] = await Promise.all([
    listActivity(user.id, 50),
    activityLogEnabled(user.id),
  ]);
  return { activity, logActivity };
});

export const revokeMcpConnection = createServerFn({ method: "POST" })
  .validator(z.object({ clientId: z.string().min(1) }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    await revokeConnection(user.id, data.clientId);
  });

export const setMcpActivityLog = createServerFn({ method: "POST" })
  .validator(z.object({ enabled: z.boolean() }))
  .handler(async ({ data }) => {
    const user = await requireUser();
    await setActivityLog(user.id, data.enabled);
    return { enabled: data.enabled };
  });
