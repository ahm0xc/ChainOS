import { describe, expect, setSystemTime, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { setupOf } from "../setup.ts";

type Reply = Partial<HttpResponseOutput>;

const tokenUrl = "https://api.hubapi.com/oauth/v3/token";

const base = "https://api.hubapi.com/crm/v3/objects";

let installCount = 0;

function installed(): InstallValues {
  installCount += 1;
  return {
    clientId: "client",
    clientSecret: "shh",
    refreshToken: `refresh-${installCount}`,
    account: "ada@acme.co (hub 1234567)",
  };
}

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  function next(input: PluginHttpRequest) {
    if (input.url === tokenUrl) {
      return { status: 200, headers: {}, body: { access_token: "at", expires_in: 1800 } };
    }
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? {} };
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => next(input),
      downloadFile: async (input: PluginHttpRequest): Promise<HttpFileResponse> => ({
        ...next(input),
        file: null,
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  values: InstallValues = installed(),
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: values,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

async function poll(
  type: string,
  config: Record<string, JsonValue>,
  state: JsonValue,
  replies: Reply[],
  limit = 20,
) {
  const definition = nodeOf(type);
  const trigger = definition?.trigger?.poll;
  if (!definition || !trigger) throw new Error(`${type} is not a poll trigger.`);
  const { http, requests } = fakeHttp(replies);
  const result = await trigger.poll({
    config: definition.config.parse(config),
    installed: installed(),
    http,
    state,
    limit,
  } as never);
  return { ...result, requests };
}

function contactOf(id: string, properties: Record<string, JsonValue> = {}) {
  return {
    id,
    properties: { email: `${id}@acme.co`, ...properties },
    createdAt: "2026-12-01T09:00:00.000Z",
    updatedAt: "2026-12-01T09:00:00.000Z",
    archived: false,
  };
}

describe("hubspot plugin", () => {
  test("it is registered with one OAuth install", () => {
    expect(plugins.some((plugin) => plugin.id === "hubspot")).toBe(true);
    const install = installOf("hubspot", "account");
    expect(install?.oauth?.tokenUrl).toBe(tokenUrl);
    expect(install?.oauth?.authorizeUrl).toBe("https://app.hubspot.com/oauth/authorize");
    expect(install?.oauth?.defaultScopes).toContain("crm.objects.contacts.write");
    expect(setupOf(install!).permissions.map((permission) => permission.name)).toEqual(
      install!.oauth!.defaultScopes,
    );
  });

  test("the account is read from the token and carries the hub ID", async () => {
    const install = installOf("hubspot", "account");
    const { http, requests } = fakeHttp([
      { body: { user: "ada@acme.co", hub_domain: "acme.co", hub_id: 1234567 } },
    ]);
    const message = await install!.test!({ values: installed(), http } as never);
    expect(message).toBe("Connected as ada@acme.co (hub 1234567).");
    expect(requests[0]!.url).toBe(`${tokenUrl}/introspect`);
    expect(new URLSearchParams(requests[0]!.body ?? "").get("token")).toBe("at");
  });

  test("an install that never connected says so", async () => {
    await expect(
      runAction("hubspot.get_deal", { record: "7" }, [], { clientId: "client" }),
    ).rejects.toThrow("This plugin is not connected to HubSpot.");
  });
});

describe("hubspot requests", () => {
  test("the access token is fetched once and sent as a bearer token", async () => {
    const values = installed();
    const sent: PluginHttpRequest[] = [];
    const http = {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        sent.push(input);
        const body: JsonValue =
          input.url === tokenUrl ? { access_token: "at-1", expires_in: 1800 } : {};
        return { status: 200, headers: {}, body };
      },
    };
    const definition = nodeOf("hubspot.get_deal")!;
    const context = { config: definition.config.parse({ record: "7" }), installed: values, http };
    await definition.run!(context as never);
    await definition.run!(context as never);
    expect(sent.filter((request) => request.url === tokenUrl)).toHaveLength(1);
    expect(new URLSearchParams(sent[0]!.body ?? "").get("refresh_token")).toBe(
      values.refreshToken!,
    );
    expect(sent[1]!.headers).toEqual({ Authorization: "Bearer at-1" });
  });

  test("a rejected access token is refreshed once", async () => {
    const tokens: string[] = [];
    const sent: PluginHttpRequest[] = [];
    const http = {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        if (input.url === tokenUrl) {
          tokens.push(`at-${tokens.length + 1}`);
          return { status: 200, headers: {}, body: { access_token: tokens.at(-1)! } };
        }
        sent.push(input);
        return { status: sent.length === 1 ? 401 : 200, headers: {}, body: contactOf("7") };
      },
    };
    const definition = nodeOf("hubspot.get_contact")!;
    const result = await definition.run!({
      config: definition.config.parse({ record: "7" }),
      installed: installed(),
      http,
    } as never);
    expect((result.output as Record<string, JsonValue>).id).toBe("7");
    expect(sent.map((request) => request.headers?.Authorization)).toEqual([
      "Bearer at-1",
      "Bearer at-2",
    ]);
  });

  test("a missing scope is named", async () => {
    await expect(
      runAction("hubspot.get_ticket", { record: "9" }, [
        {
          status: 403,
          body: {
            status: "error",
            category: "MISSING_SCOPES",
            message: "This app hasn't been granted all required scopes.",
            errors: [{ context: { requiredGranularScopes: ["crm.objects.tickets.read"] } }],
          },
        },
      ]),
    ).rejects.toThrow("The HubSpot app is missing the crm.objects.tickets.read scope.");
  });

  test("a validation error passes on what HubSpot said", async () => {
    await expect(
      runAction("hubspot.create_company", { name: "Acme" }, [
        {
          status: 400,
          body: {
            status: "error",
            category: "VALIDATION_ERROR",
            message: "Property values were not valid.",
            errors: [{ message: "industry was not one of the allowed options." }],
          },
        },
      ]),
    ).rejects.toThrow(
      "HubSpot rejected the request: Property values were not valid. industry was not one of the allowed options (status 400).",
    );
  });

  test("the daily limit is not retried", async () => {
    const run = runAction("hubspot.get_deal", { record: "7" }, [
      { status: 429, body: { policyName: "DAILY" } },
    ]);
    await expect(run).rejects.toThrow("used up its API calls for today");
  });
});

describe("hubspot records", () => {
  test("a contact is created with its fields, other properties and company", async () => {
    const { output, requests } = await runAction(
      "hubspot.create_contact",
      {
        email: " ada@acme.co ",
        firstname: "Ada",
        toCompanies: "9001, 9002",
        properties: [
          { key: "hs_lead_status", value: "NEW" },
          { key: "", value: "ignored" },
        ],
      },
      [{ body: contactOf("512", { email: "ada@acme.co", firstname: "Ada" }) }],
    );
    expect(requests[0]).toMatchObject({ method: "POST", url: `${base}/contacts` });
    expect(requests[0]!.json).toEqual({
      properties: { email: "ada@acme.co", firstname: "Ada", hs_lead_status: "NEW" },
      associations: [
        {
          to: { id: "9001" },
          types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 1 }],
        },
        {
          to: { id: "9002" },
          types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 1 }],
        },
      ],
    });
    expect(output).toMatchObject({
      id: "512",
      url: "https://app.hubspot.com/contacts/1234567/record/0-1/512",
      properties: { email: "ada@acme.co", firstname: "Ada" },
      isArchived: false,
    });
  });

  test("a record with nothing filled in is refused before any request", async () => {
    await expect(runAction("hubspot.create_contact", {})).rejects.toThrow(
      "Fill in at least one property of the contact.",
    );
  });

  test("a deal goes to the default pipeline and a ticket to the support pipeline", async () => {
    const deal = await runAction("hubspot.create_deal", {
      dealname: "Acme",
      dealstage: "appointmentscheduled",
      toContacts: "512",
      toCompanies: "9001",
    });
    expect(deal.requests[0]!.json).toMatchObject({
      properties: { pipeline: "default", dealname: "Acme", dealstage: "appointmentscheduled" },
      associations: [
        { to: { id: "512" }, types: [{ associationTypeId: 3 }] },
        { to: { id: "9001" }, types: [{ associationTypeId: 5 }] },
      ],
    });
    const ticket = await runAction("hubspot.create_ticket", {
      subject: "Help",
      hs_pipeline: "12",
      hs_pipeline_stage: "1",
      toContacts: "512",
    });
    expect(ticket.requests[0]!.url).toBe(`${base}/tickets`);
    expect(ticket.requests[0]!.json).toMatchObject({
      properties: { hs_pipeline: "12", hs_pipeline_stage: "1", subject: "Help" },
      associations: [{ to: { id: "512" }, types: [{ associationTypeId: 16 }] }],
    });
    expect(nodeOf("hubspot.create_deal")!.validate({ dealname: "Acme" })).toBe("Enter a stage.");
  });

  test("a contact is read by email, by ID and by link", async () => {
    const byEmail = await runAction("hubspot.get_contact", {
      record: "ada@acme.co",
      returnProperties: "favourite_colour, email",
    });
    expect(byEmail.requests[0]!.url).toBe(`${base}/contacts/ada%40acme.co`);
    expect(byEmail.requests[0]!.query?.idProperty).toBe("email");
    const properties = byEmail.requests[0]!.query!.properties!.split(",");
    expect(properties).toContain("favourite_colour");
    expect(properties.filter((name) => name === "email")).toHaveLength(1);
    const byId = await runAction("hubspot.get_contact", { record: "512" });
    expect(byId.requests[0]!.url).toBe(`${base}/contacts/512`);
    expect(byId.requests[0]!.query?.idProperty).toBeUndefined();
    const byLink = await runAction("hubspot.get_company", {
      record: "https://app-eu1.hubspot.com/contacts/1234567/record/0-2/9001?eschref=x",
    });
    expect(byLink.requests[0]!.url).toBe(`${base}/companies/9001`);
    await expect(runAction("hubspot.get_company", { record: "Acme" })).rejects.toThrow(
      "Acme is not a HubSpot company.",
    );
  });

  test("an update sends only what is filled in and can clear a property", async () => {
    const { requests } = await runAction("hubspot.update_deal", {
      record: "7302",
      dealstage: "closedwon",
      properties: [{ key: "closed_lost_reason", value: "" }],
    });
    expect(requests[0]).toMatchObject({ method: "PATCH", url: `${base}/deals/7302` });
    expect(requests[0]!.json).toEqual({
      properties: { dealstage: "closedwon", closed_lost_reason: "" },
    });
    await expect(runAction("hubspot.update_deal", { record: "7302" })).rejects.toThrow(
      "Fill in at least one property of the deal.",
    );
    await expect(
      runAction("hubspot.update_deal", {
        record: "7302",
        properties: [{ key: "Deal Stage", value: "x" }],
      }),
    ).rejects.toThrow("Deal Stage is not a property name.");
  });

  test("an upsert updates by email and creates when there is no such contact", async () => {
    const updated = await runAction(
      "hubspot.upsert_contact",
      { email: "ada@acme.co", lastname: "Lovelace" },
      [{ body: contactOf("512") }],
    );
    expect(updated.requests).toHaveLength(1);
    expect(updated.requests[0]).toMatchObject({
      method: "PATCH",
      url: `${base}/contacts/ada%40acme.co`,
      query: { idProperty: "email" },
    });
    expect(updated.output.isNew).toBe(false);
    const created = await runAction(
      "hubspot.upsert_contact",
      { email: "ada@acme.co", lastname: "Lovelace" },
      [{ status: 404, body: { category: "OBJECT_NOT_FOUND" } }, { body: contactOf("513") }],
    );
    expect(created.requests[1]).toMatchObject({ method: "POST", url: `${base}/contacts` });
    expect(created.requests[1]!.json).toEqual({
      properties: { email: "ada@acme.co", lastname: "Lovelace" },
    });
    expect(created.output).toMatchObject({ id: "513", isNew: true });
    await expect(runAction("hubspot.upsert_contact", { email: "ada" })).rejects.toThrow(
      "ada is not an email address.",
    );
  });

  test("a contact is deleted by email after its ID is looked up", async () => {
    const { output, requests } = await runAction("hubspot.delete_contact", { record: "a@b.co" }, [
      { body: contactOf("512") },
      { status: 204 },
    ]);
    expect(requests[1]).toMatchObject({ method: "DELETE", url: `${base}/contacts/512` });
    expect(output).toEqual({ id: "512", deleted: true });
  });

  test("a record that is not there is named", async () => {
    await expect(
      runAction("hubspot.get_ticket", { record: "4410" }, [{ status: 404 }]),
    ).rejects.toThrow("HubSpot could not find that ticket.");
  });
});

