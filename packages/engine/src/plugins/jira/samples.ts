import type { JsonRecord } from "./api.ts";
import { commentOf, issueOf, projectOf, userOf } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const baseUrl = "https://acme.atlassian.net";

const jane = {
  accountId: "5b10a2844c20165700ede21g",
  displayName: "Jane Doe",
  emailAddress: "jane@example.com",
  accountType: "atlassian",
  active: true,
  timeZone: "Europe/Berlin",
};

const issueType = { id: "10002", name: "Bug", subtask: false };

const rawIssue: JsonRecord = {
  id: "10042",
  key: "ENG-123",
  self: `${baseUrl}/rest/api/3/issue/10042`,
  fields: {
    summary: "Login fails on Safari",
    description: "Signing in with a passkey shows a blank page on Safari 18.",
    issuetype: issueType,
    status: { id: "10001", name: "In Progress", statusCategory: { key: "indeterminate" } },
    priority: { id: "2", name: "High" },
    project: { id: "10000", key: "ENG", name: "Engineering" },
    assignee: jane,
    reporter: jane,
    creator: jane,
    labels: ["bug"],
    components: [{ id: "10010", name: "Web" }],
    fixVersions: [],
    parent: null,
    duedate: "2026-12-31",
    resolution: null,
    created: "2026-12-01T09:30:00.000+0000",
    updated: "2026-12-01T10:05:00.000+0000",
    resolutiondate: null,
  },
};

const rawComment: JsonRecord = {
  id: "10100",
  self: `${baseUrl}/rest/api/3/issue/10042/comment/10100`,
  body: "Reproduced on Safari 18.2. Looking into it.",
  author: jane,
  updateAuthor: jane,
  jsdPublic: true,
  created: "2026-12-01T10:05:00.000+0000",
  updated: "2026-12-01T10:05:00.000+0000",
};

const issue = issueOf(rawIssue);

const comment = commentOf(rawComment, "ENG-123");

const project = projectOf(
  {
    id: "10000",
    key: "ENG",
    name: "Engineering",
    description: "Everything the engineering team builds.",
    projectTypeKey: "software",
    style: "next-gen",
    isPrivate: false,
    lead: jane,
    issueTypes: [issueType, { id: "10003", name: "Task", subtask: false }],
  },
  baseUrl,
);

const user = userOf(jane);

const event = eventPayloadOf(
  {
    timestamp: 1796119500000,
    webhookEvent: "jira:issue_updated",
    issue_event_type_name: "issue_generic",
    user: jane,
    issue: rawIssue,
    changelog: {
      id: "10200",
      items: [
        {
          field: "status",
          fieldtype: "jira",
          from: "10000",
          fromString: "To Do",
          to: "10001",
          toString: "In Progress",
        },
      ],
    },
  },
  { "x-atlassian-webhook-identifier": "1f0e7c0a-6a0e-4b8b-9b56-4d4f6f1f6a10" },
);

export const jiraSamples = {
  event,
  issue,
  issues: { count: 1, hasMore: false, items: [issue] },
  comment,
  comments: { count: 1, hasMore: false, items: [comment] },
  project,
  projects: { count: 1, hasMore: false, items: [project] },
  user,
  users: { count: 1, hasMore: false, items: [user] },
};
