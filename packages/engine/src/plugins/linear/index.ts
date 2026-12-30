import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import { authorizationOf } from "./api.ts";
import {
  apiHost,
  callLinear,
  isRecord,
  keyOf,
  listNodes,
  maxListResults,
  recordOf,
  stringOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  archiveModes,
  choices,
  cycles,
  dueDateOf,
  estimateOf,
  healthOf,
  isBlank,
  isClearing,
  isUuid,
  issueOrders,
  issueRefOf,
  issueStates,
  jsonRecordOf,
  limitOf,
  namesOf,
  optionalText,
  priorityOf,
  requiredText,
  timeOf,
  urlOf,
} from "./input.ts";
import {
  archivedOutput,
  commentOutput,
  commentsOutput,
  eventOutput,
  graphqlOutput,
  issueOutput,
  issuesOutput,
  labelsOutput,
  linkOutput,
  projectUpdateOutput,
  projectsOutput,
  teamsOutput,
  usersOutput,
} from "./outputs.ts";
import { lookup, projectFilterOf, teamFilterOf, userFilterOf } from "./resolve.ts";
import type { Call } from "./resolve.ts";
import { linearSamples } from "./samples.ts";
import { linearSetup } from "./setup.ts";
import {
  attachmentOf,
  commentFields,
  commentOf,
  issueFields,
  labelOf,
  pageInfoFields,
  projectFields,
  projectOf,
  projectUpdateOf,
  requireIssue,
  teamOf,
  userOf,
} from "./shape.ts";
import {
  eventPayloadOf,
  eventPresets,
  isStale,
  isWanted,
  rejectionOf,
  resourceTypesOf,
  webhookSecretOf,
} from "./webhook.ts";

const defaultLimit = 50;

const webhookLabel = "ChainOS";

const issueChangeFields = [
  "title",
  "description",
  "status",
  "assignee",
  "priority",
  "addLabels",
  "removeLabels",
  "project",
  "dueDate",
  "estimate",
];

const cycleFilters: Record<Exclude<(typeof cycles)[number], "any">, JsonRecord> = {
  current: { isActive: { eq: true } },
  next: { isNext: { eq: true } },
  previous: { isPrevious: { eq: true } },
  none: { null: true },
};

const issueField: FieldSpec = {
  kind: "text",
  name: "issue",
  label: "Issue",
  placeholder: "ENG-123",
  help: "The identifier of the issue, such as ENG-123, its link or its ID. Text that holds an identifier, such as a branch name, works too.",
};

const teamField: FieldSpec = {
  kind: "text",
  name: "team",
  label: "Team",
  placeholder: "ENG",
  help: "The key of the team, such as ENG, its name or its ID.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const limitConfig = z.json().default(String(defaultLimit));

const issueDocs =
  "{ id, identifier, number, title, description, url, branchName, priority, priorityLabel, estimate, dueDate, status, team, assignee, creator, project, cycle, parentId, labels, createdAt, updatedAt, startedAt, completedAt, canceledAt, archivedAt }. identifier is the short name such as ENG-123. status is { id, name, type }, where type is triage, backlog, unstarted, started, completed or canceled. team is { id, key, name }. assignee and creator are { id, name, email } or null. project is { id, name } or null and cycle is { id, number, name } or null. labels is a list of label names. priority is 0 for none, 1 for urgent, 2 for high, 3 for medium and 4 for low, and priorityLabel says it in words. description is Markdown.";

const commentDocs =
  "{ id, body, url, parentId, user, issue, createdAt, updatedAt }. body is Markdown. user is { id, name, email } or null. issue is { id, identifier, title, url }. parentId is the comment this one replies to, or null.";

const listDocs = "{ count, hasMore, items }.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireIssueField(config: Record<string, JsonValue>) {
  return isBlank(config.issue) ? "Enter an issue." : null;
}

function wantedText(value: JsonValue | undefined) {
  return isClearing(value) ? null : optionalText(value);
}