describe("hubspot search", () => {
  test("text, exact matches, a sort and more properties make one search", async () => {
    const { output, requests } = await runAction(
      "hubspot.search_contacts",
      {
        query: "acme",
        where: [{ key: "lifecyclestage", value: "customer" }],
        sortBy: "createdate",
        sortDirection: "descending",
        returnProperties: "favourite_colour",
        limit: "5",
      },
      [
        {
          body: {
            total: 12,
            results: ["1", "2", "3", "4", "5"].map((id) => contactOf(id)),
            paging: { next: { after: "5" } },
          },
        },
      ],
    );
    expect(requests[0]).toMatchObject({ method: "POST", url: `${base}/contacts/search` });
    expect(requests[0]!.json).toMatchObject({
      query: "acme",
      filterGroups: [
        { filters: [{ propertyName: "lifecyclestage", operator: "EQ", value: "customer" }] },
      ],
      sorts: [{ propertyName: "createdate", direction: "DESCENDING" }],
      limit: 5,
    });
    expect(output).toMatchObject({ count: 5, total: 12, hasMore: true });
  });

  test("advanced filters take a list of filters or of groups, and exact matches join each", async () => {
    const filter = { propertyName: "amount", operator: "GT", value: "1000" };
    const flat = await runAction("hubspot.search_deals", {
      filterGroups: JSON.stringify([filter]),
    });
    expect((flat.requests[0]!.json as Record<string, JsonValue>).filterGroups).toEqual([
      { filters: [filter] },
    ]);
    const grouped = await runAction("hubspot.search_deals", {
      filterGroups: [{ filters: [filter] }, { filters: [] }],
      where: [{ key: "pipeline", value: "default" }],
    });
    const match = { propertyName: "pipeline", operator: "EQ", value: "default" };
    expect((grouped.requests[0]!.json as Record<string, JsonValue>).filterGroups).toEqual([
      { filters: [filter, match] },
      { filters: [match] },
    ]);
    await expect(runAction("hubspot.search_deals", { filterGroups: "{nope" })).rejects.toThrow(
      "Filter groups is not valid JSON.",
    );
  });

  test("a search pages until it has the most results asked for", async () => {
    const page = (from: number, after: string | null) => ({
      body: {
        total: 450,
        results: Array.from({ length: 200 }, (_, index) => contactOf(String(from + index))),
        ...(after ? { paging: { next: { after } } } : {}),
      },
    });
    const { output, requests } = await runAction("hubspot.search_companies", { limit: 250 }, [
      page(0, "200"),
      page(200, "400"),
    ]);
    expect(requests.map((request) => (request.json as Record<string, JsonValue>).limit)).toEqual([
      200, 50,
    ]);
    expect((requests[1]!.json as Record<string, JsonValue>).after).toBe("200");
    expect(output).toMatchObject({ count: 250, total: 450, hasMore: true });
    await expect(runAction("hubspot.search_companies", { limit: 0 })).rejects.toThrow(
      "Most results must be a whole number from 1 to 10000.",
    );
  });
});

