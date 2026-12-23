import type { JsonRecord } from "./api.ts";
import { commentOf, issueOf } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const issueId = "2174add1-f7c8-44e3-bbf3-2d60b5ea8bc9";

const teamId = "72b2a2dc-6f4f-4423-9d34-24b5bd10634a";

const userId = "b5ea5f1f-8adc-4f52-b4bd-ab4e84cf51ba";

const issueUrl = "https://linear.app/acme/issue/ENG-123/login-fails-on-safari";

const jane = { id: userId, name: "Jane Doe", email: "jane@example.com" };

const rawIssue: JsonRecord = {
  id: issueId,
  identifier: "ENG-123",
  number: 123,
  title: "Login fails on Safari",
  description: "Signing in with a passkey shows a blank page on Safari 18.",
  url: issueUrl,
  branchName: "jane/eng-123-login-fails-on-safari",
  priority: 2,
  priorityLabel: "High",
  estimate: 3,
  dueDate: "2026-12-31",
  createdAt: "2026-12-01T09:30:00.000Z",
  updatedAt: "2026-12-01T09:30:00.000Z",
  startedAt: null,
  completedAt: null,
  canceledAt: null,
  archivedAt: null,
  state: { id: "5b7e1c1e-2c1f-4c0b-9a51-0d1f7f2d3a10", name: "Todo", type: "unstarted" },
  team: { id: teamId, key: "ENG", name: "Engineering" },
  assignee: jane,
  creator: jane,
  project: { id: "0c9f5c8a-3d39-4b63-8a35-7a2a3f8d2b11", name: "Mobile app" },
  cycle: { id: "9d2c7b54-6c2e-4f0a-8f4b-1b6f0d1c2e33", number: 12, name: null },
  parent: null,
  labels: { nodes: [{ id: "e4b7a1c2-5d3f-4a6b-9c8d-7e6f5a4b3c21", name: "Bug" }] },
};

const rawComment: JsonRecord = {
  id: "77217de3-fb52-4dad-bb9a-b356beb93de8",
  body: "Reproduced on Safari 18.2. Looking into it.",
  url: `${issueUrl}#comment-77217de3`,
  parentId: null,
  createdAt: "2026-12-01T10:05:00.000Z",
  updatedAt: "2026-12-01T10:05:00.000Z",
  user: jane,
  issue: { id: issueId, identifier: "ENG-123", title: "Login fails on Safari", url: issueUrl },
};

const issue = issueOf(rawIssue);

const comment = commentOf(rawComment);

const event = eventPayloadOf(
  {
    action: "create",
    type: "Issue",
    actor: { ...jane, type: "user" },
    createdAt: "2026-12-01T09:30:00.000Z",
    url: issueUrl,
    organizationId: "dc844923-f9a4-40a3-825c-dea7747e57d6",
    webhookId: "000042e3-d123-4980-b49f-8e140eef9329",
    webhookTimestamp: 1796117400508,
    data: {
      ...rawIssue,
      labels: [{ id: "e4b7a1c2-5d3f-4a6b-9c8d-7e6f5a4b3c21", name: "Bug", color: "#eb5757" }],
      labelIds: ["e4b7a1c2-5d3f-4a6b-9c8d-7e6f5a4b3c21"],
      stateId: "5b7e1c1e-2c1f-4c0b-9a51-0d1f7f2d3a10",
      teamId,
      assigneeId: userId,
    },
  },
  { "linear-delivery": "234d1a4e-b617-4388-90fe-adc3633d6b72", "linear-event": "Issue" },
);

export const linearSamples = {
  event,
  issue,
  issues: { count: 1, hasMore: false, items: [issue] },
  comment,
  comments: { count: 1, hasMore: false, items: [comment] },
};
