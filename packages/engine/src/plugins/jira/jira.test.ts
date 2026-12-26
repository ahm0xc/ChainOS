import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { siteOf } from "./api.ts";
import { documentOf, plainTextOf } from "./document.ts";
import { dueDateOf, issueRefOf } from "./input.ts";
import { filterOf, signatureOf } from "./webhook.ts";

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

const install: InstallValues = {
  site: "https://Acme.atlassian.net/jira/",
  email: "jane@example.com",
  apiToken: "token-abc",
};

const base = "https://acme.atlassian.net";
const api = `${base}/rest/api/3`;
const authorization = `Basic ${btoa("jane@example.com:token-abc")}`;
const accountId = "5b10a2844c20165700ede21g";
const secret = "s3cret";

const jane = {
  accountId,
  displayName: "Jane Doe",
  emailAddress: "jane@example.com",
  accountType: "atlassian",
  active: true,
};

const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

const rawIssue = {
  id: "10042",
  key: "ENG-123",
  self: `${api}/issue/10042`,
  fields: {
    summary: "Login fails",
    description: {
      type: "doc",
      version: 1,
      content: [paragraph("Blank page."), paragraph("On Safari.")],
    },
    issuetype: { id: "10002", name: "Bug", subtask: false },
    status: { id: "10001", name: "In Progress", statusCategory: { key: "indeterminate" } },
    priority: { id: "2", name: "High" },
    project: { id: "10000", key: "ENG", name: "Engineering" },
    assignee: jane,
    reporter: null,
    creator: null,
    labels: ["bug"],
    components: [{ id: "1", name: "Web" }],
    fixVersions: [],
    parent: { id: "10001", key: "ENG-100" },
    duedate: null,
    resolution: null,
    created: "2026-12-01T09:30:00.000+0000",
    updated: "2026-12-01T09:30:00.000+0000",
    resolutiondate: null,
    customfield_10016: 3,
  },
};

const rawComment = {
  id: "10100",
  self: `${api}/issue/10042/comment/10100`,
  body: { type: "doc", version: 1, content: [paragraph("Looking into it.")] },
  author: jane,
  updateAuthor: jane,
  created: "2026-12-01T10:05:00.000+0000",
  updated: "2026-12-01T10:05:00.000+0000",
};

