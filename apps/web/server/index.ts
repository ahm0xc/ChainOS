import { defineServer } from "hamur/server";

import { errorMessagesPlugin } from "./error-messages";
import { runnerPlugin } from "./runner-plugin";

export { getSession, getSocialProviders } from "./auth/functions";
export {
  getConsentClient,
  getMcpActivity,
  getMcpConnections,
  revokeMcpConnection,
  setMcpActivityLog,
} from "./mcp/functions";
export { getOverview } from "./overview/functions";
export {
  createPlugin,
  deletePlugin,
  getPluginRedirectUri,
  listPlugins,
  renamePlugin,
  startPluginOAuth,
  testPlugin,
} from "./plugins/functions";
export {
  createProject,
  getProject,
  listProjects,
  trashProject,
  updateProject,
} from "./projects/functions";
export { getRun, listRuns, listenForTestWebhook, startRun, stopRun } from "./runs/functions";
export { deleteSecret, listSecrets, setSecret } from "./secrets/functions";
export { getSettings, updateSettings } from "./settings/functions";
export { deleteStorageEntry, listStorageEntries } from "./storage/functions";
export {
  listTrash,
  purgeProject,
  purgeWorkflow,
  restoreProject,
  restoreWorkflow,
} from "./trash/functions";
export {
  createWorkflow,
  getWorkflow,
  listWorkflows,
  publishWorkflow,
  renameWorkflow,
  saveDraft,
  setWorkflowActive,
  trashWorkflow,
} from "./workflows/functions";

export { authRoute } from "./routes/auth";
export { cronTick, cronTickGet } from "./routes/cron";
export { liveHook, testHook } from "./routes/hooks";
export { mcpDelete, mcpGet, mcpPreflight, mcpRoute } from "./routes/mcp";
export { pluginOAuthCallback } from "./routes/plugin-oauth";
export { runEvents } from "./routes/run-events";
export { wellKnownPreflight, wellKnownRoute } from "./routes/well-known";

export default defineServer({
  plugins: [runnerPlugin, errorMessagesPlugin],
});
