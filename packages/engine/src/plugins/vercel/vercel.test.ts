import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { deploymentOf, projectOf } from "./input.ts";
import { signatureOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
    },
  };
}

const install: InstallValues = { token: "vcp_abc", team: "acme" };

const api = "https://api.vercel.com";

const secret = "whsec_from_vercel";

const state = { webhookId: "account_hook_1", secret, projectId: null };

const meta = {
  githubCommitRef: "main",
  githubCommitSha: "6dcb09b",
  githubCommitMessage: "Fix the pricing link",
  githubCommitAuthorName: "Ada Lovelace",
};

function deploymentEvent(type: string, changes: Record<string, JsonValue> = {}): JsonValue {
  return {
    type,
    id: "uev_1",
    createdAt: 1768469460000,
    payload: {
      team: { id: "team_1" },
      user: { id: "usr_1" },
      deployment: { id: "dpl_1", name: "storefront", url: "storefront-1.vercel.app", meta },
      links: { deployment: "https://vercel.com/acme/storefront/1" },
      target: "production",
      project: { id: "prj_1" },
      ...changes,
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function webhookOf(type: string) {
  const definition = nodeOf(type);
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error(`${type} is not registered.`);
  return { definition, webhook };
}

async function parse(
  type: string,
  config: Record<string, JsonValue>,
  body: JsonValue,
  options: { signature?: string | null; state?: JsonValue } = {},
) {
  const { definition, webhook } = webhookOf(type);
  const text = JSON.stringify(body);
  const signature =
    options.signature === undefined ? await signatureOf(secret, text) : options.signature;
  return webhook.parse({
    request: {
      method: "POST",
      headers: signature === null ? {} : { "x-vercel-signature": signature },
      query: {},
      body,
      text,
    },
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: install,
    state: options.state === undefined ? state : options.state,
  });
}

describe("vercel plugin", () => {
  test("is registered with its triggers and actions", () => {
    expect(plugins.some((plugin) => plugin.id === "vercel")).toBe(true);
    expect(installOf("vercel", "token")).not.toBeNull();
    expect(nodeOf("vercel.deployment")?.isTrigger).toBe(true);
    expect(nodeOf("vercel.event")?.isTrigger).toBe(true);
    for (const name of [
      "get_deployment",
      "find_deployments",
      "redeploy",
      "promote_deployment",
      "cancel_deployment",
      "get_project",
      "find_projects",
    ]) {
      expect(nodeOf(`vercel.${name}`)?.run).not.toBeNull();
    }
  });

  test("the install test names the account and checks the team", async () => {
    const { http, requests } = fakeHttp([{ body: { user: { username: "ada" } } }, {}]);
    const message = await installOf("vercel", "token")?.test?.({ values: install, http } as never);
    expect(message).toBe("Connected as ada, working in the team acme.");
    expect(requests[0]).toMatchObject({
      url: `${api}/v2/user`,
      query: {},
      headers: { Authorization: "Bearer vcp_abc" },
    });
    expect(requests[1]).toMatchObject({
      url: `${api}/v10/projects`,
      query: { limit: "1", slug: "acme" },
    });
  });

  test("a team ID is sent as teamId and a slug as slug", async () => {
    const byId = await runAction("vercel.get_project", { project: "storefront" }, [], {
      token: "Bearer vcp_abc",
      team: "team_123",
    });
    expect(byId.requests[0]).toMatchObject({
      url: `${api}/v9/projects/storefront`,
      query: { teamId: "team_123" },
      headers: { Authorization: "Bearer vcp_abc" },
    });
    const personal = await runAction("vercel.get_project", { project: "storefront" }, [], {
      token: "vcp_abc",
    });
    expect(personal.requests[0]?.query).toEqual({});
  });

  test("projects and deployments are read from names, IDs and links", () => {
    expect(projectOf("storefront")).toBe("storefront");
    expect(projectOf("https://vercel.com/acme/storefront/settings")).toBe("storefront");
    expect(projectOf("  ")).toBeNull();
    expect(deploymentOf("dpl_1")).toBe("dpl_1");
    expect(deploymentOf("https://storefront-1.vercel.app/pricing?x=1")).toBe(
      "storefront-1.vercel.app",
    );
    expect(() => deploymentOf("")).toThrow("Enter a deployment ID or URL.");
  });

  test("turning a trigger on adds a webhook and keeps its secret", async () => {
    const { definition, webhook } = webhookOf("vercel.deployment");
    const { http, requests } = fakeHttp([
      { body: { id: "prj_1", name: "storefront" } },
      { body: { id: "account_hook_1", secret } },
      { status: 204 },
      { status: 404 },
    ]);
    const context = {
      config: definition.config.parse({ project: "storefront", events: "finished" }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    const saved = await webhook.enable?.(context as never);
    expect(saved).toEqual({ webhookId: "account_hook_1", secret, projectId: "prj_1" });
    expect(requests[0]).toMatchObject({ url: `${api}/v9/projects/storefront` });
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${api}/v1/webhooks`,
      query: { slug: "acme" },
      json: {
        url: "https://chainos.test/api/hooks/abc",
        events: ["deployment.succeeded", "deployment.error", "deployment.canceled"],
        projectIds: ["prj_1"],
      },
    });

    await webhook.disable?.({ ...context, state: saved } as never);
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: `${api}/v1/webhooks/account_hook_1`,
    });
    await webhook.disable?.({ ...context, state: saved } as never);
    await webhook.disable?.({ ...context, state: null } as never);
    expect(requests).toHaveLength(4);
  });

  test("a trigger without a project listens to the whole account", async () => {
    const { definition, webhook } = webhookOf("vercel.event");
    const { http, requests } = fakeHttp([{ body: { id: "account_hook_2", secret } }]);
    const saved = await webhook.enable?.({
      config: definition.config.parse({ events: "projects" }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    } as never);
    expect(saved).toEqual({ webhookId: "account_hook_2", secret, projectId: null });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.json).toEqual({
      url: "https://chainos.test/api/hooks/abc",
      events: ["project.created", "project.removed", "project.renamed"],
    });
  });

  test("a webhook Vercel does not return is an error", async () => {
    const { definition, webhook } = webhookOf("vercel.event");
    const context = {
      config: definition.config.parse({}),
      installed: install,
      http: fakeHttp([{ body: { id: "account_hook_3" } }]).http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    await expect(webhook.enable?.(context as never)).rejects.toThrow(
      "Vercel did not return the webhook it created.",
    );
  });

  test("requests are checked against the signature", async () => {
    const body = deploymentEvent("deployment.succeeded");
    expect(await parse("vercel.deployment", {}, body, { signature: null })).toMatchObject({
      response: { status: 401, body: { error: "The request has no Vercel signature." } },
    });
    expect(await parse("vercel.deployment", {}, body, { signature: "nope" })).toMatchObject({
      response: { status: 401 },
    });
    expect(await parse("vercel.deployment", {}, body, { state: null })).toMatchObject({
      response: { status: 401 },
    });
    expect(await parse("vercel.deployment", {}, body)).toMatchObject({
      payload: { type: "deployment.succeeded" },
    });
  });

  test("a deployment event is shaped for the workflow", async () => {
    const result = await parse("vercel.deployment", {}, deploymentEvent("deployment.succeeded"));
    expect(result).toMatchObject({
      payload: {
        type: "deployment.succeeded",
        status: "succeeded",
        id: "uev_1",
        eventAt: "2026-01-15T09:31:00.000Z",
        teamId: "team_1",
        userId: "usr_1",
        projectId: "prj_1",
        deployment: {
          id: "dpl_1",
          name: "storefront",
          url: "https://storefront-1.vercel.app",
          inspectorUrl: "https://vercel.com/acme/storefront/1",
          target: "production",
          branch: "main",
          commitSha: "6dcb09b",
          commitMessage: "Fix the pricing link",
          commitAuthor: "Ada Lovelace",
        },
      },
    });
  });

  test("deployment events are filtered by kind, environment and branch", async () => {
    const skipped = { response: { status: 200, body: { skipped: true } } };
    const succeeded = deploymentEvent("deployment.succeeded");
    const failed = deploymentEvent("deployment.error");
    const preview = deploymentEvent("deployment.succeeded", {
      target: null,
      deployment: { id: "dpl_2", meta: { gitlabCommitRef: "release/2" } },
    });

    expect(await parse("vercel.deployment", {}, failed)).toMatchObject(skipped);
    expect(await parse("vercel.deployment", { events: "finished" }, failed)).toMatchObject({
      payload: { status: "error" },
    });
    expect(await parse("vercel.deployment", { events: "all" }, failed)).toMatchObject({
      payload: { status: "error" },
    });

    expect(await parse("vercel.deployment", { target: "preview" }, succeeded)).toMatchObject(
      skipped,
    );
    expect(await parse("vercel.deployment", { target: "production" }, preview)).toMatchObject(
      skipped,
    );
    expect(await parse("vercel.deployment", { target: "preview" }, preview)).toMatchObject({
      payload: { deployment: { target: "preview", branch: "release/2" } },
    });

    expect(await parse("vercel.deployment", { branches: "dev, release/*" }, preview)).toMatchObject(
      { payload: { deployment: { id: "dpl_2" } } },
    );
    expect(await parse("vercel.deployment", { branches: "dev" }, succeeded)).toMatchObject(skipped);
    expect(await parse("vercel.deployment", { branches: "main" }, succeeded)).toMatchObject({
      payload: { deployment: { branch: "main" } },
    });
  });

  test("a rollback names the deployment being restored", async () => {
    const rollback: JsonValue = {
      type: "deployment.rollback",
      id: "uev_2",
      createdAt: 1768469460000,
      payload: {
        team: { id: "team_1" },
        user: { id: "usr_1" },
        project: { id: "prj_1" },
        fromDeploymentId: "dpl_2",
        toDeploymentId: "dpl_1",
        toDeploymentUrl: "storefront-1.vercel.app",
      },
    };
    const config = { events: "rollback", target: "production" };
    expect(await parse("vercel.deployment", config, rollback)).toMatchObject({
      payload: {
        status: "rollback",
        deployment: {
          id: "dpl_1",
          url: "https://storefront-1.vercel.app",
          target: "production",
          branch: null,
        },
        data: { fromDeploymentId: "dpl_2" },
      },
    });
  });

  test("other events are filtered by the chosen list", async () => {
    const created: JsonValue = {
      type: "project.created",
      id: "uev_3",
      createdAt: 1768469460000,
      payload: { team: { id: "team_1" }, project: { id: "prj_1", name: "storefront" } },
    };
    const variable: JsonValue = {
      type: "project.env-variable.created",
      id: "uev_4",
      createdAt: 1768469460000,
      payload: { team: { id: "team_1" }, projectId: "prj_1", envVarId: "env_1" },
    };
    expect(await parse("vercel.event", {}, created)).toMatchObject({
      payload: {
        type: "project.created",
        id: "uev_3",
        teamId: "team_1",
        userId: null,
        projectId: "prj_1",
        data: { project: { name: "storefront" } },
        event: { type: "project.created" },
      },
    });
    expect(await parse("vercel.event", {}, variable)).toMatchObject({
      response: { body: { skipped: true } },
    });
    expect(await parse("vercel.event", { events: "env_variables" }, variable)).toMatchObject({
      payload: { projectId: "prj_1", data: { envVarId: "env_1" } },
    });
    expect(
      await parse(
        "vercel.event",
        { events: "custom", customEvents: "Project.Created, domain.created" },
        created,
      ),
    ).toMatchObject({ payload: { type: "project.created" } });
  });

  test("custom events are checked", async () => {
    const { definition, webhook } = webhookOf("vercel.event");
    const context = (customEvents: string) => ({
      config: definition.config.parse({ events: "custom", customEvents }),
      installed: install,
      http: fakeHttp([{ body: { id: "account_hook_1", secret } }]).http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    });
    await expect(webhook.enable?.(context("") as never)).rejects.toThrow("at least one event");
    await expect(webhook.enable?.(context("Bad Event!") as never)).rejects.toThrow("not an event");
    await expect(
      webhook.enable?.(context("deployment.checks.failed\nalert.action_triggered") as never),
    ).resolves.toMatchObject({ webhookId: "account_hook_1" });
    expect(definition.validate({ events: "custom", customEvents: "" })).toBe(
      "Enter at least one event.",
    );
    expect(definition.validate({ events: "projects" })).toBeNull();
  });

  test("get deployment brings the fields to one form", async () => {
    const { output, requests } = await runAction(
      "vercel.get_deployment",
      { deployment: "https://storefront-1.vercel.app/" },
      [
        {
          body: {
            id: "dpl_1",
            name: "storefront",
            url: "storefront-1.vercel.app",
            readyState: "READY",
            target: null,
            projectId: "prj_1",
            meta,
            creator: { uid: "usr_1", username: "ada" },
            createdAt: 1768469400000,
            ready: 1768469460000,
            alias: ["storefront.example.com"],
          },
        },
      ],
    );
    expect(requests[0]).toMatchObject({ url: `${api}/v13/deployments/storefront-1.vercel.app` });
    expect(output).toMatchObject({
      id: "dpl_1",
      url: "https://storefront-1.vercel.app",
      state: "READY",
      target: "preview",
      branch: "main",
      creator: "ada",
      createdAt: "2026-01-15T09:30:00.000Z",
      readyAt: "2026-01-15T09:31:00.000Z",
      errorMessage: null,
      aliases: ["https://storefront.example.com"],
    });
  });

  test("find deployments sends the filters and reads past one page", async () => {
    const row = (index: number) => ({
      uid: `dpl_${index}`,
      state: "ERROR",
      created: 1768469400000,
    });
    const { output, requests } = await runAction(
      "vercel.find_deployments",
      { project: "storefront", state: "ERROR", target: "production", branch: "main", limit: "3" },
      [
        { body: { deployments: [row(1), row(2)], pagination: { next: 1768460000000 } } },
        { body: { deployments: [row(3), row(4)], pagination: { next: 1768450000000 } } },
      ],
    );
    expect(requests[0]).toMatchObject({
      url: `${api}/v6/deployments`,
      query: {
        projectId: "storefront",
        state: "ERROR",
        target: "production",
        branch: "main",
        limit: "4",
        slug: "acme",
      },
    });
    expect(requests[1]?.query).toMatchObject({ until: "1768460000000" });
    expect(requests).toHaveLength(2);
    expect(output).toMatchObject({ count: 3, hasMore: true });
    expect(output.items).toMatchObject([{ id: "dpl_1", state: "ERROR" }, {}, { id: "dpl_3" }]);
  });

  test("a list stops when Vercel repeats a page", async () => {
    const page = { projects: [{ id: "prj_1", name: "storefront" }], pagination: { next: 5 } };
    const { output, requests } = await runAction("vercel.find_projects", { search: "store" }, [
      { body: page },
      { body: page },
    ]);
    expect(requests[0]).toMatchObject({
      url: `${api}/v10/projects`,
      query: { search: "store", limit: "21" },
    });
    expect(requests[1]?.query).toMatchObject({ from: "5" });
    expect(requests).toHaveLength(2);
    expect(output).toMatchObject({ count: 1, hasMore: false, items: [{ name: "storefront" }] });
  });

  test("redeploy builds the same deployment again", async () => {
    const { output, requests } = await runAction(
      "vercel.redeploy",
      { deployment: "dpl_1", latestCommit: "yes" },
      [
        { body: { id: "dpl_1", name: "storefront", target: "production" } },
        { body: { id: "dpl_9", name: "storefront", readyState: "QUEUED", target: "production" } },
      ],
    );
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${api}/v13/deployments`,
      query: { forceNew: "1", slug: "acme" },
      json: {
        name: "storefront",
        deploymentId: "dpl_1",
        target: "production",
        withLatestCommit: true,
      },
    });
    expect(output).toMatchObject({ id: "dpl_9", state: "QUEUED", target: "production" });

    const preview = await runAction("vercel.redeploy", { deployment: "dpl_1" }, [
      { body: { id: "dpl_1", name: "storefront", target: null } },
      { body: { id: "dpl_9" } },
    ]);
    expect(preview.requests[1]?.json).toEqual({ name: "storefront", deploymentId: "dpl_1" });
  });

  test("promote points production at a deployment", async () => {
    const { output, requests } = await runAction(
      "vercel.promote_deployment",
      { deployment: "storefront-1.vercel.app" },
      [{ body: { id: "dpl_1", projectId: "prj_1" } }, { status: 201, body: null }],
    );
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${api}/v10/projects/prj_1/promote/dpl_1`,
    });
    expect(output).toEqual({ promoted: true, deploymentId: "dpl_1", projectId: "prj_1" });
  });

  test("cancel looks a deployment up only when it is given as an address", async () => {
    const byId = await runAction("vercel.cancel_deployment", { deployment: "dpl_1" }, [
      { body: { id: "dpl_1", readyState: "CANCELED" } },
    ]);
    expect(byId.requests).toHaveLength(1);
    expect(byId.requests[0]).toMatchObject({
      method: "PATCH",
      url: `${api}/v12/deployments/dpl_1/cancel`,
    });
    expect(byId.output).toMatchObject({ state: "CANCELED" });

    const byUrl = await runAction(
      "vercel.cancel_deployment",
      { deployment: "storefront-1.vercel.app" },
      [{ body: { id: "dpl_1" } }, { body: { id: "dpl_1", readyState: "CANCELED" } }],
    );
    expect(byUrl.requests[1]?.url).toBe(`${api}/v12/deployments/dpl_1/cancel`);
  });

  test("failures say what went wrong", async () => {
    await expect(
      runAction("vercel.get_project", { project: "nope" }, [{ status: 404 }]),
    ).rejects.toThrow("Vercel could not find the project nope.");
    await expect(
      runAction("vercel.get_project", { project: "storefront" }, [
        { status: 403, body: { error: { code: "forbidden", message: "Not authorized" } } },
      ]),
    ).rejects.toThrow("Vercel refused the request: Not authorized.");
    await expect(
      runAction("vercel.get_project", { project: "storefront" }, [{ status: 401 }]),
    ).rejects.toThrow("did not accept the access token");
    await expect(runAction("vercel.get_project", { project: "" })).rejects.toThrow(
      "Enter a project name or ID.",
    );
    await expect(runAction("vercel.find_deployments", { limit: "0" })).rejects.toThrow(
      "Most results must be a whole number",
    );
  });

  test("a short rate limit is waited out once", async () => {
    const { output, requests } = await runAction("vercel.get_project", { project: "storefront" }, [
      { status: 429, headers: { "retry-after": "0" } },
      { body: { id: "prj_1", name: "storefront" } },
    ]);
    expect(requests).toHaveLength(2);
    expect(output).toMatchObject({ id: "prj_1" });
    await expect(
      runAction("vercel.get_project", { project: "storefront" }, [
        { status: 429, headers: { "retry-after": "600" } },
      ]),
    ).rejects.toThrow("rate limiting");
  });
});
