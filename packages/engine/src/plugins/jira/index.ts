import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import { authorizationOf } from "./api.ts";
import {
  apiHosts,
  apiRoot,
  baseUrlOf,
  callJira,
  isRecord,
  listByOffset,
  maxListResults,
  recordOf,
  searchIssues,
  siteOf,
  stringOf,
  webhookRoot,
} from "./api.ts";
import type { Call, JsonRecord } from "./api.ts";
import { documentOf } from "./document.ts";
import {
  apiPathOf,
  choices,
  commentOrders,
  dueDateOf,
  isBlank,
  isClearing,
  isNumeric,
  issueRefOf,
  jsonRecordOf,
  jsonValueOf,
  labelsOf,
  limitOf,
  namedOf,
  namesOf,
  optionalText,
  projectRefOf,
  queryOf,
  requestMethods,
  requiredText,
} from "./input.ts";
import {
  commentOutput,
  commentsOutput,
  deletedCommentOutput,
  deletedIssueOutput,
  eventOutput,
  issueOutput,
  issuesOutput,
  projectOutput,
  projectsOutput,
  requestOutput,
  transitionsOutput,
  userOutput,
  usersOutput,
} from "./outputs.ts";
import { accountIdOf, transitionIdOf, transitionsOf } from "./resolve.ts";
import { jiraSamples } from "./samples.ts";
import { jiraSetup } from "./setup.ts";
import {
  commentOf,
  issueFieldNames,
  projectOf,
  requireIssue,
  transitionOf,
  userOf,
} from "./shape.ts";
import {
  eventPayloadOf,
  eventPresets,
  eventsOf,
  filterOf,
  isWanted,
  rejectionOf,
} from "./webhook.ts";

const defaultLimit = 50;

const webhookName = "ChainOS";

const issueChangeFields = [
  "summary",
  "description",
  "issueType",
  "assignee",
  "priority",
  "addLabels",
  "removeLabels",
  "dueDate",
  "fields",
];

const issueField: FieldSpec = {
  kind: "text",
  name: "issue",
  label: "Issue",
  placeholder: "ENG-123",
  help: "The key of the issue, such as ENG-123, its link or its ID. Text that holds a key, such as a branch name, works too.",
};

const extraFieldsField: FieldSpec = {
  kind: "textarea",
  name: "extraFields",
  label: "More fields",
  rows: 2,
  placeholder: "customfield_10016",
  help: "Optional. The IDs of other fields to read, such as custom fields, one per line. They come back under fields.",
};

const otherFieldsField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "fields",
  label: "Other fields (JSON)",
  placeholder: '{ "customfield_10016": 3 }',
  help: "Optional. Any other Jira fields to set, such as custom fields, in the form the Jira API takes them.",
};

const commentIdField: FieldSpec = {
  kind: "text",
  name: "commentId",
  label: "Comment ID",
  placeholder: "{{ trigger.comment.id }}",
  help: "The ID of the comment.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const limitConfig = z.json().default(String(defaultLimit));

const personDocs = "{ accountId, name, email }";

const issueDocs = `{ id, key, url, summary, description, type, status, priority, project, assignee, reporter, creator, labels, components, fixVersions, parentKey, dueDate, resolution, createdAt, updatedAt, resolvedAt, fields }. key is the short name such as ENG-123. type is { id, name, isSubtask }. status is { id, name, category }, where category is new for to do, indeterminate for in progress, or done. priority is { id, name } and project is { id, key, name }. assignee, reporter and creator are ${personDocs} or null, and email is only set when the person shows it. labels, components and fixVersions are lists of names. description is plain text. fields holds any other fields, such as custom fields, as Jira sent them.`;

const commentDocs = `{ id, body, url, issueKey, author, updatedBy, isInternal, createdAt, updatedAt }. body is plain text. author and updatedBy are ${personDocs} or null. isInternal is true for an internal note of a service project.`;

const userDocs =
  "{ accountId, name, email, type, isActive, timeZone, avatarUrl }. type is atlassian for a person, app for an app and customer for a customer of a service project. email is only set when the person shows it.";

const projectDocs = `{ id, key, name, description, type, style, isPrivate, lead, url, issueTypes }. type is software, service_desk or business. style is next-gen for a team-managed project and classic for a company-managed one. lead is ${personDocs} or null.`;

const listDocs = "{ count, hasMore, items }.";

const textDocs =
  "Text becomes one paragraph for each block of lines. For headings, lists, links and mentions, enter an Atlassian Document as JSON instead.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireIssueField(config: Record<string, JsonValue>) {
  return isBlank(config.issue) ? "Enter an issue." : null;
}