describe("hubspot activities", () => {
  test("a note is dated now and linked to every kind of record", async () => {
    setSystemTime(new Date("2026-12-01T09:30:00.000Z"));
    try {
      const { requests } = await runAction("hubspot.create_note", {
        body: "Asked for a quote.",
        owner: "41629779",
        toContacts: "512",
        toCompanies: "9001",
        toDeals: "7302",
        toTickets: "4410",
      });
      expect(requests[0]!.url).toBe(`${base}/notes`);
      expect(requests[0]!.json).toMatchObject({
        properties: {
          hs_note_body: "Asked for a quote.",
          hs_timestamp: "2026-12-01T09:30:00.000Z",
          hubspot_owner_id: "41629779",
        },
        associations: [
          { to: { id: "512" }, types: [{ associationTypeId: 202 }] },
          { to: { id: "9001" }, types: [{ associationTypeId: 190 }] },
          { to: { id: "7302" }, types: [{ associationTypeId: 214 }] },
          { to: { id: "4410" }, types: [{ associationTypeId: 228 }] },
        ],
      });
    } finally {
      setSystemTime();
    }
  });

  test("a task carries its due time, type and priority", async () => {
    const { requests } = await runAction("hubspot.create_task", {
      subject: "Call Ada back",
      due: "2026-12-02",
      type: "CALL",
      priority: "HIGH",
      toContacts: "512",
    });
    expect(requests[0]!.url).toBe(`${base}/tasks`);
    expect(requests[0]!.json).toEqual({
      properties: {
        hs_task_subject: "Call Ada back",
        hs_timestamp: "2026-12-02T00:00:00.000Z",
        hs_task_status: "NOT_STARTED",
        hs_task_priority: "HIGH",
        hs_task_type: "CALL",
      },
      associations: [
        {
          to: { id: "512" },
          types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 204 }],
        },
      ],
    });
    await expect(runAction("hubspot.create_task", { subject: "x", due: "soon" })).rejects.toThrow(
      "Due is not a date.",
    );
  });

  test("a call keeps its duration in milliseconds", async () => {
    const { requests } = await runAction("hubspot.create_call", {
      title: "Intro call",
      direction: "OUTBOUND",
      duration: "7.5",
      timestamp: "2026-12-01T09:30:00Z",
      toDeals: "7302",
    });
    expect(requests[0]!.url).toBe(`${base}/calls`);
    expect(requests[0]!.json).toMatchObject({
      properties: {
        hs_call_title: "Intro call",
        hs_call_direction: "OUTBOUND",
        hs_call_duration: "450000",
        hs_call_status: "COMPLETED",
        hs_timestamp: "2026-12-01T09:30:00.000Z",
      },
      associations: [{ to: { id: "7302" }, types: [{ associationTypeId: 206 }] }],
    });
  });
});

