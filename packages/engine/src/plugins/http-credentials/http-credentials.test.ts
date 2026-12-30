import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

import { z } from "zod";

import type { GraphNode, JsonValue } from "../../graph.ts";
import { runSingleNode } from "../../run-single-node.ts";
import { defaultLimits } from "../../types.ts";
import type { EngineHost } from "../../types.ts";
import { definePlugin } from "../contract.ts";
import type { InstallValues, InstalledPlugin } from "../contract.ts";
import { corePlugin } from "../core/index.ts";
import { createRegistry, installOf } from "../registry.ts";
import { allowedDomainsIssue, allowedDomainsOf } from "./domains.ts";
import { httpCredentialsPlugin } from "./index.ts";

let server: ReturnType<typeof Bun.serve>;
let base = "";
let requests: { path: string; headers: Record<string, string>; body: string }[] = [];
let issued = 0;

beforeAll(() => {
  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: async (request) => {
      const url = new URL(request.url);
      const headers = Object.fromEntries(request.headers);
      const body = await request.text();
      requests.push({ path: url.pathname, headers, body });
      if (url.pathname === "/token") {
        issued++;
        const form = new URLSearchParams(body);
        return Response.json({
          access_token: `access-token-${issued}`,
          expires_in: 3600,
          ...(form.get("grant_type") === "refresh_token"
            ? { refresh_token: `refresh-token-${issued}` }
            : {}),
        });
      }
      if (url.pathname === "/away") {
        return Response.redirect(`http://localhost:${server.port}/echo`, 302);
      }
      return Response.json({ url: request.url, headers });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

afterAll(() => {
  server.stop(true);
});

beforeEach(() => {
  requests = [];
});

const fixturePlugin = definePlugin({
  id: "fixture",
  name: "Fixture",
  description: "A plugin used only by these tests.",
  icon: "Flask",
  hosts: ["127.0.0.1"],
  installs: {
    account: {
      label: "Fixture account",
      setupGuide: "/plugins/fixture/#set-up",
      setup: { steps: [{ title: "Copy the token", body: "Copy it from the fixture." }] },
      fields: [{ kind: "secret", name: "token", label: "Token" }],
      httpAuth: ({ values }) => ({ headers: { "X-Fixture-Token": values.token ?? "" } }),
    },
    closed: {
      label: "Fixture without HTTP",
      setupGuide: "/plugins/fixture/#set-up",
      setup: { steps: [{ title: "Copy the token", body: "Copy it from the fixture." }] },
      fields: [{ kind: "secret", name: "token", label: "Token" }],
    },
  },
  actions: {
    noop: {
      label: "Noop",
      description: "Does nothing.",
      keyPrefix: "noop",
      config: z.object({}),
      fields: [],
      run: async () => ({ output: null }),
    },
  },
});

const widePlugin = definePlugin({
  id: "wide",
  name: "Wide",
  description: "A plugin that may call any host.",
  icon: "Flask",
  hosts: ["*"],
  installs: {
    account: {
      label: "Wide account",
      setupGuide: "/plugins/wide/#set-up",
      setup: { steps: [{ title: "Copy the token", body: "Copy it." }] },
      fields: [{ kind: "secret", name: "token", label: "Token" }],
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${values.token}` } }),
    },
  },
});

const registry = createRegistry([corePlugin, httpCredentialsPlugin, fixturePlugin, widePlugin]);
const limits = { ...defaultLimits, allowPrivateNetwork: true };

function credential(
  type: string,
  values: InstallValues,
  plugin = "http-credentials",
): InstalledPlugin {
  return { id: "cred_1", plugin, type, name: "Acme API", values };
}

function httpNode(config: Record<string, JsonValue>): GraphNode {
  return {
    id: "http",
    type: "http_request",
    key: "http_1",
    position: { x: 0, y: 0 },
    config,
    onError: "stop",
  };
}

function createHost(saved: InstallValues[] = []): EngineHost {
  return {
    storage: {
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      increment: async () => 0,
    },
    runWorkflow: async () => ({ output: null }),
    respond: () => undefined,
    saveInstalledPlugin: async (_id, values) => {
      saved.push(values);
    },
  };
}

function send(
  config: Record<string, JsonValue>,
  installed: InstalledPlugin | null,
  options: { limits?: typeof limits; host?: EngineHost } = {},
) {
  return runSingleNode({
    graph: { nodes: [httpNode(config)], edges: [] },
    nodeId: "http",
    scope: { trigger: null, nodes: {}, loop: null },
    secrets: {},
    installedPlugins: installed ? { [installed.id]: installed } : {},
    registry,
    host: options.host ?? createHost(),
    limits: options.limits ?? limits,
  });
}

function bodyOf(output: JsonValue) {
  return (output as { body: { url: string; headers: Record<string, string> } }).body;
}

describe("allowed domains", () => {
  test("names and wildcards under a name are accepted", () => {
    expect(allowedDomainsIssue("api.example.com, *.example.org")).toBeNull();
    expect(allowedDomainsOf("https://API.Example.com/v1 *.example.org")).toEqual([
      "api.example.com",
      "*.example.org",
    ]);
  });

  test("an empty list and anything that matches every site are refused", () => {
    expect(allowedDomainsIssue("")).toContain("Enter the domains");
    expect(allowedDomainsIssue("*")).toContain("too wide");
    expect(allowedDomainsIssue("*.com")).toContain("too wide");
    expect(allowedDomainsIssue("api.example.com, exa mple!")).toContain("not a domain");
  });

  test("every kind of credential must name its domains before it is saved", () => {
    for (const type of ["bearer", "basic", "header", "query", "oauth2", "oauth2_client"]) {
      const install = installOf("http-credentials", type);
      const values = {
        name: "X-API-Key",
        authorizeUrl: "https://example.com/authorize",
        tokenUrl: "https://example.com/token",
      };
      expect(install?.validate?.({ ...values, allowedDomains: "*" })).toContain("too wide");
      expect(install?.validate?.({ ...values, allowedDomains: "api.example.com" })).toBeNull();
    }
  });
});

describe("a saved credential on the HTTP Request node", () => {
  test("a node without a credential sends what it always sent", async () => {
    const result = await send({ url: `${base}/echo` }, null);
    expect(result.status).toBe("success");
    expect(requests[0]?.headers.authorization).toBeUndefined();
  });

  test("a bearer token is sent and never shown in the run", async () => {
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("bearer", { token: "bearer-secret-123", allowedDomains: "127.0.0.1" }),
    );
    expect(result.status).toBe("success");
    expect(requests[0]?.headers.authorization).toBe("Bearer bearer-secret-123");
    expect(JSON.stringify(result)).not.toContain("bearer-secret-123");
    expect(bodyOf(result.output).headers.authorization).toBe("[secret]");
    expect(result.input).toMatchObject({ credential: "Acme API", headers: {} });
  });

  test("basic auth is sent encoded and the encoded value is hidden too", async () => {
    const encoded = Buffer.from("ada:open-sesame").toString("base64");
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("basic", {
        username: "ada",
        password: "open-sesame",
        allowedDomains: "127.0.0.1",
      }),
    );
    expect(requests[0]?.headers.authorization).toBe(`Basic ${encoded}`);
    expect(JSON.stringify(result)).not.toContain(encoded);
    expect(JSON.stringify(result)).not.toContain("open-sesame");
  });

  test("a header credential replaces a header of the same name typed on the node", async () => {
    const result = await send(
      {
        url: `${base}/echo`,
        credential: "cred_1",
        headers: [
          { key: "x-api-key", value: "typed" },
          { key: "X-Other", value: "kept" },
        ],
      },
      credential("header", {
        name: "X-API-Key",
        value: "header-secret-1",
        allowedDomains: "127.0.0.1",
      }),
    );
    expect(requests[0]?.headers["x-api-key"]).toBe("header-secret-1");
    expect(requests[0]?.headers["x-other"]).toBe("kept");
    expect(JSON.stringify(result)).not.toContain("header-secret-1");
  });

  test("a query credential is added to the address and hidden where it is echoed", async () => {
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1", query: [{ key: "page", value: "2" }] },
      credential("query", {
        name: "api_key",
        value: "query secret/1",
        allowedDomains: "127.0.0.1",
      }),
    );
    expect(result.status).toBe("success");
    expect(bodyOf(result.output).url).toContain("page=2&api_key=[secret]");
    expect(JSON.stringify(result)).not.toContain("query%20secret");
    expect(JSON.stringify(result)).not.toContain("query+secret");
    expect(JSON.stringify(result)).not.toContain("query secret");
  });

  test("a request to a domain the credential does not allow is not sent", async () => {
    const result = await send(
      { url: `http://localhost:${server.port}/echo`, credential: "cred_1" },
      credential("bearer", { token: "bearer-secret-123", allowedDomains: "127.0.0.1" }),
    );
    expect(result.status).toBe("error");
    expect(result.error).toContain("Acme API may only be sent to 127.0.0.1");
    expect(requests).toHaveLength(0);
  });

  test("a URL built from run data cannot carry the credential elsewhere", async () => {
    const result = await runSingleNode({
      graph: {
        nodes: [httpNode({ url: "{{ trigger.callback }}", credential: "cred_1" })],
        edges: [],
      },
      nodeId: "http",
      scope: {
        trigger: { callback: `http://127.0.0.1.evil.example:${server.port}/echo` },
        nodes: {},
        loop: null,
      },
      secrets: {},
      installedPlugins: {
        cred_1: credential("bearer", { token: "bearer-secret-123", allowedDomains: "127.0.0.1" }),
      },
      registry,
      host: createHost(),
      limits,
    });
    expect(result.status).toBe("error");
    expect(result.error).toContain("was not sent");
    expect(requests).toHaveLength(0);
  });

  test("a credential is not sent over plain http unless private networks are allowed", async () => {
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("bearer", { token: "bearer-secret-123", allowedDomains: "127.0.0.1" }),
      { limits: defaultLimits },
    );
    expect(result.status).toBe("error");
    expect(result.error).toContain("only sent over https");
    expect(requests).toHaveLength(0);
  });

  test("a redirect to another site does not take the credential along", async () => {
    const result = await send(
      { url: `${base}/away`, credential: "cred_1" },
      credential("bearer", { token: "bearer-secret-123", allowedDomains: "127.0.0.1" }),
    );
    expect(result.status).toBe("success");
    expect(requests.map((request) => request.headers.authorization)).toEqual([
      "Bearer bearer-secret-123",
      undefined,
    ]);
  });

  test("a deleted credential fails the node instead of sending it unsigned", async () => {
    const result = await send({ url: `${base}/echo`, credential: "gone" }, null);
    expect(result.status).toBe("error");
    expect(result.error).toContain("deleted or is not available");
    expect(requests).toHaveLength(0);
  });
});

describe("a plugin's connection on the HTTP Request node", () => {
  const account = credential("account", { token: "fixture-token-12345" }, "fixture");

  test("it signs a request to the plugin's own hosts", async () => {
    const result = await send({ url: `${base}/echo`, credential: "cred_1" }, account);
    expect(result.status).toBe("success");
    expect(requests[0]?.headers["x-fixture-token"]).toBe("fixture-token-12345");
    expect(JSON.stringify(result)).not.toContain("fixture-token-12345");
  });

  test("it is refused for any other host", async () => {
    const result = await send(
      { url: `http://localhost:${server.port}/echo`, credential: "cred_1" },
      account,
    );
    expect(result.status).toBe("error");
    expect(result.error).toContain("may only be sent to 127.0.0.1");
    expect(requests).toHaveLength(0);
  });

  test("a setup that does not offer HTTP signing is refused", async () => {
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("closed", { token: "fixture-token-12345" }, "fixture"),
    );
    expect(result.error).toContain("cannot sign an HTTP request");
    expect(requests).toHaveLength(0);
  });

  test("a plugin that may call any host is refused unless it names where the credential goes", async () => {
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("account", { token: "wide-token-12345" }, "wide"),
    );
    expect(result.error).toContain("not limited to named hosts");
    expect(requests).toHaveLength(0);
  });

  test("the node's credential is loaded with the workflow's other plugins", () => {
    const graph = {
      nodes: [httpNode({ url: base, credential: "cred_1" }), httpNode({ url: base })],
      edges: [],
    };
    expect(registry.installedPluginIdsOf(graph)).toEqual(["cred_1"]);
  });
});