function issuePathOf(issue: string) {
  return `${apiRoot}/issue/${encodeURIComponent(issue)}`;
}

function issueFieldsOf(extraFields: JsonValue | undefined) {
  return [...new Set([...issueFieldNames, ...namesOf(extraFields)])];
}

function issueRefFieldOf(issue: string): JsonRecord {
  return isNumeric(issue) ? { id: issue } : { key: issue };
}

async function readIssue(call: Call, issue: string, extraFields?: JsonValue) {
  const body = await callJira({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    missing: "that issue",
    path: issuePathOf(issue),
    query: { fields: issueFieldsOf(extraFields).join(",") },
  });
  return requireIssue(body, baseUrlOf(call.installed));
}

async function assigneeOf(call: Call, value: JsonValue | undefined) {
  const person = optionalText(value);
  if (!person || isClearing(person)) return null;
  return accountIdOf(call, person);
}

function requireComment(value: JsonValue, issue: string, call: Call) {
  const comment = commentOf(value, issue, baseUrlOf(call.installed));
  if (!comment?.id) throw new Error("Jira did not return the comment.");
  return comment;
}

export const jiraPlugin = definePlugin({
  id: "jira",
  name: "Jira",
  description:
    "Start workflows from issue changes, and create, update, move and search issues in Jira Cloud.",
  icon: "ClipboardText",
  hosts: apiHosts,
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: authorizationOf(values), hosts: [siteOf(values)] }),
      label: "Jira site",
      description: "Read and change issues, comments and projects, and react to changes.",
      setupGuide: "/plugins/jira/#set-up",
      setup: jiraSetup,
      fields: [
        {
          kind: "text",
          name: "site",
          label: "Site address",
          placeholder: "acme.atlassian.net",
          help: "The address you open Jira at.",
        },
        {
          kind: "text",
          name: "email",
          label: "Email address",
          placeholder: "jane@example.com",
          help: "The email address of the Atlassian account that owns the token.",
        },
        { kind: "secret", name: "apiToken", label: "API token" },
      ],
      test: async ({ values, http, signal }) => {
        const me = await callJira({ http, values, signal, path: `${apiRoot}/myself` });
        const name = stringOf(recordOf(me)?.displayName) ?? stringOf(recordOf(me)?.emailAddress);
        const site = siteOf(values);
        return name ? `Connected to ${site} as ${name}.` : `Connected to ${site}.`;
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Jira Event",
      description:
        "Start the workflow when an issue is created, changes, is assigned or deleted, or gets a comment.",
      keyPrefix: "jira_event",
      install: "token",
      docs: {
        result: `{ id, event, action, type, actor, issue, comment, changed, changes, createdAt, payload }. event is the Jira webhook event, such as jira:issue_created, jira:issue_updated or comment_created, and action is created, updated or deleted. actor is ${personDocs} for who made the change. issue is ${issueDocs} For comment events Jira sends only part of the issue, so read it with Get Issue when you need the rest. comment is set for comment events and is ${commentDocs} changed lists the fields an update changed, such as status, assignee or priority, and changes holds { field, from, fromText, to, toText } for each of them. payload is the full Jira payload. Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the Jira site and turning it off removes it, so the account of the API token must be a Jira admin. Jira retries a delivery that fails, and a retry with the same id starts no second run. A workflow that changes the issue that started it can start itself again, so pick a narrow event such as Issue created. After replacing the API token, turn the workflow off and on again.`,
      },
      output: eventOutput,
      sample: jiraSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("issue_created"),
        projects: z.json().default(""),
        jql: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Event",
          options: [
            { value: "issue_created", label: "Issue created" },
            { value: "issue_updated", label: "Issue updated" },
            { value: "issue_status_changed", label: "Issue status changed" },
            { value: "issue_assigned", label: "Issue assigned" },
            { value: "issue_deleted", label: "Issue deleted" },
            { value: "issue_any", label: "Any issue event" },
            { value: "comment_created", label: "Comment added to an issue" },
            { value: "comment_updated", label: "Comment updated" },
            { value: "comment_deleted", label: "Comment deleted" },
            { value: "all", label: "Any issue or comment event" },
          ],
        },
        {
          kind: "textarea",
          name: "projects",
          label: "Projects",
          rows: 2,
          placeholder: "ENG",
          help: "Optional. One project key per line. Leave empty for every project.",
        },
        {
          kind: "text",
          name: "jql",
          label: "Filter (JQL)",
          placeholder: "issuetype = Bug AND priority = High",
          help: "Optional. Only issues that match this JQL start the workflow.",
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, state }) => {
        const rejection = await rejectionOf(request, savedSecretOf(state));
        if (rejection) return answerOf(401, { error: rejection });
        if (!isWanted(config.events, request.body)) return answerOf(200, { skipped: true });
        const dedupeKey = request.headers["x-atlassian-webhook-identifier"];
        return {
          payload: eventPayloadOf(request.body, request.headers),
          ...(dedupeKey ? { dedupeKey } : {}),
        };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const secret = newWebhookSecret();
        const jql = filterOf(config.projects, config.jql);
        const created = await callJira({
          http,
          values: installed,
          signal,
          needsAdmin: true,
          method: "POST",
          path: webhookRoot,
          json: {
            name: webhookName,
            url: webhookUrl,
            events: eventsOf(config.events),
            filters: { "issue-related-events-section": jql },
            excludeBody: false,
            secret,
          },
        });
        const webhookId = stringOf(recordOf(created)?.self)?.split("/").filter(Boolean).pop();
        if (!webhookId || !isNumeric(webhookId)) {
          throw new Error("Jira did not return the ID of the new webhook.");
        }
        return { webhookId, secret };
      },
      disable: async ({ installed, http, signal, state }) => {
        const webhookId = isRecord(state) ? stringOf(state.webhookId) : null;
        if (!webhookId || !isNumeric(webhookId)) return;
        await callJira({
          http,
          values: installed,
          signal,
          needsAdmin: true,
          allowMissing: true,
          method: "DELETE",
          path: `${webhookRoot}/${webhookId}`,
        });
      },
    },
  },
  actions: {
    create_issue: {
      label: "Create Issue",
      description: "Create an issue in a project, with a type, an assignee, labels and more.",
      keyPrefix: "new_issue",
      install: "token",
      docs: {
        result: `The new issue: ${issueDocs} Issue type, Priority and Components take names, so no IDs are needed. ${textDocs} A project can require more fields than these, which go in Other fields (JSON).`,
      },
      output: issueOutput,
      sample: jiraSamples.issue,
      config: z.object({
        project: z.json().default(""),
        issueType: z.json().default("Task"),
        summary: z.json().default(""),
        description: z.json().default(""),
        assignee: z.json().default(""),
        priority: z.json().default(""),
        labels: z.json().default(""),
        components: z.json().default(""),
        parent: z.json().default(""),
        dueDate: z.json().default(""),
        fields: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "project",
          label: "Project",
          placeholder: "ENG",
          help: "The key of the project, such as ENG, or its ID.",
        },
        {
          kind: "text",
          name: "issueType",
          label: "Issue type",
          placeholder: "Task",
          help: "The name of an issue type of the project, such as Task, Bug, Story or Epic, or its ID.",
        },
        { kind: "text", name: "summary", label: "Summary", placeholder: "Login fails on Safari" },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 5,
          help: "Optional. Plain text, or an Atlassian Document as JSON.",
        },
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "jane@example.com",
          help: "Optional. A full name, an email address, me or an account ID.",
        },
        {
          kind: "text",
          name: "priority",
          label: "Priority",
          placeholder: "High",
          help: "Optional. The name of a priority, such as Highest, High, Medium, Low or Lowest.",
        },
        {
          kind: "textarea",
          name: "labels",
          label: "Labels",
          rows: 2,
          placeholder: "bug",
          help: "Optional. One label per line, or a list. A label cannot contain spaces.",
        },
        {
          kind: "textarea",
          name: "components",
          label: "Components",
          rows: 2,
          help: "Optional. One component name per line, or a list.",
        },
        {
          kind: "text",
          name: "parent",
          label: "Parent issue",
          placeholder: "ENG-100",
          help: "Optional. The epic or the parent issue. A sub-task needs one.",
        },
        {
          kind: "text",
          name: "dueDate",
          label: "Due date",
          placeholder: "2026-12-31",
          help: "Optional.",
        },
        otherFieldsField,
      ],
      validate: (config) => {
        if (isBlank(config.project)) return "Enter a project.";
        return isBlank(config.summary) ? "Enter a summary." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const project = projectRefOf(config.project);
        const summary = requiredText(config.summary, "a summary");
        const priority = optionalText(config.priority);
        const labels = labelsOf(config.labels);
        const components = namesOf(config.components);
        const dueDate = dueDateOf(config.dueDate);
        const parent = isBlank(config.parent) ? null : issueRefOf(config.parent);
        const other = jsonRecordOf(config.fields, "Other fields (JSON)");
        const assigneeId = await assigneeOf(call, config.assignee);
        const created = await callJira({
          http,
          values: installed,
          signal,
          missing: "that project",
          method: "POST",
          path: `${apiRoot}/issue`,
          json: {
            fields: {
              ...other,
              project: issueRefFieldOf(project),
              issuetype: namedOf(optionalText(config.issueType) ?? "Task"),
              summary,
              ...(isBlank(config.description)
                ? {}
                : { description: documentOf(config.description) }),
              ...(assigneeId ? { assignee: { accountId: assigneeId } } : {}),
              ...(priority ? { priority: namedOf(priority) } : {}),
              ...(labels.length > 0 ? { labels } : {}),
              ...(components.length > 0 ? { components: components.map(namedOf) } : {}),
              ...(parent ? { parent: issueRefFieldOf(parent) } : {}),
              ...(dueDate ? { duedate: dueDate } : {}),
            },
          },
        });
        const key = stringOf(recordOf(created)?.key);
        if (!key) throw new Error("Jira did not return the key of the new issue.");
        return { output: await readIssue(call, key, Object.keys(other ?? {})) };
      },
    },
    get_issue: {
      label: "Get Issue",
      description: "Read one issue by its key, its link or a branch name.",
      keyPrefix: "issue",
      install: "token",
      docs: { result: issueDocs },
      output: issueOutput,
      sample: jiraSamples.issue,
      config: z.object({ issue: z.json().default(""), extraFields: z.json().default("") }),
      fields: [issueField, extraFieldsField],
      validate: requireIssueField,
      run: async ({ config, installed, http, signal }) => ({
        output: await readIssue(
          { http, installed, signal },
          issueRefOf(config.issue),
          config.extraFields,
        ),
      }),
    },
    update_issue: {
      label: "Update Issue",
      description: "Change the summary, description, assignee, priority, labels or other fields.",
      keyPrefix: "updated_issue",
      install: "token",
      docs: {
        result: `The issue after the change: ${issueDocs} Only the fields that are filled in change. Enter none in Assignee or Due date to clear it. To change the status, use Transition Issue. ${textDocs}`,
      },
      output: issueOutput,
      sample: jiraSamples.issue,
      config: z.object({
        issue: z.json().default(""),
        summary: z.json().default(""),
        description: z.json().default(""),
        issueType: z.json().default(""),
        assignee: z.json().default(""),
        priority: z.json().default(""),
        addLabels: z.json().default(""),
        removeLabels: z.json().default(""),
        dueDate: z.json().default(""),
        fields: z.json().default(""),
        notify: z.enum(choices).default("yes"),
      }),
      fields: [
        issueField,
        {
          kind: "text",
          name: "summary",
          label: "Summary",
          help: "Optional. Leave empty to keep the summary.",
        },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 5,
          help: "Optional. Replaces the whole description. Plain text, or an Atlassian Document as JSON.",
        },
        {
          kind: "text",
          name: "issueType",
          label: "Issue type",
          help: "Optional. The name or the ID of another issue type of the project.",
        },
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "jane@example.com",
          help: "Optional. A full name, an email address, me or an account ID. Enter none to unassign.",
        },
        {
          kind: "text",
          name: "priority",
          label: "Priority",
          placeholder: "High",
          help: "Optional. The name of a priority.",
        },
        {
          kind: "textarea",
          name: "addLabels",
          label: "Add labels",
          rows: 2,
          placeholder: "bug",
          help: "Optional. One label per line, or a list. The other labels stay.",
        },
        {
          kind: "textarea",
          name: "removeLabels",
          label: "Remove labels",
          rows: 2,
          placeholder: "needs-triage",
          help: "Optional. One label per line, or a list.",
        },
        {
          kind: "text",
          name: "dueDate",
          label: "Due date",
          placeholder: "2026-12-31",
          help: "Optional. Enter none to clear it.",
        },
        otherFieldsField,
        {
          kind: "select",
          name: "notify",
          label: "Email watchers",
          options: [
            { value: "yes", label: "Yes, as Jira normally does" },
            { value: "no", label: "No (needs a Jira or project admin)" },
          ],
        },
      ],
      validate: (config) => {
        const missing = requireIssueField(config);
        if (missing) return missing;
        return issueChangeFields.every((field) => isBlank(config[field]))
          ? "Fill in at least one field to change."
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const issue = issueRefOf(config.issue);
        const summary = optionalText(config.summary);
        const issueType = optionalText(config.issueType);
        const priority = optionalText(config.priority);
        const added = labelsOf(config.addLabels);
        const removed = labelsOf(config.removeLabels);
        const other = jsonRecordOf(config.fields, "Other fields (JSON)");
        const assigneeId = await assigneeOf(call, config.assignee);
        const fields: JsonRecord = {
          ...other,
          ...(summary ? { summary } : {}),
          ...(isBlank(config.description) ? {} : { description: documentOf(config.description) }),
          ...(issueType ? { issuetype: namedOf(issueType) } : {}),
          ...(isClearing(config.assignee) ? { assignee: null } : {}),
          ...(assigneeId ? { assignee: { accountId: assigneeId } } : {}),
          ...(priority ? { priority: namedOf(priority) } : {}),
          ...(isBlank(config.dueDate)
            ? {}
            : { duedate: isClearing(config.dueDate) ? null : dueDateOf(config.dueDate) }),
        };
        const labels = [
          ...added.map((label) => ({ add: label })),
          ...removed.map((label) => ({ remove: label })),
        ];
        if (Object.keys(fields).length === 0 && labels.length === 0) {
          throw new Error("Fill in at least one field to change.");
        }
        await callJira({
          http,
          values: installed,
          signal,
          missing: "that issue",
          method: "PUT",
          path: issuePathOf(issue),
          ...(config.notify === "no" ? { query: { notifyUsers: "false" } } : {}),
          json: { fields, ...(labels.length > 0 ? { update: { labels } } : {}) },
        });
        return { output: await readIssue(call, issue, Object.keys(other ?? {})) };
      },
    },
    transition_issue: {
      label: "Transition Issue",
      description: "Move an issue to another status, such as In Progress or Done.",
      keyPrefix: "moved_issue",
      install: "token",
      docs: {
        result: `The issue in its new status: ${issueDocs} Status takes the name of the status to move to or the name of the transition that leads there. An issue can only move where the workflow of its project allows from its current status, and List Transitions shows where that is. Resolution and Other fields (JSON) only work when the transition shows those fields on its screen. A comment is added after the move.`,
      },
      output: issueOutput,
      sample: jiraSamples.issue,
      config: z.object({
        issue: z.json().default(""),
        status: z.json().default(""),
        resolution: z.json().default(""),
        comment: z.json().default(""),
        fields: z.json().default(""),
      }),
      fields: [
        issueField,
        {
          kind: "text",
          name: "status",
          label: "Status",
          placeholder: "Done",
          help: "The name of the status to move to, or the name or the ID of a transition.",
        },
        {
          kind: "text",
          name: "resolution",
          label: "Resolution",
          placeholder: "Done",
          help: "Optional. The name of a resolution, for a transition that asks for one.",
        },
        {
          kind: "textarea",
          name: "comment",
          label: "Comment",
          rows: 3,
          help: "Optional. A comment to add to the issue after it moved.",
        },
        {
          ...otherFieldsField,
          help: "Optional. Other fields the transition asks for, in the form the Jira API takes them.",
        },
      ],
      validate: (config) =>
        requireIssueField(config) ?? (isBlank(config.status) ? "Enter a status." : null),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const issue = issueRefOf(config.issue);
        const resolution = optionalText(config.resolution);
        const fields: JsonRecord = {
          ...jsonRecordOf(config.fields, "Other fields (JSON)"),
          ...(resolution ? { resolution: namedOf(resolution) } : {}),
        };
        const id = await transitionIdOf(call, issue, requiredText(config.status, "a status"));
        await callJira({
          http,
          values: installed,
          signal,
          missing: "that issue",
          method: "POST",
          path: `${issuePathOf(issue)}/transitions`,
          json: { transition: { id }, ...(Object.keys(fields).length > 0 ? { fields } : {}) },
        });
        if (!isBlank(config.comment)) {
          await callJira({
            http,
            values: installed,
            signal,
            missing: "that issue",
            method: "POST",
            path: `${issuePathOf(issue)}/comment`,
            json: { body: documentOf(config.comment) },
          });
        }
        return { output: await readIssue(call, issue) };
      },
    },
    list_transitions: {
      label: "List Transitions",
      description: "List the statuses an issue can move to from where it is now.",
      keyPrefix: "transitions",
      install: "token",
      docs: {
        result:
          "{ count, items }. Each item is { id, name, status }. name is the name of the transition and status is { id, name, category } for the status it leads to. Only the transitions the account of the API token may use are listed.",
      },
      output: transitionsOutput,
      config: z.object({ issue: z.json().default("") }),
      fields: [issueField],
      validate: requireIssueField,
      run: async ({ config, installed, http, signal }) => {
        const found = await transitionsOf({ http, installed, signal }, issueRefOf(config.issue));
        const items = found.map(transitionOf);
        return { output: { count: items.length, items } };
      },
    },
    assign_issue: {
      label: "Assign Issue",
      description: "Assign an issue to a person, or unassign it.",
      keyPrefix: "assigned_issue",
      install: "token",
      docs: {
        result: `The issue after the change: ${issueDocs} Enter none to unassign the issue, or default for the default assignee of the project.`,
      },
      output: issueOutput,
      sample: jiraSamples.issue,
      config: z.object({ issue: z.json().default(""), assignee: z.json().default("") }),
      fields: [
        issueField,
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "jane@example.com",
          help: "A full name, an email address, me or an account ID. Enter none to unassign, or default for the project's default assignee.",
        },
      ],
      validate: (config) =>
        requireIssueField(config) ?? (isBlank(config.assignee) ? "Enter an assignee." : null),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const issue = issueRefOf(config.issue);
        const person = requiredText(config.assignee, "an assignee");
        const accountId =
          person.toLowerCase() === "default" ? "-1" : await assigneeOf(call, person);
        await callJira({
          http,
          values: installed,
          signal,
          missing: "that issue",
          method: "PUT",
          path: `${issuePathOf(issue)}/assignee`,
          json: { accountId },
        });
        return { output: await readIssue(call, issue) };
      },
    },
    delete_issue: {
      label: "Delete Issue",
      description: "Delete an issue for good.",
      keyPrefix: "deleted_issue",
      install: "token",
      docs: {
        result:
          "{ issue, isDeleted }. A deleted issue cannot be restored, and its comments and attachments go with it. An issue with sub-tasks is only deleted when Sub-tasks is set to delete them too.",
      },
      output: deletedIssueOutput,
      config: z.object({
        issue: z.json().default(""),
        deleteSubtasks: z.enum(choices).default("no"),
      }),
      fields: [
        issueField,
        {
          kind: "select",
          name: "deleteSubtasks",
          label: "Sub-tasks",
          options: [
            { value: "no", label: "Fail when the issue has sub-tasks" },
            { value: "yes", label: "Delete the sub-tasks too" },
          ],
        },
      ],
      validate: requireIssueField,
      run: async ({ config, installed, http, signal }) => {
        const issue = issueRefOf(config.issue);
        await callJira({
          http,
          values: installed,
          signal,
          missing: "that issue",
          method: "DELETE",
          path: issuePathOf(issue),
          query: { deleteSubtasks: config.deleteSubtasks === "yes" ? "true" : "false" },
        });
        return { output: { issue, isDeleted: true } };
      },
    },
    search_issues: {
      label: "Search Issues",
      description: "Find issues with a JQL query.",
      keyPrefix: "issues",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${issueDocs} JQL is the query language of the Jira search, such as project = ENG AND status != Done ORDER BY created DESC. Jira needs a query that narrows the search, so name a project, an assignee or a date. Put text from earlier steps in quotes.`,
      },
      output: issuesOutput,
      sample: jiraSamples.issues,
      config: z.object({
        jql: z.json().default(""),
        extraFields: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "textarea",
          name: "jql",
          label: "JQL",
          rows: 3,
          placeholder: "project = ENG AND status != Done ORDER BY created DESC",
          help: "The search, in JQL. assignee = currentUser() means the account of the API token.",
        },
        extraFieldsField,
        limitField,
      ],
      validate: (config) => (isBlank(config.jql) ? "Enter a JQL query." : null),
      run: async ({ config, installed, http, signal }) => {
        const result = await searchIssues({
          http,
          installed,
          signal,
          jql: requiredText(config.jql, "a JQL query"),
          fields: issueFieldsOf(config.extraFields),
          max: limitOf(config.limit, defaultLimit),
        });
        const baseUrl = baseUrlOf(installed);
        const items = result.items.map((item) => requireIssue(item, baseUrl));
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    add_comment: {
      label: "Add Comment",
      description: "Comment on an issue.",
      keyPrefix: "new_comment",
      install: "token",
      docs: {
        result: `The new comment: ${commentDocs} The comment is posted as the account of the API token. ${textDocs}`,
      },
      output: commentOutput,
      sample: jiraSamples.comment,
      config: z.object({ issue: z.json().default(""), body: z.json().default("") }),
      fields: [
        issueField,
        {
          kind: "textarea",
          name: "body",
          label: "Comment",
          rows: 5,
          help: "Plain text, or an Atlassian Document as JSON.",
        },
      ],
      validate: (config) =>
        requireIssueField(config) ?? (isBlank(config.body) ? "Enter a comment." : null),
      run: async ({ config, installed, http, signal }) => {
        const issue = issueRefOf(config.issue);
        if (isBlank(config.body)) throw new Error("Enter a comment.");
        const created = await callJira({
          http,
          values: installed,
          signal,
          missing: "that issue",
          method: "POST",
          path: `${issuePathOf(issue)}/comment`,
          json: { body: documentOf(config.body) },
        });
        return { output: requireComment(created, issue, { http, installed }) };
      },
    },
    list_comments: {
      label: "List Comments",
      description: "Read the comments of an issue.",
      keyPrefix: "comments",
      install: "token",
      docs: { result: `${listDocs} Each item is ${commentDocs}` },
      output: commentsOutput,
      sample: jiraSamples.comments,
      config: z.object({
        issue: z.json().default(""),
        order: z.enum(commentOrders).default("oldest"),
        limit: limitConfig,
      }),
      fields: [
        issueField,
        {
          kind: "select",
          name: "order",
          label: "Order",
          options: [
            { value: "oldest", label: "Oldest first" },
            { value: "newest", label: "Newest first" },
          ],
        },
        limitField,
      ],
      validate: requireIssueField,
      run: async ({ config, installed, http, signal }) => {
        const issue = issueRefOf(config.issue);
        const baseUrl = baseUrlOf(installed);
        const result = await listByOffset({
          http,
          values: installed,
          signal,
          missing: "that issue",
          path: `${issuePathOf(issue)}/comment`,
          query: { orderBy: config.order === "newest" ? "-created" : "created" },
          itemsKey: "comments",
          max: limitOf(config.limit, defaultLimit),
        });
        const items = result.items
          .map((item) => commentOf(item, issue, baseUrl))
          .filter((item) => item !== null);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    update_comment: {
      label: "Update Comment",
      description: "Replace the text of a comment.",
      keyPrefix: "updated_comment",
      install: "token",
      docs: { result: `The comment after the change: ${commentDocs} ${textDocs}` },
      output: commentOutput,
      sample: jiraSamples.comment,
      config: z.object({
        issue: z.json().default(""),
        commentId: z.json().default(""),
        body: z.json().default(""),
      }),
      fields: [
        issueField,
        commentIdField,
        {
          kind: "textarea",
          name: "body",
          label: "Comment",
          rows: 5,
          help: "Replaces the whole comment. Plain text, or an Atlassian Document as JSON.",
        },
      ],
      validate: (config) => {
        const missing = requireIssueField(config);
        if (missing) return missing;
        if (isBlank(config.commentId)) return "Enter a comment ID.";
        return isBlank(config.body) ? "Enter a comment." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const issue = issueRefOf(config.issue);
        const commentId = requiredText(config.commentId, "a comment ID");
        if (isBlank(config.body)) throw new Error("Enter a comment.");
        const updated = await callJira({
          http,
          values: installed,
          signal,
          missing: "that comment",
          method: "PUT",
          path: `${issuePathOf(issue)}/comment/${encodeURIComponent(commentId)}`,
          json: { body: documentOf(config.body) },
        });
        return { output: requireComment(updated, issue, { http, installed }) };
      },
    },
    delete_comment: {
      label: "Delete Comment",
      description: "Delete a comment from an issue.",
      keyPrefix: "deleted_comment",
      install: "token",
      docs: { result: "{ issue, commentId, isDeleted }. A deleted comment cannot be restored." },
      output: deletedCommentOutput,
      config: z.object({ issue: z.json().default(""), commentId: z.json().default("") }),
      fields: [issueField, commentIdField],
      validate: (config) =>
        requireIssueField(config) ?? (isBlank(config.commentId) ? "Enter a comment ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const issue = issueRefOf(config.issue);
        const commentId = requiredText(config.commentId, "a comment ID");
        await callJira({
          http,
          values: installed,
          signal,
          missing: "that comment",
          method: "DELETE",
          path: `${issuePathOf(issue)}/comment/${encodeURIComponent(commentId)}`,
        });
        return { output: { issue, commentId, isDeleted: true } };
      },
    },
    list_projects: {
      label: "List Projects",
      description: "List the projects of the site, or search them by name or key.",
      keyPrefix: "projects",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${projectDocs} Only the projects the account of the API token can see are listed, by name.`,
      },
      output: projectsOutput,
      sample: jiraSamples.projects,
      config: z.object({ search: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          help: "Optional. Only projects with this text in the name or the key.",
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const search = optionalText(config.search);
        const baseUrl = baseUrlOf(installed);
        const result = await listByOffset({
          http,
          values: installed,
          signal,
          path: `${apiRoot}/project/search`,
          query: {
            orderBy: "name",
            expand: "lead,description,issueTypes",
            ...(search ? { query: search } : {}),
          },
          max: limitOf(config.limit, defaultLimit),
        });
        const items = result.items.map((item) => projectOf(item, baseUrl));
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    get_project: {
      label: "Get Project",
      description: "Read one project with its issue types.",
      keyPrefix: "project",
      install: "token",
      docs: {
        result: `${projectDocs} issueTypes is a list of { id, name, isSubtask }, which are the names Issue type takes.`,
      },
      output: projectOutput,
      sample: jiraSamples.project,
      config: z.object({ project: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "project",
          label: "Project",
          placeholder: "ENG",
          help: "The key of the project, such as ENG, or its ID.",
        },
      ],
      validate: (config) => (isBlank(config.project) ? "Enter a project." : null),
      run: async ({ config, installed, http, signal }) => {
        const found = await callJira({
          http,
          values: installed,
          signal,
          missing: "that project",
          path: `${apiRoot}/project/${encodeURIComponent(projectRefOf(config.project))}`,
        });
        return { output: projectOf(found, baseUrlOf(installed)) };
      },
    },
    find_users: {
      label: "Find Users",
      description: "Search the people of the site, or the people who can be assigned in a project.",
      keyPrefix: "users",
      install: "token",
      docs: {
        result: `${listDocs} Each item is ${userDocs} With a project, only the people who can be assigned issues in it are listed. Jira matches the search against names and against email addresses people show on their profile.`,
      },
      output: usersOutput,
      sample: jiraSamples.users,
      config: z.object({
        search: z.json().default(""),
        project: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "jane",
          help: "Optional. A name or an email address, or the start of one.",
        },
        {
          kind: "text",
          name: "project",
          label: "Project",
          placeholder: "ENG",
          help: "Optional. Only the people who can be assigned issues in this project.",
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const search = optionalText(config.search);
        const project = isBlank(config.project) ? null : projectRefOf(config.project);
        const path = project
          ? "/user/assignable/search"
          : search
            ? "/user/search"
            : "/users/search";
        const result = await listByOffset({
          http,
          values: installed,
          signal,
          missing: "that project",
          path: `${apiRoot}${path}`,
          query: { ...(project ? { project } : {}), ...(search ? { query: search } : {}) },
          max: limitOf(config.limit, defaultLimit),
        });
        const items = result.items.map(userOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    get_user: {
      label: "Get User",
      description: "Read one person by name, email address or account ID.",
      keyPrefix: "user",
      install: "token",
      docs: {
        result: `${userDocs} Enter me for the account of the API token. A name or an email address must match exactly one person.`,
      },
      output: userOutput,
      sample: jiraSamples.user,
      config: z.object({ user: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "user",
          label: "User",
          placeholder: "jane@example.com",
          help: "A full name, an email address, me or an account ID.",
        },
      ],
      validate: (config) => (isBlank(config.user) ? "Enter a user." : null),
      run: async ({ config, installed, http, signal }) => {
        const accountId = await accountIdOf(
          { http, installed, signal },
          requiredText(config.user, "a user"),
        );
        const found = await callJira({
          http,
          values: installed,
          signal,
          missing: "that person",
          path: `${apiRoot}/user`,
          query: { accountId },
        });
        return { output: userOf(found) };
      },
    },
    request: {
      label: "API Request",
      description: "Call any endpoint of the Jira REST API.",
      keyPrefix: "jira",
      install: "token",
      docs: {
        result:
          "{ data }. data holds what Jira answered, as it sent it, or null when the answer is empty. Use this for anything the other nodes do not cover, such as worklogs, watchers, issue links, versions or sprints. The request goes to the site of the plugin with its API token. A request that Jira answers with an error fails the node.",
      },
      output: requestOutput,
      config: z.object({
        method: z.enum(requestMethods).default("GET"),
        path: z.json().default(""),
        query: z.json().default(""),
        body: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "method",
          label: "Method",
          options: requestMethods.map((method) => ({ value: method, label: method })),
        },
        {
          kind: "text",
          name: "path",
          label: "Path",
          placeholder: "/rest/api/3/issue/ENG-123/watchers",
          help: "The path of the endpoint, starting with /rest/.",
        },
        {
          kind: "code",
          language: "json",
          name: "query",
          label: "Query (JSON)",
          placeholder: '{ "maxResults": 50 }',
          help: "Optional. The query parameters, as a JSON object.",
        },
        {
          kind: "code",
          language: "json",
          name: "body",
          label: "Body (JSON)",
          help: "Optional. The JSON body of a POST or PUT request.",
          showWhen: { field: "method", equals: ["POST", "PUT"] },
        },
      ],
      validate: (config) => (isBlank(config.path) ? "Enter a path." : null),
      run: async ({ config, installed, http, signal }) => {
        const hasBody = config.method === "POST" || config.method === "PUT";
        const body = hasBody ? jsonValueOf(config.body, "Body (JSON)") : undefined;
        const data = await callJira({
          http,
          values: installed,
          signal,
          method: config.method,
          path: apiPathOf(config.path),
          query: queryOf(config.query, "Query (JSON)"),
          ...(body === undefined ? {} : { json: body }),
        });
        return { output: { data: data === "" ? null : data } };
      },
    },
  },
});