describe("hubspot associations, owners and pipelines", () => {
  test("two records are linked and unlinked", async () => {
    const config = { fromObject: "deal", from: "7302", toObject: "contact", to: "512" };
    const linked = await runAction("hubspot.associate_records", config);
    expect(linked.requests[0]).toMatchObject({
      method: "PUT",
      url: "https://api.hubapi.com/crm/v4/objects/deals/7302/associations/default/contacts/512",
    });
    expect(linked.output).toEqual({
      from: { object: "deal", id: "7302" },
      to: { object: "contact", id: "512" },
      associated: true,
    });
    const unlinked = await runAction("hubspot.remove_association", config);
    expect(unlinked.requests[0]).toMatchObject({
      method: "DELETE",
      url: "https://api.hubapi.com/crm/v4/objects/deals/7302/associations/contacts/512",
    });
    expect(unlinked.output.associated).toBe(false);
  });

  test("owners are listed, and found by email", async () => {
    const { output, requests } = await runAction("hubspot.list_owners", { email: "g@acme.co" }, [
      {
        body: {
          results: [
            {
              id: "41629779",
              email: "g@acme.co",
              firstName: "Grace",
              lastName: "Hopper",
              userId: 2620022,
              teams: [{ id: "1", name: "Sales", primary: true }],
            },
          ],
        },
      },
    ]);
    expect(requests[0]).toMatchObject({
      url: "https://api.hubapi.com/crm/v3/owners",
      query: { email: "g@acme.co", limit: "100" },
    });
    expect(output.items).toEqual([
      {
        id: "41629779",
        email: "g@acme.co",
        name: "Grace Hopper",
        firstName: "Grace",
        lastName: "Hopper",
        userId: "2620022",
        teams: [{ id: "1", name: "Sales", isPrimary: true }],
        isArchived: false,
      },
    ]);
  });

  test("pipelines come with their stages in order", async () => {
    const { output, requests } = await runAction("hubspot.list_pipelines", { object: "ticket" }, [
      {
        body: {
          results: [
            {
              id: "0",
              label: "Support Pipeline",
              displayOrder: 0,
              stages: [
                { id: "4", label: "Closed", displayOrder: 3, metadata: { ticketState: "CLOSED" } },
                { id: "1", label: "New", displayOrder: 0, metadata: { ticketState: "OPEN" } },
              ],
            },
          ],
        },
      },
    ]);
    expect(requests[0]!.url).toBe("https://api.hubapi.com/crm/v3/pipelines/tickets");
    expect(output).toEqual({
      count: 1,
      items: [
        {
          id: "0",
          label: "Support Pipeline",
          order: 0,
          stages: [
            { id: "1", label: "New", order: 0, probability: null, isClosed: false },
            { id: "4", label: "Closed", order: 3, probability: null, isClosed: true },
          ],
        },
      ],
    });
  });
});

