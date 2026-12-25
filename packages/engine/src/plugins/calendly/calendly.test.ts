import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { setupOf } from "../setup.ts";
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

const install: InstallValues = { token: "cal_abc" };

const authorization = { Authorization: "Bearer cal_abc" };

const base = "https://api.calendly.com";

const userUri = `${base}/users/U1`;

const organizationUri = `${base}/organizations/O1`;

const webhookUrl = "https://chain.example.com/webhooks/abc";

const me: Reply = {
  body: {
    resource: {
      uri: userUri,
      current_organization: organizationUri,
      name: "Grace",
      email: "grace@acme.co",
    },
  },
};

function eventUri(id: string) {
  return `${base}/scheduled_events/${id}`;
}

function scheduled(id: string, createdAt: string, type = "T1") {
  return {
    uri: eventUri(id),
    name: "Intro",
    status: "active",
    start_time: "2027-01-01T10:00:00Z",
    created_at: createdAt,
    event_type: `${base}/event_types/${type}`,
  };
}

function invitee(event: string, extra: Record<string, JsonValue> = {}) {
  return {
    uri: `${eventUri(event)}/invitees/I1`,
    event: eventUri(event),
    email: "ada@example.com",
    name: "Ada",
    status: "active",
    questions_and_answers: [{ question: "Company", answer: "Engines", position: 0 }],
    ...extra,
  };
}

function page(collection: JsonValue[], token: string | null = null): Reply {
  return { body: { collection, pagination: { next_page_token: token } } };
}

async function runAction(type: string, config: Record<string, JsonValue>, replies: Reply[] = []) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: install,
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

async function enable(type: string, config: Record<string, JsonValue>, replies: Reply[]) {
  const { definition, webhook } = webhookOf(type);
  const { http, requests } = fakeHttp(replies);
  const state = await webhook.enable?.({
    config: definition.config.parse(config),
    installed: install,
    http,
    webhookUrl,
  } as never);
  return { state: state as Record<string, string>, requests };
}

async function deliver(
  type: string,
  config: Record<string, JsonValue>,
  body: JsonValue,
  options: { key?: string; age?: number; unsigned?: boolean } = {},
) {
  const { definition, webhook } = webhookOf(type);
  const text = JSON.stringify(body);
  const timestamp = Math.floor(Date.now() / 1000) - (options.age ?? 0);
  const signature = await signatureOf(options.key ?? "key", text, timestamp);
  const headers: Record<string, string> = options.unsigned
    ? {}
    : { "calendly-webhook-signature": signature };
  return webhook.parse({
    request: { method: "POST", headers, query: {}, body, text },
    config: definition.config.parse(config),
    installed: install,
    state: { secret: "key" },
  });
}

function delivery(event: string, extra: Record<string, JsonValue> = {}) {
  return {
    event,
    payload: invitee("E1", {
      scheduled_event: scheduled("E1", "2026-01-01T00:00:00Z"),
      ...extra,
    }),
  };
}

async function poll(
  config: Record<string, JsonValue>,
  state: JsonValue,
  replies: Reply[],
  limit = 10,
) {
  const definition = nodeOf("calendly.new_meeting");
  const spec = definition?.trigger?.poll;
  if (!definition || !spec) throw new Error("The trigger is not registered.");
  const { http, requests } = fakeHttp(replies);
  const result = await spec.poll({
    config: definition.config.parse(config),
    installed: install,
    http,
    state,
    limit,
  } as never);
  return { ...result, requests };
}

