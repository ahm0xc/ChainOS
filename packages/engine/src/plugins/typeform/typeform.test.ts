import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { responseIdsOf } from "./input.ts";
import { signatureOf, webhookSecretOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  function next(input: PluginHttpRequest) {
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? {} };
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => next(input),
      downloadFile: async (
        input: PluginHttpRequest,
        described: { name: string },
      ): Promise<HttpFileResponse> => {
        const reply = next(input);
        const file =
          reply.status < 400
            ? fileValueOf({
                name: described.name,
                mimeType: "text/plain",
                bytes: new TextEncoder().encode("hello"),
              })
            : null;
        return { ...reply, file };
      },
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const install: InstallValues = { token: "tfp_abc" };

const authorization = { Authorization: "Bearer tfp_abc" };

const base = "https://api.typeform.com";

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
    node: { config },
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function webhookOf() {
  const definition = nodeOf("typeform.response");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

const formFields: JsonValue = [
  { id: "f1", ref: "name", title: "Your name", type: "short_text" },
  {
    id: "f2",
    ref: "plan",
    title: "Which plan?",
    type: "dropdown",
    validations: { required: true },
    properties: {
      choices: [
        { id: "c1", ref: "free", label: "Free" },
        { id: "c2", ref: "pro", label: "Pro" },
      ],
    },
  },
  {
    id: "g1",
    ref: "about",
    title: "About you",
    type: "group",
    properties: { fields: [{ id: "f3", ref: "tools", title: "Tools", type: "multiple_choice" }] },
  },
];

const formReply = {
  body: {
    id: "form1",
    title: "Feedback",
    type: "quiz",
    _links: { display: "https://acme.typeform.com/to/form1" },
    settings: { is_public: true, language: "en" },
    workspace: { href: `${base}/workspaces/ws1` },
    hidden: ["source"],
    fields: formFields,
  },
};

const answers: JsonValue = [
  { type: "text", text: "Ada", field: { id: "f1", ref: "name", type: "short_text" } },
  {
    type: "choice",
    choice: { id: "c2", ref: "pro", label: "Pro" },
    field: { id: "f2", ref: "plan", type: "dropdown" },
  },
  {
    type: "choices",
    choices: { labels: ["Figma"], other: "Pen" },
    field: { id: "f3", ref: "tools", type: "multiple_choice" },
  },
];

describe("typeform plugin", () => {
  test("is registered with its hosts, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "typeform");
    expect(plugin?.hosts).toEqual(["api.typeform.com", "api.eu.typeform.com", "api.typeform.eu"]);
    expect(installOf("typeform", "token")).not.toBeNull();
    expect(nodeOf("typeform.response")?.isTrigger).toBe(true);
    expect(nodeOf("typeform.list_responses")?.install?.name).toBe("token");
  });

  test("the install test reads the account", async () => {
    const { http, requests } = fakeHttp([{ body: { alias: "Ada", email: "ada@acme.co" } }]);
    const message = await installOf("typeform", "token")?.test?.({
      values: install,
      http,
      net: noNet,
    });
    expect(message).toBe("Connected to Typeform as Ada.");
    expect(requests).toEqual([
      { url: `${base}/me`, headers: authorization, failOnErrorStatus: false },
    ]);
  });

  test("the API address picks the EU data center and refuses other hosts", async () => {
    const { requests } = await runAction("typeform.get_form", { formId: "form1" }, [formReply], {
      ...install,
      apiBase: "api.eu.typeform.com",
    });
    expect(requests[0]?.url).toBe("https://api.eu.typeform.com/forms/form1");
    await expect(
      runAction("typeform.get_form", { formId: "form1" }, [], {
        ...install,
        apiBase: "https://example.com",
      }),
    ).rejects.toThrow("API address of the plugin must be one of");
  });

  test("failures explain what to fix", async () => {
    const run = (status: number, body: JsonValue = {}) =>
      runAction("typeform.get_form", { formId: "form1" }, [{ status, body }]);
    await expect(run(401)).rejects.toThrow("did not accept the personal access token");
    await expect(run(403, { code: "AUTHENTICATION_ERROR" })).rejects.toThrow(
      "did not accept the personal access token",
    );
    await expect(run(403)).rejects.toThrow("forms:read scope");
    await expect(run(404)).rejects.toThrow("could not find that form");
    await expect(run(400, { description: "Bad form" })).rejects.toThrow("Bad form (status 400)");
  });

  test("a rate limit is retried", async () => {
    const { output, requests } = await runAction("typeform.get_form", { formId: "form1" }, [
      { status: 429, headers: { "retry-after": "0.001" } },
      formReply,
    ]);
    expect(requests).toHaveLength(2);
    expect(output.id).toBe("form1");
    await expect(
      runAction("typeform.get_form", { formId: "form1" }, [
        { status: 429, headers: { "retry-after": "60" } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("get form takes an address and flattens the questions", async () => {
    const { output, requests } = await runAction(
      "typeform.get_form",
      { formId: "https://acme.typeform.com/to/form1?utm=x" },
      [formReply],
    );
    expect(requests[0]?.url).toBe(`${base}/forms/form1`);
    expect(output).toMatchObject({
      id: "form1",
      title: "Feedback",
      url: "https://acme.typeform.com/to/form1",
      isPublic: true,
      language: "en",
      workspaceId: "ws1",
      hiddenFields: ["source"],
    });
    expect(output.fields).toEqual([
      {
        id: "f1",
        ref: "name",
        title: "Your name",
        type: "short_text",
        required: false,
        choices: [],
        group: null,
      },
      {
        id: "f2",
        ref: "plan",
        title: "Which plan?",
        type: "dropdown",
        required: true,
        choices: ["Free", "Pro"],
        group: null,
      },
      {
        id: "g1",
        ref: "about",
        title: "About you",
        type: "group",
        required: false,
        choices: [],
        group: null,
      },
      {
        id: "f3",
        ref: "tools",
        title: "Tools",
        type: "multiple_choice",
        required: false,
        choices: [],
        group: "About you",
      },
    ]);
    await expect(runAction("typeform.get_form", { formId: "not a form" })).rejects.toThrow(
      "is not a form ID",
    );
  });

  test("list forms follows pages up to the limit", async () => {
    const page = (ids: string[]) => ({
      body: { total_items: 401, page_count: 3, items: ids.map((id) => ({ id, title: id })) },
    });
    const first = Array.from({ length: 200 }, (_, index) => `a${index}`);
    const second = Array.from({ length: 200 }, (_, index) => `b${index}`);
    const { output, requests } = await runAction(
      "typeform.list_forms",
      { search: "feed", workspaceId: "ws1", limit: "250" },
      [page(first), page(second)],
    );
    expect(requests.map((request) => request.query)).toEqual([
      { search: "feed", workspace_id: "ws1", page: "1", page_size: "200" },
      { search: "feed", workspace_id: "ws1", page: "2", page_size: "200" },
    ]);
    expect(output.count).toBe(250);
    expect(output.hasMore).toBe(true);
    await expect(runAction("typeform.list_forms", { limit: "0" })).rejects.toThrow(
      "Most results must be a whole number",
    );
  });

  test("list responses filters and names the answers", async () => {
    const { output, requests } = await runAction(
      "typeform.list_responses",
      { formId: "form1", since: "2026-12-01T10:00:00+02:00", query: "ada", limit: "1" },
      [
        {
          body: {
            total_items: 2,
            page_count: 2,
            items: [
              {
                token: "r1",
                response_id: "r1",
                landed_at: "2026-12-02T08:00:00Z",
                submitted_at: "2026-12-02T08:01:00Z",
                hidden: { source: "ad" },
                calculated: { score: 4 },
                variables: [
                  { key: "score", type: "number", number: 4 },
                  { key: "team", type: "text", text: "red" },
                ],
                metadata: { platform: "mobile", user_agent: "UA" },
                answers,
              },
            ],
          },
        },
        formReply,
      ],
    );
    expect(requests[0]?.url).toBe(`${base}/forms/form1/responses`);
    expect(requests[0]?.query).toEqual({
      page_size: "1",
      response_type: "completed",
      sort: "submitted_at,desc",
      since: "2026-12-01T08:00:00",
      query: "ada",
    });
    expect(output).toMatchObject({ count: 1, total: 2, hasMore: true });
    expect((output.items as JsonValue[])[0]).toEqual({
      id: "r1",
      landedAt: "2026-12-02T08:00:00Z",
      submittedAt: "2026-12-02T08:01:00Z",
      answers: [
        { fieldId: "f1", ref: "name", title: "Your name", type: "short_text", value: "Ada" },
        { fieldId: "f2", ref: "plan", title: "Which plan?", type: "dropdown", value: "Pro" },
        {
          fieldId: "f3",
          ref: "tools",
          title: "Tools",
          type: "multiple_choice",
          value: ["Figma", "Pen"],
        },
      ],
      byRef: { name: "Ada", plan: "Pro", tools: ["Figma", "Pen"] },
      byTitle: { "Your name": "Ada", "Which plan?": "Pro", Tools: ["Figma", "Pen"] },
      hidden: { source: "ad" },
      variables: { score: 4, team: "red" },
      score: 4,
      metadata: {
        userAgent: "UA",
        platform: "mobile",
        browser: null,
        referer: null,
        networkId: null,
      },
    });
    await expect(
      runAction("typeform.list_responses", { formId: "form1", since: "soon" }),
    ).rejects.toThrow("Since is not a date");
  });

  test("list responses skips the form lookup when nothing matches", async () => {
    const { output, requests } = await runAction(
      "typeform.list_responses",
      { formId: "form1", status: "partial", order: "oldest" },
      [{ body: { total_items: 0, page_count: 0, items: [] } }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]?.query).toMatchObject({
      response_type: "partial",
      sort: "staged_at,asc",
    });
    expect(output).toEqual({ count: 0, total: 0, hasMore: false, items: [] });
  });

  test("get response reads one response or says it is missing", async () => {
    const { output, requests } = await runAction(
      "typeform.get_response",
      { formId: "form1", responseId: "r1" },
      [{ body: { items: [{ token: "r1", answers }] } }, formReply],
    );
    expect(requests[0]?.query).toEqual({
      included_response_ids: "r1",
      response_type: "completed,partial",
    });
    expect(output.byTitle).toEqual({
      "Your name": "Ada",
      "Which plan?": "Pro",
      Tools: ["Figma", "Pen"],
    });
    await expect(
      runAction("typeform.get_response", { formId: "form1", responseId: "r9" }, [
        { body: { items: [] } },
      ]),
    ).rejects.toThrow("has no response r9");
  });

  test("a value filled into a response ID cannot name more responses", async () => {
    const evaluate = async () => "r1,r2";
    expect(await responseIdsOf("{{ trigger.id }}", "r1,r2", evaluate)).toEqual(["r1,r2"]);
    expect(await responseIdsOf("a, {{ trigger.id }}", "a, r1,r2", evaluate)).toEqual([
      "a",
      "r1,r2",
    ]);
    expect(await responseIdsOf("{{ ids }}", ["r1", "r2"], evaluate)).toEqual(["r1", "r2"]);
    const definition = nodeOf("typeform.delete_responses")!;
    await expect(
      definition.run!({
        config: definition.config.parse({ formId: "form1", responseIds: "r1,r2" }),
        node: { config: { responseIds: "{{ trigger.id }}" } },
        evaluate,
        installed: install,
        http: fakeHttp([]).http,
      } as never),
    ).rejects.toThrow("is not a response ID");
  });

  test("delete responses sends the ids", async () => {
    const { output, requests } = await runAction(
      "typeform.delete_responses",
      { formId: "form1", responseIds: "r1\nr2, r1" },
      [{}],
    );
    expect(requests[0]).toMatchObject({
      method: "DELETE",
      url: `${base}/forms/form1/responses`,
      json: { included_response_ids: ["r1", "r2"] },
    });
    expect(output).toEqual({ formId: "form1", responseIds: ["r1", "r2"], count: 2 });
  });

  test("download file fetches an upload with the token", async () => {
    const fileUrl = `${base}/forms/form1/responses/r1/fields/f9/files/abc-my%20cv.pdf`;
    const { output, requests } = await runAction("typeform.download_file", { fileUrl }, [{}]);
    expect(requests[0]).toMatchObject({ url: fileUrl, headers: authorization });
    expect(output.file).toMatchObject({ name: "abc-my cv.pdf" });
    await expect(
      runAction("typeform.download_file", { fileUrl: "https://example.com/a.pdf" }),
    ).rejects.toThrow("The file URL must be the one Typeform gives");
    await expect(
      runAction("typeform.download_file", { fileUrl }, [{ status: 404 }]),
    ).rejects.toThrow("could not find that file");
  });

  test("create form sends the title, workspace and questions", async () => {
    const { output, requests } = await runAction(
      "typeform.create_form",
      {
        title: " Feedback ",
        workspaceId: "ws1",
        fields: '[{ "type": "short_text", "title": "Your name" }]',
      },
      [formReply],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/forms`,
      json: {
        title: "Feedback",
        workspace: { href: `${base}/workspaces/ws1` },
        fields: [{ type: "short_text", title: "Your name" }],
      },
    });
    expect(output.id).toBe("form1");
    await expect(
      runAction("typeform.create_form", { title: "Feedback", fields: "{}" }),
    ).rejects.toThrow("Questions (JSON) must be a JSON list");
  });

  test("duplicate form copies the definition without its ids", async () => {
    const { requests } = await runAction("typeform.duplicate_form", { formId: "form1" }, [
      formReply,
      formReply,
    ]);
    const sent = requests[1]?.json as Record<string, JsonValue>;
    expect(requests[1]?.method).toBe("POST");
    expect(sent.title).toBe("Feedback (copy)");
    expect(sent.id).toBeUndefined();
    expect(sent._links).toBeUndefined();
    expect(sent.workspace).toEqual({ href: `${base}/workspaces/ws1` });
    expect(JSON.stringify(sent)).not.toContain('"id"');
    expect(JSON.stringify(sent)).toContain('"ref":"plan"');
  });

  test("update form patches only what changed", async () => {
    const { output, requests } = await runAction(
      "typeform.update_form",
      { formId: "form1", title: "Closed", state: "closed" },
      [{ status: 204 }],
    );
    expect(requests[0]).toMatchObject({
      method: "PATCH",
      url: `${base}/forms/form1`,
      json: [
        { op: "replace", path: "/title", value: "Closed" },
        { op: "replace", path: "/settings/is_public", value: false },
      ],
    });
    expect(output).toEqual({ formId: "form1", changed: ["title", "isPublic"] });
    expect(nodeOf("typeform.update_form")?.validate({ formId: "form1", state: "keep" })).toBe(
      "Fill in at least one field to change.",
    );
  });

  test("set question choices keeps the choices that stay", async () => {
    const { output, requests } = await runAction(
      "typeform.set_choices",
      { formId: "form1", question: "which plan?", choices: "Pro\nTeam" },
      [formReply, {}],
    );
    const sent = requests[1]?.json as { _links?: JsonValue; fields: { properties?: JsonValue }[] };
    expect(requests[1]?.method).toBe("PUT");
    expect(sent._links).toBeUndefined();
    expect(sent.fields[1]?.properties).toEqual({
      choices: [{ id: "c2", ref: "pro", label: "Pro" }, { label: "Team" }],
    });
    expect(output).toEqual({
      formId: "form1",
      fieldId: "f2",
      title: "Which plan?",
      choices: ["Pro", "Team"],
    });
    await expect(
      runAction("typeform.set_choices", { formId: "form1", question: "name", choices: "A" }, [
        formReply,
      ]),
    ).rejects.toThrow("without a list of choices");
    await expect(
      runAction("typeform.set_choices", { formId: "form1", question: "nope", choices: "A" }, [
        formReply,
      ]),
    ).rejects.toThrow("The form has no question nope");
  });

  test("insights are shaped", async () => {
    const { output, requests } = await runAction("typeform.get_insights", { formId: "form1" }, [
      {
        body: {
          fields: [
            {
              id: "f1",
              ref: "name",
              title: "Your name",
              type: "short_text",
              views: 9,
              dropoffs: 2,
            },
          ],
          form: {
            platforms: [{ platform: "phone", responses_count: 3, total_visits: 5 }],
            summary: {
              average_time: 42,
              completion_rate: 60,
              responses_count: 6,
              total_visits: 10,
              unique_visits: 8,
            },
          },
        },
      },
    ]);
    expect(requests[0]?.url).toBe(`${base}/insights/form1/summary`);
    expect(output).toMatchObject({
      responsesCount: 6,
      totalVisits: 10,
      uniqueVisits: 8,
      completionRate: 60,
      averageTime: 42,
      questions: [
        { id: "f1", ref: "name", title: "Your name", type: "short_text", views: 9, dropoffs: 2 },
      ],
    });
    expect((output.platforms as JsonValue[])[0]).toMatchObject({
      platform: "phone",
      responsesCount: 3,
    });
  });

  test("list workspaces shapes the items", async () => {
    const { output } = await runAction("typeform.list_workspaces", {}, [
      {
        body: {
          page_count: 1,
          items: [{ id: "ws1", name: "Team", shared: true, forms: { count: 4 } }],
        },
      },
    ]);
    expect(output).toEqual({
      count: 1,
      hasMore: false,
      items: [{ id: "ws1", name: "Team", formCount: 4, isShared: true, isDefault: false }],
    });
  });

  test("turning the trigger on and off adds and removes the webhook", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([{}, { status: 404 }]);
    const context = {
      http,
      installed: install,
      config: definition.config.parse({ formId: "form1", responses: "both" }),
      webhookUrl: "https://chainos.example/api/hooks/tok_1234567890abcdef",
    };
    const state = await webhook.enable?.(context as never);
    expect(state).toEqual({
      formId: "form1",
      tag: "chainos-tok_12345678",
      secret: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(requests[0]).toMatchObject({
      method: "PUT",
      url: `${base}/forms/form1/webhooks/chainos-tok_12345678`,
      json: {
        url: context.webhookUrl,
        enabled: true,
        secret: (state as { secret: string }).secret,
        event_types: { form_response: true, form_response_partial: true },
      },
    });
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(requests[1]).toMatchObject({
      method: "DELETE",
      url: `${base}/forms/form1/webhooks/chainos-tok_12345678`,
    });
  });

  test("the trigger checks the signature and shapes the response", async () => {
    const { definition, webhook } = webhookOf();
    const body = {
      event_id: "ev1",
      event_type: "form_response",
      form_response: {
        form_id: "form1",
        token: "r1",
        landed_at: "2026-12-02T08:00:00Z",
        submitted_at: "2026-12-02T08:01:00Z",
        hidden: { source: "ad" },
        calculated: { score: 4 },
        definition: { id: "form1", title: "Feedback", fields: formFields },
        answers,
        ending: { id: "e1", ref: "thanks" },
      },
    };
    const text = JSON.stringify(body);
    const signature = await signatureOf(await webhookSecretOf("tfp_abc"), text);
    const parse = (headers: Record<string, string>, sent: JsonValue = body, raw = text) =>
      webhook.parse({
        request: { method: "POST", headers, query: {}, body: sent, text: raw },
        config: definition.config.parse({ formId: "form1" }),
        installed: install,
        state: null,
      });

    expect(signature.startsWith("sha256=")).toBe(true);
    expect(await parse({})).toMatchObject({ response: { status: 401 } });
    expect(await parse({ "typeform-signature": "sha256=nope" })).toMatchObject({
      response: { status: 401 },
    });
    const accepted = await parse({ "typeform-signature": signature });
    expect(accepted).toMatchObject({
      payload: {
        eventId: "ev1",
        eventType: "form_response",
        isPartial: false,
        formId: "form1",
        formTitle: "Feedback",
        id: "r1",
        submittedAt: "2026-12-02T08:01:00Z",
        byRef: { name: "Ada", plan: "Pro", tools: ["Figma", "Pen"] },
        byTitle: { "Your name": "Ada", "Which plan?": "Pro", Tools: ["Figma", "Pen"] },
        hidden: { source: "ad" },
        score: 4,
        ending: { id: "e1", ref: "thanks" },
      },
    });
    const other = JSON.stringify({ hello: true });
    expect(
      await parse(
        { "typeform-signature": await signatureOf(await webhookSecretOf("tfp_abc"), other) },
        { hello: true },
        other,
      ),
    ).toEqual({ response: { status: 200, headers: {}, body: { skipped: true } } });
  });
});