describe("hubspot triggers", () => {
  const now = new Date("2026-12-01T10:00:30.000Z");

  function created(id: string, createdate: string) {
    return contactOf(id, { createdate });
  }

  test("the first check only records where to start", async () => {
    setSystemTime(now);
    try {
      const result = await poll("hubspot.record_created", {}, null, [{ body: { results: [] } }]);
      expect(result.items).toEqual([]);
      expect(result.state).toEqual({ since: "2026-12-01T10:00:00.000Z", ids: [] });
      expect(result.requests[0]!.url).toBe(`${base}/contacts/search`);
    } finally {
      setSystemTime();
    }
  });

  test("new records start runs oldest first and the cursor skips the ones already passed on", async () => {
    setSystemTime(now);
    try {
      const state = { since: "2026-12-01T09:50:00.000Z", ids: ["1"] };
      const result = await poll("hubspot.record_created", { object: "contact" }, state, [
        {
          body: {
            results: [
              created("1", "2026-12-01T09:50:00.000Z"),
              created("2", "2026-12-01T09:50:00.000Z"),
              created("3", "2026-12-01T09:55:00.000Z"),
              created("4", "2026-12-01T09:55:00.000Z"),
            ],
          },
        },
      ]);
      expect(result.requests[0]!.json).toMatchObject({
        filterGroups: [
          {
            filters: [
              {
                propertyName: "createdate",
                operator: "BETWEEN",
                value: String(Date.parse("2026-12-01T09:50:00.000Z")),
                highValue: String(Date.parse("2026-12-01T10:00:00.000Z")),
              },
            ],
          },
        ],
        sorts: [{ propertyName: "createdate", direction: "ASCENDING" }],
        limit: 200,
      });
      expect(result.items.map((item) => (item as Record<string, JsonValue>).id)).toEqual([
        "2",
        "3",
        "4",
      ]);
      expect(result.state).toEqual({ since: "2026-12-01T09:55:00.000Z", ids: ["3", "4"] });
      expect((result.items[0] as Record<string, JsonValue>).url).toBe(
        "https://app.hubspot.com/contacts/1234567/record/0-1/2",
      );
    } finally {
      setSystemTime();
    }
  });

  test("a check that is cut at the limit keeps the rest for the next one", async () => {
    setSystemTime(now);
    try {
      const state = { since: "2026-12-01T09:50:00.000Z", ids: ["1"] };
      const result = await poll(
        "hubspot.record_created",
        {},
        state,
        [
          {
            body: {
              results: [
                created("1", "2026-12-01T09:50:00.000Z"),
                created("2", "2026-12-01T09:50:00.000Z"),
                created("3", "2026-12-01T09:55:00.000Z"),
              ],
            },
          },
        ],
        1,
      );
      expect(result.items).toHaveLength(1);
      expect(result.state).toEqual({ since: "2026-12-01T09:50:00.000Z", ids: ["1", "2"] });
    } finally {
      setSystemTime();
    }
  });

  test("nothing new keeps the cursor", async () => {
    setSystemTime(now);
    try {
      const state = { since: "2026-12-01T09:50:00.000Z", ids: ["1"] };
      const result = await poll("hubspot.record_created", {}, state, [
        { body: { results: [created("1", "2026-12-01T09:50:00.000Z")] } },
      ]);
      expect(result.items).toEqual([]);
      expect(result.state).toEqual(state);
    } finally {
      setSystemTime();
    }
  });

  test("updates are watched on the last modified property of each kind of record", async () => {
    setSystemTime(now);
    try {
      const state = { since: "2026-12-01T09:50:00.000Z", ids: [] };
      const contacts = await poll("hubspot.record_updated", { object: "contact" }, state, [
        { body: { results: [contactOf("1", { lastmodifieddate: "2026-12-01T09:51:00.000Z" })] } },
      ]);
      expect(contacts.items).toHaveLength(1);
      expect(contacts.state).toEqual({ since: "2026-12-01T09:51:00.000Z", ids: ["1"] });
      const deals = await poll("hubspot.record_updated", { object: "deal" }, state, [
        { body: { results: [] } },
      ]);
      expect(deals.requests[0]!.url).toBe(`${base}/deals/search`);
      expect(deals.requests[0]!.json).toMatchObject({
        sorts: [{ propertyName: "hs_lastmodifieddate", direction: "ASCENDING" }],
      });
    } finally {
      setSystemTime();
    }
  });

  test("the interval sets how often HubSpot is checked", () => {
    expect(nodeOf("hubspot.record_created")!.pollMinutes({ interval: "15" })).toBe(15);
    expect(nodeOf("hubspot.record_updated")!.pollMinutes({})).toBe(5);
  });
});