describe("calendly plugin", () => {
  test("is registered and the install test names the account", async () => {
    expect(plugins.find((item) => item.id === "calendly")?.hosts).toEqual(["api.calendly.com"]);
    const { http, requests } = fakeHttp([me]);
    const message = await installOf("calendly", "token")?.test?.({
      values: install,
      http: http as never,
      net: noNet,
    });
    expect(message).toBe("Connected to Calendly as Grace (grace@acme.co).");
    expect(requests[0]).toMatchObject({ url: `${base}/users/me`, headers: authorization });
  });

  test("booking asks for event type access only when there are answers", () => {
    const needed = (questions: JsonValue) =>
      setupOf(installOf("calendly", "token")!, [
        { type: "calendly.book_meeting", config: { questions } },
      ]).permissions.map((item) => item.name);
    expect(needed([])).toEqual(["users:read", "scheduled_events:write"]);
    expect(needed([{ key: "a", value: "b" }])).toContain("event_types:read");
  });
});

describe("calendly signatures", () => {
  test("accepts a signed delivery and refuses others", async () => {
    const body = delivery("invitee.created");
    const run = (options: Parameters<typeof deliver>[3]) =>
      deliver("calendly.meeting_booked", {}, body, options);
    expect(await run({})).toHaveProperty("payload");
    expect(await run({ key: "other" })).toMatchObject({ response: { status: 401 } });
    expect(await run({ age: 600 })).toMatchObject({
      response: { status: 401, body: { error: "The signature is too old." } },
    });
    expect(await run({ unsigned: true })).toMatchObject({ response: { status: 401 } });
  });

  test("another event is acknowledged without a run", async () => {
    const result = await deliver("calendly.meeting_booked", {}, delivery("invitee.canceled"));
    expect(result).toMatchObject({ response: { status: 200 } });
    expect(result).not.toHaveProperty("payload");
  });
});

describe("calendly webhook filters", () => {
  const old = `${eventUri("E0")}/invitees/I0`;

  test("meeting booked includes reschedules unless told to skip", async () => {
    const body = delivery("invitee.created", { old_invitee: old });
    expect(await deliver("calendly.meeting_booked", {}, body)).toMatchObject({
      payload: {
        id: "I1",
        eventId: "E1",
        isReschedule: true,
        oldInviteeId: "I0",
        answers: { Company: "Engines" },
        event: { name: "Intro", eventTypeId: "T1" },
      },
    });
    expect(
      await deliver("calendly.meeting_booked", { reschedules: "skip" }, body),
    ).not.toHaveProperty("payload");
  });

  test("meeting canceled skips reschedules unless told to include", async () => {
    const body = delivery("invitee.canceled", { rescheduled: true, new_invitee: old });
    expect(await deliver("calendly.meeting_canceled", {}, body)).not.toHaveProperty("payload");
    expect(
      await deliver("calendly.meeting_canceled", { reschedules: "include" }, body),
    ).toMatchObject({ payload: { isReschedule: true, newInviteeUri: old } });
  });

  test("the event type filter takes an ID or an address", async () => {
    const body = delivery("invitee_no_show.created");
    const run = (eventType: string) => deliver("calendly.invitee_no_show", { eventType }, body);
    expect(await run("T1")).toHaveProperty("payload");
    expect(await run(`${base}/event_types/T1`)).toHaveProperty("payload");
    expect(await run("T2")).not.toHaveProperty("payload");
  });

  test("a routing form submission is flattened", async () => {
    const result = await deliver(
      "calendly.routing_form_submitted",
      {},
      {
        event: "routing_form_submission.created",
        payload: {
          uri: `${base}/routing_form_submissions/S1`,
          routing_form: `${base}/routing_forms/F1`,
          questions_and_answers: [{ question_uuid: "q", question: "Size", answer: "10" }],
        },
      },
    );
    expect(result).toMatchObject({
      payload: { id: "S1", routingFormId: "F1", answers: { Size: "10" } },
    });
  });
});

