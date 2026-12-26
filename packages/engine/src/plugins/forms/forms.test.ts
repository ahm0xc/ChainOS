import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { rfc3339Of, wholeNumberOf } from "./input.ts";

type Reply = { status?: number; headers?: Record<string, string>; body?: unknown };
type Route = (request: PluginHttpRequest, url: URL) => Reply | undefined;

const formId = "1FAIpQLSf_test_form_id";
const editLink = `https://docs.google.com/forms/d/${formId}/edit?usp=sharing`;
const multiAccountLink = `https://docs.google.com/forms/u/2/d/${formId}/edit`;

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `forms-refresh-${counter}`,
  };
}

const sampleForm: JsonValue = {
  formId,
  info: {
    title: "Customer Feedback",
    documentTitle: "Customer Feedback Doc",
    description: "Tell us what you think.",
  },
  settings: {
    quizSettings: { isQuiz: false },
    emailCollectionType: "VERIFIED",
  },
  publishSettings: {
    publishState: {
      isPublished: true,
      isAcceptingResponses: true,
    },
  },
  responderUri: "https://docs.google.com/forms/d/e/1FAIpQLSe_pub/viewform",
  linkedSheetId: "sheet_123",
  revisionId: "00000005",
  items: [
    {
      itemId: "item_1",
      title: "Full name",
      description: "First and last name",
      questionItem: {
        question: {
          questionId: "q_name",
          required: true,
          textQuestion: { paragraph: false },
        },
      },
    },
    {
      itemId: "item_2",
      title: "Interests",
      questionItem: {
        question: {
          questionId: "q_interests",
          required: false,
          choiceQuestion: {
            type: "CHECKBOX",
            options: [{ value: "Automation" }, { value: "APIs" }],
          },
        },
      },
    },
    {
      itemId: "item_3",
      title: "Features",
      questionGroupItem: {
        grid: {
          columns: {
            type: "CHECKBOX",
            options: [{ value: "Fast" }, { value: "Easy" }],
          },
        },
        questions: [
          {
            questionId: "q_grid_1",
            required: true,
            rowQuestion: { title: "Editor" },
          },
        ],
      },
    },
  ],
};

const sampleResponse: JsonValue = {
  responseId: "resp_1",
  formId,
  createTime: "2026-01-15T09:00:00Z",
  lastSubmittedTime: "2026-01-15T09:05:00Z",
  respondentEmail: "ada@example.com",
  totalScore: 8,
  answers: {
    q_name: {
      questionId: "q_name",
      textAnswers: { answers: [{ value: "Ada Lovelace" }] },
    },
    q_interests: {
      questionId: "q_interests",
      textAnswers: { answers: [{ value: "Automation" }, { value: "APIs" }] },
    },
    q_grid_1: {
      questionId: "q_grid_1",
      textAnswers: { answers: [{ value: "Fast" }] },
    },
  },
};

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const result: Reply =
          input.url === "https://oauth2.googleapis.com/token"
            ? { body: { access_token: "access-token", expires_in: 3600 } }
            : (route(input, new URL(input.url)) ?? {});
        return {
          status: result.status ?? 200,
          headers: {},
          body: (result.body ?? {}) as JsonValue,
        };
      },
    },
  };
}

function memoryStorage() {
  const entries = new Map<string, JsonValue>();
  return {
    entries,
    get: async (key: string) => entries.get(key) ?? null,
    set: async (key: string, value: JsonValue) => {
      entries.set(key, value);
    },
    delete: async (key: string) => {
      entries.delete(key);
    },
    increment: async () => 0,
  };
}

async function runAction(type: string, config: Record<string, JsonValue>, route: Route) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: installedValues(),
    http,
  } as never);
  return {
    output: result.output,
    requests: requests.filter((item) => !item.url.includes("oauth2")),
  };
}