function issueFilterOf(config: {
  team: JsonValue;
  state: (typeof issueStates)[number];
  status: JsonValue;
  assignee: JsonValue;
  labels: JsonValue;
  project: JsonValue;
  priority: JsonValue;
  cycle: (typeof cycles)[number];
  search: JsonValue;
  createdAfter: JsonValue;
  updatedAfter: JsonValue;
  filter: JsonValue;
}): JsonRecord {
  const parts: JsonRecord[] = [];
  const team = optionalText(config.team);
  const status = optionalText(config.status);
  const assignee = optionalText(config.assignee);
  const project = optionalText(config.project);
  const priority = priorityOf(config.priority);
  const search = optionalText(config.search);
  const createdAfter = timeOf(config.createdAfter, "Created after");
  const updatedAfter = timeOf(config.updatedAfter, "Updated after");
  const extra = jsonRecordOf(config.filter, "Filter (JSON)");
  if (team) parts.push({ team: teamFilterOf(team) });
  if (config.state === "open") {
    parts.push({ state: { type: { nin: ["completed", "canceled"] } } });
  } else if (config.state !== "any") {
    parts.push({ state: { type: { eq: config.state } } });
  }
  if (status) {
    parts.push({
      state: isUuid(status) ? { id: { eq: status } } : { name: { eqIgnoreCase: status } },
    });
  }
  if (assignee) {
    parts.push({ assignee: isClearing(assignee) ? { null: true } : userFilterOf(assignee) });
  }
  for (const label of namesOf(config.labels)) {
    parts.push({
      labels: { some: isUuid(label) ? { id: { eq: label } } : { name: { eqIgnoreCase: label } } },
    });
  }
  if (project) parts.push({ project: projectFilterOf(project) });
  if (priority !== null) parts.push({ priority: { eq: priority } });
  if (config.cycle !== "any") parts.push({ cycle: cycleFilters[config.cycle] });
  if (search) {
    parts.push({
      or: [
        { title: { containsIgnoreCase: search } },
        { description: { containsIgnoreCase: search } },
      ],
    });
  }
  if (createdAfter) parts.push({ createdAt: { gte: createdAfter } });
  if (updatedAfter) parts.push({ updatedAt: { gte: updatedAfter } });
  if (extra) parts.push(extra);
  return parts.length > 0 ? { and: parts } : {};
}

async function teamIdOfIssue(call: Call, issue: string) {
  const data = await callLinear({
    http: call.http,
    values: call.installed,
    missing: "that issue",
    query: "query IssueTeam($id: String!) { issue(id: $id) { id team { id } } }",
    variables: { id: issue },
  });
  const teamId = stringOf(recordOf(recordOf(data.issue)?.team)?.id);
  if (!teamId) throw new Error("Linear did not return the team of the issue.");
  return teamId;
}