describe("OAuth2 credentials", () => {
  test("client credentials fetch a token once and reuse it", async () => {
    const values = {
      tokenUrl: `${base}/token`,
      clientId: "client-a",
      clientSecret: "client-secret-a",
      scopes: "read write",
      allowedDomains: "127.0.0.1",
    };
    const first = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2_client", values),
    );
    const second = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2_client", values),
    );
    expect(second.status).toBe("success");
    const tokenCalls = requests.filter((request) => request.path === "/token");
    expect(tokenCalls).toHaveLength(1);
    const form = new URLSearchParams(tokenCalls[0]?.body);
    expect(Object.fromEntries(form)).toEqual({
      grant_type: "client_credentials",
      scope: "read write",
      client_id: "client-a",
      client_secret: "client-secret-a",
    });
    const sent = requests.find((request) => request.path === "/echo")?.headers.authorization ?? "";
    expect(sent).toStartWith("Bearer access-token-");
    expect(JSON.stringify(first)).not.toContain(sent.slice("Bearer ".length));
  });

  test("the client can be sent in a Basic header instead", async () => {
    await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2_client", {
        tokenUrl: `${base}/token`,
        clientId: "client-b",
        clientSecret: "client-secret-b",
        clientAuth: "header",
        allowedDomains: "127.0.0.1",
      }),
    );
    const call = requests.find((request) => request.path === "/token");
    expect(call?.headers.authorization).toBe(
      `Basic ${Buffer.from("client-b:client-secret-b").toString("base64")}`,
    );
    expect(new URLSearchParams(call?.body).has("client_secret")).toBe(false);
  });

  test("a signed-in token that is still good is used as it is", async () => {
    await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2", {
        tokenUrl: `${base}/token`,
        clientId: "client-c",
        accessToken: "saved-access-token",
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        refreshToken: "saved-refresh-token",
        allowedDomains: "127.0.0.1",
      }),
    );
    expect(requests.map((request) => request.path)).toEqual(["/echo"]);
    expect(requests[0]?.headers.authorization).toBe("Bearer saved-access-token");
  });

  test("an expired token is renewed, and the new tokens are saved", async () => {
    const saved: InstallValues[] = [];
    const values = {
      tokenUrl: `${base}/token`,
      clientId: "client-d",
      clientSecret: "client-secret-d",
      accessToken: "expired-access-token",
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      refreshToken: "old-refresh-token",
      allowedDomains: "127.0.0.1",
    };
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2", { ...values }),
      { host: createHost(saved) },
    );
    expect(result.status).toBe("success");
    const refresh = new URLSearchParams(requests[0]?.body);
    expect(refresh.get("grant_type")).toBe("refresh_token");
    expect(refresh.get("refresh_token")).toBe("old-refresh-token");
    const sent = requests[1]?.headers.authorization ?? "";
    expect(sent).toBe(`Bearer ${saved[0]?.accessToken}`);
    expect(saved[0]?.refreshToken).toStartWith("refresh-token-");
    expect(Date.parse(saved[0]?.expiresAt ?? "")).toBeGreaterThan(Date.now());
    expect(JSON.stringify(result)).not.toContain(saved[0]?.accessToken ?? "missing");

    requests = [];
    await send({ url: `${base}/echo`, credential: "cred_1" }, credential("oauth2", { ...values }));
    expect(requests.map((request) => request.path)).toEqual(["/echo"]);
    expect(requests[0]?.headers.authorization).toBe(sent);
  });

  test("a run that started before another run's refresh takes over the newer tokens", async () => {
    const stale = () => ({
      tokenUrl: `${base}/token`,
      clientId: "client-f",
      accessToken: "expired-access-token",
      expiresAt: new Date(Date.now() - 1000).toISOString(),
      refreshToken: "shared-refresh-token",
      allowedDomains: "127.0.0.1",
    });
    const first = credential("oauth2", stale());
    const second = credential("oauth2", stale());
    await send({ url: `${base}/echo`, credential: "cred_1" }, first);
    expect(first.values.refreshToken).toStartWith("refresh-token-");

    requests = [];
    const saved: InstallValues[] = [];
    const result = await send({ url: `${base}/echo`, credential: "cred_1" }, second, {
      host: createHost(saved),
    });
    expect(result.status).toBe("success");
    expect(requests.map((request) => request.path)).toEqual(["/echo"]);
    expect(second.values).toEqual(first.values);
    expect(saved).toHaveLength(1);
    expect(saved[0]?.accessToken).toBe(first.values.accessToken!);
    expect(saved[0]?.refreshToken).toBe(first.values.refreshToken!);

    await send({ url: `${base}/echo`, credential: "cred_1" }, second, { host: createHost(saved) });
    expect(saved).toHaveLength(1);
  });

  test("a renewed token is still used when saving it fails", async () => {
    const host = createHost();
    host.saveInstalledPlugin = async () => {
      throw new Error("The database is locked.");
    };
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2", {
        tokenUrl: `${base}/token`,
        clientId: "client-g",
        accessToken: "expired-access-token",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        refreshToken: "refresh-token-g",
        allowedDomains: "127.0.0.1",
      }),
      { host },
    );
    expect(result.status).toBe("success");
    expect(requests.at(-1)?.headers.authorization).toStartWith("Bearer access-token-");
  });

  test("an expired token with no refresh token asks for a reconnect", async () => {
    const result = await send(
      { url: `${base}/echo`, credential: "cred_1" },
      credential("oauth2", {
        tokenUrl: `${base}/token`,
        clientId: "client-e",
        accessToken: "expired-access-token",
        expiresAt: new Date(Date.now() - 1000).toISOString(),
        allowedDomains: "127.0.0.1",
      }),
    );
    expect(result.error).toContain("Reconnect");
    expect(requests).toHaveLength(0);
  });
});