describe("forms plugin", () => {
  test("registers OAuth config, actions, and trigger", () => {
    const plugin = plugins.find((item) => item.id === "forms");
    expect(plugin?.hosts).toEqual([
      "forms.googleapis.com",
      "oauth2.googleapis.com",
      "openidconnect.googleapis.com",
    ]);
    expect(installOf("forms", "account")?.oauth?.defaultScopes).toEqual([
      "https://www.googleapis.com/auth/forms.body",
      "https://www.googleapis.com/auth/forms.responses.readonly",
    ]);
    expect(nodeOf("forms.form_event")?.isTrigger).toBe(true);
    expect(nodeOf("forms.get_form")?.install?.name).toBe("account");
  });

  test("test checks connected Google account", async () => {
    const { http } = fakeHttp((request) =>
      request.url === "https://openidconnect.googleapis.com/v1/userinfo"
        ? { body: { email: "ada@example.com" } }
        : undefined,
    );
    const message = await installOf("forms", "account")?.test?.({
      values: installedValues(),
      http: http as never,
      net: noNet,
    });
    expect(message).toBe("Connected as ada@example.com.");
  });

  test("get_form accepts standard and multi-account editor links", async () => {
    for (const link of [editLink, multiAccountLink]) {
      const { output, requests } = await runAction(
        "forms.get_form",
        { formId: link },
        (_req, url) => (url.pathname === `/v1/forms/${formId}` ? { body: sampleForm } : undefined),
      );
      expect(requests[0]?.url).toBe(`https://forms.googleapis.com/v1/forms/${formId}`);
      expect(output).toMatchObject({
        id: formId,
        title: "Customer Feedback",
        questions: [
          { questionId: "q_name", title: "Full name", type: "short_text", required: true },
          { questionId: "q_interests", title: "Interests", type: "checkbox" },
          {
            questionId: "q_grid_1",
            title: "Features — Editor",
            type: "checkbox_grid_row",
            options: ["Fast", "Easy"],
          },
        ],
      });
    }
  });

  test("get_form rejects a responder /forms/d/e/ link with clear guidance", async () => {
    await expect(
      runAction(
        "forms.get_form",
        { formId: "https://docs.google.com/forms/d/e/1FAIpQLSe_pub/viewform" },
        () => undefined,
      ),
    ).rejects.toThrow("responder link");
  });

  test("create_form creates a form, sets description, and optionally publishes", async () => {
    const { output, requests } = await runAction(
      "forms.create_form",
      { title: "Event RSVP", documentTitle: "RSVP 2026", description: "Join us!", publish: "yes" },
      (req, url) => {
        if (req.method === "POST" && url.pathname === "/v1/forms") {
          return { body: { formId: "created_1", info: { title: "Event RSVP" } } };
        }
        if (req.method === "POST" && url.pathname === "/v1/forms/created_1:batchUpdate") {
          return {
            body: {
              form: {
                formId: "created_1",
                info: { title: "Event RSVP", documentTitle: "RSVP 2026", description: "Join us!" },
              },
            },
          };
        }
        if (req.method === "POST" && url.pathname === "/v1/forms/created_1:setPublishSettings") {
          return { body: {} };
        }
        if (req.method === "GET" && url.pathname === "/v1/forms/created_1") {
          return {
            body: {
              formId: "created_1",
              info: { title: "Event RSVP", documentTitle: "RSVP 2026", description: "Join us!" },
              publishSettings: { publishState: { isPublished: true, isAcceptingResponses: true } },
            },
          };
        }
        return undefined;
      },
    );
    expect(requests[0]?.json).toEqual({
      info: { title: "Event RSVP", documentTitle: "RSVP 2026" },
    });
    expect(requests[1]?.json).toEqual({
      includeFormInResponse: true,
      requests: [
        { updateFormInfo: { info: { description: "Join us!" }, updateMask: "description" } },
      ],
    });
    expect(requests[2]?.url).toBe(
      "https://forms.googleapis.com/v1/forms/created_1:setPublishSettings",
    );
    expect(output).toMatchObject({ id: "created_1", isPublished: true });
  });

  test("create_form returns form with warning if follow-up description update fails", async () => {
    const { output } = await runAction(
      "forms.create_form",
      { title: "Survey", description: "Desc" },
      (req, url) => {
        if (req.method === "POST" && url.pathname === "/v1/forms") {
          return { body: { formId: "created_2", info: { title: "Survey" } } };
        }
        return { status: 500, body: { error: { message: "Temporary failure" } } };
      },
    );
    expect(output).toMatchObject({
      id: "created_2",
      warning: expect.stringContaining("setting the description failed"),
    });
  });

  test("update_form updates settings and can clear description", async () => {
    const { requests } = await runAction(
      "forms.update_form",
      {
        formId,
        title: "Quiz",
        descriptionMode: "clear",
        emailCollectionType: "RESPONDER_INPUT",
        isQuiz: "yes",
      },
      () => ({ body: { form: sampleForm } }),
    );
    expect(requests[0]?.json).toEqual({
      includeFormInResponse: true,
      requests: [
        {
          updateFormInfo: {
            info: { title: "Quiz", description: "" },
            updateMask: "title,description",
          },
        },
        {
          updateSettings: {
            settings: {
              emailCollectionType: "RESPONDER_INPUT",
              quizSettings: { isQuiz: true },
            },
            updateMask: "emailCollectionType,quizSettings.isQuiz",
          },
        },
      ],
    });
  });

  test("set_publish_settings sends publishState and rejects accepting when unpublished", async () => {
    expect(
      nodeOf("forms.set_publish_settings")?.validate({
        formId,
        isPublished: "no",
        isAcceptingResponses: "yes",
      }),
    ).toBe("A form cannot accept responses while Published is No.");

    const { output, requests } = await runAction(
      "forms.set_publish_settings",
      { formId, isPublished: "yes", isAcceptingResponses: "no" },
      () => ({
        body: {
          formId,
          publishSettings: { publishState: { isPublished: true, isAcceptingResponses: false } },
        },
      }),
    );
    expect(requests[0]?.url).toBe(
      `https://forms.googleapis.com/v1/forms/${formId}:setPublishSettings`,
    );
    expect(output).toEqual({
      formId,
      isPublished: true,
      isAcceptingResponses: false,
    });
  });

  test("add_question supports choices with Other, rating, and checkbox grid", async () => {
    const choiceRun = await runAction(
      "forms.add_question",
      {
        formId,
        questionType: "radio",
        title: "Favorite color",
        required: "yes",
        options: "Red\nBlue",
        includeOther: "yes",
      },
      (req) => (req.method === "POST" ? { body: { form: sampleForm } } : { body: sampleForm }),
    );
    expect(choiceRun.requests[1]?.json).toEqual({
      includeFormInResponse: true,
      writeControl: { requiredRevisionId: "00000005" },
      requests: [
        {
          createItem: {
            item: {
              title: "Favorite color",
              questionItem: {
                question: {
                  required: true,
                  choiceQuestion: {
                    type: "RADIO",
                    options: [{ value: "Red" }, { value: "Blue" }, { isOther: true }],
                  },
                },
              },
            },
            location: { index: 3 },
          },
        },
      ],
    });

    const ratingRun = await runAction(
      "forms.add_question",
      {
        formId,
        questionType: "rating",
        title: "Rate us",
        ratingScaleLevel: "5",
        ratingIcon: "HEART",
        index: "0",
      },
      () => ({ body: { form: sampleForm } }),
    );
    expect(ratingRun.requests[0]?.json).toEqual({
      includeFormInResponse: true,
      requests: [
        {
          createItem: {
            item: {
              title: "Rate us",
              questionItem: {
                question: {
                  ratingQuestion: { ratingScaleLevel: 5, iconType: "HEART" },
                },
              },
            },
            location: { index: 0 },
          },
        },
      ],
    });

    const gridRun = await runAction(
      "forms.add_question",
      {
        formId,
        questionType: "checkbox_grid",
        title: "Availability",
        gridRows: "Mon\nTue",
        gridColumns: "AM\nPM",
        shuffle: "yes",
        index: "1",
      },
      () => ({ body: { form: sampleForm } }),
    );
    expect(gridRun.requests[0]?.json).toEqual({
      includeFormInResponse: true,
      requests: [
        {
          createItem: {
            item: {
              title: "Availability",
              questionGroupItem: {
                grid: {
                  shuffleQuestions: true,
                  columns: {
                    type: "CHECKBOX",
                    options: [{ value: "AM" }, { value: "PM" }],
                  },
                },
                questions: [{ rowQuestion: { title: "Mon" } }, { rowQuestion: { title: "Tue" } }],
              },
            },
            location: { index: 1 },
          },
        },
      ],
    });
  });

  test("add_item, update_item, move_item, delete_item, and batch_update send proper requests", async () => {
    const added = await runAction(
      "forms.add_item",
      { formId, itemType: "page_break", title: "Part 2", index: "2" },
      () => ({ body: { form: sampleForm } }),
    );
    expect(added.requests[0]?.json).toEqual({
      includeFormInResponse: true,
      requests: [
        { createItem: { item: { title: "Part 2", pageBreakItem: {} }, location: { index: 2 } } },
      ],
    });

    const updated = await runAction(
      "forms.update_item",
      { formId, by: "itemId", itemId: "item_1", title: "Your Name", required: "no" },
      (req) => (req.method === "POST" ? { body: { form: sampleForm } } : { body: sampleForm }),
    );
    expect(updated.requests[1]?.json).toEqual({
      includeFormInResponse: true,
      writeControl: { requiredRevisionId: "00000005" },
      requests: [
        {
          updateItem: {
            item: { title: "Your Name", questionItem: { question: { required: false } } },
            location: { index: 0 },
            updateMask: "title,questionItem.question.required",
          },
        },
      ],
    });

    const moved = await runAction(
      "forms.move_item",
      { formId, by: "index", index: "2", toIndex: "0" },
      () => ({ body: { form: sampleForm } }),
    );
    expect(moved.requests[0]?.json).toEqual({
      includeFormInResponse: true,
      requests: [{ moveItem: { originalLocation: { index: 2 }, newLocation: { index: 0 } } }],
    });

    const deleted = await runAction(
      "forms.delete_item",
      { formId, by: "itemId", itemId: "item_2" },
      (req) => (req.method === "POST" ? { body: {} } : { body: sampleForm }),
    );
    expect(deleted.output).toEqual({ formId, index: 1, deleted: true });

    const batched = await runAction(
      "forms.batch_update",
      {
        formId,
        requests: '[{"updateFormInfo":{"info":{"title":"X"},"updateMask":"title"}}]',
        requiredRevisionId: "00000005",
      },
      () => ({ body: { replies: [{}], writeControl: { requiredRevisionId: "00000006" } } }),
    );
    expect(batched.requests[0]?.json).toMatchObject({
      writeControl: { requiredRevisionId: "00000005" },
    });
  });

  test("get_response maps question titles including checkbox grid rows and falls back on scope error", async () => {
    const { output } = await runAction(
      "forms.get_response",
      { formId, responseId: "resp_1" },
      (_req, url) => {
        if (url.pathname === `/v1/forms/${formId}`) return { body: sampleForm };
        if (url.pathname === `/v1/forms/${formId}/responses/resp_1`)
          return { body: sampleResponse };
        return undefined;
      },
    );
    expect(output).toMatchObject({
      id: "resp_1",
      respondentEmail: "ada@example.com",
      byTitle: {
        "Full name": "Ada Lovelace",
        Interests: ["Automation", "APIs"],
        "Features — Editor": ["Fast"],
      },
    });

    const fallback = await runAction(
      "forms.get_response",
      { formId, responseId: "resp_1" },
      (_req, url) => {
        if (url.pathname === `/v1/forms/${formId}`) {
          return {
            status: 403,
            body: {
              error: {
                status: "PERMISSION_DENIED",
                message: "Request had insufficient authentication scopes.",
              },
            },
          };
        }
        if (url.pathname === `/v1/forms/${formId}/responses/resp_1`)
          return { body: sampleResponse };
        return undefined;
      },
    );
    expect(fallback.output).toMatchObject({
      id: "resp_1",
      byQuestionId: { q_name: "Ada Lovelace" },
    });
  });

  test("list_responses paginates, handles errors cleanly without unhandled rejections, and omits raw", async () => {
    let page = 0;
    const { output, requests } = await runAction(
      "forms.list_responses",
      { formId, since: "2026-01-15T00:00:00Z", limit: "2" },
      (_req, url) => {
        if (url.pathname === `/v1/forms/${formId}`) return { body: sampleForm };
        if (url.pathname === `/v1/forms/${formId}/responses`) {
          page++;
          return page === 1
            ? { body: { responses: [sampleResponse], nextPageToken: "next_2" } }
            : {
                body: {
                  responses: [{ ...sampleResponse, responseId: "resp_2" }],
                  nextPageToken: "next_3",
                },
              };
        }
        return undefined;
      },
    );
    const listReq = requests.find((r) => r.url.includes("/responses"));
    expect(listReq?.url).toContain("filter=timestamp+%3E%3D+2026-01-15T00%3A00%3A00.000Z");
    expect(output).toMatchObject({ count: 2, hasMore: true });
    const firstItem = (output as { items: Record<string, JsonValue>[] }).items[0]!;
    expect("raw" in firstItem).toBe(false);

    await expect(
      runAction("forms.list_responses", { formId }, () => ({
        status: 404,
        body: { error: { message: "Not found" } },
      })),
    ).rejects.toThrow("Not found");
  });

  test("explains Pub/Sub topic permission error before generic permission denied", async () => {
    await expect(
      runAction(
        "forms.create_watch",
        { formId, topicName: "projects/p1/topics/t1", eventType: "RESPONSES" },
        () => ({
          status: 403,
          body: {
            error: {
              status: "PERMISSION_DENIED",
              message:
                "forms-notifications@system.gserviceaccount.com lacks Cloud Pub/Sub publish permission on topic",
            },
          },
        }),
      ),
    ).rejects.toThrow("Pub/Sub topic");
  });

  test("watches actions validate custom watchId and support list, renew, delete", async () => {
    await expect(
      runAction(
        "forms.create_watch",
        { formId, topicName: "projects/p1/topics/t1", watchId: "BAD!" },
        () => ({ body: {} }),
      ),
    ).rejects.toThrow("4 to 63 characters");

    const watch: JsonValue = {
      id: "watch-1",
      target: { topic: { topicName: "projects/p1/topics/t1" } },
      eventType: "RESPONSES",
      state: "ACTIVE",
      expireTime: "2026-01-22T00:00:00Z",
    };
    const created = await runAction(
      "forms.create_watch",
      { formId, topicName: "projects/p1/topics/t1", watchId: "watch-1" },
      () => ({ body: watch }),
    );
    expect(created.output).toMatchObject({ id: "watch-1", state: "ACTIVE" });

    const listed = await runAction("forms.list_watches", { formId }, () => ({
      body: { watches: [watch] },
    }));
    expect(listed.output).toMatchObject({ count: 1 });

    const renewed = await runAction("forms.renew_watch", { formId, watchId: "watch-1" }, () => ({
      body: watch,
    }));
    expect(renewed.requests[0]?.url).toBe(
      `https://forms.googleapis.com/v1/forms/${formId}/watches/watch-1:renew`,
    );

    const deleted = await runAction("forms.delete_watch", { formId, watchId: "watch-1" }, () => ({
      body: {},
    }));
    expect(deleted.output).toEqual({ formId, watchId: "watch-1", deleted: true });
  });

  test("form_event trigger fails closed on missing attributes, skips bad config, and creates/renews/deletes watches for ANY", async () => {
    const def = nodeOf("forms.form_event");
    const webhook = def?.trigger?.webhook;
    expect(webhook).toBeDefined();

    expect(def!.validate({ formId, topicName: "{{ nodes.a.topic }}" })).toContain(
      "is not a Pub/Sub topic name",
    );

    const config = def!.config.parse({
      formId,
      eventType: "ANY",
      topicName: "projects/p1/topics/t1",
      verificationToken: "secret-123",
    });

    const missingAttr = await webhook!.parse({
      request: {
        method: "POST",
        headers: {},
        query: { token: "secret-123" },
        body: { message: { messageId: "m0", attributes: {} } },
        text: "{}",
      },
      config,
      installed: null,
      state: null,
    });
    expect(missingAttr).toEqual({
      response: { status: 200, headers: {}, body: { skipped: true } },
    });

    const badFormConfig = def!.config.parse({
      formId: "https://docs.google.com/forms/d/e/bad/viewform",
    });
    const badCfgResult = await webhook!.parse({
      request: {
        method: "POST",
        headers: {},
        query: {},
        body: {
          message: { messageId: "m0", attributes: { formId, eventType: "RESPONSES" } },
        },
        text: "{}",
      },
      config: badFormConfig,
      installed: null,
      state: null,
    });
    expect(badCfgResult).toEqual({
      response: { status: 200, headers: {}, body: { skipped: true } },
    });

    const accepted = await webhook!.parse({
      request: {
        method: "POST",
        headers: {},
        query: { token: "secret-123" },
        body: {
          message: {
            messageId: "m1",
            publishTime: "2026-01-15T09:05:00Z",
            attributes: { formId, eventType: "SCHEMA", watchId: "w_schema" },
          },
          subscription: "projects/p1/subscriptions/sub1",
        },
        text: "{}",
      },
      config,
      installed: null,
      state: null,
    });
    expect(accepted).toMatchObject({
      dedupeKey: "m1",
      payload: {
        messageId: "m1",
        formId,
        eventType: "SCHEMA",
        watchId: "w_schema",
      },
    });

    let createdCount = 0;
    const { http, requests } = fakeHttp((req, url) => {
      if (req.method === "POST" && url.pathname.endsWith("/watches")) {
        createdCount++;
        if (createdCount === 1) {
          return {
            status: 409,
            body: { error: { status: "ALREADY_EXISTS", message: "Watch already exists" } },
          };
        }
        return { body: { id: "w_schema" } };
      }
      if (req.method === "GET" && url.pathname.endsWith("/watches")) {
        return {
          body: {
            watches: [
              {
                id: "w_resp_existing",
                eventType: "RESPONSES",
                target: { topic: { topicName: "projects/p1/topics/t1" } },
              },
            ],
          },
        };
      }
      if (req.method === "POST" && url.pathname.endsWith(":renew")) {
        return { body: { id: "w_resp_existing" } };
      }
      if (req.method === "DELETE") return { status: 404, body: {} };
      return { body: {} };
    });

    const storage = memoryStorage();
    const state = await webhook!.enable!({
      config,
      installed: installedValues(),
      http: http as never,
      net: {} as never,
      postgres: undefined as never,
      mysql: undefined as never,
      files: {} as never,
      storage,
      limits: {} as never,
      webhookUrl: "https://app.example.com/api/hooks/abc",
    });
    expect(state).toEqual({
      formId,
      watches: [
        { eventType: "RESPONSES", watchId: "w_resp_existing", created: false },
        { eventType: "SCHEMA", watchId: "w_schema", created: true },
      ],
    });

    await webhook!.disable!({
      config,
      installed: installedValues(),
      http: http as never,
      net: {} as never,
      postgres: undefined as never,
      mysql: undefined as never,
      files: {} as never,
      storage,
      limits: {} as never,
      webhookUrl: "https://app.example.com/api/hooks/abc",
      state: state ?? null,
    });
    const deletedUrls = requests.filter((r) => r.method === "DELETE").map((r) => r.url);
    expect(deletedUrls).toEqual([
      `https://forms.googleapis.com/v1/forms/${formId}/watches/w_schema`,
    ]);
  });
});

