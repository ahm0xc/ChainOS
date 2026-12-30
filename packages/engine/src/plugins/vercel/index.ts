import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { tokenOf } from "./api.ts";
import {
  apiBase,
  callVercel,
  isRecord,
  listItems,
  maxListResults,
  stringOf,
  teamOf,
} from "./api.ts";
import {
  choices,
  deploymentOf,
  deploymentStates,
  isBlank,
  isDeploymentId,
  limitOf,
  optionalText,
  projectOf,
  queryOf,
  requiredProject,
  targets,
} from "./input.ts";
import {
  deploymentEventOutput,
  deploymentListOutput,
  deploymentOutput,
  eventOutput,
  projectListOutput,
  projectOutput,
  promoteOutput,
} from "./outputs.ts";
import { vercelSamples } from "./samples.ts";
import { vercelSetup } from "./setup.ts";
import { deploymentIdOf, deploymentShapeOf, projectShapeOf } from "./shape.ts";
import {
  branchPatternsOf,
  deploymentEventTypesOf,
  deploymentEvents,
  deploymentPayloadOf,
  eventPayloadOf,
  eventPresets,
  eventTypeOf,
  eventTypesOf,
  isWantedDeployment,
  rejectionOf,
  webhookIdOf,
} from "./webhook.ts";

type HookCall = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

const defaultLimit = 20;

const deploymentField: FieldSpec = {
  kind: "text",
  name: "deployment",
  label: "Deployment",
  placeholder: "{{ trigger.deployment.id }}",
  help: "The ID, such as dpl_8f2Kq1Zx, or the address of the deployment.",
};

const projectField: FieldSpec = {
  kind: "text",
  name: "project",
  label: "Project",
  placeholder: "storefront",
  help: "The name or the ID of the project.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const targetOptions = [
  { value: "any", label: "Production and preview" },
  { value: "production", label: "Production" },
  { value: "preview", label: "Preview" },
];

const limitConfig = z.json().default(String(defaultLimit));

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Vercel has more than the most results asked for. Times are ISO dates.";

const deploymentDocs =
  "id, name, url, state, target, projectId, inspectorUrl, branch, commitSha, commitMessage, creator, createdAt, readyAt, errorMessage, aliases and meta. state is QUEUED, INITIALIZING, BUILDING, READY, ERROR or CANCELED and target is production or preview";

const projectDocs =
  "id, name, framework, nodeVersion, gitProvider, repository, productionBranch, createdAt and updatedAt";

const triggerDocs =
  "Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the Vercel account and turning it off removes it, which needs a Pro or Enterprise team. Every request is checked against the signature of that webhook. Vercel can deliver an event twice, so use id to skip repeats. After replacing the access token, turn the workflow off and on again.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireDeployment(config: Record<string, JsonValue>) {
  return isBlank(config.deployment) ? "Enter a deployment ID or URL." : null;
}