describe("calendly webhook setup", () => {
  const created: Reply = {
    status: 201,
    body: { resource: { uri: `${base}/webhook_subscriptions/W1` } },
  };

  test("enable subscribes the user with a signing key and disable removes it", async () => {
    const { state, requests } = await enable("calendly.meeting_booked", {}, [me, created]);
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${base}/webhook_subscriptions`,
      json: {
        url: webhookUrl,
        events: ["invitee.created"],
        organization: organizationUri,
        scope: "user",
        user: userUri,
        signing_key: state.secret,
      },
    });
    expect(state.secret).toHaveLength(64);
    const { webhook } = webhookOf("calendly.meeting_booked");
    const { http, requests: removed } = fakeHttp([{ status: 404 }]);
    await webhook.disable?.({ config: {}, installed: install, http, webhookUrl, state } as never);
    expect(removed[0]).toMatchObject({
      method: "DELETE",
      url: `${base}/webhook_subscriptions/W1`,
    });
  });

  test("routing forms always cover the organization", async () => {
    const { requests } = await enable("calendly.routing_form_submitted", {}, [me, created]);
    const json = (requests[1] as { json: Record<string, JsonValue> }).json;
    expect(json.scope).toBe("organization");
    expect(json).not.toHaveProperty("user");
  });

  test("an existing subscription for the address is replaced", async () => {
    const { state, requests } = await enable(
      "calendly.meeting_canceled",
      { scope: "organization" },
      [
        me,
        { status: 409, body: { title: "Already Exists" } },
        page([{ uri: `${base}/webhook_subscriptions/OLD`, callback_url: webhookUrl }]),
        { status: 204 },
        created,
      ],
    );
    expect(requests.map((request) => request.method ?? "GET")).toEqual([
      "GET",
      "POST",
      "GET",
      "DELETE",
      "POST",
    ]);
    expect(requests[2]?.query).toMatchObject({
      organization: organizationUri,
      scope: "organization",
    });
    expect(requests[3]?.url).toBe(`${base}/webhook_subscriptions/OLD`);
    expect(state.subscription).toBe(`${base}/webhook_subscriptions/W1`);
  });

  test("refusals say what to do", async () => {
    const refuse = (body: JsonValue, type = "calendly.meeting_booked") =>
      enable(type, {}, [me, { status: 403, body }]);
    const paid = { message: "Please upgrade to a paid Calendly account." };
    await expect(refuse(paid)).rejects.toThrow("use the New Meeting trigger");
    await expect(refuse(paid, "calendly.routing_form_submitted")).rejects.toThrow(
      "Routing forms need a paid plan",
    );
    await expect(refuse({ message: "You do not have permission" })).rejects.toThrow(
      "owner or admin",
    );
    await expect(refuse({ required_scopes: ["webhooks:write"] })).rejects.toThrow(
      "missing the webhooks:write scope",
    );
  });
});

describe("calendly new meeting", () => {
  const since = "2026-01-01T00:00:00.000Z";
  const later = "2026-01-01T00:01:00.000Z";

  test("the first check records where to start and returns nothing", async () => {
    const { items, state, requests } = await poll({}, null, [me]);
    expect(items).toEqual([]);
    expect(state).toMatchObject({ ids: [] });
    expect(requests).toHaveLength(1);
  });

  test("meetings come oldest first, within the limit, and are not repeated", async () => {
    const events = [
      scheduled("E3", later),
      scheduled("E2", since),
      scheduled("E1", since),
      scheduled("E0", "2025-01-01T00:00:00Z"),
    ];
    const first = await poll(
      {},
      { since, ids: ["E1"] },
      [me, page(events.slice(0, 2), "next"), page(events.slice(2)), page([invitee("E2")])],
      1,
    );
    expect(first.requests[1]?.query).toMatchObject({
      user: userUri,
      status: "active",
      min_start_time: since,
    });
    expect(first.requests[2]?.query).toMatchObject({ page_token: "next" });
    expect(first.items).toMatchObject([{ id: "I1", eventId: "E2", email: "ada@example.com" }]);
    expect(first.state).toEqual({ since, ids: ["E1", "E2"] });
    const second = await poll({}, first.state, [me, page(events), page([invitee("E3")])]);
    expect(second.items).toMatchObject([{ eventId: "E3" }]);
    expect(second.state).toEqual({ since: later, ids: ["E3"] });
  });

  test("a meeting nobody is booked into is passed over", async () => {
    const { items, state } = await poll({}, { since, ids: [] }, [
      me,
      page([scheduled("E1", later)]),
      page([]),
    ]);
    expect(items).toEqual([]);
    expect(state).toEqual({ since: later, ids: ["E1"] });
  });

  test("a check does not wait out a rate limit longer than it has", async () => {
    await expect(
      poll({}, { since, ids: [] }, [me, { status: 429, headers: { "retry-after": "45" } }]),
    ).rejects.toThrow("rate limiting");
  });

  test("only meetings of the chosen event type start a run", async () => {
    const { items, state } = await poll({ eventType: "T2" }, { since, ids: [] }, [
      me,
      page([scheduled("E1", later)]),
    ]);
    expect(items).toEqual([]);
    expect(state).toEqual({ since, ids: [] });
  });
});

describe("calendly actions", () => {
  test("list scheduled events filters and pages", async () => {
    const many = Array.from({ length: 100 }, (_, i) => scheduled(`E${i}`, "2026-01-01T00:00:00Z"));
    const { output, requests } = await runAction(
      "calendly.list_events",
      {
        status: "canceled",
        from: "2026-01-01T00:00:00Z",
        email: "ada@example.com",
        order: "desc",
        limit: "150",
      },
      [me, page(many, "p2"), page(many, "p3")],
    );
    expect(requests[1]?.query).toEqual({
      user: userUri,
      sort: "start_time:desc",
      status: "canceled",
      min_start_time: "2026-01-01T00:00:00.000Z",
      invitee_email: "ada@example.com",
      count: "100",
    });
    expect(requests[2]?.query).toMatchObject({ page_token: "p2", count: "50" });
    expect(output).toMatchObject({ count: 150, hasMore: true });
  });

  test("events and invitees are taken as IDs or addresses", async () => {
    for (const event of ["E1", eventUri("E1")]) {
      const { requests } = await runAction("calendly.get_event", { event }, [
        { body: { resource: scheduled("E1", "x") } },
      ]);
      expect(requests[0]?.url).toBe(eventUri("E1"));
    }
    const configs: Record<string, JsonValue>[] = [
      { invitee: `${eventUri("E1")}/invitees/I1` },
      { invitee: "I1", event: "E1" },
    ];
    for (const config of configs) {
      const { requests } = await runAction("calendly.get_invitee", config, [
        { body: { resource: invitee("E1") } },
      ]);
      expect(requests[0]?.url).toBe(`${eventUri("E1")}/invitees/I1`);
    }
    await expect(runAction("calendly.get_invitee", { invitee: "I1" })).rejects.toThrow(
      "Enter the event",
    );
    await expect(runAction("calendly.get_event", { event: "../users/me" })).rejects.toThrow(
      "is not an event",
    );
  });

  test("cancel, link and no-show requests", async () => {
    const cancel = await runAction("calendly.cancel_event", { event: "E1", reason: "Sick" }, [
      { status: 201, body: { resource: { canceled_by: "Grace" } } },
    ]);
    expect(cancel.requests[0]).toMatchObject({
      method: "POST",
      url: `${eventUri("E1")}/cancellation`,
      json: { reason: "Sick" },
    });
    expect(cancel.output).toMatchObject({ canceled: true, canceledBy: "Grace" });

    const link = await runAction("calendly.create_link", { eventType: "T1" }, [
      { status: 201, body: { resource: { booking_url: "https://calendly.com/d/x" } } },
    ]);
    expect(link.requests[0]).toMatchObject({
      url: `${base}/scheduling_links`,
      json: { max_event_count: 1, owner: `${base}/event_types/T1`, owner_type: "EventType" },
    });
    expect(link.output.bookingUrl).toBe("https://calendly.com/d/x");

    const marked = await runAction("calendly.mark_no_show", { invitee: "I1", event: "E1" }, [
      { status: 201, body: { resource: { uri: `${base}/invitee_no_shows/N1` } } },
    ]);
    expect(marked.requests[0]).toMatchObject({
      url: `${base}/invitee_no_shows`,
      json: { invitee: `${eventUri("E1")}/invitees/I1` },
    });
    expect(marked.output.id).toBe("N1");

    const removed = await runAction(
      "calendly.remove_no_show",
      { noShow: `${base}/invitee_no_shows/N1` },
      [{ status: 204 }],
    );
    expect(removed.requests[0]).toMatchObject({
      method: "DELETE",
      url: `${base}/invitee_no_shows/N1`,
    });
  });

  test("availability ranges are checked", async () => {
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) => new Date(Date.now() + days * day).toISOString();
    const { requests } = await runAction("calendly.busy_times", {}, [me, { body: {} }]);
    expect(requests[1]?.query).toMatchObject({ user: userUri });
    await expect(runAction("calendly.busy_times", { from: at(1), to: at(9) })).rejects.toThrow(
      "at most 7 days",
    );
    await expect(runAction("calendly.busy_times", { from: at(-1) })).rejects.toThrow("future");
    const open = await runAction(
      "calendly.available_times",
      { eventType: "T1", from: at(1), to: at(30) },
      [{ body: { collection: [{ start_time: "s", status: "available" }] } }],
    );
    expect(open.output.count).toBe(1);
    await expect(
      runAction("calendly.available_times", { eventType: "T1", from: at(1), to: at(40) }),
    ).rejects.toThrow("at most 31 days");
  });

  test("book meeting matches answers to the event type's questions", async () => {
    const config = {
      eventType: "T1",
      startTime: "2027-01-01T10:00:00Z",
      name: "Ada",
      email: "ada@example.com",
      timezone: "Europe/London",
      locationKind: "physical",
      location: "Office",
      questions: [{ key: "Company", value: "Engines" }],
      guests: "a@b.co, c@d.co",
    };
    const eventType: Reply = {
      body: { resource: { custom_questions: [{ name: "Company", position: 2 }] } },
    };
    const { requests, output } = await runAction("calendly.book_meeting", config, [
      eventType,
      { status: 201, body: { resource: invitee("E9") } },
    ]);
    expect(requests[1]).toMatchObject({
      method: "POST",
      url: `${base}/invitees`,
      json: {
        event_type: `${base}/event_types/T1`,
        start_time: "2027-01-01T10:00:00.000Z",
        invitee: { name: "Ada", email: "ada@example.com", timezone: "Europe/London" },
        location: { kind: "physical", location: "Office" },
        questions_and_answers: [{ question: "Company", answer: "Engines", position: 2 }],
        event_guests: ["a@b.co", "c@d.co"],
      },
    });
    expect(output.eventId).toBe("E9");
    await expect(
      runAction("calendly.book_meeting", { ...config, questions: [{ key: "Nope", value: "x" }] }, [
        eventType,
      ]),
    ).rejects.toThrow('no question "Nope"');
  });

  test("rate limits and server errors are retried, and failures explained", async () => {
    const { requests } = await runAction("calendly.get_event", { event: "E1" }, [
      { status: 429, headers: { "x-ratelimit-reset": "0" } },
      { status: 503, headers: { "retry-after": "0" } },
      { body: { resource: {} } },
    ]);
    expect(requests).toHaveLength(3);
    const fail = (status: number, body: JsonValue = {}) =>
      runAction("calendly.get_event", { event: "E1" }, [{ status, body }]);
    await expect(fail(401)).rejects.toThrow("did not accept");
    await expect(fail(404)).rejects.toThrow("could not find that event");
    await expect(
      fail(400, { message: "Bad.", details: [{ parameter: "x", message: "is wrong" }] }),
    ).rejects.toThrow("Bad: x is wrong (status 400)");
    await expect(
      runAction("calendly.get_event", { event: "E1" }, [
        { status: 429, headers: { "x-ratelimit-reset": "3600" } },
      ]),
    ).rejects.toThrow("rate limiting");
  });
});