const transitions = {
  transitions: [
    {
      id: "11",
      name: "Start progress",
      to: { id: "10001", name: "In Progress", statusCategory: { key: "indeterminate" } },
    },
    {
      id: "31",
      name: "Resolve",
      to: { id: "10002", name: "Done", statusCategory: { key: "done" } },
    },
  ],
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
  const definition = nodeOf("jira.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

describe("jira plugin", () => {
  test("is registered with its hosts, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "jira");
    expect(plugin?.hosts).toEqual(["*.atlassian.net", "*.jira.com"]);
    expect(installOf("jira", "token")).not.toBeNull();
    expect(nodeOf("jira.event")?.isTrigger).toBe(true);
    expect(nodeOf("jira.create_issue")?.install?.name).toBe("token");
    expect(nodeOf("jira.request")?.install?.name).toBe("token");
  });

  test("the install test names the site and the person", async () => {
    const { http, requests } = fakeHttp([{ body: jane }]);
    const message = await installOf("jira", "token")?.test?.({ values: install, http, net: noNet });
    expect(message).toBe("Connected to acme.atlassian.net as Jane Doe.");
    expect(requests[0]).toMatchObject({
      method: "GET",
      url: `${api}/myself`,
      headers: { Authorization: authorization },
    });
  });

  test("only Jira Cloud addresses are taken as a site", () => {
    expect(siteOf({ site: "acme.atlassian.net" })).toBe("acme.atlassian.net");
    expect(siteOf({ site: "https://acme.jira.com/browse/ENG-1" })).toBe("acme.jira.com");
    expect(() => siteOf({ site: "jira.example.com" })).toThrow("is not a Jira Cloud site");
    expect(() => siteOf({ site: "evil.com/acme.atlassian.net" })).toThrow(
      "is not a Jira Cloud site",
    );
    expect(() => siteOf({ site: "acme.atlassian.net.evil.com" })).toThrow(
      "is not a Jira Cloud site",
    );
    expect(() => siteOf({})).toThrow("no site address");
  });

  test("an issue is taken as a key, a link, an ID or text that holds a key", () => {
    expect(issueRefOf("eng-123")).toBe("ENG-123");
    expect(issueRefOf("10042")).toBe("10042");
    expect(issueRefOf(`${base}/browse/ENG-123?focusedCommentId=1`)).toBe("ENG-123");
    expect(issueRefOf(`${base}/jira/software/projects/ENG/boards/1?selectedIssue=ENG-7`)).toBe(
      "ENG-7",
    );
    expect(issueRefOf("jane/eng-123-fix-login")).toBe("ENG-123");
    expect(() => issueRefOf("nothing here")).toThrow("is not an issue");
  });

  test("a due date keeps the day that was written", () => {
    expect(dueDateOf("2026-12-31")).toBe("2026-12-31");
    expect(dueDateOf("2026-12-31T23:30:00-08:00")).toBe("2026-12-31");
    expect(dueDateOf("")).toBeNull();
    expect(() => dueDateOf("soon")).toThrow("is not a date");
  });

  test("text becomes a document and a document becomes text", () => {
    const document = documentOf("First line\nsecond line\n\n\nNext paragraph");
    expect(document).toEqual({
      type: "doc",
      version: 1,
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "First line" },
            { type: "hardBreak" },
            { type: "text", text: "second line" },
          ],
        },
        paragraph("Next paragraph"),
      ],
    });
    expect(plainTextOf(document)).toBe("First line\nsecond line\n\nNext paragraph");
    expect(plainTextOf("already text")).toBe("already text");
    expect(plainTextOf(null)).toBeNull();
  });

  test("a written document is sent as it is", () => {
    const document = { type: "doc", version: 1, content: [paragraph("Hi")] };
    expect(documentOf(JSON.stringify(document))).toEqual(document);
    expect(documentOf(document)).toEqual(document);
    expect(documentOf('{ "not": "a document" }').content).toEqual([
      paragraph('{ "not": "a document" }'),
    ]);
  });

  test("lists, mentions and links are read as text", () => {
    const text = plainTextOf({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "mention", attrs: { id: accountId, text: "@Jane Doe" } },
            { type: "text", text: " see " },
            { type: "inlineCard", attrs: { url: "https://example.com" } },
          ],
        },
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph("one")] },
            { type: "listItem", content: [paragraph("two")] },
          ],
        },
      ],
    });
    expect(text).toBe("@Jane Doe see https://example.com\n\n- one\n- two");
  });

  test("creates an issue and reads it back", async () => {
    const { output, requests } = await runAction(
      "jira.create_issue",
      {
        project: "eng",
        issueType: "Bug",
        summary: "Login fails",
        description: "Blank page.",
        assignee: "jane@example.com",
        priority: "High",
        labels: "bug\nsafari",
        components: "Web",
        parent: "ENG-100",
        dueDate: "2026-12-31",
        fields: '{ "customfield_10016": 3 }',
      },
      [
        { body: [jane] },
        { status: 201, body: { id: "10042", key: "ENG-123" } },
        { body: rawIssue },
      ],
    );
    expect(requests[0]).toMatchObject({
      url: `${api}/user/search`,
      query: { query: "jane@example.com" },
    });
    expect(requests[1]).toMatchObject({ method: "POST", url: `${api}/issue` });
    expect(requests[1]?.json).toEqual({
      fields: {
        customfield_10016: 3,
        project: { key: "ENG" },
        issuetype: { name: "Bug" },
        summary: "Login fails",
        description: { type: "doc", version: 1, content: [paragraph("Blank page.")] },
        assignee: { accountId },
        priority: { name: "High" },
        labels: ["bug", "safari"],
        components: [{ name: "Web" }],
        parent: { key: "ENG-100" },
        duedate: "2026-12-31",
      },
    });
    expect(requests[2]?.url).toBe(`${api}/issue/ENG-123`);
    expect(requests[2]?.query?.fields).toContain("summary,description");
    expect(requests[2]?.query?.fields).toEndWith(",customfield_10016");
    expect(output).toMatchObject({
      id: "10042",
      key: "ENG-123",
      url: `${base}/browse/ENG-123`,
      summary: "Login fails",
      description: "Blank page.\n\nOn Safari.",
      type: { id: "10002", name: "Bug", isSubtask: false },
      status: { id: "10001", name: "In Progress", category: "indeterminate" },
      priority: { id: "2", name: "High" },
      project: { id: "10000", key: "ENG", name: "Engineering" },
      assignee: { accountId, name: "Jane Doe", email: "jane@example.com" },
      reporter: null,
      labels: ["bug"],
      components: ["Web"],
      parentKey: "ENG-100",
      fields: { customfield_10016: 3 },
    });
  });

  test("a label with a space is refused before anything is sent", async () => {
    const run = runAction("jira.create_issue", {
      project: "ENG",
      summary: "Login fails",
      labels: "needs triage",
    });
    await expect(run).rejects.toThrow("cannot contain spaces");
  });

  test("updates only the filled fields and clears with none", async () => {
    const { requests } = await runAction(
      "jira.update_issue",
      {
        issue: "ENG-123",
        summary: "New summary",
        assignee: "none",
        dueDate: "none",
        addLabels: "urgent",
        removeLabels: "bug",
        notify: "no",
      },
      [{ status: 204, body: "" }, { body: rawIssue }],
    );
    expect(requests[0]).toMatchObject({
      method: "PUT",
      url: `${api}/issue/ENG-123`,
      query: { notifyUsers: "false" },
    });
    expect(requests[0]?.json).toEqual({
      fields: { summary: "New summary", assignee: null, duedate: null },
      update: { labels: [{ add: "urgent" }, { remove: "bug" }] },
    });
    expect(requests[1]?.method).toBe("GET");
  });

  test("an update without changes is refused", () => {
    const definition = nodeOf("jira.update_issue");
    expect(definition?.validate?.({ issue: "ENG-1" })).toBe(
      "Fill in at least one field to change.",
    );
    expect(definition?.validate?.({ issue: "", summary: "x" })).toBe("Enter an issue.");
    expect(definition?.validate?.({ issue: "ENG-1", addLabels: "bug" })).toBeNull();
  });

  test("moves an issue by the name of the status and comments after", async () => {
    const { requests, output } = await runAction(
      "jira.transition_issue",
      { issue: "ENG-123", status: "done", resolution: "Fixed", comment: "Shipped." },
      [
        { body: transitions },
        { status: 204, body: "" },
        { status: 201, body: rawComment },
        { body: rawIssue },
      ],
    );
    expect(requests[0]?.url).toBe(`${api}/issue/ENG-123/transitions`);
    expect(requests[1]).toMatchObject({ method: "POST", url: `${api}/issue/ENG-123/transitions` });
    expect(requests[1]?.json).toEqual({
      transition: { id: "31" },
      fields: { resolution: { name: "Fixed" } },
    });
    expect(requests[2]).toMatchObject({ method: "POST", url: `${api}/issue/ENG-123/comment` });
    expect(requests[2]?.json).toEqual({
      body: { type: "doc", version: 1, content: [paragraph("Shipped.")] },
    });
    expect(output.key).toBe("ENG-123");
  });

  test("moves an issue by the name of the transition", async () => {
    const { requests } = await runAction(
      "jira.transition_issue",
      { issue: "ENG-123", status: "Start Progress" },
      [{ body: transitions }, { status: 204, body: "" }, { body: rawIssue }],
    );
    expect(requests[1]?.json).toEqual({ transition: { id: "11" } });
  });

  test("a status that cannot be reached lists the ones that can", async () => {
    const run = runAction("jira.transition_issue", { issue: "ENG-123", status: "Closed" }, [
      { body: transitions },
    ]);
    await expect(run).rejects.toThrow(
      "ENG-123 cannot move to Closed from its current status. It can move to: In Progress, Done.",
    );
  });

  test("lists the transitions of an issue", async () => {
    const { output } = await runAction("jira.list_transitions", { issue: "ENG-123" }, [
      { body: transitions },
    ]);
    expect(output).toEqual({
      count: 2,
      items: [
        {
          id: "11",
          name: "Start progress",
          status: { id: "10001", name: "In Progress", category: "indeterminate" },
        },
        { id: "31", name: "Resolve", status: { id: "10002", name: "Done", category: "done" } },
      ],
    });
  });

  test("assigns to me, to nobody and to the default assignee", async () => {
    const mine = await runAction("jira.assign_issue", { issue: "ENG-123", assignee: "me" }, [
      { body: jane },
      { status: 204, body: "" },
      { body: rawIssue },
    ]);
    expect(mine.requests[0]?.url).toBe(`${api}/myself`);
    expect(mine.requests[1]).toMatchObject({
      method: "PUT",
      url: `${api}/issue/ENG-123/assignee`,
      json: { accountId },
    });
    const nobody = await runAction("jira.assign_issue", { issue: "ENG-123", assignee: "none" }, [
      { status: 204, body: "" },
      { body: rawIssue },
    ]);
    expect(nobody.requests[0]?.json).toEqual({ accountId: null });
    const automatic = await runAction(
      "jira.assign_issue",
      { issue: "ENG-123", assignee: "default" },
      [{ status: 204, body: "" }, { body: rawIssue }],
    );
    expect(automatic.requests[0]?.json).toEqual({ accountId: "-1" });
  });

  test("an account ID is used without a search", async () => {
    const { requests } = await runAction(
      "jira.assign_issue",
      { issue: "ENG-123", assignee: "712020:0c9f5c8a-3d39-4b63-8a35-7a2a3f8d2b11" },
      [{ status: 204, body: "" }, { body: rawIssue }],
    );
    expect(requests[0]?.json).toEqual({ accountId: "712020:0c9f5c8a-3d39-4b63-8a35-7a2a3f8d2b11" });
  });

  test("a name that matches more than one person fails with the matches", async () => {
    const people = [
      { ...jane, accountId: "a", displayName: "Jane Doe", emailAddress: null },
      { ...jane, accountId: "b", displayName: "Jane Roe", emailAddress: null },
      { ...jane, accountId: "c", displayName: "Jane Bot", accountType: "app" },
    ];
    const run = runAction("jira.assign_issue", { issue: "ENG-123", assignee: "jane" }, [
      { body: people },
    ]);
    await expect(run).rejects.toThrow("more than one person for jane: Jane Doe, Jane Roe.");
    const exact = await runAction("jira.assign_issue", { issue: "ENG-123", assignee: "jane roe" }, [
      { body: people },
      { status: 204, body: "" },
      { body: rawIssue },
    ]);
    expect(exact.requests[1]?.json).toEqual({ accountId: "b" });
    const nobody = runAction("jira.assign_issue", { issue: "ENG-123", assignee: "zed" }, [
      { body: [] },
    ]);
    await expect(nobody).rejects.toThrow("Jira found no person for zed.");
  });

  test("deletes an issue with its sub-tasks when asked", async () => {
    const { output, requests } = await runAction(
      "jira.delete_issue",
      { issue: "ENG-123", deleteSubtasks: "yes" },
      [{ status: 204, body: "" }],
    );
    expect(requests[0]).toMatchObject({
      method: "DELETE",
      url: `${api}/issue/ENG-123`,
      query: { deleteSubtasks: "true" },
    });
    expect(output).toEqual({ issue: "ENG-123", isDeleted: true });
  });

  test("searches with JQL and follows the page token", async () => {
    const second = { ...rawIssue, id: "10043", key: "ENG-124" };
    const third = { ...rawIssue, id: "10044", key: "ENG-125" };
    const { output, requests } = await runAction(
      "jira.search_issues",
      { jql: "project = ENG", extraFields: "customfield_10016", limit: "3" },
      [
        { body: { issues: [rawIssue, second], nextPageToken: "next", isLast: false } },
        { body: { issues: [third], isLast: true } },
      ],
    );
    expect(requests[0]).toMatchObject({ method: "POST", url: `${api}/search/jql` });
    expect(requests[0]?.json).toMatchObject({ jql: "project = ENG", maxResults: 3 });
    expect(requests[0]?.json).toMatchObject({
      fields: expect.arrayContaining(["customfield_10016"]),
    });
    expect(requests[1]?.json).toMatchObject({ maxResults: 1, nextPageToken: "next" });
    expect(output).toMatchObject({
      count: 3,
      hasMore: false,
      items: [{ key: "ENG-123" }, { key: "ENG-124" }, { key: "ENG-125" }],
    });
  });

  test("a search that stops at the limit says there is more", async () => {
    const { output, requests } = await runAction(
      "jira.search_issues",
      { jql: "project = ENG", limit: 1 },
      [{ body: { issues: [rawIssue], nextPageToken: "next", isLast: false } }],
    );
    expect(requests).toHaveLength(1);
    expect(output).toMatchObject({ count: 1, hasMore: true });
  });

  test("adds a comment as a document and returns it as text", async () => {
    const { output, requests } = await runAction(
      "jira.add_comment",
      { issue: "ENG-123", body: "Looking into it." },
      [{ status: 201, body: rawComment }],
    );
    expect(requests[0]).toMatchObject({ method: "POST", url: `${api}/issue/ENG-123/comment` });
    expect(requests[0]?.json).toEqual({
      body: { type: "doc", version: 1, content: [paragraph("Looking into it.")] },
    });
    expect(output).toEqual({
      id: "10100",
      body: "Looking into it.",
      url: `${base}/browse/ENG-123?focusedCommentId=10100`,
      issueKey: "ENG-123",
      author: { accountId, name: "Jane Doe", email: "jane@example.com" },
      updatedBy: { accountId, name: "Jane Doe", email: "jane@example.com" },
      isInternal: false,
      createdAt: "2026-12-01T10:05:00.000+0000",
      updatedAt: "2026-12-01T10:05:00.000+0000",
    });
  });

  test("lists comments by offset until the total is reached", async () => {
    const { output, requests } = await runAction(
      "jira.list_comments",
      { issue: "ENG-123", order: "newest", limit: 150 },
      [
        { body: { total: 101, comments: Array.from({ length: 100 }, () => rawComment) } },
        { body: { total: 101, comments: [rawComment] } },
      ],
    );
    expect(requests[0]?.query).toEqual({ orderBy: "-created", startAt: "0", maxResults: "100" });
    expect(requests[1]?.query).toEqual({ orderBy: "-created", startAt: "100", maxResults: "50" });
    expect(output).toMatchObject({ count: 101, hasMore: false });
  });

  test("updates and deletes a comment", async () => {
    const updated = await runAction(
      "jira.update_comment",
      { issue: "ENG-123", commentId: "10100", body: "Fixed." },
      [{ body: rawComment }],
    );
    expect(updated.requests[0]).toMatchObject({
      method: "PUT",
      url: `${api}/issue/ENG-123/comment/10100`,
    });
    const deleted = await runAction(
      "jira.delete_comment",
      { issue: "ENG-123", commentId: "10100" },
      [{ status: 204, body: "" }],
    );
    expect(deleted.requests[0]).toMatchObject({
      method: "DELETE",
      url: `${api}/issue/ENG-123/comment/10100`,
    });
    expect(deleted.output).toEqual({ issue: "ENG-123", commentId: "10100", isDeleted: true });
  });

  test("lists projects and reads one", async () => {
    const rawProject = {
      id: "10000",
      key: "ENG",
      name: "Engineering",
      projectTypeKey: "software",
      style: "next-gen",
      isPrivate: false,
      lead: jane,
      issueTypes: [{ id: "10002", name: "Bug", subtask: false }],
    };
    const listed = await runAction("jira.list_projects", { search: "eng", limit: 10 }, [
      { body: { values: [rawProject], isLast: true, total: 1 } },
    ]);
    expect(listed.requests[0]).toMatchObject({
      url: `${api}/project/search`,
      query: { query: "eng", orderBy: "name", startAt: "0", maxResults: "10" },
    });
    expect(listed.output).toMatchObject({
      count: 1,
      hasMore: false,
      items: [{ key: "ENG", type: "software", url: `${base}/browse/ENG` }],
    });
    const one = await runAction("jira.get_project", { project: "eng" }, [{ body: rawProject }]);
    expect(one.requests[0]?.url).toBe(`${api}/project/ENG`);
    expect(one.output).toMatchObject({
      key: "ENG",
      description: null,
      lead: { accountId },
      issueTypes: [{ id: "10002", name: "Bug", isSubtask: false }],
    });
  });

  test("finds users on the site or the assignable ones of a project", async () => {
    const everyone = await runAction("jira.find_users", {}, [{ body: [jane] }]);
    expect(everyone.requests[0]?.url).toBe(`${api}/users/search`);
    const searched = await runAction("jira.find_users", { search: "jane" }, [{ body: [jane] }]);
    expect(searched.requests[0]).toMatchObject({
      url: `${api}/user/search`,
      query: { query: "jane" },
    });
    const assignable = await runAction("jira.find_users", { search: "jane", project: "eng" }, [
      { body: [jane] },
    ]);
    expect(assignable.requests[0]).toMatchObject({
      url: `${api}/user/assignable/search`,
      query: { project: "ENG", query: "jane" },
    });
    expect(assignable.output).toEqual({
      count: 1,
      hasMore: false,
      items: [
        {
          accountId,
          name: "Jane Doe",
          email: "jane@example.com",
          type: "atlassian",
          isActive: true,
          timeZone: null,
          avatarUrl: null,
        },
      ],
    });
  });

  test("reads one user by account ID", async () => {
    const { requests, output } = await runAction("jira.get_user", { user: accountId }, [
      { body: jane },
    ]);
    expect(requests[0]).toMatchObject({ url: `${api}/user`, query: { accountId } });
    expect(output.name).toBe("Jane Doe");
  });

  test("the API request stays on the site of the plugin", async () => {
    const { requests, output } = await runAction(
      "jira.request",
      {
        method: "POST",
        path: "https://elsewhere.example.com/rest/api/3/issue/ENG-123/watchers",
        query: '{ "expand": "names", "maxResults": 5 }',
        body: '"5b10a2844c20165700ede21g"',
      },
      [{ status: 204, body: "" }],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${api}/issue/ENG-123/watchers`,
      query: { expand: "names", maxResults: "5" },
      json: accountId,
      headers: { Authorization: authorization },
    });
    expect(output).toEqual({ data: null });
    await expect(runAction("jira.request", { path: "/secure/admin" })).rejects.toThrow(
      "is not a Jira API path",
    );
  });

  test("errors say what Jira said and what to do", async () => {
    const run = (reply: Reply) => runAction("jira.get_issue", { issue: "ENG-1" }, [reply]);
    await expect(run({ status: 401 })).rejects.toThrow("did not accept the email address");
    await expect(run({ status: 404 })).rejects.toThrow("Jira could not find that issue.");
    await expect(
      run({
        status: 400,
        body: { errorMessages: [], errors: { summary: "Summary is required." } },
      }),
    ).rejects.toThrow("Jira rejected the request: summary: Summary is required. (status 400).");
    await expect(run({ status: 403, body: { errorMessages: ["No permission."] } })).rejects.toThrow(
      "Jira refused the request: No permission.",
    );
  });

  test("a rate limited request is tried again", async () => {
    const { output, requests } = await runAction("jira.get_issue", { issue: "ENG-123" }, [
      { status: 429, headers: { "retry-after": "0.01" } },
      { body: rawIssue },
    ]);
    expect(requests).toHaveLength(2);
    expect(output.key).toBe("ENG-123");
  });
});

describe("jira trigger", () => {
  const headers = { "x-atlassian-webhook-identifier": "d1" };

  const issueEvent = {
    timestamp: 1796119500000,
    webhookEvent: "jira:issue_updated",
    issue_event_type_name: "issue_generic",
    user: jane,
    issue: {
      ...rawIssue,
      self: `${base}/rest/api/2/issue/10042`,
      fields: { ...rawIssue.fields, description: "Blank page.", customfield_10020: null },
    },
    changelog: {
      id: "10200",
      items: [
        {
          field: "status",
          from: "10000",
          fromString: "To Do",
          to: "10001",
          toString: "In Progress",
        },
      ],
    },
  };

  const commentEvent = {
    timestamp: 1796119500000,
    webhookEvent: "comment_created",
    comment: {
      ...rawComment,
      body: "Looking into it.",
      self: `${base}/rest/api/2/issue/10042/comment/10100`,
    },
    issue: {
      id: "10042",
      key: "ENG-123",
      self: `${base}/rest/api/2/issue/10042`,
      fields: { summary: "Login fails" },
    },
  };

  async function parse(config: Record<string, JsonValue>, body: JsonValue, signedWith = secret) {
    const { definition, webhook } = webhookOf();
    const text = JSON.stringify(body);
    return webhook.parse({
      request: {
        method: "POST",
        headers: { ...headers, "x-hub-signature": `sha256=${await signatureOf(signedWith, text)}` },
        query: {},
        body,
        text,
      },
      config: definition.config.parse(config),
      installed: install,
      state: { webhookId: "72", secret },
    });
  }

  test("the signature is a hex HMAC of the body", async () => {
    expect(await signatureOf("It's a Secret to Everybody", "Hello, World!")).toBe(
      "757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17",
    );
  });

  test("accepts a signed event and shapes the issue", async () => {
    const result = await parse({ events: "issue_status_changed" }, issueEvent);
    expect(result).toMatchObject({
      dedupeKey: "d1",
      payload: {
        id: "d1",
        event: "jira:issue_updated",
        action: "updated",
        type: "issue_generic",
        actor: { accountId, name: "Jane Doe" },
        issue: {
          key: "ENG-123",
          url: `${base}/browse/ENG-123`,
          description: "Blank page.",
          status: { name: "In Progress" },
          fields: { customfield_10016: 3 },
        },
        comment: null,
        changed: ["status"],
        changes: [
          { field: "status", from: "10000", fromText: "To Do", to: "10001", toText: "In Progress" },
        ],
        createdAt: "2026-12-01T10:05:00.000Z",
      },
    });
  });

  test("a comment event carries the comment and its author", async () => {
    const result = await parse({ events: "comment_created" }, commentEvent);
    expect(result).toMatchObject({
      payload: {
        event: "comment_created",
        action: "created",
        actor: { accountId },
        issue: { key: "ENG-123", summary: "Login fails", status: null },
        comment: {
          id: "10100",
          body: "Looking into it.",
          issueKey: "ENG-123",
          url: `${base}/browse/ENG-123?focusedCommentId=10100`,
        },
        changed: [],
      },
    });
  });

  test("rejects a wrong, a missing and an unsaved signature", async () => {
    const { definition, webhook } = webhookOf();
    const text = JSON.stringify(issueEvent);
    const request = { method: "POST", headers, query: {}, body: issueEvent, text };
    const config = definition.config.parse({ events: "issue_any" });
    const wrong = await parse({ events: "issue_any" }, issueEvent, "another secret");
    expect(wrong).toMatchObject({ response: { status: 401 } });
    const unsigned = await webhook.parse({
      request,
      config,
      installed: install,
      state: { secret },
    });
    expect(unsigned).toMatchObject({
      response: { status: 401, body: { error: "The request has no Jira signature." } },
    });
    const unsaved = await webhook.parse({
      request: {
        ...request,
        headers: { "x-hub-signature": `sha256=${await signatureOf("guess", text)}` },
      },
      config,
      installed: install,
      state: null,
    });
    expect(unsaved).toMatchObject({ response: { status: 401 } });
  });

  test("each event choice keeps only its own changes", async () => {
    const skipped = { response: { status: 200, body: { skipped: true } } };
    const { changelog: _changelog, ...unchanged } = issueEvent;
    const created = { ...unchanged, webhookEvent: "jira:issue_created" };
    const reassigned = {
      ...issueEvent,
      changelog: { items: [{ field: "assignee", from: null, to: accountId }] },
    };
    const unassigned = {
      ...issueEvent,
      changelog: { items: [{ field: "assignee", from: accountId, to: null }] },
    };
    const deleted = { ...issueEvent, webhookEvent: "jira:issue_deleted" };
    expect(await parse({ events: "issue_created" }, issueEvent)).toMatchObject(skipped);
    expect(await parse({ events: "issue_created" }, created)).toMatchObject({
      payload: { action: "created" },
    });
    expect(await parse({ events: "issue_updated" }, issueEvent)).toMatchObject({
      payload: { action: "updated" },
    });
    expect(await parse({ events: "issue_status_changed" }, reassigned)).toMatchObject(skipped);
    expect(await parse({ events: "issue_assigned" }, issueEvent)).toMatchObject(skipped);
    expect(await parse({ events: "issue_assigned" }, reassigned)).toMatchObject({
      payload: { changed: ["assignee"] },
    });
    expect(await parse({ events: "issue_assigned" }, unassigned)).toMatchObject(skipped);
    expect(await parse({ events: "issue_assigned" }, created)).toMatchObject({
      payload: { action: "created" },
    });
    expect(await parse({ events: "issue_deleted" }, deleted)).toMatchObject({
      payload: { action: "deleted" },
    });
    expect(await parse({ events: "issue_any" }, commentEvent)).toMatchObject(skipped);
    expect(await parse({ events: "comment_created" }, issueEvent)).toMatchObject(skipped);
    expect(await parse({ events: "all" }, commentEvent)).toMatchObject({
      payload: { event: "comment_created" },
    });
  });

  test("the filter joins the projects and the JQL", () => {
    expect(filterOf("", "")).toBe("");
    expect(filterOf("eng\nops", "")).toBe('project in ("ENG", "OPS")');
    expect(filterOf("", "issuetype = Bug")).toBe("issuetype = Bug");
    expect(filterOf(["ENG"], "issuetype = Bug OR priority = High")).toBe(
      'project in ("ENG") AND (issuetype = Bug OR priority = High)',
    );
    expect(() => filterOf('ENG") OR project is not EMPTY', "")).toThrow("is not a project");
  });

  test("turning on registers a signed webhook and turning off removes it", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      { status: 201, body: { name: "ChainOS", self: `${base}/rest/webhooks/1.0/webhook/72` } },
      { status: 204, body: "" },
    ]);
    const context = {
      config: definition.config.parse({ events: "issue_assigned", projects: "ENG" }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.example.com/api/hooks/abc",
    } as never;
    const state = (await webhook.enable?.(context)) as { webhookId: string; secret: string };
    expect(state.webhookId).toBe("72");
    expect(state.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/rest/webhooks/1.0/webhook`,
      headers: { Authorization: authorization },
    });
    expect(requests[0]?.json).toEqual({
      name: "ChainOS",
      url: "https://chainos.example.com/api/hooks/abc",
      events: ["jira:issue_created", "jira:issue_updated"],
      filters: { "issue-related-events-section": 'project in ("ENG")' },
      excludeBody: false,
      secret: state.secret,
    });
    await webhook.disable?.({ ...(context as object), state } as never);
    expect(requests[1]).toMatchObject({
      method: "DELETE",
      url: `${base}/rest/webhooks/1.0/webhook/72`,
    });
  });

  test("a webhook that is already gone is no error, and a refusal names the permission", async () => {
    const { definition, webhook } = webhookOf();
    const gone = fakeHttp([{ status: 404 }]);
    const config = definition.config.parse({});
    const base = {
      config,
      installed: install,
      limits: defaultLimits,
      webhookUrl: "https://x.example.com",
    };
    await webhook.disable?.({ ...base, http: gone.http, state: { webhookId: "72" } } as never);
    expect(gone.requests).toHaveLength(1);
    const refused = fakeHttp([{ status: 403 }]);
    await expect(webhook.enable?.({ ...base, http: refused.http } as never)).rejects.toThrow(
      "Only a Jira admin can manage webhooks",
    );
  });
});