function listOutput(
  result: { items: JsonValue[]; hasMore: boolean },
  shape: typeof projectShapeOf,
) {
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

async function readDeployment(call: HookCall, reference: string) {
  const body = await callVercel({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    missing: "that deployment",
    request: { url: `${apiBase}/v13/deployments/${encodeURIComponent(reference)}` },
  });
  if (!isRecord(body) || !deploymentIdOf(body)) {
    throw new Error("Vercel did not return that deployment.");
  }
  return body;
}

async function projectIdOf(call: HookCall, project: string) {
  const body = await callVercel({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    missing: `the project ${project}`,
    request: { url: `${apiBase}/v9/projects/${encodeURIComponent(project)}` },
  });
  const id = isRecord(body) ? stringOf(body.id) : null;
  if (!id) throw new Error(`Vercel did not return the project ${project}.`);
  return id;
}

async function addWebhook(
  call: HookCall & { webhookUrl: string },
  events: string[],
  project: JsonValue,
) {
  const name = projectOf(project);
  const projectId = name ? await projectIdOf(call, name) : null;
  const body = await callVercel({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    request: {
      method: "POST",
      url: `${apiBase}/v1/webhooks`,
      json: {
        url: call.webhookUrl,
        events,
        ...(projectId ? { projectIds: [projectId] } : {}),
      },
    },
  });
  const webhookId = isRecord(body) ? stringOf(body.id) : null;
  const secret = isRecord(body) ? stringOf(body.secret) : null;
  if (!webhookId || !secret) throw new Error("Vercel did not return the webhook it created.");
  return { webhookId, secret, projectId };
}

async function removeWebhook(call: HookCall & { state: JsonValue }) {
  const webhookId = webhookIdOf(call.state);
  if (!webhookId) return;
  await callVercel({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    allowMissing: true,
    request: {
      method: "DELETE",
      url: `${apiBase}/v1/webhooks/${encodeURIComponent(webhookId)}`,
    },
  });
}

export const vercelPlugin = definePlugin({
  id: "vercel",
  name: "Vercel",
  description:
    "Start workflows from deployments and other Vercel events, and look up, redeploy, promote and cancel deployments.",
  icon: "VercelLogo",
  hosts: ["api.vercel.com"],
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${tokenOf(values)}` } }),
      label: "Vercel account",
      description: "React to deployments and project events, and manage deployments.",
      setupGuide: "/plugins/vercel/#set-up",
      setup: vercelSetup,
      fields: [
        { kind: "secret", name: "token", label: "Access token" },
        {
          kind: "text",
          name: "team",
          label: "Team",
          placeholder: "acme",
          help: "Optional. The slug or the ID of the team that owns the projects. Leave empty for a personal account.",
          optional: true,
        },
      ],
      test: async ({ values, http, signal }) => {
        const body = await callVercel({
          http,
          values: { ...values, team: "" },
          signal,
          request: { url: `${apiBase}/v2/user` },
        });
        const user = isRecord(body) && isRecord(body.user) ? body.user : null;
        const name = stringOf(user?.username) ?? stringOf(user?.email);
        const team = teamOf(values);
        if (team) {
          await callVercel({
            http,
            values,
            signal,
            missing: `the team ${team}`,
            request: { url: `${apiBase}/v10/projects`, query: { limit: "1" } },
          });
        }
        const account = name ? `Connected as ${name}` : "Connected to Vercel";
        return team ? `${account}, working in the team ${team}.` : `${account}.`;
      },
    },
  },
  triggers: {
    deployment: {
      kind: "webhook",
      label: "Deployment Event",
      description:
        "Start the workflow when a deployment starts, succeeds, fails, is canceled, promoted or rolled back.",
      keyPrefix: "vercel_deployment",
      install: "token",
      docs: {
        result: `{ type, status, id, eventAt, teamId, userId, projectId, deployment, data, event }. type is the Vercel event name such as deployment.succeeded and status is its last part: created, succeeded, error, canceled, promoted or rollback. deployment has id, name, url, inspectorUrl, target, branch, commitSha, commitMessage and commitAuthor, where target is production or preview. A rollback has only the id, url and target of the deployment being restored, and is left out when branches are set. data is the payload of the event and event is the full Vercel request. ${triggerDocs}`,
      },
      output: deploymentEventOutput,
      sample: vercelSamples.deploymentEvent,
      config: z.object({
        project: z.json().default(""),
        events: z.enum(deploymentEvents).default("succeeded"),
        target: z.enum(targets).default("any"),
        branches: z.json().default(""),
      }),
      fields: [
        {
          ...projectField,
          help: "Optional. The name or the ID of one project. Leave empty for every project of the account.",
        },
        {
          kind: "select",
          name: "events",
          label: "When",
          options: [
            { value: "succeeded", label: "A deployment succeeds" },
            { value: "error", label: "A deployment fails" },
            { value: "created", label: "A deployment starts" },
            { value: "canceled", label: "A deployment is canceled" },
            { value: "finished", label: "A deployment succeeds, fails or is canceled" },
            { value: "promoted", label: "A deployment is promoted to production" },
            { value: "rollback", label: "A rollback starts" },
            { value: "all", label: "Any of these" },
          ],
        },
        {
          kind: "select",
          name: "target",
          label: "Environment",
          options: targetOptions,
        },
        {
          kind: "text",
          name: "branches",
          label: "Only these branches",
          placeholder: "main, release/*",
          help: "Optional. Run only for deployments of these git branches. End a name with * to match every branch that starts with it.",
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, state }) => {
        const rejection = await rejectionOf(request, state);
        if (rejection) return answerOf(401, { error: rejection });
        const filter = {
          types: deploymentEventTypesOf(config.events),
          target: config.target,
          branches: branchPatternsOf(config.branches),
        };
        if (!isWantedDeployment(request.body, filter)) return answerOf(200, { skipped: true });
        return { payload: deploymentPayloadOf(request.body) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) =>
        addWebhook(
          { http, installed, signal, webhookUrl },
          deploymentEventTypesOf(config.events),
          config.project,
        ),
      disable: async ({ installed, http, signal, state }) =>
        removeWebhook({ http, installed, signal, state }),
    },
    event: {
      kind: "webhook",
      label: "Vercel Event",
      description:
        "Start the workflow when a project, domain, environment variable, feature flag or firewall event happens.",
      keyPrefix: "vercel_event",
      install: "token",
      docs: {
        result: `{ type, id, eventAt, teamId, userId, projectId, data, event }. type is the Vercel event name such as project.created or domain.created. data is the payload of the event, for example data.project.name or data.domain.name, and event is the full Vercel request. Vercel sends project created, removed and renamed events only when Project is empty. ${triggerDocs}`,
      },
      output: eventOutput,
      sample: vercelSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("projects"),
        customEvents: z.json().default(""),
        project: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "projects", label: "Projects created, removed or renamed" },
            { value: "env_variables", label: "Environment variables" },
            { value: "project_domains", label: "Domains of a project" },
            { value: "domains", label: "Domains, certificates and DNS" },
            { value: "flags", label: "Feature flags" },
            { value: "firewall", label: "Firewall attacks" },
            { value: "alerts", label: "Alerts" },
            { value: "custom", label: "A list of events" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event names",
          rows: 3,
          placeholder: "project.created\ndomain.created",
          help: "One Vercel webhook event per line, such as deployment.checks.failed or edge-config.items.updated.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          ...projectField,
          help: "Optional. Only events of this project. Leave empty for the whole account, which the project created, removed and renamed events need.",
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event."
          : null,
      method: () => "POST",
      parse: async ({ request, config, state }) => {
        const rejection = await rejectionOf(request, state);
        if (rejection) return answerOf(401, { error: rejection });
        const type = eventTypeOf(request.body);
        const wanted = eventTypesOf(config.events, config.customEvents);
        if (!type || !wanted.includes(type)) return answerOf(200, { skipped: true });
        return { payload: eventPayloadOf(request.body) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) =>
        addWebhook(
          { http, installed, signal, webhookUrl },
          eventTypesOf(config.events, config.customEvents),
          config.project,
        ),
      disable: async ({ installed, http, signal, state }) =>
        removeWebhook({ http, installed, signal, state }),
    },
  },
  actions: {
    get_deployment: {
      label: "Get Deployment",
      description: "Look up a deployment by its ID or address.",
      keyPrefix: "deployment",
      install: "token",
      docs: { result: `A deployment with ${deploymentDocs}.` },
      output: deploymentOutput,
      sample: vercelSamples.deployment,
      config: z.object({ deployment: z.json().default("") }),
      fields: [deploymentField],
      validate: requireDeployment,
      run: async ({ config, installed, http, signal }) => ({
        output: deploymentShapeOf(
          await readDeployment({ http, installed, signal }, deploymentOf(config.deployment)),
        ),
      }),
    },
    find_deployments: {
      label: "Find Deployments",
      description: "List deployments, filtered by project, state, environment or branch.",
      keyPrefix: "deployments",
      install: "token",
      docs: {
        result: `${listDocs} Each item is a deployment as returned by Get Deployment, newest first.`,
      },
      output: deploymentListOutput,
      sample: vercelSamples.deploymentList,
      config: z.object({
        project: z.json().default(""),
        state: z.enum(deploymentStates).default("any"),
        target: z.enum(targets).default("any"),
        branch: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        {
          ...projectField,
          help: "Optional. The name or the ID of one project. Leave empty for every project.",
        },
        {
          kind: "select",
          name: "state",
          label: "State",
          options: [
            { value: "any", label: "Any state" },
            { value: "READY", label: "Ready" },
            { value: "ERROR", label: "Failed" },
            { value: "BUILDING", label: "Building" },
            { value: "QUEUED", label: "Queued" },
            { value: "CANCELED", label: "Canceled" },
          ],
        },
        { kind: "select", name: "target", label: "Environment", options: targetOptions },
        {
          kind: "text",
          name: "branch",
          label: "Branch",
          placeholder: "main",
          help: "Optional. Only deployments of this git branch.",
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          missing: "that project",
          max: limitOf(config.limit, defaultLimit),
          itemsKey: "deployments",
          cursorParam: "until",
          idOf: deploymentIdOf,
          request: {
            url: `${apiBase}/v6/deployments`,
            query: queryOf({
              projectId: projectOf(config.project),
              state: config.state === "any" ? null : config.state,
              target: config.target === "any" ? null : config.target,
              branch: optionalText(config.branch),
            }),
          },
        });
        return { output: listOutput(result, deploymentShapeOf) };
      },
    },
    redeploy: {
      label: "Redeploy",
      description: "Build and deploy an existing deployment again.",
      keyPrefix: "redeployment",
      install: "token",
      docs: {
        result: `The new deployment with ${deploymentDocs}. It starts in the QUEUED or BUILDING state and keeps the environment of the original. Use the Deployment Event trigger or Get Deployment to see how it ends.`,
      },
      output: deploymentOutput,
      sample: vercelSamples.deployment,
      config: z.object({
        deployment: z.json().default(""),
        latestCommit: z.enum(choices).default("no"),
      }),
      fields: [
        deploymentField,
        {
          kind: "select",
          name: "latestCommit",
          label: "Use the latest commit",
          help: "No builds the same commit again. Yes builds the newest commit of the same branch.",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
      ],
      validate: requireDeployment,
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const original = await readDeployment(call, deploymentOf(config.deployment));
        const name = stringOf(original.name);
        if (!name) throw new Error("Vercel did not return the project of that deployment.");
        const body = await callVercel({
          http,
          values: installed,
          signal,
          missing: "that deployment",
          request: {
            method: "POST",
            url: `${apiBase}/v13/deployments`,
            query: { forceNew: "1" },
            json: {
              name,
              deploymentId: deploymentIdOf(original),
              ...(original.target === "production" ? { target: "production" } : {}),
              ...(config.latestCommit === "yes" ? { withLatestCommit: true } : {}),
            },
          },
        });
        return { output: deploymentShapeOf(body) };
      },
    },
    promote_deployment: {
      label: "Promote Deployment",
      description: "Point the production domains of a project at a deployment.",
      keyPrefix: "promotion",
      install: "token",
      docs: {
        result:
          "{ promoted, deploymentId, projectId }. promoted is true once Vercel has accepted the request. The domains switch a moment later, and the Deployment Event trigger reports it as promoted.",
      },
      output: promoteOutput,
      sample: vercelSamples.promote,
      config: z.object({ deployment: z.json().default("") }),
      fields: [deploymentField],
      validate: requireDeployment,
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const found = await readDeployment(call, deploymentOf(config.deployment));
        const deploymentId = deploymentIdOf(found);
        const projectId = stringOf(found.projectId);
        if (!deploymentId || !projectId) {
          throw new Error("Vercel did not return the project of that deployment.");
        }
        await callVercel({
          http,
          values: installed,
          signal,
          missing: "that deployment",
          request: {
            method: "POST",
            url: `${apiBase}/v10/projects/${encodeURIComponent(projectId)}/promote/${encodeURIComponent(deploymentId)}`,
          },
        });
        return { output: { promoted: true, deploymentId, projectId } };
      },
    },
    cancel_deployment: {
      label: "Cancel Deployment",
      description: "Stop a deployment that is still building.",
      keyPrefix: "canceled_deployment",
      install: "token",
      docs: {
        result: `The deployment after it was canceled, with ${deploymentDocs}. Only a deployment that is queued or building can be canceled.`,
      },
      output: deploymentOutput,
      sample: vercelSamples.deployment,
      config: z.object({ deployment: z.json().default("") }),
      fields: [deploymentField],
      validate: requireDeployment,
      run: async ({ config, installed, http, signal }) => {
        const reference = deploymentOf(config.deployment);
        const id = isDeploymentId(reference)
          ? reference
          : deploymentIdOf(await readDeployment({ http, installed, signal }, reference));
        const body = await callVercel({
          http,
          values: installed,
          signal,
          missing: "that deployment",
          request: {
            method: "PATCH",
            url: `${apiBase}/v12/deployments/${encodeURIComponent(id ?? reference)}/cancel`,
          },
        });
        return { output: deploymentShapeOf(body) };
      },
    },
    get_project: {
      label: "Get Project",
      description: "Look up a project by its name or ID.",
      keyPrefix: "project",
      install: "token",
      docs: { result: `A project with ${projectDocs}.` },
      output: projectOutput,
      sample: vercelSamples.project,
      config: z.object({ project: z.json().default("") }),
      fields: [projectField],
      validate: (config) => (isBlank(config.project) ? "Enter a project name or ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const project = requiredProject(config.project);
        const body = await callVercel({
          http,
          values: installed,
          signal,
          missing: `the project ${project}`,
          request: { url: `${apiBase}/v9/projects/${encodeURIComponent(project)}` },
        });
        return { output: projectShapeOf(body) };
      },
    },
    find_projects: {
      label: "Find Projects",
      description: "List the projects of the account, or search them by name.",
      keyPrefix: "projects",
      install: "token",
      docs: { result: `${listDocs} Each item is a project as returned by Get Project.` },
      output: projectListOutput,
      sample: vercelSamples.projectList,
      config: z.object({ search: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "storefront",
          help: "Optional. Only projects whose name contains this text.",
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          max: limitOf(config.limit, defaultLimit),
          itemsKey: "projects",
          cursorParam: "from",
          idOf: (item) => (isRecord(item) ? stringOf(item.id) : null),
          request: {
            url: `${apiBase}/v10/projects`,
            query: queryOf({ search: optionalText(config.search) }),
          },
        });
        return { output: listOutput(result, projectShapeOf) };
      },
    },
  },
});
