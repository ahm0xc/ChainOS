import { defineHandler } from "hamur/server";
import { z } from "zod";

import { mcpResource } from "../auth/index";
import { requireUser } from "../auth/session";
import { listActivity } from "./activity";
import { clientSummary, listConnections, revokeConnection, setActivityLog } from "./connections";
import { activityLogEnabled } from "./context";

export const getConsentClient = defineHandler({
  method: "GET",
  input: z.object({ clientId: z.string().min(1) }),
  handler: async (data) => {
    await requireUser();
    return clientSummary(data.clientId);
  },
});

export const getMcpConnections = defineHandler({
  method: "GET",
  handler: async () => {
    const user = await requireUser();
    return { serverUrl: mcpResource, connections: await listConnections(user.id) };
  },
});

export const getMcpActivity = defineHandler({
  method: "GET",
  handler: async () => {
    const user = await requireUser();
    const [activity, logActivity] = await Promise.all([
      listActivity(user.id, 50),
      activityLogEnabled(user.id),
    ]);
    return { activity, logActivity };
  },
});

export const revokeMcpConnection = defineHandler({
  input: z.object({ clientId: z.string().min(1) }),
  handler: async (data) => {
    const user = await requireUser();
    await revokeConnection(user.id, data.clientId);
  },
});

export const setMcpActivityLog = defineHandler({
  input: z.object({ enabled: z.boolean() }),
  handler: async (data) => {
    const user = await requireUser();
    await setActivityLog(user.id, data.enabled);
    return { enabled: data.enabled };
  },
});
