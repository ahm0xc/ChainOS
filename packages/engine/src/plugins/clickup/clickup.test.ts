import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import type {
  HttpFileResponse,
  InstallValues,
  PluginHttpRequest,
  WebhookParseResult,
} from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { signatureOf } from "./webhook.ts";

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

const install: InstallValues = { token: "pk_183_TOKEN" };

const base = "https://api.clickup.com/api/v2";

const taskId = "86a1b2c3d";

const listId = "901234567";

const workspaceId = "9012345678";

const fieldId = "03efda77-c7a0-42d3-8afd-fd546353c2f5";

const optionId = "4a5b6c7d-0e1f-4a2b-8c3d-9e0f1a2b3c4d";

const labelId = "7b8c9d0e-1f2a-4b3c-9d4e-5f6a7b8c9d0e";

const secret = "webhook-secret";

const webhookState = { webhookId: "hook-1", secret, workspaceId };

const ada = { id: 183, username: "Ada Lovelace", email: "ada@acme.co", initials: "AL" };

const grace = { id: 184, username: "Grace Hopper", email: "grace@acme.co", initials: "GH" };

const teams: Reply = {
  body: {
    teams: [{ id: workspaceId, name: "Acme", members: [{ user: ada }, { user: grace }] }],
  },
};

const stageField: Record<string, JsonValue> = {
  id: fieldId,
  name: "Stage",
  type: "drop_down",
  type_config: {
    options: [
      { id: optionId, name: "Review", orderindex: 0 },
      { id: "c0ffee00-0000-4000-8000-000000000001", name: "Shipped", orderindex: 1 },
    ],
  },
};

const budgetField: Record<string, JsonValue> = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "Budget",
  type: "currency",
};

const fields: Record<string, JsonValue>[] = [
  stageField,
  budgetField,
  { id: "22222222-2222-4222-8222-222222222222", name: "Launch day", type: "date" },
  { id: "33333333-3333-4333-8333-333333333333", name: "Approved", type: "checkbox" },
  {
    id: "44444444-4444-4444-8444-444444444444",
    name: "Areas",
    type: "labels",
    type_config: { options: [{ id: labelId, label: "Docs" }] },
  },
  { id: "55555555-5555-4555-8555-555555555555", name: "Reviewers", type: "users" },
  { id: "66666666-6666-4666-8666-666666666666", name: "Notes", type: "short_text" },
];

const rawTask: Record<string, JsonValue> = {
  id: taskId,
  custom_id: null,
  name: "Write the release notes",
  text_content: "Cover the new plugins.",
  description: "Cover the new plugins.",
  status: { status: "in progress", type: "custom", color: "#4194f6" },
  date_created: "1796113200000",
  date_updated: "1796117400000",
  date_closed: null,
  archived: false,
  creator: ada,
  assignees: [ada],
  tags: [{ name: "release" }],
  parent: null,
  priority: { id: "2", priority: "high" },
  due_date: "1796374800000",
  start_date: null,
  time_estimate: 5400000,
  custom_fields: [{ ...stageField, value: 0 }, budgetField],
  team_id: workspaceId,
  url: `https://app.clickup.com/t/${taskId}`,
  list: { id: listId, name: "Launch" },
  folder: { id: "90123456", name: "Campaigns" },
  space: { id: "9012345" },
};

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

