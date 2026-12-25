import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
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

const install: InstallValues = { token: "td_token" };

const app: InstallValues = { clientId: "client", clientSecret: "shh", account: "ada@acme.co" };

const base = "https://api.todoist.com/api/v1";

const taskId = "6XR4GqQQCW6Gv9h4";

const projectId = "6XGgm6PHrGgMpCFX";

const sectionId = "6fFPHV272WWh3gpW";

const rawTask = {
  id: taskId,
  project_id: projectId,
  section_id: null,
  parent_id: null,
  content: "Buy milk",
  description: "",
  priority: 4,
  labels: ["errand"],
  due: { date: "2026-12-02", string: "tomorrow", lang: "en", is_recurring: false },
  deadline: null,
  duration: null,
  checked: false,
  added_at: "2026-12-01T09:00:00.000000Z",
  updated_at: "2026-12-01T09:00:00.000000Z",
  completed_at: null,
  added_by_uid: "1",
  responsible_uid: null,
  assigned_by_uid: null,
};

const projects: Reply = {
  body: {
    results: [
      { id: "6Jf8VQXxpwv56VQ7", name: "Inbox", inbox_project: true },
      { id: projectId, name: "Shopping" },
    ],
    next_cursor: null,
  },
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
  const definition = nodeOf("todoist.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

async function deliver(
  body: JsonValue,
  config: Record<string, JsonValue> = {},
  options: { secret?: string; installed?: InstallValues | null } = {},
): Promise<WebhookParseResult> {
  const { definition, webhook } = webhookOf();
  const text = JSON.stringify(body);
  return webhook.parse({
    request: {
      method: "POST",
      headers: {
        "x-todoist-hmac-sha256": await signatureOf(options.secret ?? "shh", text),
        "x-todoist-delivery-id": "delivery-1",
      },
      query: {},
      body,
      text,
    },
    config: definition.config.parse(config),
    installed: options.installed === undefined ? app : options.installed,
  });
}

function eventOf(name: string, data: JsonValue, extra?: JsonValue): JsonValue {
  return {
    event_name: name,
    user_id: "1",
    event_data: data,
    ...(extra ? { event_data_extra: extra } : {}),
    initiator: { id: "1", full_name: "Ada", email: "ada@acme.co" },
    triggered_at: "2026-12-01T09:30:00.000000Z",
    version: "10",
  };
}

function payloadOf(result: WebhookParseResult) {
  if (!("payload" in result)) throw new Error("The event was not accepted.");
  return result.payload as Record<string, JsonValue>;
}

function statusOf(result: WebhookParseResult) {
  return result.response?.status ?? null;
}

describe("todoist plugin", () => {
  test("is registered with its host, installs and nodes", () => {
    const plugin = plugins.find((item) => item.id === "todoist");
    expect(plugin?.hosts).toEqual(["api.todoist.com"]);
    expect(installOf("todoist", "token")).not.toBeNull();
    expect(installOf("todoist", "app")?.oauth?.provider).toBe("Todoist");
    expect(nodeOf("todoist.event")?.isTrigger).toBe(true);
    expect(nodeOf("todoist.event")?.install?.name).toBe("app");
    expect(nodeOf("todoist.create_task")?.install?.name).toBe("token");
  });

  test("the account test reads who the token belongs to", async () => {
    const { http, requests } = fakeHttp([{ body: { email: "ada@acme.co", full_name: "Ada" } }]);
    const message = await installOf("todoist", "token")?.test?.({
      values: install,
      http,
      net: noNet,
    });
    expect(message).toBe("Connected to Todoist as ada@acme.co.");
    expect(requests[0]).toMatchObject({
      url: `${base}/user`,
      headers: { Authorization: "Bearer td_token" },
    });
  });

  test("connecting the app reads the account once and never fails the connection", async () => {
    const oauth = installOf("todoist", "app")?.oauth;
    const values = { ...app, refreshToken: "refresh-1" };
    const connected = fakeHttp([
      { body: { access_token: "access-1" } },
      { body: { email: "ada@acme.co" } },
    ]);
    expect(await oauth?.account({ values, http: connected.http, net: noNet })).toBe("ada@acme.co");
    expect(connected.requests[0]).toMatchObject({
      method: "POST",
      url: "https://api.todoist.com/oauth/access_token",
    });
    expect(connected.requests[0]?.body).toContain("grant_type=refresh_token");
    expect(connected.requests[1]?.headers).toEqual({ Authorization: "Bearer access-1" });
    const refused = fakeHttp([{ status: 400, body: { error: "invalid_grant" } }]);
    expect(await oauth?.account({ values, http: refused.http, net: noNet })).toBe(
      "Todoist account",
    );
    expect(refused.requests).toHaveLength(1);
  });

  test("the connected account keeps its user ID, and only its events start runs", async () => {
    const oauth = installOf("todoist", "app")?.oauth;
    const connected = fakeHttp([
      { body: { access_token: "access-1" } },
      { body: { id: "1", email: "ada@acme.co" } },
    ]);
    const account = await oauth?.account({
      values: { ...app, refreshToken: "refresh-1" },
      http: connected.http,
      net: noNet,
    });
    expect(account).toBe("ada@acme.co (user 1)");
    const event = eventOf("item:added", rawTask);
    expect(await deliver(event, {}, { installed: { ...app, account: account! } })).toHaveProperty(
      "payload",
    );
    expect(
      await deliver(event, {}, { installed: { ...app, account: "bo@acme.co (user 2)" } }),
    ).toMatchObject({ response: { status: 200, body: { skipped: true } } });
  });

  test("the trigger refuses a project name before it can be published", () => {
    const validate = nodeOf("todoist.event")!.validate!;
    expect(validate({ events: "all", project: "Shopping" })).toContain("not its name");
    expect(validate({ events: "all", project: "My shop" })).toContain("not its name");
    expect(validate({ events: "all", project: projectId })).toBeNull();
    expect(validate({ events: "all", project: "220474322" })).toBeNull();
    expect(
      validate({ events: "all", project: `https://app.todoist.com/app/project/x-${projectId}` }),
    ).toBeNull();
  });

  test("a project named with digits is found by name", async () => {
    const numbered: Reply = {
      body: { results: [{ id: projectId, name: "20261" }], next_cursor: null },
    };
    const { requests } = await runAction(
      "todoist.create_task",
      { content: "x", project: "20261" },
      [numbered, { body: rawTask }],
    );
    expect(requests[1]?.json).toMatchObject({ project_id: projectId });
    const old = await runAction("todoist.create_task", { content: "x", project: "220474322" }, [
      numbered,
      { body: rawTask },
    ]);
    expect(old.requests[1]?.json).toMatchObject({ project_id: "220474322" });
  });

  test("a filter cannot be combined with a project, section or parent", async () => {
    const extras: Record<string, string>[] = [
      { project: projectId },
      { section: sectionId },
      { parent: taskId },
    ];
    for (const extra of extras) {
      await expect(
        runAction("todoist.list_tasks", { filter: "today", ...extra }, []),
      ).rejects.toThrow("together with a filter");
    }
  });

  test("the app test does not call Todoist", async () => {
    const { http, requests } = fakeHttp([]);
    const message = await installOf("todoist", "app")?.test?.({ values: app, http, net: noNet });
    expect(message).toContain("Connected as ada@acme.co.");
    expect(requests).toHaveLength(0);
  });

  test("failures explain what to fix", async () => {
    const run = (status: number, body: JsonValue = {}) =>
      runAction("todoist.get_task", { task: taskId }, [{ status, body }]);
    await expect(run(401)).rejects.toThrow("did not accept the API token");
    await expect(run(403, { error: "Forbidden" })).rejects.toThrow(
      "refused the request: Forbidden",
    );
    await expect(run(404)).rejects.toThrow("could not find that task");
    await expect(
      run(400, { error: "Invalid argument value", error_extra: { argument: "due_string" } }),
    ).rejects.toThrow("Invalid argument value (due_string) (status 400)");
    await expect(run(400, "Task not found")).rejects.toThrow("Task not found (status 400)");
  });

  test("a rate limit is retried", async () => {
    const { output, requests } = await runAction("todoist.get_task", { task: taskId }, [
      { status: 429, headers: { "retry-after": "0.001" } },
      { body: rawTask },
    ]);
    expect(requests).toHaveLength(2);
    expect(output.id).toBe(taskId);
    await expect(
      runAction("todoist.get_task", { task: taskId }, [
        { status: 429, headers: { "retry-after": "60" } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("create task sends what was filled in and shapes the task", async () => {
    const { output, requests } = await runAction(
      "todoist.create_task",
      {
        content: "Buy milk",
        project: projectId,
        due: "tomorrow at 9",
        dueLanguage: "en",
        priority: "1",
        labels: "errand, @home\nerrand",
        deadline: "2026-12-05",
        duration: "30",
        assignee: "2671355",
      },
      [{ body: rawTask }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: "POST", url: `${base}/tasks` });
    expect(requests[0]?.json).toEqual({
      content: "Buy milk",
      project_id: projectId,
      priority: 4,
      labels: ["errand", "home"],
      due_string: "tomorrow at 9",
      due_lang: "en",
      deadline_date: "2026-12-05",
      duration: 30,
      duration_unit: "minute",
      assignee_id: 2671355,
    });
    expect(output).toMatchObject({
      id: taskId,
      content: "Buy milk",
      url: `https://app.todoist.com/app/task/${taskId}`,
      priority: 1,
      labels: ["errand"],
      isCompleted: false,
      due: { date: "2026-12-02", hasTime: false, text: "tomorrow", isRecurring: false },
    });
  });

  test("a due date is sent as a day, an exact time or plain words", async () => {
    const dueOf = async (due: string) => {
      const { requests } = await runAction("todoist.create_task", { content: "x", due }, [
        { body: rawTask },
      ]);
      return requests[0]?.json;
    };
    expect(await dueOf("2026-12-31")).toEqual({ content: "x", due_date: "2026-12-31" });
    expect(await dueOf("2026-12-31T10:00:00+01:00")).toEqual({
      content: "x",
      due_datetime: "2026-12-31T09:00:00Z",
    });
    expect(await dueOf("2026-12-31T10:00")).toEqual({
      content: "x",
      due_string: "2026-12-31T10:00",
    });
    expect(await dueOf("every monday")).toEqual({ content: "x", due_string: "every monday" });
  });

  test("a project and a section are found by name", async () => {
    const { requests } = await runAction(
      "todoist.create_task",
      { content: "Buy milk", project: "shopping", section: "Groceries" },
      [
        projects,
        { body: { results: [{ id: sectionId, name: "Groceries" }], next_cursor: null } },
        { body: rawTask },
      ],
    );
    expect(requests[0]).toMatchObject({ url: `${base}/projects` });
    expect(requests[1]).toMatchObject({ url: `${base}/sections` });
    expect(requests[1]?.query).toMatchObject({ project_id: projectId });
    expect(requests[2]?.json).toEqual({
      content: "Buy milk",
      project_id: projectId,
      section_id: sectionId,
    });
  });

  test("project names that are missing or shared by two projects are refused", async () => {
    await expect(runAction("todoist.get_project", { project: "Work" }, [projects])).rejects.toThrow(
      "No project is called Work",
    );
    const twice: Reply = {
      body: {
        results: [
          { id: "a", name: "Work" },
          { id: "b", name: "work" },
        ],
        next_cursor: null,
      },
    };
    await expect(runAction("todoist.get_project", { project: "Work" }, [twice])).rejects.toThrow(
      "More than one project is called Work",
    );
    await expect(
      runAction("todoist.create_task", { content: "x", section: "Groceries" }, []),
    ).rejects.toThrow("Fill in the project to find the section Groceries by name");
  });

  test("links give the ID of a task and a project", async () => {
    const task = await runAction(
      "todoist.get_task",
      { task: `https://app.todoist.com/app/task/buy-milk-${taskId}` },
      [{ body: rawTask }],
    );
    expect(task.requests[0]?.url).toBe(`${base}/tasks/${taskId}`);
    const project = await runAction(
      "todoist.get_project",
      { project: `https://app.todoist.com/app/project/${projectId}` },
      [{ body: { id: projectId, name: "Shopping", inbox_project: false } }],
    );
    expect(project.requests[0]?.url).toBe(`${base}/projects/${projectId}`);
    expect(project.output).toMatchObject({ id: projectId, name: "Shopping", isInbox: false });
    await expect(runAction("todoist.get_task", { task: "not an id" })).rejects.toThrow(
      "is not a Todoist task",
    );
  });

  test("quick add sends the text and its extras", async () => {
    const { output, requests } = await runAction(
      "todoist.quick_add_task",
      { text: "Call the bank tomorrow #Personal p1", note: "Ask about fees", autoReminder: "yes" },
      [{ body: rawTask }],
    );
    expect(requests[0]).toMatchObject({ method: "POST", url: `${base}/tasks/quick` });
    expect(requests[0]?.json).toEqual({
      text: "Call the bank tomorrow #Personal p1",
      note: "Ask about fees",
      auto_reminder: true,
    });
    expect(output.id).toBe(taskId);
  });

  test("list tasks uses the filter endpoint only when there is a filter", async () => {
    const page = { body: { results: [rawTask], next_cursor: null } };
    const plain = await runAction("todoist.list_tasks", { project: projectId, label: "@errand" }, [
      page,
    ]);
    expect(plain.requests[0]).toMatchObject({ url: `${base}/tasks` });
    expect(plain.requests[0]?.query).toEqual({
      project_id: projectId,
      label: "errand",
      limit: "100",
    });
    expect(plain.output).toMatchObject({ count: 1, hasMore: false });
    const filtered = await runAction("todoist.list_tasks", { filter: "today | overdue" }, [page]);
    expect(filtered.requests[0]).toMatchObject({ url: `${base}/tasks/filter` });
    expect(filtered.requests[0]?.query).toEqual({ query: "today | overdue", limit: "100" });
    await expect(
      runAction("todoist.list_tasks", { filter: "today", label: "errand" }),
    ).rejects.toThrow("add @errand to the filter");
  });

  test("lists follow the cursor and stop at the most results", async () => {
    const { output, requests } = await runAction("todoist.list_tasks", { limit: "3" }, [
      { body: { results: [rawTask, rawTask], next_cursor: "a.b" } },
      { body: { results: [rawTask, rawTask], next_cursor: "c.d" } },
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.query).toEqual({ limit: "3" });
    expect(requests[1]?.query).toEqual({ limit: "1", cursor: "a.b" });
    expect(output).toMatchObject({ count: 3, hasMore: true });
    await expect(runAction("todoist.list_tasks", { limit: "0" })).rejects.toThrow(
      "whole number from 1 to 1000",
    );
  });

  test("update task changes only what was filled in", async () => {
    const { requests } = await runAction(
      "todoist.update_task",
      { task: taskId, due: "no date", priority: "4", deadline: "none", assignee: "none" },
      [{ body: rawTask }],
    );
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ method: "POST", url: `${base}/tasks/${taskId}` });
    expect(requests[0]?.json).toEqual({
      priority: 1,
      due_string: "no date",
      deadline_date: null,
      assignee_id: null,
    });
    await expect(runAction("todoist.update_task", { task: taskId })).rejects.toThrow(
      "Nothing to change",
    );
  });

  test("update task adds, removes, replaces and clears labels", async () => {
    const current = { body: { ...rawTask, labels: ["errand", "Home"] } };
    const added = await runAction(
      "todoist.update_task",
      { task: taskId, labelMode: "add", labels: "urgent, errand" },
      [current, { body: rawTask }],
    );
    expect(added.requests[0]).toMatchObject({ url: `${base}/tasks/${taskId}` });
    expect(added.requests[1]?.json).toEqual({ labels: ["errand", "Home", "urgent"] });
    const removed = await runAction(
      "todoist.update_task",
      { task: taskId, labelMode: "remove", labels: "home" },
      [current, { body: rawTask }],
    );
    expect(removed.requests[1]?.json).toEqual({ labels: ["errand"] });
    const replaced = await runAction(
      "todoist.update_task",
      { task: taskId, labelMode: "replace", labels: "one" },
      [{ body: rawTask }],
    );
    expect(replaced.requests[0]?.json).toEqual({ labels: ["one"] });
    const cleared = await runAction("todoist.update_task", { task: taskId, labelMode: "clear" }, [
      { body: rawTask },
    ]);
    expect(cleared.requests[0]?.json).toEqual({ labels: [] });
    expect(nodeOf("todoist.update_task")?.validate({ task: taskId, labelMode: "add" })).toBe(
      "Enter at least one label.",
    );
  });

  test("complete, reopen and delete call their endpoints", async () => {
    const empty = { status: 204, body: "" };
    const completed = await runAction("todoist.complete_task", { task: taskId }, [empty]);
    expect(completed.requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/tasks/${taskId}/close`,
    });
    expect(completed.output).toEqual({ taskId, completed: true });
    const reopened = await runAction("todoist.reopen_task", { task: taskId }, [empty]);
    expect(reopened.requests[0]?.url).toBe(`${base}/tasks/${taskId}/reopen`);
    expect(reopened.output).toEqual({ taskId, reopened: true });
    const deleted = await runAction("todoist.delete_task", { task: taskId }, [empty]);
    expect(deleted.requests[0]).toMatchObject({ method: "DELETE", url: `${base}/tasks/${taskId}` });
    expect(deleted.output).toEqual({ taskId, deleted: true });
  });

  test("move task sends one destination", async () => {
    const toSection = await runAction(
      "todoist.move_task",
      { task: taskId, project: projectId, section: sectionId },
      [{ body: rawTask }],
    );
    expect(toSection.requests[0]?.url).toBe(`${base}/tasks/${taskId}/move`);
    expect(toSection.requests[0]?.json).toEqual({ section_id: sectionId });
    const toProject = await runAction("todoist.move_task", { task: taskId, project: projectId }, [
      { body: rawTask },
    ]);
    expect(toProject.requests[0]?.json).toEqual({ project_id: projectId });
    const toParent = await runAction(
      "todoist.move_task",
      { task: taskId, project: "Shopping", parent: "6X7rM8997g3RQmvh" },
      [{ body: rawTask }],
    );
    expect(toParent.requests[0]?.json).toEqual({ parent_id: "6X7rM8997g3RQmvh" });
    expect(nodeOf("todoist.move_task")?.validate({ task: taskId })).toBe(
      "Enter where the task goes.",
    );
  });

  test("completed tasks are read from items in a period", async () => {
    const { output, requests } = await runAction(
      "todoist.list_completed_tasks",
      { since: "2026-12-01", until: "2026-12-08T12:00:00+02:00", by: "due", filter: "@work" },
      [{ body: { items: [{ ...rawTask, checked: true, completed_at: "2026-12-03T10:00:00Z" }] } }],
    );
    expect(requests[0]?.url).toBe(`${base}/tasks/completed/by_due_date`);
    expect(requests[0]?.query).toEqual({
      since: "2026-12-01T00:00:00Z",
      until: "2026-12-08T10:00:00Z",
      filter_query: "@work",
      limit: "100",
    });
    expect(output).toMatchObject({ count: 1, hasMore: false });
    expect((output.items as Record<string, JsonValue>[])[0]).toMatchObject({
      isCompleted: true,
      completedAt: "2026-12-03T10:00:00Z",
    });
    const byDefault = await runAction("todoist.list_completed_tasks", {}, [
      { body: { items: [] } },
    ]);
    expect(byDefault.requests[0]?.url).toBe(`${base}/tasks/completed/by_completion_date`);
    expect(Object.keys(byDefault.requests[0]?.query ?? {})).toEqual(["since", "until", "limit"]);
  });

  test("comments go on a task or a project", async () => {
    const reply = { body: { id: "c1", content: "Done", posted_uid: "1", posted_at: "2026-12-01" } };
    const onTask = await runAction("todoist.add_comment", { task: taskId, content: "Done" }, [
      reply,
    ]);
    expect(onTask.requests[0]?.json).toEqual({ content: "Done", task_id: taskId });
    expect(onTask.output).toMatchObject({ id: "c1", taskId, projectId: null, authorId: "1" });
    const onProject = await runAction(
      "todoist.add_comment",
      { target: "project", project: "Shopping", content: "Done" },
      [projects, reply],
    );
    expect(onProject.requests[1]?.json).toEqual({ content: "Done", project_id: projectId });
    expect(onProject.output).toMatchObject({ taskId: null, projectId });
    const listed = await runAction("todoist.list_comments", { task: taskId }, [
      { body: { results: [reply.body], next_cursor: null } },
    ]);
    expect(listed.requests[0]?.query).toEqual({ task_id: taskId, limit: "100" });
    expect(listed.output).toMatchObject({ count: 1 });
    expect(nodeOf("todoist.add_comment")?.validate({ target: "project", content: "x" })).toBe(
      "Enter a project.",
    );
  });

  test("projects, sections and labels are created and listed", async () => {
    const created = await runAction(
      "todoist.create_project",
      { name: "Launch", parent: projectId, color: "teal", viewStyle: "board", favorite: "yes" },
      [{ body: { id: "6XGgm6PHrGgMpCFY", name: "Launch", view_style: "board" } }],
    );
    expect(created.requests[0]?.json).toEqual({
      name: "Launch",
      view_style: "board",
      parent_id: projectId,
      color: "teal",
      is_favorite: true,
    });
    expect(created.output).toMatchObject({ name: "Launch", viewStyle: "board" });
    const section = await runAction(
      "todoist.create_section",
      { project: projectId, name: "Doing" },
      [{ body: { id: sectionId, name: "Doing", project_id: projectId } }],
    );
    expect(section.requests[0]?.json).toEqual({ name: "Doing", project_id: projectId });
    expect(section.output).toMatchObject({ id: sectionId, projectId });
    const listed = await runAction("todoist.list_projects", {}, [projects]);
    expect(listed.output).toMatchObject({ count: 2 });
    const sections = await runAction("todoist.list_sections", {}, [
      { body: { results: [], next_cursor: null } },
    ]);
    expect(sections.requests[0]?.query).toEqual({ limit: "100" });
    const labels = await runAction("todoist.list_labels", {}, [
      { body: { results: [{ id: "1", name: "errand", color: "red", is_favorite: true }] } },
    ]);
    expect(labels.output.items).toEqual([
      { id: "1", name: "errand", color: "red", isFavorite: true },
    ]);
  });
});

describe("todoist event trigger", () => {
  test("a signed task event starts the workflow", async () => {
    const payload = payloadOf(await deliver(eventOf("item:added", rawTask)));
    expect(payload).toMatchObject({
      event: "item:added",
      kind: "task",
      id: "delivery-1",
      userId: "1",
      initiator: { id: "1", name: "Ada", email: "ada@acme.co" },
      task: { id: taskId, content: "Buy milk", priority: 1 },
      comment: null,
      previous: null,
      changed: [],
    });
  });

  test("requests without a matching signature or a connected app are refused", async () => {
    const event = eventOf("item:added", rawTask);
    expect(statusOf(await deliver(event, {}, { secret: "wrong" }))).toBe(401);
    expect(statusOf(await deliver(event, {}, { installed: null }))).toBe(401);
    const { definition, webhook } = webhookOf();
    const unsigned = await webhook.parse({
      request: { method: "POST", headers: {}, query: {}, body: event, text: JSON.stringify(event) },
      config: definition.config.parse({}),
      installed: app,
    });
    expect(statusOf(unsigned)).toBe(401);
  });

  test("events outside the chosen ones are skipped", async () => {
    const added = eventOf("item:added", rawTask);
    expect(statusOf(await deliver(added, { events: "task_completed" }))).toBe(200);
    expect(payloadOf(await deliver(added, { events: "tasks" })).event).toBe("item:added");
    expect(
      payloadOf(await deliver(added, { events: "custom", customEvents: "note:*\nitem:added" }))
        .event,
    ).toBe("item:added");
    expect(statusOf(await deliver(added, { events: "custom", customEvents: "note:*" }))).toBe(200);
    await expect(deliver(added, { events: "custom", customEvents: "task added" })).rejects.toThrow(
      "is not a Todoist event",
    );
  });

  test("the project and label filters read the task of the event", async () => {
    const added = eventOf("item:added", rawTask);
    expect(payloadOf(await deliver(added, { project: projectId })).kind).toBe("task");
    expect(statusOf(await deliver(added, { project: "6Jf8VQXxpwv56VQ7" }))).toBe(200);
    expect(payloadOf(await deliver(added, { label: "home, Errand" })).kind).toBe("task");
    expect(statusOf(await deliver(added, { label: "work" }))).toBe(200);
    const projectEvent = eventOf("project:updated", { id: projectId, name: "Shopping" });
    expect(payloadOf(await deliver(projectEvent, { project: projectId })).project).toMatchObject({
      id: projectId,
      name: "Shopping",
    });
    expect(statusOf(await deliver(projectEvent, { label: "errand" }))).toBe(200);
  });

  test("an update says what changed", async () => {
    const payload = payloadOf(
      await deliver(
        eventOf(
          "item:updated",
          { ...rawTask, content: "Buy oat milk", labels: ["errand", "home"] },
          { old_item: rawTask, update_intent: "item_updated" },
        ),
      ),
    );
    expect(payload.changed).toEqual(["content", "labels"]);
    expect(payload.previous).toMatchObject({ content: "Buy milk" });
    expect(payload.updateIntent).toBe("item_updated");
  });

  test("a comment event carries the comment and its task", async () => {
    const payload = payloadOf(
      await deliver(
        eventOf("note:added", {
          id: "c1",
          item_id: taskId,
          content: "On it",
          posted_uid: "1",
          item: rawTask,
        }),
        { events: "comment_added", project: projectId },
      ),
    );
    expect(payload.kind).toBe("comment");
    expect(payload.comment).toMatchObject({ id: "c1", taskId, projectId, content: "On it" });
    expect(payload.task).toMatchObject({ id: taskId });
  });
});
