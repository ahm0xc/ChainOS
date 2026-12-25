import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { webhookHeaderOf } from "./webhook.ts";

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
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const install: InstallValues = { secretKey: "sk_abc", projectId: "proj1" };

const authorization = { Authorization: "Bearer sk_abc" };

const projectBase = "https://api.revenuecat.com/v2/projects/proj1";

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
  written: Record<string, JsonValue> = config,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    node: { config: written },
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function expiryOf(requests: PluginHttpRequest[]) {
  const json = requests[0]?.json as { expires_at: number };
  return json.expires_at;
}

function webhookOf() {
  const definition = nodeOf("revenuecat.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

describe("revenuecat plugin", () => {
  test("is registered with its host, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "revenuecat");
    expect(plugin?.hosts).toEqual(["api.revenuecat.com"]);
    expect(installOf("revenuecat", "api_key")).not.toBeNull();
    expect(nodeOf("revenuecat.event")?.isTrigger).toBe(true);
    expect(nodeOf("revenuecat.grant_entitlement")?.install?.name).toBe("api_key");
  });

  test("the install test checks the key and project", async () => {
    const { http, requests } = fakeHttp([{ body: { object: "list", items: [] } }]);
    const message = await installOf("revenuecat", "api_key")?.test?.({
      values: install,
      http,
      net: noNet,
    });
    expect(message).toBe("Connected to the project proj1.");
    expect(requests).toEqual([
      {
        url: `${projectBase}/customers`,
        query: { limit: "1" },
        headers: authorization,
        failOnErrorStatus: false,
      },
    ]);
  });

  test("get customer encodes the id and shapes the answer", async () => {
    const { output, requests } = await runAction(
      "revenuecat.get_customer",
      { customerId: "$RCAnonymousID:abc" },
      [
        {
          body: {
            object: "customer",
            id: "$RCAnonymousID:abc",
            first_seen_at: 1_700_000_000_000,
            last_seen_country: "DE",
            active_entitlements: {
              object: "list",
              items: [
                {
                  object: "customer.active_entitlement",
                  entitlement_id: "entl1",
                  expires_at: null,
                },
              ],
            },
            attributes: {
              object: "list",
              items: [{ object: "customer.attribute", name: "$email", value: "a@b.co" }],
            },
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe(`${projectBase}/customers/%24RCAnonymousID%3Aabc`);
    expect(requests[0]?.query).toEqual({ expand: "attributes" });
    expect(output).toEqual({
      id: "$RCAnonymousID:abc",
      firstSeenAt: "2023-11-14T22:13:20.000Z",
      lastSeenCountry: "DE",
      activeEntitlements: [{ entitlementId: "entl1", expiresAt: null }],
      attributes: [{ name: "$email", value: "a@b.co" }],
      entitlementIds: ["entl1"],
    });
  });

  test("failures explain what to fix", async () => {
    const run = (status: number, body: JsonValue = {}) =>
      runAction("revenuecat.get_customer", { customerId: "u1" }, [{ status, body }]);
    await expect(run(401)).rejects.toThrow("V2 secret key");
    await expect(run(403)).rejects.toThrow("customer_information:customers:read permission");
    await expect(run(404)).rejects.toThrow("could not find that customer");
    await expect(run(422, { message: "Bad id" })).rejects.toThrow("Bad id (status 422)");
  });

  test("a rate limit is retried once when the wait is short", async () => {
    const { output, requests } = await runAction("revenuecat.get_customer", { customerId: "u1" }, [
      { status: 429, body: { backoff_ms: 1 } },
      { body: { id: "u1" } },
    ]);
    expect(requests).toHaveLength(2);
    expect(output.id).toBe("u1");
    await expect(
      runAction("revenuecat.get_customer", { customerId: "u1" }, [
        { status: 429, body: { backoff_ms: 60_000 } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("list customers follows pages up to the limit", async () => {
    const { output, requests } = await runAction(
      "revenuecat.list_customers",
      { search: "a@b.co", limit: "3" },
      [
        {
          body: {
            items: [{ id: "a" }, { id: "b" }],
            next_page: "/v2/projects/proj1/customers?starting_after=b",
          },
        },
        {
          body: {
            items: [{ id: "c" }],
            next_page: "/v2/projects/proj1/customers?starting_after=c",
          },
        },
      ],
    );
    expect(requests.map((request) => request.query)).toEqual([
      { search: "a@b.co", limit: "3" },
      { search: "a@b.co", limit: "1", starting_after: "b" },
    ]);
    expect(output).toEqual({
      count: 3,
      hasMore: true,
      items: [{ id: "a" }, { id: "b" }, { id: "c" }],
    });
    await expect(runAction("revenuecat.list_customers", { limit: "0" })).rejects.toThrow(
      "Most results must be a whole number",
    );
  });

  test("list customers refuses a search that resolved to nothing", async () => {
    const written = { search: "{{ trigger.body.email }}" };
    await expect(
      runAction("revenuecat.list_customers", { search: "" }, [], install, written),
    ).rejects.toThrow("Search came out empty");
    const { requests } = await runAction("revenuecat.list_customers", {}, [
      { body: { items: [] } },
    ]);
    expect(requests[0]?.query).toEqual({ limit: "100" });
  });

  test("check entitlement reports access", async () => {
    const reply = {
      body: { items: [{ entitlement_id: "entl1", expires_at: 1_700_000_000_000 }] },
    };
    const yes = await runAction(
      "revenuecat.check_entitlement",
      { customerId: "u1", entitlementId: "entl1" },
      [reply],
    );
    expect(yes.output).toEqual({
      customerId: "u1",
      entitlementId: "entl1",
      hasAccess: true,
      expiresAt: "2023-11-14T22:13:20.000Z",
    });
    expect(yes.requests[0]?.url).toBe(`${projectBase}/customers/u1/active_entitlements`);
    const no = await runAction(
      "revenuecat.check_entitlement",
      { customerId: "u1", entitlementId: "entl2" },
      [reply],
    );
    expect(no.output).toMatchObject({ hasAccess: false, expiresAt: null });
  });

  test("set attributes sends the pairs and removes empty values", async () => {
    const { output, requests } = await runAction(
      "revenuecat.set_attributes",
      {
        customerId: "u1",
        attributes: [
          { key: " $email ", value: "a@b.co" },
          { key: "plan", value: "" },
          { key: " ", value: "ignored" },
        ],
      },
      [
        {
          body: {
            object: "list",
            items: [{ object: "customer.attribute", name: "$email", value: "a@b.co" }],
          },
        },
      ],
    );
    expect(requests[0]?.json).toEqual({
      attributes: [
        { name: "$email", value: "a@b.co" },
        { name: "plan", value: null },
      ],
    });
    expect(output.attributes).toEqual([{ name: "$email", value: "a@b.co" }]);
    await expect(
      runAction("revenuecat.set_attributes", { customerId: "u1", attributes: [] }),
    ).rejects.toThrow("Add at least one attribute.");
  });

  test("grant entitlement sends an expiry in milliseconds", async () => {
    const before = Date.now();
    const { output, requests } = await runAction("revenuecat.grant_entitlement", {
      customerId: "u1",
      entitlementId: "entl1",
      days: "2",
    });
    const sent = expiryOf(requests);
    expect(requests[0]?.url).toBe(`${projectBase}/customers/u1/actions/grant_entitlement`);
    expect(sent).toBeGreaterThanOrEqual(before + 2 * 86_400_000);
    expect(output.expiresAt).toBe(new Date(sent).toISOString());

    const dated = await runAction("revenuecat.grant_entitlement", {
      customerId: "u1",
      entitlementId: "entl1",
      expiryMode: "date",
      expiresAt: "2999-01-01T00:00:00Z",
    });
    expect(expiryOf(dated.requests)).toBe(Date.parse("2999-01-01T00:00:00Z"));

    const past = { customerId: "u1", entitlementId: "entl1", expiryMode: "date" };
    await expect(
      runAction("revenuecat.grant_entitlement", { ...past, expiresAt: "2001-01-01" }),
    ).rejects.toThrow("must be in the future");
    await expect(
      runAction("revenuecat.grant_entitlement", { ...past, expiresAt: "soon" }),
    ).rejects.toThrow("is not a date");
    await expect(
      runAction("revenuecat.grant_entitlement", { ...past, expiryMode: "days", days: "0" }),
    ).rejects.toThrow("Days must be");
  });

  test("revoke entitlement posts the entitlement id", async () => {
    const { output, requests } = await runAction("revenuecat.revoke_entitlement", {
      customerId: "u1",
      entitlementId: "entl1",
    });
    expect(requests[0]?.url).toBe(`${projectBase}/customers/u1/actions/revoke_granted_entitlement`);
    expect(requests[0]?.json).toEqual({ entitlement_id: "entl1" });
    expect(output.revoked).toBe(true);
  });

  test("get revenue sends RevenueCat's own revenue type names", async () => {
    const { output, requests } = await runAction(
      "revenuecat.get_revenue",
      { startDate: "2026-01-01", endDate: "2026-01-31T10:00:00Z", currency: "usd" },
      [
        {
          body: {
            object: "revenue_metric",
            start_date: "2026-01-01",
            end_date: "2026-01-31",
            currency: "USD",
            value: 12345.67,
            revenue_type: "revenue",
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe(`${projectBase}/metrics/revenue`);
    expect(requests[0]?.query).toEqual({
      start_date: "2026-01-01",
      end_date: "2026-01-31",
      revenue_type: "revenue",
      currency: "USD",
    });
    expect(output).toEqual({
      startDate: "2026-01-01",
      endDate: "2026-01-31",
      currency: "USD",
      value: 12345.67,
      revenueType: "revenue",
    });
    const proceeds = await runAction("revenuecat.get_revenue", {
      startDate: "2026-01-01",
      endDate: "2026-01-02",
      revenueType: "proceeds",
    });
    expect(proceeds.requests[0]?.query).toMatchObject({ revenue_type: "proceeds" });
    expect(
      nodeOf("revenuecat.get_revenue")?.fields.find((f) => f.name === "revenueType"),
    ).toMatchObject({
      options: [{ value: "revenue" }, { value: "revenue_net_of_taxes" }, { value: "proceeds" }],
    });
  });

  test("get revenue checks its dates and currency", async () => {
    const run = (config: Record<string, JsonValue>) =>
      runAction("revenuecat.get_revenue", {
        startDate: "2026-01-01",
        endDate: "2026-01-31",
        ...config,
      });
    await expect(run({ startDate: "01/02/2026" })).rejects.toThrow("From must be a date");
    await expect(run({ endDate: "2026-13-45" })).rejects.toThrow("To must be a date");
    await expect(run({ startDate: "2026-02-01" })).rejects.toThrow("From must be on or before To");
    await expect(run({ currency: "dollars" })).rejects.toThrow("three letter code");
  });

  test("subscriptions and purchases use their own permission and environment filter", async () => {
    const subscription = {
      object: "subscription",
      id: "sub1",
      product_id: "prod1",
      starts_at: 1_700_000_000_000,
      gives_access: true,
      status: "active",
      total_revenue_in_usd: { currency: "USD", gross: 9.99, proceeds: 6.25 },
      entitlements: {
        object: "list",
        items: [
          {
            object: "entitlement",
            id: "entl1",
            lookup_key: "premium",
            display_name: "Premium",
            products: { object: "list", items: [{ id: "prod1" }] },
          },
        ],
      },
    };
    const subs = await runAction(
      "revenuecat.list_subscriptions",
      { customerId: "u1", environment: "production" },
      [{ body: { object: "list", items: [subscription] } }],
    );
    expect(subs.requests[0]?.url).toBe(`${projectBase}/customers/u1/subscriptions`);
    expect(subs.requests[0]?.query).toEqual({ environment: "production", limit: "100" });
    expect(subs.output).toEqual({
      count: 1,
      hasMore: false,
      items: [
        {
          id: "sub1",
          productId: "prod1",
          startsAt: "2023-11-14T22:13:20.000Z",
          givesAccess: true,
          status: "active",
          totalRevenueInUsd: { currency: "USD", gross: 9.99, proceeds: 6.25 },
          entitlements: [{ id: "entl1", lookupKey: "premium", displayName: "Premium" }],
        },
      ],
    });
    const all = await runAction("revenuecat.list_purchases", { customerId: "u1" });
    expect(all.requests[0]?.url).toBe(`${projectBase}/customers/u1/purchases`);
    expect(all.requests[0]?.query).toEqual({ limit: "100" });
    await expect(
      runAction("revenuecat.list_purchases", { customerId: "u1" }, [{ status: 403 }]),
    ).rejects.toThrow("customer_information:purchases:read permission");
    await expect(
      runAction("revenuecat.list_subscriptions", { customerId: "u1" }, [{ status: 403 }]),
    ).rejects.toThrow("customer_information:subscriptions:read permission");
  });

  test("list products can be limited to one app", async () => {
    const { requests } = await runAction("revenuecat.list_products", { appId: " app1 " });
    expect(requests[0]?.query).toEqual({ app_id: "app1", limit: "100" });
  });

  test("overview metrics map ids to values", async () => {
    const { output, requests } = await runAction(
      "revenuecat.get_overview_metrics",
      { currency: "eur" },
      [
        {
          body: {
            object: "overview_metrics",
            currency: "EUR",
            metrics: [
              {
                object: "overview_metric",
                id: "mrr",
                name: "MRR",
                unit: "€",
                value: 120.5,
                last_updated_at: 1_700_000_000_000,
                last_updated_at_iso8601: "x",
              },
            ],
          },
        },
      ],
    );
    expect(requests[0]?.query).toEqual({ currency: "EUR" });
    expect(output).toEqual({
      currency: "EUR",
      metrics: { mrr: 120.5 },
      items: [
        {
          id: "mrr",
          name: "MRR",
          unit: "€",
          value: 120.5,
          lastUpdatedAt: "2023-11-14T22:13:20.000Z",
        },
      ],
    });
  });
});

const header = await webhookHeaderOf("sk_abc");

describe("revenuecat event trigger", () => {
  const body = {
    api_version: "1.0",
    event: {
      type: "INITIAL_PURCHASE",
      id: "evt1",
      event_timestamp_ms: 1_700_000_000_000,
      app_user_id: "u1",
      aliases: ["u1", "u2"],
      product_id: "pro_monthly",
      entitlement_ids: ["pro"],
      store: "APP_STORE",
      price: 9.99,
      currency: "USD",
      expiration_at_ms: 1_700_086_400_000,
      takehome_percentage: 0.7,
      subscriber_attributes: { $email: { value: "a@b.co", updated_at_ms: 1 } },
    },
  };

  function parse(headers: Record<string, string>, requestBody: JsonValue) {
    const { webhook } = webhookOf();
    return webhook.parse({
      request: { method: "POST", headers, query: {}, body: requestBody, text: "" },
      config: {},
      installed: install,
      state: null,
    });
  }

  test("accepts the authorization header it set up and shapes the event", async () => {
    const result = await parse({ authorization: header }, body);
    expect(result).toMatchObject({
      payload: {
        type: "INITIAL_PURCHASE",
        id: "evt1",
        eventAt: "2023-11-14T22:13:20.000Z",
        appUserId: "u1",
        aliases: ["u1", "u2"],
        productId: "pro_monthly",
        entitlementIds: ["pro"],
        price: 9.99,
        expiresAt: "2023-11-15T22:13:20.000Z",
        originalAppUserId: null,
        takehomePercentage: 0.7,
        subscriberAttributes: { $email: "a@b.co" },
      },
    });
  });

  test("rejects a missing or wrong authorization header", async () => {
    const wrong: Record<string, string>[] = [
      {},
      { authorization: "nope" },
      { authorization: `${header}x` },
    ];
    for (const headers of wrong) {
      expect(await parse(headers, body)).toMatchObject({ response: { status: 401 } });
    }
    await expect(parse({ authorization: header }, { hello: "world" })).rejects.toThrow(
      "not a RevenueCat event",
    );
  });

  test("enable registers a webhook and disable removes it", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      { body: { items: [] } },
      { body: { id: "wh_1" } },
      {},
      { status: 404 },
    ]);
    const config = definition.config.parse({
      events: "purchases",
      environment: "production",
      appId: "app1",
    });
    const context = {
      config,
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abcdefghijkl",
    };
    const state = await webhook.enable?.(context as never);
    expect(state).toEqual({
      integrationId: "wh_1",
      secret: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(requests[0]?.url).toBe(`${projectBase}/integrations/webhooks`);
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${projectBase}/integrations/webhooks`,
      json: {
        name: "Chainos abcdefgh",
        url: "https://chainos.test/api/hooks/abcdefghijkl",
        authorization_header: (state as { secret: string }).secret,
        environment: "production",
        event_types: [
          "initial_purchase",
          "renewal",
          "non_renewing_purchase",
          "product_change",
          "uncancellation",
        ],
        app_id: "app1",
      },
    });

    await webhook.disable?.({ ...context, state } as never);
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: `${projectBase}/integrations/webhooks/wh_1`,
    });
    await webhook.disable?.({ ...context, state } as never);
  });

  test("enable replaces an integration left behind at the same address", async () => {
    const { definition, webhook } = webhookOf();
    const webhookUrl = "https://chainos.test/api/hooks/zzz";
    const { http, requests } = fakeHttp([
      {
        body: {
          items: [
            { id: "wh_old", url: webhookUrl },
            { id: "wh_other", url: "https://elsewhere.test/hook" },
          ],
        },
      },
      {},
      { body: { id: "wh_new" } },
    ]);
    await webhook.enable?.({
      config: definition.config.parse({}),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl,
    } as never);
    expect(requests.map((request) => [request.method ?? "GET", request.url])).toEqual([
      ["GET", `${projectBase}/integrations/webhooks`],
      ["DELETE", `${projectBase}/integrations/webhooks/wh_old`],
      ["POST", `${projectBase}/integrations/webhooks`],
    ]);
  });

  test("enable sends every event for both environments by default", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([{ body: { items: [] } }, { body: { id: "wh_2" } }]);
    await webhook.enable?.({
      config: definition.config.parse({}),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/zzz",
    } as never);
    expect(requests[1]?.json).toMatchObject({ environment: null, event_types: null });
  });

  test("custom event types are checked", async () => {
    const { definition, webhook } = webhookOf();
    const context = (customEvents: string) => ({
      config: definition.config.parse({ events: "custom", customEvents }),
      installed: install,
      http: fakeHttp([{ body: { items: [] } }, { body: { id: "wh_3" } }]).http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/zzz",
    });
    await expect(webhook.enable?.(context("") as never)).rejects.toThrow("at least one event type");
    await expect(webhook.enable?.(context("Bad Type!") as never)).rejects.toThrow(
      "not an event type",
    );
    await expect(webhook.enable?.(context("renewal\nBILLING_ISSUE") as never)).resolves.toEqual({
      integrationId: "wh_3",
      secret: expect.any(String),
    });
    expect(definition.validate({ events: "custom", customEvents: "" })).toBe(
      "Enter at least one event type.",
    );
  });
});