function webhookOf() {
  const definition = nodeOf("clickup.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

async function deliver(
  body: JsonValue,
  config: Record<string, JsonValue> = {},
  options: { secret?: string; state?: JsonValue } = {},
): Promise<WebhookParseResult> {
  const { definition, webhook } = webhookOf();
  const text = JSON.stringify(body);
  return webhook.parse({
    request: {
      method: "POST",
      headers: { "x-signature": await signatureOf(options.secret ?? secret, text) },
      query: {},
      body,
      text,
    },
    config: definition.config.parse(config),
    installed: install,
    state: options.state === undefined ? webhookState : options.state,
  });
}

function eventOf(event: string, items: JsonValue[] = []): JsonValue {
  return {
    event,
    ...(items.length > 0 ? { history_items: items } : {}),
    task_id: taskId,
    webhook_id: "hook-1",
  };
}

function historyOf(id: string, field: string, extra: Record<string, JsonValue> = {}): JsonValue {
  return { id, type: 1, date: "1796117400000", field, user: ada, ...extra };
}

const statusChange = historyOf("h-1", "status", {
  before: { status: "to do", type: "open" },
  after: { status: "in progress", type: "custom" },
});

function payloadOf(result: WebhookParseResult) {
  if (!("payload" in result)) throw new Error("The event was not accepted.");
  return result.payload as Record<string, JsonValue>;
}

function statusOf(result: WebhookParseResult) {
  return result.response?.status ?? null;
}

function sentOf(request: PluginHttpRequest | undefined) {
  return request?.json as Record<string, JsonValue>;
}

function queryOf(request: PluginHttpRequest | undefined) {
  return new URL(request?.url ?? "").searchParams;
}

describe("clickup plugin", () => {
  test("is registered with its host, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "clickup");
    expect(plugin?.hosts).toEqual(["api.clickup.com"]);
    expect(installOf("clickup", "token")).not.toBeNull();
    expect(nodeOf("clickup.event")?.isTrigger).toBe(true);
    expect(nodeOf("clickup.event")?.install?.name).toBe("token");
    expect(nodeOf("clickup.create_task")?.install?.name).toBe("token");
  });

  test("the account test reads who the token belongs to", async () => {
    const { http, requests } = fakeHttp([{ body: { user: ada } }]);
    const message = await installOf("clickup", "token")?.test?.({
      values: install,
      http,
    } as never);
    expect(message).toBe("Connected to ClickUp as ada@acme.co.");
    expect(requests[0]?.url).toBe(`${base}/user`);
    expect(requests[0]?.headers).toEqual({ Authorization: "pk_183_TOKEN" });
  });

  test("an OAuth access token is sent as a bearer token", async () => {
    const { requests } = await runAction(
      "clickup.get_task",
      { task: taskId },
      [{ body: rawTask }],
      {
        token: "Bearer 183_abcdef",
      },
    );
    expect(requests[0]?.headers).toEqual({ Authorization: "Bearer 183_abcdef" });
  });

  test("failures explain what to fix", async () => {
    const run = (status: number, body: JsonValue = {}) =>
      runAction("clickup.get_task", { task: taskId }, [{ status, body }]);
    await expect(run(401, { err: "Token invalid", ECODE: "OAUTH_025" })).rejects.toThrow(
      "did not accept the API token",
    );
    await expect(run(401, { err: "Team not authorized", ECODE: "OAUTH_023" })).rejects.toThrow(
      "no access to that Workspace",
    );
    await expect(run(403, { err: "No access" })).rejects.toThrow("refused the request: No access");
    await expect(run(404)).rejects.toThrow("could not find that task");
    await expect(run(400, { err: "Status not found", ECODE: "CRTSK_001" })).rejects.toThrow(
      "Status not found (CRTSK_001) (status 400)",
    );
    await expect(runAction("clickup.get_task", { task: taskId }, [], {})).rejects.toThrow(
      "no API token",
    );
  });

  test("a rate limit is retried when it resets soon", async () => {
    const soon = String(Date.now() / 1000);
    const { output, requests } = await runAction("clickup.get_task", { task: taskId }, [
      { status: 429, headers: { "x-ratelimit-reset": soon } },
      { body: rawTask },
    ]);
    expect(requests).toHaveLength(2);
    expect(output.id).toBe(taskId);
    await expect(
      runAction("clickup.get_task", { task: taskId }, [
        { status: 429, headers: { "x-ratelimit-reset": String(Date.now() / 1000 + 60) } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("a task is shaped with names, ISO dates and custom field values", async () => {
    const { output, requests } = await runAction(
      "clickup.get_task",
      { task: `https://app.clickup.com/t/${taskId}`, subtasks: "yes", markdown: "yes" },
      [{ body: { ...rawTask, subtasks: [{ id: "86sub1" }] } }],
    );
    expect(requests[0]?.url).toBe(
      `${base}/task/${taskId}?include_subtasks=true&include_markdown_description=true`,
    );
    expect(output).toMatchObject({
      id: taskId,
      name: "Write the release notes",
      description: "Cover the new plugins.",
      status: { name: "in progress", type: "custom" },
      priority: "high",
      isClosed: false,
      tags: ["release"],
      dueDate: new Date(1796374800000).toISOString(),
      startDate: null,
      timeEstimateMinutes: 90,
      listId,
      listName: "Launch",
      workspaceId,
      fields: { Stage: "Review", Budget: null },
      subtaskIds: ["86sub1"],
    });
    expect(output.assignees).toEqual([
      {
        id: "183",
        name: "Ada Lovelace",
        email: "ada@acme.co",
        initials: "AL",
        color: null,
        avatarUrl: null,
      },
    ]);
  });

  test("a custom task ID is looked up in its Workspace", async () => {
    const linked = await runAction(
      "clickup.get_task",
      { task: "https://app.clickup.com/t/555/dev-42" },
      [{ body: rawTask }],
    );
    expect(linked.requests[0]?.url).toBe(`${base}/task/DEV-42?custom_task_ids=true&team_id=555`);
    const plain = await runAction("clickup.get_task", { task: "DEV-42" }, [
      teams,
      { body: rawTask },
    ]);
    expect(plain.requests[0]?.url).toBe(`${base}/team`);
    expect(plain.requests[1]?.url).toBe(
      `${base}/task/DEV-42?custom_task_ids=true&team_id=${workspaceId}`,
    );
    await expect(runAction("clickup.get_task", { task: "not a task!" })).rejects.toThrow(
      "is not a ClickUp task",
    );
  });

  test("more than one Workspace asks which one", async () => {
    const two: Reply = {
      body: {
        teams: [
          { id: "1", name: "Acme" },
          { id: "2", name: "Side project" },
        ],
      },
    };
    await expect(runAction("clickup.list_spaces", {}, [two])).rejects.toThrow(
      "Fill in Workspace with one of Acme, Side project",
    );
    const { requests } = await runAction("clickup.list_spaces", { workspace: "side project" }, [
      two,
      { body: { spaces: [{ id: "77", name: "Marketing", statuses: [] }] } },
    ]);
    expect(requests[1]?.url).toBe(`${base}/team/2/space?archived=false`);
    await expect(runAction("clickup.list_spaces", { workspace: "Nope" }, [two])).rejects.toThrow(
      "No Workspace is called Nope",
    );
  });

  test("create task sends what was filled in and shapes the task", async () => {
    const { output, requests } = await runAction(
      "clickup.create_task",
      {
        list: `https://app.clickup.com/${workspaceId}/v/li/${listId}`,
        name: "Write the release notes",
        description: "**Cover** the new plugins.",
        descriptionFormat: "markdown",
        status: "in progress",
        priority: "high",
        assignees: "grace@acme.co, 183, Ada Lovelace",
        tags: "release, docs",
        due: "2026-12-31",
        start: "2026-12-01T09:00:00Z",
        estimate: "90",
        parent: "86parent1",
      },
      [teams, { body: rawTask }],
    );
    expect(requests[1]?.method).toBe("POST");
    expect(requests[1]?.url).toBe(`${base}/list/${listId}/task`);
    expect(sentOf(requests[1])).toEqual({
      name: "Write the release notes",
      markdown_content: "**Cover** the new plugins.",
      status: "in progress",
      priority: 2,
      assignees: [184, 183],
      tags: ["release", "docs"],
      due_date: Date.parse("2026-12-31"),
      due_date_time: false,
      start_date: Date.parse("2026-12-01T09:00:00Z"),
      start_date_time: true,
      time_estimate: 5_400_000,
      parent: "86parent1",
      notify_all: false,
    });
    expect(output.id).toBe(taskId);
  });

  test("create task sends only a name when nothing else is filled in", async () => {
    const { requests } = await runAction("clickup.create_task", { list: listId, name: "Ship" }, [
      { body: rawTask },
    ]);
    expect(sentOf(requests[0])).toEqual({ name: "Ship", notify_all: false });
    const definition = nodeOf("clickup.create_task");
    expect(definition?.validate({ list: "", name: "Ship" })).toBe("Enter a list.");
    expect(definition?.validate({ list: listId, name: "" })).toBe("Enter a task name.");
    await expect(
      runAction("clickup.create_task", { list: "Launch", name: "Ship" }),
    ).rejects.toThrow("Launch is not a ClickUp list");
    await expect(
      runAction("clickup.create_task", { list: listId, name: "Ship", due: "soon" }),
    ).rejects.toThrow("Due date is not a date");
  });

  test("custom fields are found by name and written the way ClickUp stores them", async () => {
    const { requests } = await runAction(
      "clickup.create_task",
      {
        list: listId,
        name: "Ship",
        customFields: JSON.stringify({
          stage: "Review",
          Budget: "1200",
          "Launch day": "2026-12-31",
          Approved: "yes",
          Areas: ["Docs"],
          Reviewers: [183, 184],
          Notes: 42,
        }),
      },
      [{ body: { fields } }, { body: rawTask }],
    );
    expect(requests[0]?.url).toBe(`${base}/list/${listId}/field`);
    expect(sentOf(requests[1]).custom_fields).toEqual([
      { id: fieldId, value: optionId },
      { id: budgetField.id ?? null, value: 1200 },
      { id: fields[2]?.id ?? null, value: Date.parse("2026-12-31") },
      { id: fields[3]?.id ?? null, value: true },
      { id: fields[4]?.id ?? null, value: [labelId] },
      { id: fields[5]?.id ?? null, value: { add: [183, 184], rem: [] } },
      { id: fields[6]?.id ?? null, value: "42" },
    ]);
    const fail = (customFields: string) =>
      runAction("clickup.create_task", { list: listId, name: "Ship", customFields }, [
        { body: { fields } },
      ]);
    await expect(fail('{ "Sprint": 1 }')).rejects.toThrow("no custom field called Sprint");
    await expect(fail('{ "Stage": "Done" }')).rejects.toThrow(
      "no option called Done. Its options are Review, Shipped.",
    );
    await expect(fail('{ "Budget": "a lot" }')).rejects.toThrow("Budget takes a number");
    await expect(fail("{ broken")).rejects.toThrow("Custom fields is not valid JSON");
  });

  test("an unknown assignee is refused", async () => {
    await expect(
      runAction("clickup.assign_task", { task: taskId, add: "nobody@acme.co" }, [teams]),
    ).rejects.toThrow("No one in the Workspace is called nobody@acme.co");
  });

  test("update task changes only what was filled in", async () => {
    const { requests } = await runAction(
      "clickup.update_task",
      { task: taskId, name: "Ship it", priority: "none", due: "none", archived: "yes" },
      [{ body: rawTask }],
    );
    expect(requests[0]?.method).toBe("PUT");
    expect(requests[0]?.url).toBe(`${base}/task/${taskId}`);
    expect(sentOf(requests[0])).toEqual({
      name: "Ship it",
      priority: null,
      due_date: null,
      archived: true,
    });
    await expect(runAction("clickup.update_task", { task: taskId })).rejects.toThrow(
      "Fill in at least one thing to change",
    );
  });

  test("set status and assign task send one change each", async () => {
    const status = await runAction("clickup.set_status", { task: taskId, status: "complete" }, [
      { body: rawTask },
    ]);
    expect(sentOf(status.requests[0])).toEqual({ status: "complete" });
    const assigned = await runAction(
      "clickup.assign_task",
      { task: taskId, add: "me", remove: "grace hopper" },
      [{ body: { user: ada } }, teams, { body: rawTask }],
    );
    expect(assigned.requests[0]?.url).toBe(`${base}/user`);
    expect(sentOf(assigned.requests[2])).toEqual({ assignees: { add: [183], rem: [184] } });
    expect(nodeOf("clickup.assign_task")?.validate({ task: taskId })).toBe(
      "Enter someone to assign or unassign.",
    );
  });

  test("tags are added and removed one at a time", async () => {
    const { output, requests } = await runAction(
      "clickup.change_tags",
      { task: taskId, add: "needs review", remove: "draft" },
      [{}, {}, { body: rawTask }],
    );
    expect(requests.map((request) => `${request.method ?? "GET"} ${request.url}`)).toEqual([
      `POST ${base}/task/${taskId}/tag/needs%20review`,
      `DELETE ${base}/task/${taskId}/tag/draft`,
      `GET ${base}/task/${taskId}`,
    ]);
    expect(output.tags).toEqual(["release"]);
  });

  test("delete task calls its endpoint", async () => {
    const { output, requests } = await runAction("clickup.delete_task", { task: `#${taskId}` }, [
      {},
    ]);
    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url).toBe(`${base}/task/${taskId}`);
    expect(output).toEqual({ taskId, deleted: true });
  });

  test("list tasks sends its filters and follows the pages", async () => {
    const page = (count: number, last: boolean): Reply => ({
      body: {
        tasks: Array.from({ length: count }, (_, index) => ({ ...rawTask, id: `t${index}` })),
        last_page: last,
      },
    });
    const { output, requests } = await runAction(
      "clickup.list_tasks",
      {
        list: listId,
        statuses: "to do, in progress",
        assignees: "183",
        tags: "release",
        includeClosed: "yes",
        dueBefore: "2026-12-31",
        orderBy: "due_date",
        limit: "150",
      },
      [page(100, false), page(100, false)],
    );
    const query = queryOf(requests[0]);
    expect(requests[0]?.url.startsWith(`${base}/list/${listId}/task?`)).toBe(true);
    expect(query.getAll("statuses[]")).toEqual(["to do", "in progress"]);
    expect(query.getAll("assignees[]")).toEqual(["183"]);
    expect(query.getAll("tags[]")).toEqual(["release"]);
    expect(query.get("include_closed")).toBe("true");
    expect(query.get("subtasks")).toBeNull();
    expect(query.get("due_date_lt")).toBe(String(Date.parse("2026-12-31")));
    expect(query.get("order_by")).toBe("due_date");
    expect(query.get("page")).toBe("0");
    expect(queryOf(requests[1]).get("page")).toBe("1");
    expect(output).toMatchObject({ count: 150, hasMore: true });
    const short = await runAction("clickup.list_tasks", { list: listId }, [page(3, true)]);
    expect(short.output).toMatchObject({ count: 3, hasMore: false });
    await expect(runAction("clickup.list_tasks", { list: listId, limit: "0" })).rejects.toThrow(
      "Most results must be a whole number",
    );
  });

  test("search tasks covers a Workspace and keeps tasks that hold the text", async () => {
    const { output, requests } = await runAction(
      "clickup.search_tasks",
      { search: "RELEASE", spaces: "9012345", lists: `${listId}, 901234568`, folders: "90123456" },
      [
        teams,
        {
          body: {
            tasks: [
              rawTask,
              { ...rawTask, id: "other", name: "Plan the offsite", text_content: "" },
            ],
          },
        },
      ],
    );
    const query = queryOf(requests[1]);
    expect(requests[1]?.url.startsWith(`${base}/team/${workspaceId}/task?`)).toBe(true);
    expect(query.getAll("space_ids[]")).toEqual(["9012345"]);
    expect(query.getAll("project_ids[]")).toEqual(["90123456"]);
    expect(query.getAll("list_ids[]")).toEqual([listId, "901234568"]);
    expect(output).toMatchObject({ count: 1, hasMore: false, items: [{ id: taskId }] });
  });

  test("comments are added, listed across pages and deleted", async () => {
    const added = await runAction(
      "clickup.add_comment",
      { task: taskId, text: "Ready for review.", assignee: "183", notifyAll: "yes" },
      [{ body: { id: 458, hist_id: "26508", date: 1796117400000 } }],
    );
    expect(added.requests[0]?.url).toBe(`${base}/task/${taskId}/comment`);
    expect(sentOf(added.requests[0])).toEqual({
      comment_text: "Ready for review.",
      assignee: 183,
      notify_all: true,
    });
    expect(added.output).toMatchObject({
      id: "458",
      text: "Ready for review.",
      taskId,
      postedAt: new Date(1796117400000).toISOString(),
    });
    const comment = (index: number) => ({
      id: String(1000 - index),
      comment_text: `Comment ${index}\n`,
      user: ada,
      resolved: false,
      date: String(1796117400000 - index),
    });
    const listed = await runAction("clickup.list_comments", { task: taskId, limit: "30" }, [
      { body: { comments: Array.from({ length: 25 }, (_, index) => comment(index)) } },
      { body: { comments: Array.from({ length: 10 }, (_, index) => comment(index + 25)) } },
    ]);
    expect(listed.requests[0]?.url).toBe(`${base}/task/${taskId}/comment`);
    expect(listed.requests[1]?.url).toBe(
      `${base}/task/${taskId}/comment?start=${1796117400000 - 24}&start_id=976`,
    );
    expect(listed.output).toMatchObject({ count: 30, hasMore: true });
    expect((listed.output.items as JsonValue[])[0]).toMatchObject({
      id: "1000",
      text: "Comment 0",
      taskId,
      author: { id: "183", email: "ada@acme.co" },
    });
    const removed = await runAction("clickup.delete_comment", { comment: "458" }, [{}]);
    expect(removed.requests[0]?.method).toBe("DELETE");
    expect(removed.requests[0]?.url).toBe(`${base}/comment/458`);
    expect(removed.output).toEqual({ commentId: "458", deleted: true });
  });

  test("a custom field is set by name and cleared", async () => {
    const set = await runAction(
      "clickup.set_custom_field",
      { task: taskId, field: "stage", value: "Shipped" },
      [{ body: rawTask }, {}],
    );
    expect(set.requests[1]?.method).toBe("POST");
    expect(set.requests[1]?.url).toBe(`${base}/task/${taskId}/field/${fieldId}`);
    expect(sentOf(set.requests[1])).toEqual({ value: "c0ffee00-0000-4000-8000-000000000001" });
    expect(set.output).toMatchObject({ taskId, fieldId, fieldName: "Stage", cleared: false });
    const dated = await runAction(
      "clickup.set_custom_field",
      { task: taskId, field: fields[2]?.id ?? "", value: "2026-12-31T09:00:00Z" },
      [{ body: { ...rawTask, custom_fields: fields } }, {}],
    );
    expect(sentOf(dated.requests[1])).toEqual({
      value: Date.parse("2026-12-31T09:00:00Z"),
      value_options: { time: true },
    });
    const cleared = await runAction(
      "clickup.set_custom_field",
      { task: taskId, field: "Stage", mode: "clear" },
      [{ body: rawTask }, {}],
    );
    expect(cleared.requests[1]?.method).toBe("DELETE");
    expect(cleared.output).toMatchObject({ value: null, cleared: true });
    await expect(
      runAction("clickup.set_custom_field", { task: taskId, field: "Sprint", value: "1" }, [
        { body: rawTask },
      ]),
    ).rejects.toThrow("That task has no custom field called Sprint");
  });

  test("custom fields of a list are listed with their options", async () => {
    const { output } = await runAction("clickup.list_custom_fields", { list: listId }, [
      { body: { fields } },
    ]);
    expect(output.count).toBe(7);
    expect((output.items as JsonValue[])[0]).toMatchObject({
      id: fieldId,
      name: "Stage",
      type: "drop_down",
      options: [
        { id: optionId, name: "Review" },
        { id: "c0ffee00-0000-4000-8000-000000000001", name: "Shipped" },
      ],
    });
  });

  test("Workspaces and their members are listed", async () => {
    const workspaces = await runAction("clickup.list_workspaces", {}, [teams]);
    expect(workspaces.output.items).toEqual([
      { id: workspaceId, name: "Acme", color: null, avatarUrl: null, memberCount: 2 },
    ]);
    const members = await runAction("clickup.list_members", {}, [teams, teams]);
    expect(members.output.count).toBe(2);
    expect((members.output.items as JsonValue[])[1]).toMatchObject({
      id: "184",
      email: "grace@acme.co",
      workspaceId,
    });
  });

  test("spaces, folders and lists are read by ID or link", async () => {
    const space = await runAction(
      "clickup.get_space",
      { space: `https://app.clickup.com/${workspaceId}/v/s/9012345` },
      [
        {
          body: {
            id: "9012345",
            name: "Marketing",
            private: true,
            statuses: [{ status: "to do", type: "open" }],
          },
        },
      ],
    );
    expect(space.requests[0]?.url).toBe(`${base}/space/9012345`);
    expect(space.output).toMatchObject({
      id: "9012345",
      isPrivate: true,
      statuses: [{ name: "to do", type: "open", color: null }],
    });
    const folders = await runAction("clickup.list_folders", { space: "9012345", archived: "yes" }, [
      {
        body: {
          folders: [
            {
              id: "90123456",
              name: "Campaigns",
              task_count: "24",
              lists: [{ id: listId, name: "Launch" }],
            },
          ],
        },
      },
    ]);
    expect(folders.requests[0]?.url).toBe(`${base}/space/9012345/folder?archived=true`);
    expect((folders.output.items as JsonValue[])[0]).toMatchObject({
      taskCount: 24,
      lists: [{ id: listId, name: "Launch" }],
    });
    const folder = await runAction("clickup.get_folder", { folder: "90123456" }, [{}]);
    expect(folder.requests[0]?.url).toBe(`${base}/folder/90123456`);
    const inFolder = await runAction("clickup.list_lists", { folder: "90123456" }, [
      {
        body: {
          lists: [{ id: listId, name: "Launch", folder: { id: "90123456", name: "Campaigns" } }],
        },
      },
    ]);
    expect(inFolder.requests[0]?.url).toBe(`${base}/folder/90123456/list?archived=false`);
    expect((inFolder.output.items as JsonValue[])[0]).toMatchObject({ folderId: "90123456" });
    const folderless = await runAction(
      "clickup.list_lists",
      { parent: "space", space: "9012345" },
      [
        {
          body: {
            lists: [
              { id: listId, name: "Inbox", folder: { id: "1", name: "hidden", hidden: true } },
            ],
          },
        },
      ],
    );
    expect(folderless.requests[0]?.url).toBe(`${base}/space/9012345/list?archived=false`);
    expect((folderless.output.items as JsonValue[])[0]).toMatchObject({ folderId: null });
    const list = await runAction(
      "clickup.get_list",
      { list: `https://app.clickup.com/${workspaceId}/v/l/6-${listId}-1` },
      [{ body: { id: listId, name: "Launch", task_count: 8 } }],
    );
    expect(list.requests[0]?.url).toBe(`${base}/list/${listId}`);
    expect(list.output).toMatchObject({ id: listId, taskCount: 8 });
    expect(nodeOf("clickup.list_lists")?.validate({ parent: "space" })).toBe("Enter a space.");
  });

  test("the trigger checks the signature against the webhook's secret", async () => {
    const body = eventOf("taskCreated", [statusChange]);
    expect(statusOf(await deliver(body, {}, { secret: "wrong" }))).toBe(401);
    expect(statusOf(await deliver(body, {}, { state: null }))).toBe(401);
    const { definition, webhook } = webhookOf();
    const unsigned = await webhook.parse({
      request: { method: "POST", headers: {}, query: {}, body, text: JSON.stringify(body) },
      config: definition.config.parse({}),
      installed: install,
      state: webhookState,
    });
    expect(unsigned).toMatchObject({
      response: { status: 401, body: { error: "The request has no ClickUp signature." } },
    });
  });

  test("a task event becomes a payload with what changed", async () => {
    const result = await deliver(eventOf("taskStatusUpdated", [statusChange]), {
      events: "task_status_changed",
    });
    expect(result).toMatchObject({ dedupeKey: "hook-1:h-1" });
    expect(payloadOf(result)).toMatchObject({
      id: "h-1",
      event: "taskStatusUpdated",
      taskId,
      webhookId: "hook-1",
      user: { id: "183", name: "Ada Lovelace", email: "ada@acme.co" },
      at: new Date(1796117400000).toISOString(),
      status: { from: "to do", to: "in progress", type: "custom" },
      comment: null,
    });
    expect(payloadOf(result).changes).toEqual([
      {
        id: "h-1",
        field: "status",
        before: { status: "to do", type: "open" },
        after: { status: "in progress", type: "custom" },
        at: new Date(1796117400000).toISOString(),
      },
    ]);
  });

  test("the trigger runs only for its event and status", async () => {
    const changed = eventOf("taskStatusUpdated", [statusChange]);
    expect(await deliver(changed, { events: "task_created" })).toMatchObject({
      response: { status: 200, body: { skipped: true } },
    });
    const only = (status: string) => deliver(changed, { events: "task_status_changed", status });
    expect(statusOf(await only("complete"))).toBe(200);
    expect(payloadOf(await only("Complete, In Progress")).event).toBe("taskStatusUpdated");
    const deleted = await deliver(eventOf("taskDeleted"), { events: "task_deleted" });
    expect(payloadOf(deleted)).toMatchObject({ id: null, taskId, changes: [], status: null });
    expect("dedupeKey" in deleted).toBe(false);
  });

  test("a comment event carries the comment", async () => {
    const posted = historyOf("h-2", "comment", {
      after: "90120012345678",
      comment: {
        id: "90120012345678",
        date: "1796117400000",
        parent: taskId,
        comment: [{ text: "Ready for " }, { text: "review.\n" }],
        text_content: "Ready for review.\n",
        user: ada,
      },
    });
    const result = await deliver(eventOf("taskCommentPosted", [posted]), {
      events: "comment_posted",
    });
    expect(payloadOf(result).comment).toMatchObject({
      id: "90120012345678",
      text: "Ready for review.",
      taskId,
      author: { id: "183" },
    });
  });

  test("with several events the repeated task update is dropped", async () => {
    const echo = eventOf("taskUpdated", [statusChange]);
    const renamed = eventOf("taskUpdated", [historyOf("h-3", "name")]);
    expect(statusOf(await deliver(echo, { events: "task_any" }))).toBe(200);
    expect(payloadOf(await deliver(renamed, { events: "task_any" })).event).toBe("taskUpdated");
    expect(payloadOf(await deliver(echo, { events: "task_updated" })).event).toBe("taskUpdated");
    const custom = { events: "custom", customEvents: "*" };
    expect(statusOf(await deliver(echo, custom))).toBe(200);
    expect(payloadOf(await deliver(eventOf("listCreated"), custom)).event).toBe("listCreated");
  });

  test("turning the trigger on and off adds and removes the webhook", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      teams,
      { body: { id: "hook-1", webhook: { id: "hook-1", secret, health: { status: "active" } } } },
      {},
      { status: 404 },
    ]);
    const context = {
      config: definition.config.parse({
        events: "custom",
        customEvents: "taskcreated\ntaskCommentPosted, taskCreated",
        scope: "list",
        target: listId,
      }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    const state = await webhook.enable?.(context as never);
    expect(state).toEqual(webhookState);
    expect(requests[1]?.url).toBe(`${base}/team/${workspaceId}/webhook`);
    expect(sentOf(requests[1])).toEqual({
      endpoint: "https://chainos.test/api/hooks/abc",
      events: ["taskCreated", "taskCommentPosted"],
      list_id: Number(listId),
    });
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(requests[2]?.method).toBe("DELETE");
    expect(requests[2]?.url).toBe(`${base}/webhook/hook-1`);
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(requests).toHaveLength(4);
  });

  test("the trigger takes the Workspace from a link and checks its settings", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([{ body: { id: "hook-2", webhook: { secret } } }]);
    const enable = (config: Record<string, JsonValue>) =>
      webhook.enable?.({
        config: definition.config.parse(config),
        installed: install,
        http,
        limits: defaultLimits,
        webhookUrl: "https://chainos.test/api/hooks/abc",
      } as never);
    await enable({ scope: "space", target: "https://app.clickup.com/555/v/s/9012345" });
    expect(requests[0]?.url).toBe(`${base}/team/555/webhook`);
    expect(sentOf(requests[0])).toMatchObject({ events: ["taskCreated"], space_id: 9012345 });
    await expect(enable({ events: "custom", customEvents: "taskExploded" })).rejects.toThrow(
      "taskExploded is not a ClickUp event",
    );
    await expect(enable({ workspace: "555" })).rejects.toThrow(
      "did not return the ID and the secret",
    );
    expect(definition.validate({ events: "custom", customEvents: "" })).toBe(
      "Enter at least one event.",
    );
    expect(definition.validate({ scope: "list", target: "" })).toBe("Enter a list.");
  });
});
