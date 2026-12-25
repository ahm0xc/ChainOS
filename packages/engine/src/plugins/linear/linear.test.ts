import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { dueDateOf, issueRefOf, timeOf } from "./input.ts";
import { lookup } from "./resolve.ts";
import { signatureOf, webhookSecretOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

type Sent = { query: string; variables: Record<string, JsonValue> };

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

const install: InstallValues = { apiKey: "lin_api_abc" };

const teamId = "72b2a2dc-6f4f-4423-9d34-24b5bd10634a";
const stateId = "5b7e1c1e-2c1f-4c0b-9a51-0d1f7f2d3a10";
const userId = "b5ea5f1f-8adc-4f52-b4bd-ab4e84cf51ba";
const labelId = "e4b7a1c2-5d3f-4a6b-9c8d-7e6f5a4b3c21";
const otherLabelId = "a1b2c3d4-5d3f-4a6b-9c8d-7e6f5a4b3c21";
const projectId = "0c9f5c8a-3d39-4b63-8a35-7a2a3f8d2b11";
const issueId = "2174add1-f7c8-44e3-bbf3-2d60b5ea8bc9";

function data(value: JsonValue): Reply {
  return { body: { data: value } };
}

function failure(message: string, code: string, status = 200, shown?: string): Reply {
  return {
    status,
    body: {
      errors: [
        { message, extensions: { code, ...(shown ? { userPresentableMessage: shown } : {}) } },
      ],
    },
  };
}

function sentOf(request: PluginHttpRequest | undefined) {
  return request?.json as Sent;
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

function webhookOf() {
  const definition = nodeOf("linear.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

const rawIssue = {
  id: issueId,
  identifier: "ENG-123",
  number: 123,
  title: "Login fails",
  description: "Blank page.",
  url: "https://linear.app/acme/issue/ENG-123/login-fails",
  branchName: "jane/eng-123-login-fails",
  priority: 2,
  priorityLabel: "High",
  estimate: null,
  dueDate: null,
  createdAt: "2026-12-01T09:30:00.000Z",
  updatedAt: "2026-12-01T09:30:00.000Z",
  state: { id: stateId, name: "Todo", type: "unstarted" },
  team: { id: teamId, key: "ENG", name: "Engineering" },
  assignee: { id: userId, name: "Jane Doe", email: "jane@example.com" },
  creator: null,
  project: null,
  cycle: null,
  parent: null,
  labels: { nodes: [{ id: labelId, name: "Bug" }] },
};

const lookupReply = data({
  teams: { nodes: [{ id: teamId, key: "ENG", name: "Engineering" }] },
  workflowStates: {
    nodes: [
      { id: "s-backlog", name: "Backlog", type: "backlog" },
      { id: stateId, name: "Todo", type: "unstarted" },
    ],
  },
  users: { nodes: [{ id: userId, name: "Jane Doe" }] },
  issueLabels: {
    nodes: [
      { id: otherLabelId, name: "Bug", isGroup: false, team: { id: "another-team" } },
      { id: labelId, name: "bug", isGroup: false, team: { id: teamId } },
    ],
  },
  projects: { nodes: [{ id: projectId, name: "Mobile app" }] },
});

describe("linear plugin", () => {
  test("is registered with its host, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "linear");
    expect(plugin?.hosts).toEqual(["api.linear.app"]);
    expect(installOf("linear", "key")).not.toBeNull();
    expect(nodeOf("linear.event")?.isTrigger).toBe(true);
    expect(nodeOf("linear.create_issue")?.install?.name).toBe("key");
  });

  test("the install test names the person and the workspace", async () => {
    const { http, requests } = fakeHttp([
      data({
        viewer: { name: "Jane Doe", email: "jane@example.com" },
        organization: { name: "Acme" },
      }),
    ]);
    const message = await installOf("linear", "key")?.test?.({ values: install, http, net: noNet });
    expect(message).toBe("Connected to Linear as Jane Doe in Acme.");
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: "https://api.linear.app/graphql",
      headers: { Authorization: "lin_api_abc" },
    });
  });

  test("an OAuth token is sent as a bearer token", async () => {
    const { requests } = await runAction(
      "linear.get_issue",
      { issue: "ENG-1" },
      [data({ issue: rawIssue })],
      { apiKey: "Bearer lin_oauth_xyz" },
    );
    expect(requests[0]?.headers).toEqual({ Authorization: "Bearer lin_oauth_xyz" });
  });

  test("a due date keeps the day that was written", () => {
    expect(dueDateOf("2026-12-31")).toBe("2026-12-31");
    expect(dueDateOf("2026-12-31T23:00:00-05:00")).toBe("2026-12-31");
    expect(dueDateOf("December 31, 2026")).toBe("2026-12-31");
    expect(dueDateOf("12/31/2026")).toBe("2026-12-31");
    expect(dueDateOf("Thu, 31 Dec 2026 12:00:00 GMT")).toBe("2026-12-31");
  });

  test("a name that several things share is refused with the matches", async () => {
    const found = (body: JsonValue) => ({
      installed: { apiKey: "lin_api_test" },
      http: {
        request: async () => ({ status: 200, headers: {}, body: { data: body } }),
      } as never,
    });
    const users = [
      { id: "u1", name: "Sam", email: "sam@acme.co" },
      { id: "u2", name: "Sam", email: "sam@else.co" },
    ];
    await expect(lookup(found({ users: { nodes: users } }), { assignee: "Sam" })).rejects.toThrow(
      "Sam <sam@acme.co>, Sam <sam@else.co>",
    );
    await expect(
      lookup(
        found({
          projects: {
            nodes: [
              { id: "p1", name: "Web" },
              { id: "p2", name: "web" },
            ],
          },
        }),
        { project: "Web" },
      ),
    ).rejects.toThrow("Web (p1), web (p2)");
    const teams = [
      { id: "t1", key: "OPS", name: "eng" },
      { id: "t2", key: "ENG", name: "Engineering" },
    ];
    expect((await lookup(found({ teams: { nodes: teams } }), { team: "eng" })).teamId).toBe("t2");
  });

  test("an issue can be an identifier, a link, an ID or text that holds one", () => {
    expect(issueRefOf("eng-123")).toBe("ENG-123");
    expect(issueRefOf("https://linear.app/acme-2/issue/ENG-123/fix-bug-42")).toBe("ENG-123");
    expect(issueRefOf("jane/eng-123-login-fails-on-safari-18")).toBe("ENG-123");
    expect(issueRefOf(issueId)).toBe(issueId);
    expect(() => issueRefOf("the login bug")).toThrow("is not an issue");
    expect(issueRefOf("Re: UTF-8 encoding in ENG-12")).toBe("ENG-12");
    expect(issueRefOf("RFC-7")).toBe("RFC-7");
    expect(() => issueRefOf("")).toThrow("Enter an issue.");
  });

  test("dates pass through as times and durations stay relative", () => {
    expect(timeOf("-p7d", "Updated after")).toBe("-P7D");
    expect(timeOf("2026-12-01", "Updated after")).toBe("2026-12-01T00:00:00.000Z");
    expect(timeOf("", "Updated after")).toBeNull();
    expect(() => timeOf("last week", "Updated after")).toThrow("is not a date");
  });

  test("get issue shapes the issue", async () => {
    const { output, requests } = await runAction("linear.get_issue", { issue: "eng-123" }, [
      data({ issue: rawIssue }),
    ]);
    expect(sentOf(requests[0]).variables).toEqual({ id: "ENG-123" });
    expect(output).toMatchObject({
      identifier: "ENG-123",
      status: { id: stateId, name: "Todo", type: "unstarted" },
      team: { key: "ENG" },
      assignee: { email: "jane@example.com" },
      creator: null,
      labels: ["Bug"],
      parentId: null,
      priorityLabel: "High",
    });
  });

  test("create issue turns names into IDs with one lookup", async () => {
    const { output, requests } = await runAction(
      "linear.create_issue",
      {
        team: "eng",
        title: "Login fails",
        status: "todo",
        assignee: "jane@example.com",
        priority: "high",
        labels: "Bug",
        project: "Mobile app",
        dueDate: "2026-12-31",
        parent: "ENG-100",
      },
      [lookupReply, data({ issueCreate: { success: true, issue: rawIssue } })],
    );
    expect(requests).toHaveLength(2);
    expect(sentOf(requests[0]).variables).toMatchObject({
      withTeam: true,
      withStates: true,
      withUser: true,
      withLabels: true,
      withProject: true,
      team: { or: [{ key: { eqIgnoreCase: "eng" } }, { name: { eqIgnoreCase: "eng" } }] },
      labels: { or: [{ name: { eqIgnoreCase: "Bug" } }] },
      project: { name: { eqIgnoreCase: "Mobile app" } },
    });
    expect(sentOf(requests[1]).variables).toEqual({
      input: {
        teamId,
        title: "Login fails",
        stateId,
        assigneeId: userId,
        priority: 2,
        labelIds: [labelId],
        projectId,
        dueDate: "2026-12-31",
        parentId: "ENG-100",
      },
    });
    expect(output.identifier).toBe("ENG-123");
  });

  test("create issue with IDs skips the lookup", async () => {
    const { requests } = await runAction(
      "linear.create_issue",
      { team: teamId, title: "Login fails", status: stateId, labels: [labelId] },
      [data({ issueCreate: { success: true, issue: rawIssue } })],
    );
    expect(requests).toHaveLength(1);
    expect(sentOf(requests[0]).variables).toEqual({
      input: { teamId, title: "Login fails", stateId, labelIds: [labelId] },
    });
  });

  test("a name Linear does not know is explained", async () => {
    const create = (config: Record<string, JsonValue>, reply: Reply = lookupReply) =>
      runAction("linear.create_issue", { team: "ENG", title: "A", ...config }, [reply]);
    await expect(create({ status: "Doing" })).rejects.toThrow(
      "The team has no status Doing. Its statuses are Backlog, Todo.",
    );
    await expect(create({ labels: "Chore" })).rejects.toThrow("Linear has no label Chore.");
    await expect(
      create(
        { labels: "Bug" },
        data({
          teams: { nodes: [{ id: teamId }] },
          issueLabels: { nodes: [{ id: otherLabelId, name: "Bug", team: { id: "another-team" } }] },
        }),
      ),
    ).rejects.toThrow("The label Bug belongs to another team");
    await expect(create({}, data({ teams: { nodes: [] } }))).rejects.toThrow(
      "Linear has no team ENG.",
    );
    await expect(create({ priority: "asap" })).rejects.toThrow("asap is not a priority.");
  });

  test("update issue reads the team for names and adds, removes and clears", async () => {
    const { requests } = await runAction(
      "linear.update_issue",
      {
        issue: "ENG-123",
        status: "Todo",
        assignee: "none",
        addLabels: "Bug",
        removeLabels: otherLabelId,
        dueDate: "none",
        priority: "0",
      },
      [
        data({ issue: { id: issueId, team: { id: teamId } } }),
        lookupReply,
        data({ issueUpdate: { success: true, issue: rawIssue } }),
      ],
    );
    expect(sentOf(requests[0]).variables).toEqual({ id: "ENG-123" });
    expect(sentOf(requests[1]).variables).toMatchObject({
      withTeam: false,
      withStates: true,
      withUser: false,
      team: { id: { eq: teamId } },
    });
    expect(sentOf(requests[2]).variables).toEqual({
      id: "ENG-123",
      input: {
        stateId,
        assigneeId: null,
        priority: 0,
        addedLabelIds: [labelId],
        removedLabelIds: [otherLabelId],
        dueDate: null,
      },
    });
  });

  test("update issue with only text is one request and needs a change", async () => {
    const { requests } = await runAction(
      "linear.update_issue",
      { issue: "ENG-123", title: "New title" },
      [data({ issueUpdate: { success: true, issue: rawIssue } })],
    );
    expect(requests).toHaveLength(1);
    expect(sentOf(requests[0]).variables).toEqual({ id: "ENG-123", input: { title: "New title" } });
    const definition = nodeOf("linear.update_issue");
    expect(definition?.validate({ plugin: "conn_1", issue: "ENG-123" })).toBe(
      "Fill in at least one field to change.",
    );
    expect(
      definition?.validate({ plugin: "conn_1", issue: "ENG-123", priority: "low" }),
    ).toBeNull();
  });

  test("find issues builds the filter and reads pages up to the limit", async () => {
    const page = (count: number, hasNextPage: boolean, endCursor: string) =>
      data({
        issues: {
          nodes: Array.from({ length: count }, () => rawIssue),
          pageInfo: { hasNextPage, endCursor },
        },
      });
    const { output, requests } = await runAction(
      "linear.list_issues",
      {
        team: "ENG",
        state: "open",
        assignee: "me",
        labels: "Bug\nCustomer",
        cycle: "current",
        search: "login",
        updatedAfter: "-P7D",
        filter: '{ "dueDate": { "lt": "P1W" } }',
        limit: 60,
      },
      [page(50, true, "c1"), page(10, true, "c2")],
    );
    expect(output).toMatchObject({ count: 60, hasMore: true });
    expect(sentOf(requests[0]).variables).toEqual({
      first: 50,
      after: null,
      orderBy: "updatedAt",
      filter: {
        and: [
          { team: { or: [{ key: { eqIgnoreCase: "ENG" } }, { name: { eqIgnoreCase: "ENG" } }] } },
          { state: { type: { nin: ["completed", "canceled"] } } },
          { assignee: { isMe: { eq: true } } },
          { labels: { some: { name: { eqIgnoreCase: "Bug" } } } },
          { labels: { some: { name: { eqIgnoreCase: "Customer" } } } },
          { cycle: { isActive: { eq: true } } },
          {
            or: [
              { title: { containsIgnoreCase: "login" } },
              { description: { containsIgnoreCase: "login" } },
            ],
          },
          { updatedAt: { gte: "-P7D" } },
          { dueDate: { lt: "P1W" } },
        ],
      },
    });
    expect(sentOf(requests[1]).variables).toMatchObject({ first: 10, after: "c1" });
  });

  test("find issues without filters sends an empty filter", async () => {
    const { output, requests } = await runAction("linear.list_issues", { assignee: "none" }, [
      data({ issues: { nodes: [rawIssue], pageInfo: { hasNextPage: false, endCursor: null } } }),
    ]);
    expect(output).toMatchObject({ count: 1, hasMore: false });
    expect(sentOf(requests[0]).variables.filter).toEqual({ and: [{ assignee: { null: true } }] });
    const empty = await runAction("linear.list_issues", {}, [data({ issues: { nodes: [] } })]);
    expect(sentOf(empty.requests[0]).variables.filter).toEqual({});
  });

  test("comments are added with a reply target and listed oldest first", async () => {
    const comment = (id: string, createdAt: string) => ({
      id,
      body: "Hello",
      url: null,
      parentId: null,
      createdAt,
      updatedAt: createdAt,
      user: { id: userId, name: "Jane Doe", email: "jane@example.com" },
      issue: { id: issueId, identifier: "ENG-123", title: "Login fails", url: rawIssue.url },
    });
    const added = await runAction(
      "linear.add_comment",
      { issue: "ENG-123", body: "Hello", parentId: issueId },
      [
        data({
          commentCreate: { success: true, comment: comment("c1", "2026-12-01T10:00:00.000Z") },
        }),
      ],
    );
    expect(sentOf(added.requests[0]).variables).toEqual({
      input: { issueId: "ENG-123", body: "Hello", parentId: issueId },
    });
    expect(added.output).toMatchObject({ id: "c1", issue: { identifier: "ENG-123" } });
    const listed = await runAction("linear.list_comments", { issue: "ENG-123" }, [
      data({
        issue: {
          comments: {
            nodes: [
              comment("c2", "2026-12-02T10:00:00.000Z"),
              comment("c1", "2026-12-01T10:00:00.000Z"),
            ],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
    ]);
    expect((listed.output.items as { id: string }[]).map((item) => item.id)).toEqual(["c1", "c2"]);
  });

  test("add link uses the link as its title when none is given", async () => {
    const { output, requests } = await runAction(
      "linear.add_link",
      { issue: "ENG-123", url: "https://example.com/pr/42", subtitle: "Open" },
      [
        data({
          attachmentCreate: {
            success: true,
            attachment: {
              id: "a1",
              title: "https://example.com/pr/42",
              subtitle: "Open",
              url: "https://example.com/pr/42",
            },
          },
        }),
      ],
    );
    expect(sentOf(requests[0]).variables).toEqual({
      input: {
        issueId: "ENG-123",
        url: "https://example.com/pr/42",
        title: "https://example.com/pr/42",
        subtitle: "Open",
      },
    });
    expect(output).toMatchObject({ id: "a1", issue: "ENG-123" });
    await expect(
      runAction("linear.add_link", { issue: "ENG-123", url: "example" }),
    ).rejects.toThrow("is not a link");
  });

  test("archive issue archives or trashes", async () => {
    const archived = await runAction("linear.archive_issue", { issue: "ENG-123" }, [
      data({ issueArchive: { success: true } }),
    ]);
    expect(sentOf(archived.requests[0]).query).toContain("issueArchive");
    expect(archived.output).toEqual({ issue: "ENG-123", isTrashed: false });
    const trashed = await runAction("linear.archive_issue", { issue: "ENG-123", mode: "trash" }, [
      data({ issueDelete: { success: true } }),
    ]);
    expect(sentOf(trashed.requests[0]).query).toContain("issueDelete");
    expect(trashed.output).toEqual({ issue: "ENG-123", isTrashed: true });
  });

  test("post project update finds the project by name and reads the health", async () => {
    const { output, requests } = await runAction(
      "linear.create_project_update",
      { project: "Mobile app", body: "On schedule.", health: "At risk" },
      [
        data({ projects: { nodes: [{ id: projectId, name: "Mobile app" }] } }),
        data({
          projectUpdateCreate: {
            success: true,
            projectUpdate: {
              id: "u1",
              body: "On schedule.",
              health: "atRisk",
              url: "https://linear.app/acme/project/mobile-app/updates",
              createdAt: "2026-12-01T10:00:00.000Z",
              project: { id: projectId, name: "Mobile app" },
              user: { id: userId, name: "Jane Doe", email: "jane@example.com" },
            },
          },
        }),
      ],
    );
    expect(sentOf(requests[1]).variables).toEqual({
      input: { projectId, body: "On schedule.", health: "atRisk" },
    });
    expect(output).toMatchObject({ id: "u1", health: "atRisk", project: { name: "Mobile app" } });
    await expect(
      runAction("linear.create_project_update", { project: projectId, body: "A", health: "great" }),
    ).rejects.toThrow("great is not a health.");
  });

  test("list teams puts the statuses in board order", async () => {
    const { output } = await runAction("linear.list_teams", {}, [
      data({
        teams: {
          nodes: [
            {
              id: teamId,
              key: "ENG",
              name: "Engineering",
              description: null,
              states: {
                nodes: [
                  { id: "s3", name: "Done", type: "completed", position: 0 },
                  { id: "s2", name: "In Review", type: "started", position: 2 },
                  { id: "s1", name: "In Progress", type: "started", position: 1 },
                  { id: "s0", name: "Todo", type: "unstarted", position: 5 },
                ],
              },
            },
          ],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    ]);
    const [team] = output.items as { key: string; statuses: { name: string }[] }[];
    expect(team?.statuses.map((status) => status.name)).toEqual([
      "Todo",
      "In Progress",
      "In Review",
      "Done",
    ]);
  });

  test("list members reads a team's members and list labels adds workspace labels", async () => {
    const members = await runAction("linear.list_users", { team: teamId, search: "jane" }, [
      data({
        team: {
          members: {
            nodes: [{ id: userId, name: "Jane Doe", email: "jane@example.com", active: true }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
    ]);
    expect(sentOf(members.requests[0]).variables).toMatchObject({
      id: teamId,
      includeDisabled: false,
    });
    expect(members.output.items).toEqual([
      {
        id: userId,
        name: "Jane Doe",
        displayName: null,
        email: "jane@example.com",
        isActive: true,
        isAdmin: false,
        isGuest: false,
        url: null,
      },
    ]);
    const labels = await runAction("linear.list_labels", { team: "ENG" }, [
      data({
        issueLabels: {
          nodes: [{ id: labelId, name: "Bug", color: "#eb5757", team: { key: "ENG" } }],
          pageInfo: { hasNextPage: false, endCursor: null },
        },
      }),
    ]);
    expect(sentOf(labels.requests[0]).variables.filter).toEqual({
      or: [
        { team: { or: [{ key: { eqIgnoreCase: "ENG" } }, { name: { eqIgnoreCase: "ENG" } }] } },
        { team: { null: true } },
      ],
    });
    expect(labels.output.items).toMatchObject([{ name: "Bug", team: "ENG", group: null }]);
  });

  test("graphql request sends the query and its variables", async () => {
    const { output, requests } = await runAction(
      "linear.graphql",
      { query: "query($id: String!) { issue(id: $id) { title } }", variables: '{ "id": "ENG-1" }' },
      [data({ issue: { title: "Login fails" } })],
    );
    expect(sentOf(requests[0])).toEqual({
      query: "query($id: String!) { issue(id: $id) { title } }",
      variables: { id: "ENG-1" },
    });
    expect(output).toEqual({ data: { issue: { title: "Login fails" } } });
    await expect(
      runAction("linear.graphql", { query: "{ viewer { id } }", variables: "[1]" }),
    ).rejects.toThrow("Variables (JSON) must be a JSON object.");
  });

  test("failures explain what to check", async () => {
    const get = (reply: Reply) => runAction("linear.get_issue", { issue: "ENG-1" }, [reply]);
    await expect(
      get(failure("Authentication required", "AUTHENTICATION_ERROR", 401)),
    ).rejects.toThrow("Linear did not accept the API key.");
    await expect(
      get({
        ...failure("Rate limit exceeded", "RATELIMITED", 400),
        headers: { "x-ratelimit-requests-reset": "1796117400000" },
      }),
    ).rejects.toThrow("Linear is rate limiting this API key until 2026-12-01T");
    await expect(get(failure("Forbidden", "FORBIDDEN", 403, "No access"))).rejects.toThrow(
      "Linear refused the request: No access.",
    );
    await expect(
      get(
        failure("Entity not found: Issue", "INPUT_ERROR", 200, "Could not find referenced Issue."),
      ),
    ).rejects.toThrow("Linear could not find that issue.");
    await expect(get(failure("Argument Validation Error", "INVALID_INPUT", 400))).rejects.toThrow(
      "Linear rejected the request: Argument Validation Error",
    );
    await expect(get({ status: 502, body: "Bad gateway" })).rejects.toThrow(
      "Linear rejected the request with status 502.",
    );
    await expect(runAction("linear.get_issue", { issue: "ENG-1" }, [], {})).rejects.toThrow(
      "The plugin has no API key.",
    );
  });
});

describe("linear trigger", () => {
  const issueEvent = {
    action: "update",
    type: "Issue",
    actor: { id: userId, type: "user", name: "Jane Doe", email: "jane@example.com" },
    createdAt: "2026-12-01T09:30:00.000Z",
    url: rawIssue.url,
    updatedFrom: { stateId: "s-backlog", updatedAt: "2026-12-01T09:00:00.000Z" },
    data: {
      ...rawIssue,
      state: { id: "s-done", name: "Done", type: "completed", color: "#5e6ad2" },
      stateId: "s-done",
      teamId,
      assigneeId: userId,
      labels: [{ id: labelId, name: "Bug", color: "#eb5757" }],
      labelIds: [labelId],
      parentId: "parent-1",
    },
  };

  const commentEvent = {
    action: "create",
    type: "Comment",
    url: `${rawIssue.url}#comment-c1`,
    data: {
      id: "c1",
      body: "Looks good",
      issueId,
      userId,
      user: { id: userId, name: "Jane Doe", email: "jane@example.com" },
      issue: { id: issueId, identifier: "ENG-123", title: "Login fails", url: rawIssue.url },
    },
  };

  const headers = { "linear-delivery": "d1", "linear-event": "Issue" };

  async function parse(config: Record<string, JsonValue>, body: JsonValue, sign = true) {
    const { definition, webhook } = webhookOf();
    const text = JSON.stringify(body);
    const signature = await signatureOf(await webhookSecretOf("lin_api_abc"), text);
    return webhook.parse({
      request: {
        method: "POST",
        headers: sign ? { ...headers, "linear-signature": signature } : headers,
        query: {},
        body,
        text,
      },
      config: definition.config.parse(config),
      installed: install,
    });
  }

  test("the signature is a hex HMAC of the body", async () => {
    expect(await signatureOf("It's a Secret to Everybody", "Hello, World!")).toBe(
      "757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
    );
  });

  test("accepts a signed event and shapes the issue", async () => {
    const result = await parse({ events: "issue_completed" }, issueEvent);
    expect(result).toMatchObject({
      payload: {
        id: "d1",
        event: "Issue",
        action: "update",
        actor: { name: "Jane Doe", type: "user" },
        issue: {
          identifier: "ENG-123",
          status: { id: "s-done", name: "Done", type: "completed" },
          labels: ["Bug"],
          parentId: "parent-1",
        },
        comment: null,
        changed: ["stateId"],
        previous: { stateId: "s-backlog" },
        payload: issueEvent,
      },
    });
  });

  test("shapes a comment and takes its link from the event", async () => {
    const result = await parse({ events: "comment_created" }, commentEvent);
    expect(result).toMatchObject({
      payload: {
        event: "Comment",
        issue: null,
        comment: {
          id: "c1",
          body: "Looks good",
          url: commentEvent.url,
          user: { name: "Jane Doe" },
          issue: { identifier: "ENG-123" },
        },
        changed: [],
      },
    });
  });

  test("rejects a missing or wrong signature", async () => {
    expect(await parse({}, issueEvent, false)).toMatchObject({ response: { status: 401 } });
    const { definition, webhook } = webhookOf();
    const wrong = await webhook.parse({
      request: {
        method: "POST",
        headers: { ...headers, "linear-signature": "0".repeat(64) },
        query: {},
        body: issueEvent,
        text: JSON.stringify(issueEvent),
      },
      config: definition.config.parse({}),
      installed: install,
    });
    expect(wrong).toMatchObject({ response: { status: 401 } });
  });

  test("each event choice keeps only its own changes", async () => {
    const skipped = { response: { status: 200, body: { skipped: true } } };
    const { updatedFrom: _updatedFrom, ...unchanged } = issueEvent;
    const created = { ...unchanged, action: "create" };
    const reassigned = { ...issueEvent, updatedFrom: { assigneeId: null } };
    const unassigned = {
      ...issueEvent,
      updatedFrom: { assigneeId: userId },
      data: { ...issueEvent.data, assigneeId: null },
    };
    expect(await parse({ events: "issue_created" }, issueEvent)).toMatchObject(skipped);
    expect(await parse({ events: "issue_created" }, created)).toMatchObject({
      payload: { action: "create" },
    });
    expect(await parse({ events: "issue_status_changed" }, issueEvent)).toHaveProperty("payload");
    expect(await parse({ events: "issue_status_changed" }, reassigned)).toMatchObject(skipped);
    expect(await parse({ events: "issue_completed" }, reassigned)).toMatchObject(skipped);
    expect(await parse({ events: "issue_assigned" }, reassigned)).toHaveProperty("payload");
    expect(await parse({ events: "issue_assigned" }, created)).toHaveProperty("payload");
    expect(await parse({ events: "issue_assigned" }, unassigned)).toMatchObject(skipped);
    expect(await parse({ events: "issue_removed" }, issueEvent)).toMatchObject(skipped);
    expect(await parse({ events: "issue_any" }, issueEvent)).toHaveProperty("payload");
    expect(await parse({ events: "issue_any" }, commentEvent)).toMatchObject(skipped);
    expect(await parse({ events: "comment_created" }, issueEvent)).toMatchObject(skipped);
    expect(await parse({ events: "all" }, commentEvent)).toHaveProperty("payload");
  });

  test("an SLA event carries its issue", async () => {
    const result = await parse(
      { events: "sla" },
      { action: "breached", type: "IssueSLA", issueData: issueEvent.data },
    );
    expect(result).toMatchObject({
      payload: { action: "breached", issue: { identifier: "ENG-123" }, comment: null },
    });
    expect(await parse({ events: "sla" }, issueEvent)).toMatchObject({
      response: { body: { skipped: true } },
    });
  });

  test("refuses a signed request that was sent long ago", async () => {
    const sentAt = (webhookTimestamp: number) => ({ ...issueEvent, webhookTimestamp });
    const now = Date.now();
    expect(await parse({ events: "issue_any" }, sentAt(now))).toMatchObject({
      payload: { event: "Issue" },
    });
    expect(await parse({ events: "issue_any" }, sentAt(now - 3_600_000))).toMatchObject({
      response: { status: 401 },
    });
  });

  test("turning the trigger on and off adds and removes the webhook", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      data({ teams: { nodes: [{ id: teamId, key: "ENG", name: "Engineering" }] } }),
      data({ webhookCreate: { success: true, webhook: { id: "hook-1" } } }),
      data({ webhookDelete: { success: true } }),
    ]);
    const context = {
      config: definition.config.parse({ events: "comment_created", team: "ENG" }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    const state = await webhook.enable?.(context as never);
    expect(state).toEqual({ webhookId: "hook-1", secret: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(sentOf(requests[1]).variables).toEqual({
      input: {
        url: "https://chainos.test/api/hooks/abc",
        label: "ChainOS",
        resourceTypes: ["Comment"],
        secret: (state as { secret: string }).secret,
        teamId,
      },
    });
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(sentOf(requests[2]).variables).toEqual({ id: "hook-1" });
  });

  test("without a team the webhook covers every public team", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      data({ webhookCreate: { success: true, webhook: { id: "hook-1" } } }),
      failure("Entity not found: Webhook", "INPUT_ERROR"),
      failure("Forbidden", "FORBIDDEN", 403),
    ]);
    const context = {
      config: definition.config.parse({
        events: "custom",
        customEvents: "issue\nissuelabel, Issue",
      }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    await webhook.enable?.(context as never);
    expect(sentOf(requests[0]).variables.input).toMatchObject({
      allPublicTeams: true,
      resourceTypes: ["Issue", "IssueLabel"],
    });
    await webhook.disable?.({ ...context, state: { webhookId: "hook-1" } } as never);
    await expect(
      webhook.disable?.({ ...context, state: { webhookId: "hook-1" } } as never),
    ).rejects.toThrow("Only a workspace admin can manage webhooks");
  });

  test("custom event types are checked", async () => {
    const { definition, webhook } = webhookOf();
    const { http } = fakeHttp([]);
    const enable = (customEvents: string) =>
      webhook.enable?.({
        config: definition.config.parse({ events: "custom", customEvents }),
        installed: install,
        http,
        limits: defaultLimits,
        webhookUrl: "https://chainos.test/api/hooks/abc",
      } as never);
    await expect(enable("Sprint")).rejects.toThrow("Sprint is not an event type.");
    expect(definition.validate({ events: "custom", customEvents: "" })).toBe(
      "Enter at least one event type.",
    );
  });
});