describe("forms hardening", () => {
  const topicName = "projects/p1/topics/t1";

  function hookOf(storage: ReturnType<typeof memoryStorage>, route: Route, hook: string) {
    const { http, requests } = fakeHttp(route);
    return {
      requests,
      context: {
        config: nodeOf("forms.form_event")!.config.parse({ formId, topicName }),
        installed: installedValues(),
        http: http as never,
        net: noNet,
        postgres: undefined as never,
        mysql: undefined as never,
        files: {} as never,
        storage,
        limits: {} as never,
        webhookUrl: `https://app.example.com/api/hooks/${hook}`,
      },
    };
  }

  const webhook = () => nodeOf("forms.form_event")!.trigger!.webhook!;

  const sharedRoute = (): Route => {
    let created = false;
    return (request) => {
      if (request.method === "DELETE") return { body: {} };
      if (request.url.endsWith(":renew")) return { body: { id: "w1" } };
      if (request.method === "POST") {
        if (!created) {
          created = true;
          return { body: { id: "w1" } };
        }
        return { status: 409, body: { error: { message: "Watch already exists" } } };
      }
      return {
        body: {
          watches: [{ id: "w1", eventType: "RESPONSES", target: { topic: { topicName } } }],
        },
      };
    };
  };

  test("a shared watch is only deleted when its last workflow is turned off", async () => {
    const storage = memoryStorage();
    const route = sharedRoute();
    const first = hookOf(storage, route, "first");
    const second = hookOf(storage, route, "second");
    const firstState = (await webhook().enable!(first.context)) ?? null;
    const secondState = (await webhook().enable!(second.context)) ?? null;
    await webhook().disable!({ ...first.context, state: firstState });
    expect(first.requests.some((request) => request.method === "DELETE")).toBe(false);
    await webhook().disable!({ ...second.context, state: secondState });
    expect(second.requests.filter((request) => request.method === "DELETE")).toHaveLength(1);
    expect(storage.entries.size).toBe(0);
  });

  test("renew extends a watch and recreates one that expired", async () => {
    const state = { formId, watches: [{ eventType: "RESPONSES", watchId: "w1", created: true }] };
    const alive = hookOf(memoryStorage(), () => ({ body: { id: "w1" } }), "a");
    expect(await webhook().renew!({ ...alive.context, state })).toBeUndefined();
    expect(alive.requests.at(-1)?.url).toEndWith("/watches/w1:renew");

    const expired = hookOf(
      memoryStorage(),
      (request) => (request.url.endsWith(":renew") ? { status: 404 } : { body: { id: "w2" } }),
      "b",
    );
    expect(await webhook().renew!({ ...expired.context, state })).toEqual({
      formId,
      watches: [{ eventType: "RESPONSES", watchId: "w2", created: true }],
    });
  });

  test("a partly failed enable removes the watch it made", async () => {
    let posts = 0;
    const found = hookOf(
      memoryStorage(),
      (request) => {
        if (request.method === "DELETE") return { body: {} };
        posts++;
        return posts === 1 ? { body: { id: "w1" } } : { status: 400, body: {} };
      },
      "c",
    );
    const config = nodeOf("forms.form_event")!.config.parse({
      formId,
      topicName,
      eventType: "ANY",
    });
    await expect(webhook().enable!({ ...found.context, config })).rejects.toThrow("400");
    expect(found.requests.at(-1)?.method).toBe("DELETE");
  });

  test("indexes must be written as decimal numbers", () => {
    for (const value of ["", " ", "0x10", "1e2", "-1", "1.5"]) {
      expect(() => wholeNumberOf(value, "Index", { min: 0, max: 5000 })).toThrow("whole number");
    }
    expect(wholeNumberOf("16", "Index", { min: 0, max: 5000 })).toBe(16);
  });

  test("since is read strictly, as UTC without a time zone", () => {
    expect(rfc3339Of("2026-01-15", "Since")).toBe("2026-01-15T00:00:00.000Z");
    expect(rfc3339Of("2026-01-15 09:30", "Since")).toBe("2026-01-15T09:30:00.000Z");
    expect(rfc3339Of("2026-01-15T09:30:00+0530", "Since")).toBe("2026-01-15T04:00:00.000Z");
    for (const value of ["1", "March 5", "2026-02-30", "01/02/2026"]) {
      expect(() => rfc3339Of(value, "Since")).toThrow("date or time");
    }
  });

  test("create form fails when publishing does", async () => {
    await expect(
      runAction("forms.create_form", { title: "Survey", publish: "yes" }, (request) =>
        request.url.endsWith(":setPublishSettings")
          ? { status: 400, body: {} }
          : { body: { formId, info: { title: "Survey" } } },
      ),
    ).rejects.toThrow(`created with the ID ${formId}, but publishing it failed`);
  });
});