export const linearPlugin = definePlugin({
  id: "linear",
  name: "Linear",
  description: "Start workflows from issue changes, and create, update and search issues.",
  icon: "ClipboardText",
  hosts: [apiHost],
  installs: {
    key: {
      httpAuth: ({ values }) => ({ headers: authorizationOf(values) }),
      label: "Linear workspace",
      description: "Read and change issues, comments and projects, and react to changes.",
      setupGuide: "/plugins/linear/#set-up",
      setup: linearSetup,
      fields: [
        {
          kind: "secret",
          name: "apiKey",
          label: "API key",
          placeholder: "lin_api_...",
        },
      ],
      test: async ({ values, http }) => {
        const data = await callLinear({
          http,
          values,
          query: "query Me { viewer { name email } organization { name } }",
        });
        const viewer = recordOf(data.viewer);
        const name = stringOf(viewer?.name) ?? stringOf(viewer?.email);
        const workspace = stringOf(recordOf(data.organization)?.name);
        if (!name) return "Connected to Linear.";
        return workspace
          ? `Connected to Linear as ${name} in ${workspace}.`
          : `Connected to Linear as ${name}.`;
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Linear Event",
      description:
        "Start the workflow when an issue is created, changes status, is assigned or gets a comment.",
      keyPrefix: "linear_event",
      install: "key",
      docs: {
        result: `{ id, event, action, actor, url, createdAt, issue, comment, changed, previous, data, payload }. event is what the event is about, such as Issue, Comment, Project or ProjectUpdate, and action is create, update or remove. actor is { id, name, email, type } for who made the change. issue is set for issue and SLA events and is ${issueDocs} comment is set for comment events and is ${commentDocs} changed lists the fields an update changed, such as stateId, assigneeId or priority, and previous holds their old values. data is what changed as Linear sent it, which is where project and other events keep their fields. payload is the full Linear payload. Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the Linear workspace and turning it off removes it, so the API key must belong to a workspace admin and have the Admin permission. Linear can deliver an event twice, so use id to skip repeats. A workflow that changes the issue that started it can start itself again, so pick a narrow event such as Issue created. After replacing the API key, turn the workflow off and on again.`,
      },
      output: eventOutput,
      sample: linearSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("issue_created"),
        customEvents: z.json().default(""),
        team: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Event",
          options: [
            { value: "issue_created", label: "Issue created" },
            { value: "issue_status_changed", label: "Issue status changed" },
            { value: "issue_completed", label: "Issue completed" },
            { value: "issue_assigned", label: "Issue assigned" },
            { value: "issue_updated", label: "Issue updated" },
            { value: "issue_removed", label: "Issue removed" },
            { value: "issue_any", label: "Any issue event" },
            { value: "comment_created", label: "Comment added to an issue" },
            { value: "project_update", label: "Project update posted" },
            { value: "project_any", label: "Project created or changed" },
            { value: "sla", label: "Issue SLA set, at risk or breached" },
            { value: "all", label: "Issues, comments, projects and cycles" },
            { value: "custom", label: "A list of event types" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "Issue\nIssueLabel",
          help: "One Linear webhook type per line, such as Issue, Comment, IssueLabel, Cycle, Document, Reaction or Customer.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          ...teamField,
          help: "Optional. Only events of this team. Leave empty for every public team.",
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event type."
          : null,
      method: () => "POST",
      parse: async ({ request, config, installed, state }) => {
        const secret = savedSecretOf(state) ?? (await webhookSecretOf(keyOf(installed)));
        const rejection = await rejectionOf(request, secret);
        if (rejection) return answerOf(401, { error: rejection });
        if (isStale(request.body)) {
          return answerOf(401, { error: "The Linear request is too old or from the future." });
        }
        if (!isWanted(config.events, request.body)) return answerOf(200, { skipped: true });
        return { payload: eventPayloadOf(request.body, request.headers) };
      },
      enable: async ({ config, installed, http, webhookUrl }) => {
        const team = optionalText(config.team);
        const { teamId } = await lookup({ http, installed }, { team });
        const secret = newWebhookSecret();
        const data = await callLinear({
          http,
          values: installed,
          needsAdmin: true,
          query:
            "mutation WebhookCreate($input: WebhookCreateInput!) { webhookCreate(input: $input) { success webhook { id } } }",
          variables: {
            input: {
              url: webhookUrl,
              label: webhookLabel,
              resourceTypes: resourceTypesOf(config.events, config.customEvents),
              secret,
              ...(teamId ? { teamId } : { allPublicTeams: true }),
            },
          },
        });
        const webhookId = stringOf(recordOf(recordOf(data.webhookCreate)?.webhook)?.id);
        if (!webhookId) throw new Error("Linear did not return the ID of the new webhook.");
        return { webhookId, secret };
      },
      disable: async ({ installed, http, state }) => {
        const webhookId = isRecord(state) ? stringOf(state.webhookId) : null;
        if (!webhookId) return;
        await callLinear({
          http,
          values: installed,
          needsAdmin: true,
          allowMissing: true,
          query: "mutation WebhookDelete($id: String!) { webhookDelete(id: $id) { success } }",
          variables: { id: webhookId },
        });
      },
    },
  },
  actions: {
    create_issue: {
      label: "Create Issue",
      description: "Create an issue in a team, with a status, an assignee, labels and more.",
      keyPrefix: "new_issue",
      install: "key",
      docs: {
        result: `The new issue: ${issueDocs} Status, Assignee, Labels and Project take names, so no IDs are needed. An issue without a status starts in the team's default one.`,
      },
      output: issueOutput,
      sample: linearSamples.issue,
      config: z.object({
        team: z.json().default(""),
        title: z.json().default(""),
        description: z.json().default(""),
        status: z.json().default(""),
        assignee: z.json().default(""),
        priority: z.json().default(""),
        labels: z.json().default(""),
        project: z.json().default(""),
        dueDate: z.json().default(""),
        estimate: z.json().default(""),
        parent: z.json().default(""),
      }),
      fields: [
        teamField,
        { kind: "text", name: "title", label: "Title", placeholder: "Login fails on Safari" },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 5,
          help: "Optional. Markdown. The link of a person or an issue becomes a mention.",
        },
        {
          kind: "text",
          name: "status",
          label: "Status",
          placeholder: "Todo",
          help: "Optional. The name of a status of the team. Leave empty for the team's default.",
        },
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "jane@example.com",
          help: "Optional. An email address, a full name, me or a user ID.",
        },
        {
          kind: "text",
          name: "priority",
          label: "Priority",
          placeholder: "High",
          help: "Optional. Urgent, High, Medium, Low or None.",
        },
        {
          kind: "textarea",
          name: "labels",
          label: "Labels",
          rows: 2,
          placeholder: "Bug",
          help: "Optional. One label name per line, or a list.",
        },
        {
          kind: "text",
          name: "project",
          label: "Project",
          help: "Optional. The name or the ID of a project the team is part of.",
        },
        {
          kind: "text",
          name: "dueDate",
          label: "Due date",
          placeholder: "2026-12-31",
          help: "Optional.",
        },
        {
          kind: "text",
          name: "estimate",
          label: "Estimate",
          help: "Optional. A whole number on the team's estimate scale.",
        },
        {
          kind: "text",
          name: "parent",
          label: "Parent issue",
          placeholder: "ENG-100",
          help: "Optional. Makes the new issue a sub-issue of this one.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.team)) return "Enter a team.";
        return isBlank(config.title) ? "Enter a title." : null;
      },
      run: async ({ config, installed, http }) => {
        const team = requiredText(config.team, "a team");
        const title = requiredText(config.title, "a title");
        const description = optionalText(config.description);
        const priority = priorityOf(config.priority);
        const dueDate = dueDateOf(config.dueDate);
        const estimate = estimateOf(config.estimate);
        const parentId = isBlank(config.parent) ? null : issueRefOf(config.parent);
        const found = await lookup(
          { http, installed },
          {
            team,
            status: optionalText(config.status),
            assignee: wantedText(config.assignee),
            labels: namesOf(config.labels),
            project: wantedText(config.project),
          },
        );
        const data = await callLinear({
          http,
          values: installed,
          query: `mutation IssueCreate($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { ${issueFields} } } }`,
          variables: {
            input: {
              teamId: found.teamId,
              title,
              ...(description ? { description } : {}),
              ...(found.stateId ? { stateId: found.stateId } : {}),
              ...(found.assigneeId ? { assigneeId: found.assigneeId } : {}),
              ...(priority === null ? {} : { priority }),
              ...(found.labelIds.length > 0 ? { labelIds: found.labelIds } : {}),
              ...(found.projectId ? { projectId: found.projectId } : {}),
              ...(dueDate ? { dueDate } : {}),
              ...(estimate === null ? {} : { estimate }),
              ...(parentId ? { parentId } : {}),
            },
          },
        });
        return { output: requireIssue(recordOf(data.issueCreate)?.issue) };
      },
    },
    update_issue: {
      label: "Update Issue",
      description: "Change the status, assignee, priority, labels or text of an issue.",
      keyPrefix: "updated_issue",
      install: "key",
      docs: {
        result: `The issue after the change: ${issueDocs} Only the fields that are filled in change. Enter none in Assignee, Project or Due date to clear it.`,
      },
      output: issueOutput,
      sample: linearSamples.issue,
      config: z.object({
        issue: z.json().default(""),
        title: z.json().default(""),
        description: z.json().default(""),
        status: z.json().default(""),
        assignee: z.json().default(""),
        priority: z.json().default(""),
        addLabels: z.json().default(""),
        removeLabels: z.json().default(""),
        project: z.json().default(""),
        dueDate: z.json().default(""),
        estimate: z.json().default(""),
      }),
      fields: [
        issueField,
        {
          kind: "text",
          name: "title",
          label: "Title",
          help: "Optional. Leave empty to keep the title.",
        },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 5,
          help: "Optional. Markdown. Replaces the whole description.",
        },
        {
          kind: "text",
          name: "status",
          label: "Status",
          placeholder: "In Progress",
          help: "Optional. The name of a status of the issue's team.",
        },
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "jane@example.com",
          help: "Optional. An email address, a full name, me or a user ID. Enter none to unassign.",
        },
        {
          kind: "text",
          name: "priority",
          label: "Priority",
          placeholder: "High",
          help: "Optional. Urgent, High, Medium, Low or None.",
        },
        {
          kind: "textarea",
          name: "addLabels",
          label: "Add labels",
          rows: 2,
          placeholder: "Bug",
          help: "Optional. One label name per line, or a list. The other labels stay.",
        },
        {
          kind: "textarea",
          name: "removeLabels",
          label: "Remove labels",
          rows: 2,
          placeholder: "Needs triage",
          help: "Optional. One label name per line, or a list.",
        },
        {
          kind: "text",
          name: "project",
          label: "Project",
          help: "Optional. The name or the ID of a project. Enter none to take the issue out of its project.",
        },
        {
          kind: "text",
          name: "dueDate",
          label: "Due date",
          placeholder: "2026-12-31",
          help: "Optional. Enter none to clear it.",
        },
        {
          kind: "text",
          name: "estimate",
          label: "Estimate",
          help: "Optional. A whole number on the team's estimate scale.",
        },
      ],
      validate: (config) => {
        const missing = requireIssueField(config);
        if (missing) return missing;
        return issueChangeFields.every((field) => isBlank(config[field]))
          ? "Fill in at least one field to change."
          : null;
      },
      run: async ({ config, installed, http }) => {
        const call = { http, installed };
        const issue = issueRefOf(config.issue);
        const title = optionalText(config.title);
        const description = optionalText(config.description);
        const status = optionalText(config.status);
        const priority = priorityOf(config.priority);
        const estimate = estimateOf(config.estimate);
        const dueDate = isClearing(config.dueDate) ? null : dueDateOf(config.dueDate);
        const added = namesOf(config.addLabels);
        const removed = namesOf(config.removeLabels);
        const labels = [...added, ...removed];
        const needsTeam = (status !== null && !isUuid(status)) || labels.some((id) => !isUuid(id));
        const found = await lookup(call, {
          team: needsTeam ? await teamIdOfIssue(call, issue) : null,
          status,
          assignee: wantedText(config.assignee),
          labels,
          project: wantedText(config.project),
        });
        const input: JsonRecord = {
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(found.stateId ? { stateId: found.stateId } : {}),
          ...(isClearing(config.assignee) ? { assigneeId: null } : {}),
          ...(found.assigneeId ? { assigneeId: found.assigneeId } : {}),
          ...(priority === null ? {} : { priority }),
          ...(added.length > 0 ? { addedLabelIds: found.labelIds.slice(0, added.length) } : {}),
          ...(removed.length > 0 ? { removedLabelIds: found.labelIds.slice(added.length) } : {}),
          ...(isClearing(config.project) ? { projectId: null } : {}),
          ...(found.projectId ? { projectId: found.projectId } : {}),
          ...(isBlank(config.dueDate) ? {} : { dueDate }),
          ...(estimate === null ? {} : { estimate }),
        };
        if (Object.keys(input).length === 0) {
          throw new Error("Fill in at least one field to change.");
        }
        const data = await callLinear({
          http,
          values: installed,
          missing: "that issue",
          query: `mutation IssueUpdate($id: String!, $input: IssueUpdateInput!) { issueUpdate(id: $id, input: $input) { success issue { ${issueFields} } } }`,
          variables: { id: issue, input },
        });
        return { output: requireIssue(recordOf(data.issueUpdate)?.issue) };
      },
    },
    get_issue: {
      label: "Get Issue",
      description: "Read one issue by its identifier, its link or a branch name.",
      keyPrefix: "issue",
      install: "key",
      docs: { result: issueDocs },
      output: issueOutput,
      sample: linearSamples.issue,
      config: z.object({ issue: z.json().default("") }),
      fields: [issueField],
      validate: requireIssueField,
      run: async ({ config, installed, http }) => {
        const data = await callLinear({
          http,
          values: installed,
          missing: "that issue",
          query: `query Issue($id: String!) { issue(id: $id) { ${issueFields} } }`,
          variables: { id: issueRefOf(config.issue) },
        });
        return { output: requireIssue(data.issue) };
      },
    },
    list_issues: {
      label: "Find Issues",
      description: "Search issues by team, status, assignee, label, project, cycle or text.",
      keyPrefix: "issues",
      install: "key",
      docs: {
        result: `${listDocs} Each item is ${issueDocs} Every filter that is filled in must match. Created after and Updated after take a date, or a duration such as -P7D for the last seven days. Filter (JSON) takes a Linear issue filter for anything the fields do not cover, such as { "dueDate": { "lt": "P1W" } } for issues due within a week.`,
      },
      output: issuesOutput,
      sample: linearSamples.issues,
      config: z.object({
        team: z.json().default(""),
        state: z.enum(issueStates).default("any"),
        status: z.json().default(""),
        assignee: z.json().default(""),
        labels: z.json().default(""),
        project: z.json().default(""),
        priority: z.json().default(""),
        cycle: z.enum(cycles).default("any"),
        search: z.json().default(""),
        createdAfter: z.json().default(""),
        updatedAfter: z.json().default(""),
        filter: z.json().default(""),
        order: z.enum(issueOrders).default("updated"),
        limit: limitConfig,
      }),
      fields: [
        { ...teamField, help: "Optional. The key of the team, such as ENG, its name or its ID." },
        {
          kind: "select",
          name: "state",
          label: "State",
          options: [
            { value: "any", label: "Any state" },
            { value: "open", label: "Open (not completed or canceled)" },
            { value: "triage", label: "Triage" },
            { value: "backlog", label: "Backlog" },
            { value: "unstarted", label: "Todo" },
            { value: "started", label: "In progress" },
            { value: "completed", label: "Completed" },
            { value: "canceled", label: "Canceled" },
          ],
        },
        {
          kind: "text",
          name: "status",
          label: "Status",
          placeholder: "In Review",
          help: "Optional. Only issues in the status with this name.",
        },
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "jane@example.com",
          help: "Optional. An email address, a full name, me or a user ID. Enter none for unassigned issues.",
        },
        {
          kind: "textarea",
          name: "labels",
          label: "Labels",
          rows: 2,
          placeholder: "Bug",
          help: "Optional. One label name per line. Only issues that have all of them.",
        },
        {
          kind: "text",
          name: "project",
          label: "Project",
          help: "Optional. The name or the ID of a project.",
        },
        {
          kind: "text",
          name: "priority",
          label: "Priority",
          help: "Optional. Urgent, High, Medium, Low or None.",
        },
        {
          kind: "select",
          name: "cycle",
          label: "Cycle",
          options: [
            { value: "any", label: "Any cycle" },
            { value: "current", label: "The current cycle" },
            { value: "next", label: "The next cycle" },
            { value: "previous", label: "The previous cycle" },
            { value: "none", label: "No cycle" },
          ],
        },
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "{{ trigger.body.email }}",
          help: "Optional. Only issues with this text in the title or the description.",
        },
        {
          kind: "text",
          name: "createdAfter",
          label: "Created after",
          placeholder: "-P1D",
          help: "Optional. A date, or a duration such as -P1D for the last day.",
        },
        {
          kind: "text",
          name: "updatedAfter",
          label: "Updated after",
          placeholder: "-P7D",
          help: "Optional. A date, or a duration such as -P7D for the last seven days.",
        },
        {
          kind: "code",
          language: "json",
          name: "filter",
          label: "Filter (JSON)",
          placeholder: '{ "dueDate": { "lt": "P1W" } }',
          help: "Optional. A Linear issue filter that must match as well.",
        },
        {
          kind: "select",
          name: "order",
          label: "Order",
          options: [
            { value: "updated", label: "Last updated first" },
            { value: "created", label: "Newest first" },
          ],
        },
        limitField,
      ],
      run: async ({ config, installed, http }) => {
        const result = await listNodes({
          http,
          values: installed,
          max: limitOf(config.limit, defaultLimit),
          pick: (data) => data.issues,
          query: `query Issues($filter: IssueFilter, $orderBy: PaginationOrderBy, $first: Int!, $after: String) { issues(filter: $filter, orderBy: $orderBy, first: $first, after: $after) { nodes { ${issueFields} } ${pageInfoFields} } }`,
          variables: {
            filter: issueFilterOf(config),
            orderBy: config.order === "updated" ? "updatedAt" : "createdAt",
          },
        });
        const items = result.items.map((item) => requireIssue(item));
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    archive_issue: {
      label: "Archive Issue",
      description: "Archive an issue, or move it to the trash.",
      keyPrefix: "archived_issue",
      install: "key",
      docs: {
        result:
          "{ issue, isTrashed }. An archived issue leaves the lists but keeps its data. A trashed issue is deleted for good after 30 days, and can be restored in Linear until then. Sub-issues go with it.",
      },
      output: archivedOutput,
      config: z.object({
        issue: z.json().default(""),
        mode: z.enum(archiveModes).default("archive"),
      }),
      fields: [
        issueField,
        {
          kind: "select",
          name: "mode",
          label: "What to do",
          options: [
            { value: "archive", label: "Archive the issue" },
            { value: "trash", label: "Move the issue to the trash" },
          ],
        },
      ],
      validate: requireIssueField,
      run: async ({ config, installed, http }) => {
        const issue = issueRefOf(config.issue);
        const isTrashed = config.mode === "trash";
        await callLinear({
          http,
          values: installed,
          missing: "that issue",
          query: isTrashed
            ? "mutation IssueDelete($id: String!) { issueDelete(id: $id) { success } }"
            : "mutation IssueArchive($id: String!) { issueArchive(id: $id) { success } }",
          variables: { id: issue },
        });
        return { output: { issue, isTrashed } };
      },
    },
    add_comment: {
      label: "Add Comment",
      description: "Comment on an issue, or reply to a comment.",
      keyPrefix: "new_comment",
      install: "key",
      docs: {
        result: `The new comment: ${commentDocs} The comment is posted as the person the API key belongs to. The link of a person or an issue in the text becomes a mention.`,
      },
      output: commentOutput,
      sample: linearSamples.comment,
      config: z.object({
        issue: z.json().default(""),
        body: z.json().default(""),
        parentId: z.json().default(""),
      }),
      fields: [
        issueField,
        { kind: "textarea", name: "body", label: "Comment", rows: 5, help: "Markdown." },
        {
          kind: "text",
          name: "parentId",
          label: "Reply to",
          placeholder: "{{ trigger.comment.parentId ?? trigger.comment.id }}",
          help: "Optional. The ID of the first comment of a thread, to reply in that thread.",
        },
      ],
      validate: (config) =>
        requireIssueField(config) ?? (isBlank(config.body) ? "Enter a comment." : null),
      run: async ({ config, installed, http }) => {
        const parentId = optionalText(config.parentId);
        if (parentId && !isUuid(parentId)) {
          throw new Error(`${parentId} is not a comment ID. Use the id of a comment.`);
        }
        const data = await callLinear({
          http,
          values: installed,
          missing: "that issue or the comment to reply to",
          query: `mutation CommentCreate($input: CommentCreateInput!) { commentCreate(input: $input) { success comment { ${commentFields} } } }`,
          variables: {
            input: {
              issueId: issueRefOf(config.issue),
              body: requiredText(config.body, "a comment"),
              ...(parentId ? { parentId } : {}),
            },
          },
        });
        const comment = commentOf(recordOf(data.commentCreate)?.comment);
        if (!comment) throw new Error("Linear did not return the comment.");
        return { output: comment };
      },
    },
    list_comments: {
      label: "List Comments",
      description: "Read the comments of an issue, oldest first.",
      keyPrefix: "comments",
      install: "key",
      docs: { result: `${listDocs} Each item is ${commentDocs}` },
      output: commentsOutput,
      sample: linearSamples.comments,
      config: z.object({ issue: z.json().default(""), limit: limitConfig }),
      fields: [issueField, limitField],
      validate: requireIssueField,
      run: async ({ config, installed, http }) => {
        const result = await listNodes({
          http,
          values: installed,
          missing: "that issue",
          max: limitOf(config.limit, defaultLimit),
          pick: (data) => recordOf(data.issue)?.comments,
          query: `query Comments($id: String!, $first: Int!, $after: String) { issue(id: $id) { comments(first: $first, after: $after) { nodes { ${commentFields} } ${pageInfoFields} } } }`,
          variables: { id: issueRefOf(config.issue) },
        });
        const items = result.items
          .map((item) => commentOf(item))
          .filter((item) => item !== null)
          .sort((first, second) => (first.createdAt ?? "").localeCompare(second.createdAt ?? ""));
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    add_link: {
      label: "Add Link to Issue",
      description: "Attach a link to an issue, such as a pull request, a ticket or a document.",
      keyPrefix: "issue_link",
      install: "key",
      docs: {
        result:
          "{ id, title, subtitle, url, issue }. Adding the same link to the same issue again updates the link instead of adding a second one, so the title and the subtitle can carry a status that changes.",
      },
      output: linkOutput,
      config: z.object({
        issue: z.json().default(""),
        url: z.json().default(""),
        title: z.json().default(""),
        subtitle: z.json().default(""),
      }),
      fields: [
        issueField,
        { kind: "text", name: "url", label: "Link", placeholder: "https://example.com/ticket/42" },
        {
          kind: "text",
          name: "title",
          label: "Title",
          help: "Optional. Leave empty to show the link itself.",
        },
        {
          kind: "text",
          name: "subtitle",
          label: "Subtitle",
          placeholder: "Open",
          help: "Optional. A second line, such as a status.",
        },
      ],
      validate: (config) =>
        requireIssueField(config) ?? (isBlank(config.url) ? "Enter a link." : null),
      run: async ({ config, installed, http }) => {
        const issue = issueRefOf(config.issue);
        const url = urlOf(config.url);
        const subtitle = optionalText(config.subtitle);
        const data = await callLinear({
          http,
          values: installed,
          missing: "that issue",
          query:
            "mutation AttachmentCreate($input: AttachmentCreateInput!) { attachmentCreate(input: $input) { success attachment { id title subtitle url } } }",
          variables: {
            input: {
              issueId: issue,
              url,
              title: optionalText(config.title) ?? url,
              ...(subtitle ? { subtitle } : {}),
            },
          },
        });
        return {
          output: { ...attachmentOf(recordOf(data.attachmentCreate)?.attachment), issue },
        };
      },
    },
    list_projects: {
      label: "List Projects",
      description: "List the projects of the workspace, or search them by name.",
      keyPrefix: "projects",
      install: "key",
      docs: {
        result: `${listDocs} Each item is { id, name, description, url, status, statusType, health, progress, lead, startDate, targetDate }. statusType is backlog, planned, started, paused, completed or canceled. health is onTrack, atRisk or offTrack, or null before the first project update. progress runs from 0 to 1. The last changed project comes first.`,
      },
      output: projectsOutput,
      config: z.object({ search: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          help: "Optional. Only projects with this text in the name.",
        },
        limitField,
      ],
      run: async ({ config, installed, http }) => {
        const search = optionalText(config.search);
        const result = await listNodes({
          http,
          values: installed,
          max: limitOf(config.limit, defaultLimit),
          pick: (data) => data.projects,
          query: `query Projects($filter: ProjectFilter, $first: Int!, $after: String) { projects(filter: $filter, orderBy: updatedAt, first: $first, after: $after) { nodes { ${projectFields} } ${pageInfoFields} } }`,
          variables: { filter: search ? { name: { containsIgnoreCase: search } } : {} },
        });
        const items = result.items.map(projectOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    create_project_update: {
      label: "Post Project Update",
      description: "Post a status update on a project, with its health.",
      keyPrefix: "project_update",
      install: "key",
      docs: {
        result:
          "{ id, body, health, url, project, user, createdAt }. health is onTrack, atRisk or offTrack, and posting the update sets the health of the project. project is { id, name } and user is { id, name, email }.",
      },
      output: projectUpdateOutput,
      config: z.object({
        project: z.json().default(""),
        body: z.json().default(""),
        health: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "project",
          label: "Project",
          placeholder: "Mobile app",
          help: "The name or the ID of the project.",
        },
        { kind: "textarea", name: "body", label: "Update", rows: 6, help: "Markdown." },
        {
          kind: "text",
          name: "health",
          label: "Health",
          placeholder: "On track",
          help: "Optional. On track, At risk or Off track. Leave empty for On track.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.project)) return "Enter a project.";
        return isBlank(config.body) ? "Enter an update." : null;
      },
      run: async ({ config, installed, http }) => {
        const body = requiredText(config.body, "an update");
        const health = healthOf(config.health);
        const { projectId } = await lookup(
          { http, installed },
          { project: requiredText(config.project, "a project") },
        );
        const data = await callLinear({
          http,
          values: installed,
          missing: "that project",
          query: `mutation ProjectUpdateCreate($input: ProjectUpdateCreateInput!) { projectUpdateCreate(input: $input) { success projectUpdate { id body health url createdAt project { id name } user { id name email } } } }`,
          variables: { input: { projectId, body, ...(health ? { health } : {}) } },
        });
        return {
          output: projectUpdateOf(recordOf(data.projectUpdateCreate)?.projectUpdate),
        };
      },
    },
    list_teams: {
      label: "List Teams",
      description: "List the teams of the workspace with the statuses of each.",
      keyPrefix: "teams",
      install: "key",
      docs: {
        result: `${listDocs} Each item is { id, key, name, description, statuses }. key is the prefix of the team's issues, such as ENG. statuses is a list of { id, name, type } in board order, which are the names the Status fields take.`,
      },
      output: teamsOutput,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, installed, http }) => {
        const result = await listNodes({
          http,
          values: installed,
          max: limitOf(config.limit, defaultLimit),
          pick: (data) => data.teams,
          query: `query Teams($first: Int!, $after: String) { teams(first: $first, after: $after) { nodes { id key name description states(first: 50) { nodes { id name type position } } } ${pageInfoFields} } }`,
        });
        const items = result.items.map(teamOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    list_users: {
      label: "List Members",
      description: "List the people of the workspace, or search them by name or email.",
      keyPrefix: "members",
      install: "key",
      docs: {
        result: `${listDocs} Each item is { id, name, displayName, email, isActive, isAdmin, isGuest, url }. Deactivated accounts are left out unless asked for.`,
      },
      output: usersOutput,
      config: z.object({
        search: z.json().default(""),
        team: z.json().default(""),
        includeDisabled: z.enum(choices).default("no"),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          help: "Optional. Only people with this text in their name or email address.",
        },
        { ...teamField, help: "Optional. Only members of this team." },
        {
          kind: "select",
          name: "includeDisabled",
          label: "Deactivated accounts",
          options: [
            { value: "no", label: "Leave out" },
            { value: "yes", label: "Include" },
          ],
        },
        limitField,
      ],
      run: async ({ config, installed, http }) => {
        const search = optionalText(config.search);
        const team = optionalText(config.team);
        const { teamId } = await lookup({ http, installed }, { team });
        const parts: JsonRecord[] = [];
        if (search) {
          parts.push({
            or: [
              { name: { containsIgnoreCase: search } },
              { displayName: { containsIgnoreCase: search } },
              { email: { containsIgnoreCase: search } },
            ],
          });
        }
        const userFields = "id name displayName email active admin guest url";
        const result = await listNodes({
          http,
          values: installed,
          missing: "that team",
          max: limitOf(config.limit, defaultLimit),
          pick: (data) => (teamId ? recordOf(data.team)?.members : data.users),
          query: teamId
            ? `query TeamMembers($id: String!, $filter: UserFilter, $includeDisabled: Boolean, $first: Int!, $after: String) { team(id: $id) { members(filter: $filter, includeDisabled: $includeDisabled, first: $first, after: $after) { nodes { ${userFields} } ${pageInfoFields} } } }`
            : `query Users($filter: UserFilter, $includeDisabled: Boolean, $first: Int!, $after: String) { users(filter: $filter, includeDisabled: $includeDisabled, first: $first, after: $after) { nodes { ${userFields} } ${pageInfoFields} } }`,
          variables: {
            ...(teamId ? { id: teamId } : {}),
            filter: parts.length > 0 ? { and: parts } : {},
            includeDisabled: config.includeDisabled === "yes",
          },
        });
        const items = result.items.map(userOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    list_labels: {
      label: "List Labels",
      description: "List the issue labels of the workspace or of a team.",
      keyPrefix: "labels",
      install: "key",
      docs: {
        result: `${listDocs} Each item is { id, name, color, description, team, group, isGroup }. team is the key of the team that owns the label, or null for a workspace label that every team can use. group is the name of the label group it sits in. A label with isGroup true only holds other labels and cannot be put on an issue.`,
      },
      output: labelsOutput,
      config: z.object({ team: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          ...teamField,
          help: "Optional. Only the labels an issue of this team can use. Leave empty for every label.",
        },
        limitField,
      ],
      run: async ({ config, installed, http }) => {
        const team = optionalText(config.team);
        const result = await listNodes({
          http,
          values: installed,
          max: limitOf(config.limit, defaultLimit),
          pick: (data) => data.issueLabels,
          query: `query Labels($filter: IssueLabelFilter, $first: Int!, $after: String) { issueLabels(filter: $filter, first: $first, after: $after) { nodes { id name color description isGroup team { key } parent { name } } ${pageInfoFields} } }`,
          variables: {
            filter: team ? { or: [{ team: teamFilterOf(team) }, { team: { null: true } }] } : {},
          },
        });
        const items = result.items.map(labelOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    graphql: {
      label: "GraphQL Request",
      description: "Run any query or mutation of the Linear API.",
      keyPrefix: "linear",
      install: "key",
      docs: {
        result:
          "{ data }. data holds what the query asked for, as Linear returned it. Use this for anything the other nodes do not cover, such as cycles, documents, initiatives or customers. A request that Linear answers with errors fails the node.",
      },
      output: graphqlOutput,
      config: z.object({ query: z.json().default(""), variables: z.json().default("") }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "Query",
          rows: 8,
          placeholder: "query($id: String!) { issue(id: $id) { title } }",
          help: "A GraphQL query or mutation.",
        },
        {
          kind: "code",
          language: "json",
          name: "variables",
          label: "Variables (JSON)",
          placeholder: '{ "id": "ENG-123" }',
          help: "Optional. The values of the variables the query names.",
        },
      ],
      validate: (config) => (isBlank(config.query) ? "Enter a query." : null),
      run: async ({ config, installed, http }) => {
        const data = await callLinear({
          http,
          values: installed,
          query: requiredText(config.query, "a query"),
          variables: jsonRecordOf(config.variables, "Variables (JSON)") ?? {},
        });
        return { output: { data } };
      },
    },
  },
});
