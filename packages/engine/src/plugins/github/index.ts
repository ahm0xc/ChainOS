import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { pairSchema } from "../core/schemas.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import {
  apiBase,
  callGitHub,
  isRecord,
  listItems,
  maxListResults,
  stringOf,
  tokenOf,
} from "./api.ts";
import {
  choices,
  decodeFile,
  encodeFile,
  filePathOf,
  isBlank,
  issueStates,
  limitOf,
  listOrderParams,
  listOrders,
  listStates,
  mergeMethods,
  namesOf,
  numberOf,
  optionalText,
  pullStates,
  queryOf,
  repositoryOf,
  repositoryUrl,
  requiredText,
  reviewEvents,
  runStatuses,
  timeOf,
  withoutEmpty,
} from "./input.ts";
import {
  branchListOutput,
  cancelOutput,
  changedFileListOutput,
  commentListOutput,
  commentOutput,
  commitListOutput,
  eventOutput,
  fileOutput,
  issueListOutput,
  issueOutput,
  labelListOutput,
  mergeOutput,
  pullListOutput,
  pullOutput,
  releaseListOutput,
  releaseOutput,
  removeLabelOutput,
  repositoryOutput,
  rerunOutput,
  reviewOutput,
  reviewRequestOutput,
  runWorkflowOutput,
  workflowRunListOutput,
  workflowRunOutput,
  writeFileOutput,
} from "./outputs.ts";
import { githubSamples } from "./samples.ts";
import { githubSetup } from "./setup.ts";
import { shapeOf } from "./shape.ts";
import {
  actionNamesOf,
  actionOf,
  eventNamesOf,
  eventPayloadOf,
  eventPresets,
  isWanted,
  rejectionOf,
  webhookSecretOf,
} from "./webhook.ts";

const defaultLimit = 50;

const repositoryField: FieldSpec = {
  kind: "text",
  name: "repository",
  label: "Repository",
  placeholder: "octocat/hello-world",
  help: "The owner and the name, or the link to the repository.",
};

const issueField: FieldSpec = {
  kind: "text",
  name: "number",
  label: "Issue number",
  placeholder: "{{ trigger.data.issue.number }}",
};

const issueOrPullField: FieldSpec = {
  ...issueField,
  label: "Issue or pull request number",
};

const pullField: FieldSpec = {
  kind: "text",
  name: "number",
  label: "Pull request number",
  placeholder: "{{ trigger.data.pullRequest.number }}",
};

const runField: FieldSpec = {
  kind: "text",
  name: "runId",
  label: "Run ID",
  placeholder: "{{ trigger.data.workflowRun.id }}",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const stateField: FieldSpec = {
  kind: "select",
  name: "state",
  label: "State",
  options: [
    { value: "open", label: "Open" },
    { value: "closed", label: "Closed" },
    { value: "all", label: "Open and closed" },
  ],
};

const orderField: FieldSpec = {
  kind: "select",
  name: "order",
  label: "Order",
  options: [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
    { value: "updated", label: "Last updated first" },
  ],
};

const labelsField: FieldSpec = {
  kind: "text",
  name: "labels",
  label: "Labels",
  placeholder: "bug, help wanted",
  help: "Optional. Separate label names with commas.",
};

const assigneesField: FieldSpec = {
  kind: "text",
  name: "assignees",
  label: "Assignees",
  placeholder: "octocat, hubot",
  help: "Optional. Separate usernames with commas.",
};

const branchField: FieldSpec = {
  kind: "text",
  name: "branch",
  label: "Branch",
  placeholder: "main",
  help: "Optional. Leave empty for the default branch.",
};

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const limitConfig = z.json().default(String(defaultLimit));

const numberConfig = { repository: z.json().default(""), number: z.json().default("") };

const runConfig = { repository: z.json().default(""), runId: z.json().default("") };

const listDocs =
  "{ count, hasMore, items }. hasMore is true when GitHub has more than the most results asked for. Times are ISO dates.";

const issueDocs =
  "number, title, body, state, stateReason, htmlUrl, user { login }, labels [{ name }], assignees [{ login }], comments, createdAt, updatedAt and closedAt";

const pullDocs =
  "number, title, body, state, draft, merged, mergeable, htmlUrl, user { login }, head { ref, sha }, base { ref }, labels, requestedReviewers, additions, deletions, changedFiles, createdAt, updatedAt, closedAt and mergedAt";

const commentDocs = "id, body, htmlUrl, user { login }, createdAt and updatedAt";

const releaseDocs =
  "id, tagName, name, body, draft, prerelease, htmlUrl, targetCommitish, author { login }, assets, createdAt and publishedAt";

const runDocs =
  "id, name, displayTitle, status, conclusion, event, headBranch, headSha, runNumber, runAttempt, htmlUrl, actor { login }, createdAt, updatedAt and runStartedAt";

function listOutput(result: { items: JsonValue[]; hasMore: boolean }) {
  const items = result.items.map(shapeOf);
  return { count: items.length, hasMore: result.hasMore, items };
}

function requireRepository(config: Record<string, JsonValue>) {
  return isBlank(config.repository) ? "Enter a repository." : null;
}

function requireNumber(label: string) {
  return (config: Record<string, JsonValue>) =>
    requireRepository(config) ?? (isBlank(config.number) ? `Enter ${label}.` : null);
}

const requireIssue = requireNumber("an issue number");

const requirePull = requireNumber("a pull request number");

function requireRun(config: Record<string, JsonValue>) {
  return requireRepository(config) ?? (isBlank(config.runId) ? "Enter a run ID." : null);
}

function issueUrl(config: { repository: JsonValue; number: JsonValue }, path = "") {
  return repositoryUrl(config, `/issues/${numberOf(config.number, "an issue number")}${path}`);
}

function pullUrl(config: { repository: JsonValue; number: JsonValue }, path = "") {
  return repositoryUrl(config, `/pulls/${numberOf(config.number, "a pull request number")}${path}`);
}

function runUrl(config: { repository: JsonValue; runId: JsonValue }, path = "") {
  return repositoryUrl(config, `/actions/runs/${numberOf(config.runId, "a run ID")}${path}`);
}

function workflowPathOf(value: JsonValue) {
  return encodeURIComponent(requiredText(value, "a workflow file name or ID"));
}

function isIssue(item: JsonValue) {
  return !isRecord(item) || item.pull_request === undefined;
}

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireChanges(changes: Record<string, JsonValue>) {
  if (Object.keys(changes).length === 0) throw new Error("Fill in at least one field to change.");
  return changes;
}

function listOrNull(value: JsonValue) {
  const names = namesOf(value);
  return names.length > 0 ? names : null;
}

export const githubPlugin = definePlugin({
  id: "github",
  name: "GitHub",
  description:
    "Work with issues, pull requests, files, releases and Actions, and react to repository events.",
  icon: "GithubLogo",
  hosts: ["api.github.com"],
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${tokenOf(values)}` } }),
      label: "GitHub account",
      description:
        "Work with issues, pull requests, files, releases and Actions in your repositories.",
      setupGuide: "/plugins/github/#set-up",
      setup: githubSetup,
      fields: [
        {
          kind: "secret",
          name: "token",
          label: "Access token",
          placeholder: "github_pat_...",
        },
      ],
      test: async ({ values, http, signal }) => {
        const body = await callGitHub({
          http,
          values,
          signal,
          request: { url: `${apiBase}/user` },
        });
        const login = isRecord(body) ? stringOf(body.login) : null;
        return login ? `Connected as ${login}.` : "Connected to GitHub.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "GitHub Event",
      description:
        "Start the workflow when code is pushed, an issue or pull request changes, or a release is published.",
      keyPrefix: "github_event",
      install: "token",
      docs: {
        result:
          "{ event, action, id, repository, sender, data, payload }. event is the GitHub event name such as push, issues or pull_request, and action is what happened, such as opened or closed, or null for events without one. data is the event in the same form the GitHub actions return, for example data.issue.number, data.pullRequest.title or data.commits. payload is the full GitHub payload. Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the repository and turning it off removes it, so the token needs the Webhooks permission (classic tokens: admin:repo_hook). GitHub can deliver an event twice, so use id to skip repeats. After replacing the access token, turn the workflow off and on again.",
      },
      output: (config) => eventOutput(config.events),
      sample: githubSamples.event,
      config: z.object({
        repository: z.json().default(""),
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
        actions: z.json().default(""),
      }),
      fields: [
        repositoryField,
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "all", label: "Every event" },
            { value: "push", label: "Pushes" },
            { value: "pull_requests", label: "Pull requests and reviews" },
            { value: "issues", label: "Issues and comments" },
            { value: "releases", label: "Releases" },
            { value: "workflow_runs", label: "Workflow runs" },
            { value: "custom", label: "A list of events" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event names",
          rows: 3,
          placeholder: "push\npull_request",
          help: "One GitHub webhook event per line, such as star, fork or deployment_status.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "text",
          name: "actions",
          label: "Only these actions",
          placeholder: "opened, closed",
          help: "Optional. Run only when the event has one of these actions, such as opened, closed, labeled or published. Leave empty for all of them.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.repository)) return "Enter a repository.";
        return config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event."
          : null;
      },
      method: () => "POST",
      parse: async ({ request, config, installed, state }) => {
        const secret = savedSecretOf(state) ?? (await webhookSecretOf(tokenOf(installed)));
        const rejection = await rejectionOf(request, secret);
        if (rejection) return answerOf(401, { error: rejection });
        const event = request.headers["x-github-event"] ?? null;
        if (event === "ping") return answerOf(200, { ok: true });
        const filter = {
          events: eventNamesOf(config.events, config.customEvents),
          actions: actionNamesOf(config.actions),
        };
        if (!isWanted(event, actionOf(request.body), filter)) {
          return answerOf(200, { skipped: true });
        }
        return { payload: eventPayloadOf(request.body, request.headers) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const repository = repositoryOf(config.repository);
        const secret = newWebhookSecret();
        const events = eventNamesOf(config.events, config.customEvents);
        const call = {
          http,
          values: installed,
          signal,
          permission: "Webhooks",
          writes: true,
          missing: `the repository ${repository}`,
        } as const;
        const hooks = await listItems({
          ...call,
          max: maxListResults,
          request: { url: repositoryUrl(config, "/hooks") },
        });
        for (const hook of hooks.items) {
          if (!isRecord(hook) || !isRecord(hook.config) || hook.config.url !== webhookUrl) continue;
          await callGitHub({
            ...call,
            allowMissing: true,
            request: { method: "DELETE", url: repositoryUrl(config, `/hooks/${Number(hook.id)}`) },
          });
        }
        const body = await callGitHub({
          ...call,
          request: {
            method: "POST",
            url: repositoryUrl(config, "/hooks"),
            json: {
              name: "web",
              active: true,
              events,
              config: {
                url: webhookUrl,
                content_type: "json",
                secret,
                insecure_ssl: "0",
              },
            },
          },
        });
        const hookId = isRecord(body) && typeof body.id === "number" ? body.id : null;
        if (hookId === null) throw new Error("GitHub did not return the webhook it created.");
        return { repository, hookId, secret };
      },
      disable: async ({ installed, http, signal, state }) => {
        const repository = isRecord(state) ? stringOf(state.repository) : null;
        const hookId = isRecord(state) && typeof state.hookId === "number" ? state.hookId : null;
        if (!repository || hookId === null) return;
        await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Webhooks",
          writes: true,
          allowMissing: true,
          request: {
            method: "DELETE",
            url: repositoryUrl({ repository }, `/hooks/${hookId}`),
          },
        });
      },
    },
  },
  actions: {
    get_issue: {
      label: "Get Issue",
      description: "Look up an issue by its number.",
      keyPrefix: "issue",
      install: "token",
      docs: { result: `An issue with ${issueDocs}.` },
      output: issueOutput,
      sample: githubSamples.issue,
      config: z.object(numberConfig),
      fields: [repositoryField, issueField],
      validate: requireIssue,
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Issues",
          missing: "that issue",
          request: { url: issueUrl(config) },
        });
        return { output: shapeOf(body) };
      },
    },
    find_issues: {
      label: "Find Issues",
      description: "List the issues of a repository, filtered by state, label or assignee.",
      keyPrefix: "issues",
      install: "token",
      docs: {
        result: `${listDocs} Each item is an issue as returned by Get Issue. Pull requests are left out.`,
      },
      output: issueListOutput,
      sample: githubSamples.issueList,
      config: z.object({
        repository: z.json().default(""),
        state: z.enum(listStates).default("open"),
        labels: z.json().default(""),
        assignee: z.json().default(""),
        order: z.enum(listOrders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        repositoryField,
        stateField,
        {
          ...labelsField,
          help: "Optional. Only issues that have every one of these labels. Separate them with commas.",
        },
        {
          kind: "text",
          name: "assignee",
          label: "Assignee",
          placeholder: "octocat",
          help: "Optional. Only issues assigned to this username.",
        },
        orderField,
        limitField,
      ],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const labels = namesOf(config.labels);
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Issues",
          missing: "that repository",
          max: limitOf(config.limit, defaultLimit),
          keep: isIssue,
          request: {
            url: repositoryUrl(config, "/issues"),
            query: queryOf({
              state: config.state,
              labels: labels.length > 0 ? labels.join(",") : null,
              assignee: optionalText(config.assignee)?.replace(/^@/, "") ?? null,
              ...listOrderParams[config.order],
            }),
          },
        });
        return { output: listOutput(result) };
      },
    },
    create_issue: {
      label: "Create Issue",
      description: "Open a new issue in a repository.",
      keyPrefix: "new_issue",
      install: "token",
      docs: { result: `The new issue with ${issueDocs}.` },
      output: issueOutput,
      sample: githubSamples.issue,
      config: z.object({
        repository: z.json().default(""),
        title: z.json().default(""),
        body: z.json().default(""),
        labels: z.json().default(""),
        assignees: z.json().default(""),
      }),
      fields: [
        repositoryField,
        { kind: "text", name: "title", label: "Title" },
        {
          kind: "textarea",
          name: "body",
          label: "Description",
          rows: 5,
          help: "Optional. Markdown works here.",
        },
        labelsField,
        assigneesField,
      ],
      validate: (config) =>
        requireRepository(config) ?? (isBlank(config.title) ? "Enter a title." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Issues",
          writes: true,
          missing: "that repository",
          request: {
            method: "POST",
            url: repositoryUrl(config, "/issues"),
            json: withoutEmpty({
              title: requiredText(config.title, "a title"),
              body: optionalText(config.body),
              labels: listOrNull(config.labels),
              assignees: listOrNull(config.assignees),
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    update_issue: {
      label: "Update Issue",
      description: "Change the title, description, state, labels or assignees of an issue.",
      keyPrefix: "updated_issue",
      install: "token",
      docs: {
        result: `The issue after the change, with ${issueDocs}. Empty fields stay as they are. Labels and assignees replace the ones the issue has.`,
      },
      output: issueOutput,
      sample: githubSamples.issue,
      config: z.object({
        ...numberConfig,
        title: z.json().default(""),
        body: z.json().default(""),
        state: z.enum(issueStates).default("keep"),
        labels: z.json().default(""),
        assignees: z.json().default(""),
      }),
      fields: [
        repositoryField,
        issueField,
        { kind: "text", name: "title", label: "Title", help: "Optional." },
        { kind: "textarea", name: "body", label: "Description", rows: 5, help: "Optional." },
        {
          kind: "select",
          name: "state",
          label: "State",
          options: [
            { value: "keep", label: "Leave as it is" },
            { value: "open", label: "Open" },
            { value: "completed", label: "Closed as completed" },
            { value: "not_planned", label: "Closed as not planned" },
          ],
        },
        {
          ...labelsField,
          help: "Optional. Replaces every label of the issue. Use Add Labels to keep the ones it has.",
        },
        {
          ...assigneesField,
          help: "Optional. Replaces the people assigned to the issue.",
        },
      ],
      validate: requireIssue,
      run: async ({ config, installed, http, signal }) => {
        const state: Record<string, JsonValue> =
          config.state === "keep"
            ? {}
            : config.state === "open"
              ? { state: "open" }
              : { state: "closed", state_reason: config.state };
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Issues",
          writes: true,
          missing: "that issue",
          request: {
            method: "PATCH",
            url: issueUrl(config),
            json: requireChanges({
              ...withoutEmpty({
                title: optionalText(config.title),
                body: optionalText(config.body),
                labels: listOrNull(config.labels),
                assignees: listOrNull(config.assignees),
              }),
              ...state,
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    add_labels: {
      label: "Add Labels",
      description: "Add labels to an issue or pull request and keep the ones it has.",
      keyPrefix: "labels",
      install: "token",
      docs: {
        result:
          "{ count, items }. items are all labels now on the issue or pull request, each with id, name, color and description. A label that does not exist yet is created.",
      },
      output: labelListOutput,
      sample: githubSamples.labelList,
      config: z.object({ ...numberConfig, labels: z.json().default("") }),
      fields: [
        repositoryField,
        issueOrPullField,
        { ...labelsField, help: "Separate label names with commas." },
      ],
      validate: (config) =>
        requireIssue(config) ?? (isBlank(config.labels) ? "Enter at least one label." : null),
      run: async ({ config, installed, http, signal }) => {
        const labels = namesOf(config.labels);
        if (labels.length === 0) throw new Error("Enter at least one label.");
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Issues",
          writes: true,
          missing: "that issue or pull request",
          request: { method: "POST", url: issueUrl(config, "/labels"), json: { labels } },
        });
        const items = Array.isArray(body) ? body.map(shapeOf) : [];
        return { output: { count: items.length, items } };
      },
    },
    remove_label: {
      label: "Remove Label",
      description: "Take one label off an issue or pull request.",
      keyPrefix: "labels",
      install: "token",
      docs: {
        result:
          "{ removed, count, items }. removed is false when the issue did not have the label. items are the labels that remain when one was removed.",
      },
      output: removeLabelOutput,
      sample: githubSamples.removeLabel,
      config: z.object({ ...numberConfig, label: z.json().default("") }),
      fields: [
        repositoryField,
        issueOrPullField,
        { kind: "text", name: "label", label: "Label", placeholder: "needs triage" },
      ],
      validate: (config) =>
        requireIssue(config) ?? (isBlank(config.label) ? "Enter a label." : null),
      run: async ({ config, installed, http, signal }) => {
        const label = requiredText(config.label, "a label");
        const call = {
          http,
          values: installed,
          signal,
          permission: "Issues",
          missing: "that issue or pull request",
        } as const;
        const body = await callGitHub({
          ...call,
          writes: true,
          allowMissing: true,
          request: {
            method: "DELETE",
            url: issueUrl(config, `/labels/${encodeURIComponent(label)}`),
          },
        });
        if (body === null) {
          // GitHub also answers 404 for a wrong repository or missing access, so the labels of
          // the issue are read to tell those apart from a label it does not have.
          const current = await listItems({
            ...call,
            max: maxListResults,
            request: { url: issueUrl(config, "/labels") },
          });
          const isStillThere = current.items.some(
            (item) => isRecord(item) && stringOf(item.name)?.toLowerCase() === label.toLowerCase(),
          );
          if (isStillThere) {
            throw new Error(
              `GitHub did not remove the label ${label}. Check that the token has the Issues permission set to Read and write.`,
            );
          }
        }
        const items = Array.isArray(body) ? body.map(shapeOf) : [];
        return { output: { removed: body !== null, count: items.length, items } };
      },
    },
    add_comment: {
      label: "Add Comment",
      description: "Write a comment on an issue or pull request.",
      keyPrefix: "comment",
      install: "token",
      docs: { result: `The new comment with ${commentDocs}.` },
      output: commentOutput,
      sample: githubSamples.comment,
      config: z.object({ ...numberConfig, body: z.json().default("") }),
      fields: [
        repositoryField,
        issueOrPullField,
        {
          kind: "textarea",
          name: "body",
          label: "Comment",
          rows: 5,
          help: "Markdown works here.",
        },
      ],
      validate: (config) =>
        requireIssue(config) ?? (isBlank(config.body) ? "Enter a comment." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Issues",
          writes: true,
          missing: "that issue or pull request",
          request: {
            method: "POST",
            url: issueUrl(config, "/comments"),
            json: { body: requiredText(config.body, "a comment") },
          },
        });
        return { output: shapeOf(body) };
      },
    },
    list_comments: {
      label: "List Comments",
      description: "Read the comments on an issue or pull request, oldest first.",
      keyPrefix: "comments",
      install: "token",
      docs: {
        result: `${listDocs} Each item has ${commentDocs}. Review comments on lines of code are not included.`,
      },
      output: commentListOutput,
      sample: githubSamples.commentList,
      config: z.object({ ...numberConfig, limit: limitConfig }),
      fields: [repositoryField, issueOrPullField, limitField],
      validate: requireIssue,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Issues",
          missing: "that issue or pull request",
          max: limitOf(config.limit, defaultLimit),
          request: { url: issueUrl(config, "/comments") },
        });
        return { output: listOutput(result) };
      },
    },
    get_pull_request: {
      label: "Get Pull Request",
      description: "Look up a pull request by its number.",
      keyPrefix: "pull_request",
      install: "token",
      docs: {
        result: `A pull request with ${pullDocs}. mergeable is null while GitHub is still working it out.`,
      },
      output: pullOutput,
      sample: githubSamples.pull,
      config: z.object(numberConfig),
      fields: [repositoryField, pullField],
      validate: requirePull,
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          missing: "that pull request",
          request: { url: pullUrl(config) },
        });
        return { output: shapeOf(body) };
      },
    },
    find_pull_requests: {
      label: "Find Pull Requests",
      description: "List the pull requests of a repository, filtered by state or branch.",
      keyPrefix: "pull_requests",
      install: "token",
      docs: {
        result: `${listDocs} Each item is a pull request as returned by Get Pull Request, without merged, mergeable, additions, deletions and changedFiles.`,
      },
      output: pullListOutput,
      sample: githubSamples.pullList,
      config: z.object({
        repository: z.json().default(""),
        state: z.enum(listStates).default("open"),
        base: z.json().default(""),
        head: z.json().default(""),
        order: z.enum(listOrders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        repositoryField,
        stateField,
        {
          kind: "text",
          name: "base",
          label: "Target branch",
          placeholder: "main",
          help: "Optional. Only pull requests that merge into this branch.",
        },
        {
          kind: "text",
          name: "head",
          label: "Source branch",
          placeholder: "octocat:new-feature",
          help: "Optional. The owner and the branch the changes come from, as owner:branch.",
        },
        orderField,
        limitField,
      ],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          missing: "that repository",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: repositoryUrl(config, "/pulls"),
            query: queryOf({
              state: config.state,
              base: optionalText(config.base),
              head: optionalText(config.head),
              ...listOrderParams[config.order],
            }),
          },
        });
        return { output: listOutput(result) };
      },
    },
    create_pull_request: {
      label: "Create Pull Request",
      description: "Open a pull request from one branch into another.",
      keyPrefix: "new_pull_request",
      install: "token",
      docs: { result: `The new pull request with ${pullDocs}.` },
      output: pullOutput,
      sample: githubSamples.pull,
      config: z.object({
        repository: z.json().default(""),
        title: z.json().default(""),
        head: z.json().default(""),
        base: z.json().default(""),
        body: z.json().default(""),
        draft: z.enum(choices).default("no"),
      }),
      fields: [
        repositoryField,
        { kind: "text", name: "title", label: "Title" },
        {
          kind: "text",
          name: "head",
          label: "Source branch",
          placeholder: "new-feature",
          help: "The branch with the changes. For a fork, use owner:branch.",
        },
        {
          kind: "text",
          name: "base",
          label: "Target branch",
          placeholder: "main",
          help: "The branch the changes merge into.",
        },
        {
          kind: "textarea",
          name: "body",
          label: "Description",
          rows: 5,
          help: "Optional. Markdown works here.",
        },
        { kind: "select", name: "draft", label: "Open as a draft", options: yesNoOptions },
      ],
      validate: (config) => {
        if (isBlank(config.title)) return "Enter a title.";
        if (isBlank(config.head)) return "Enter the source branch.";
        if (isBlank(config.base)) return "Enter the target branch.";
        return requireRepository(config);
      },
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          writes: true,
          missing: "that repository",
          request: {
            method: "POST",
            url: repositoryUrl(config, "/pulls"),
            json: withoutEmpty({
              title: requiredText(config.title, "a title"),
              head: requiredText(config.head, "the source branch"),
              base: requiredText(config.base, "the target branch"),
              body: optionalText(config.body),
              draft: config.draft === "yes",
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    update_pull_request: {
      label: "Update Pull Request",
      description: "Change the title, description, state or target branch of a pull request.",
      keyPrefix: "updated_pull_request",
      install: "token",
      docs: {
        result: `The pull request after the change, with ${pullDocs}. Empty fields stay as they are.`,
      },
      output: pullOutput,
      sample: githubSamples.pull,
      config: z.object({
        ...numberConfig,
        title: z.json().default(""),
        body: z.json().default(""),
        state: z.enum(pullStates).default("keep"),
        base: z.json().default(""),
      }),
      fields: [
        repositoryField,
        pullField,
        { kind: "text", name: "title", label: "Title", help: "Optional." },
        { kind: "textarea", name: "body", label: "Description", rows: 5, help: "Optional." },
        {
          kind: "select",
          name: "state",
          label: "State",
          options: [
            { value: "keep", label: "Leave as it is" },
            { value: "open", label: "Open" },
            { value: "closed", label: "Closed" },
          ],
        },
        {
          kind: "text",
          name: "base",
          label: "Target branch",
          help: "Optional. Move the pull request to merge into another branch.",
        },
      ],
      validate: requirePull,
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          writes: true,
          missing: "that pull request",
          request: {
            method: "PATCH",
            url: pullUrl(config),
            json: requireChanges(
              withoutEmpty({
                title: optionalText(config.title),
                body: optionalText(config.body),
                state: config.state === "keep" ? null : config.state,
                base: optionalText(config.base),
              }),
            ),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    list_pull_request_files: {
      label: "List Changed Files",
      description: "See the files a pull request changes.",
      keyPrefix: "changed_files",
      install: "token",
      docs: {
        result: `${listDocs} Each item has filename, status, additions, deletions, changes, patch, blobUrl and rawUrl. status is added, modified, removed or renamed. patch is missing for binary and very large files.`,
      },
      output: changedFileListOutput,
      sample: githubSamples.changedFileList,
      config: z.object({ ...numberConfig, limit: limitConfig }),
      fields: [repositoryField, pullField, limitField],
      validate: requirePull,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          missing: "that pull request",
          max: limitOf(config.limit, defaultLimit),
          request: { url: pullUrl(config, "/files") },
        });
        return { output: listOutput(result) };
      },
    },
    request_reviewers: {
      label: "Request Reviewers",
      description: "Ask people or teams to review a pull request.",
      keyPrefix: "review_request",
      install: "token",
      docs: {
        result: `The pull request with ${pullDocs}. requestedReviewers and requestedTeams list who has been asked.`,
      },
      output: reviewRequestOutput,
      sample: githubSamples.reviewRequest,
      config: z.object({
        ...numberConfig,
        reviewers: z.json().default(""),
        teams: z.json().default(""),
      }),
      fields: [
        repositoryField,
        pullField,
        {
          kind: "text",
          name: "reviewers",
          label: "Reviewers",
          placeholder: "octocat, hubot",
          help: "Usernames, separated by commas.",
        },
        {
          kind: "text",
          name: "teams",
          label: "Teams",
          placeholder: "frontend",
          help: "Optional. Team slugs of the organization, separated by commas.",
        },
      ],
      validate: (config) =>
        requirePull(config) ??
        (isBlank(config.reviewers) && isBlank(config.teams)
          ? "Enter at least one reviewer or team."
          : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          writes: true,
          missing: "that pull request",
          request: {
            method: "POST",
            url: pullUrl(config, "/requested_reviewers"),
            json: requireChanges(
              withoutEmpty({
                reviewers: listOrNull(config.reviewers),
                team_reviewers: listOrNull(config.teams),
              }),
            ),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    review_pull_request: {
      label: "Review Pull Request",
      description: "Approve a pull request, request changes or leave a review comment.",
      keyPrefix: "review",
      install: "token",
      docs: {
        result:
          "The review with id, state, body, htmlUrl, user { login }, commitId and submittedAt. state is APPROVED, CHANGES_REQUESTED or COMMENTED. GitHub does not let the author of a pull request approve it.",
      },
      output: reviewOutput,
      sample: githubSamples.review,
      config: z.object({
        ...numberConfig,
        event: z.enum(reviewEvents).default("COMMENT"),
        body: z.json().default(""),
      }),
      fields: [
        repositoryField,
        pullField,
        {
          kind: "select",
          name: "event",
          label: "Review",
          options: [
            { value: "COMMENT", label: "Comment" },
            { value: "APPROVE", label: "Approve" },
            { value: "REQUEST_CHANGES", label: "Request changes" },
          ],
        },
        {
          kind: "textarea",
          name: "body",
          label: "Comment",
          rows: 5,
          help: "Needed unless you approve. Markdown works here.",
        },
      ],
      validate: (config) =>
        requirePull(config) ??
        (config.event !== "APPROVE" && isBlank(config.body) ? "Enter a comment." : null),
      run: async ({ config, installed, http, signal }) => {
        const comment = optionalText(config.body);
        if (config.event !== "APPROVE" && !comment) throw new Error("Enter a comment.");
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Pull requests",
          writes: true,
          missing: "that pull request",
          request: {
            method: "POST",
            url: pullUrl(config, "/reviews"),
            json: withoutEmpty({ event: config.event, body: comment }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    merge_pull_request: {
      label: "Merge Pull Request",
      description: "Merge a pull request into its target branch.",
      keyPrefix: "merge",
      install: "token",
      docs: {
        result:
          "{ merged, sha, message }. sha is the commit the merge made. The node fails when the pull request has conflicts, is a draft or is held back by a branch rule. A merge cannot be undone from here.",
      },
      output: mergeOutput,
      sample: githubSamples.merge,
      config: z.object({
        ...numberConfig,
        method: z.enum(mergeMethods).default("merge"),
        commitTitle: z.json().default(""),
        commitMessage: z.json().default(""),
        sha: z.json().default(""),
      }),
      fields: [
        repositoryField,
        pullField,
        {
          kind: "select",
          name: "method",
          label: "Merge method",
          help: "The repository must allow the method you choose.",
          options: [
            { value: "merge", label: "Merge commit" },
            { value: "squash", label: "Squash and merge" },
            { value: "rebase", label: "Rebase and merge" },
          ],
        },
        {
          kind: "text",
          name: "commitTitle",
          label: "Commit title",
          help: "Optional. Leave empty for the title GitHub writes.",
        },
        {
          kind: "textarea",
          name: "commitMessage",
          label: "Commit message",
          rows: 3,
          help: "Optional.",
        },
        {
          kind: "text",
          name: "sha",
          label: "Only if the latest commit is",
          placeholder: "{{ pull_request.head.sha }}",
          help: "Optional. Merge only when the source branch still ends at this commit, so nothing pushed after your checks gets merged.",
        },
      ],
      validate: requirePull,
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Contents",
          writes: true,
          missing: "that pull request",
          request: {
            method: "PUT",
            url: pullUrl(config, "/merge"),
            json: withoutEmpty({
              merge_method: config.method,
              commit_title: optionalText(config.commitTitle),
              commit_message: optionalText(config.commitMessage),
              sha: optionalText(config.sha),
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    get_repository: {
      label: "Get Repository",
      description: "Read the details of a repository.",
      keyPrefix: "repository",
      install: "token",
      docs: {
        result:
          "A repository with id, name, fullName, description, private, htmlUrl, defaultBranch, owner { login }, language, topics, stargazersCount, forksCount, openIssuesCount, archived, createdAt, updatedAt and pushedAt.",
      },
      output: repositoryOutput,
      sample: githubSamples.repository,
      config: z.object({ repository: z.json().default("") }),
      fields: [repositoryField],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Metadata",
          missing: "that repository",
          request: { url: repositoryUrl(config) },
        });
        return { output: shapeOf(body) };
      },
    },
    list_branches: {
      label: "List Branches",
      description: "See the branches of a repository.",
      keyPrefix: "branches",
      install: "token",
      docs: {
        result: `${listDocs} Each item has name, protected and commit { sha }.`,
      },
      output: branchListOutput,
      sample: githubSamples.branchList,
      config: z.object({ repository: z.json().default(""), limit: limitConfig }),
      fields: [repositoryField, limitField],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Contents",
          missing: "that repository",
          max: limitOf(config.limit, defaultLimit),
          request: { url: repositoryUrl(config, "/branches") },
        });
        return { output: listOutput(result) };
      },
    },
    list_commits: {
      label: "List Commits",
      description: "See the commits of a branch, newest first.",
      keyPrefix: "commits",
      install: "token",
      docs: {
        result: `${listDocs} Each item has sha, htmlUrl, commit { message, author { name, email, date } }, author { login } and parents.`,
      },
      output: commitListOutput,
      sample: githubSamples.commitList,
      config: z.object({
        repository: z.json().default(""),
        branch: z.json().default(""),
        path: z.json().default(""),
        author: z.json().default(""),
        since: z.json().default(""),
        until: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        repositoryField,
        {
          ...branchField,
          help: "Optional. A branch, tag or commit. Empty means the default branch.",
        },
        {
          kind: "text",
          name: "path",
          label: "File path",
          placeholder: "src/index.ts",
          help: "Optional. Only commits that changed this file or folder.",
        },
        {
          kind: "text",
          name: "author",
          label: "Author",
          help: "Optional. A GitHub username or an email address.",
        },
        {
          kind: "text",
          name: "since",
          label: "From",
          placeholder: "{{ now.minus(7, 'days') }}",
          help: "Optional. Only commits on or after this date.",
        },
        {
          kind: "text",
          name: "until",
          label: "To",
          help: "Optional. Only commits on or before this date.",
        },
        limitField,
      ],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Contents",
          missing: "that repository or branch",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: repositoryUrl(config, "/commits"),
            query: queryOf({
              sha: optionalText(config.branch),
              path: optionalText(config.path),
              author: optionalText(config.author),
              since: timeOf(config.since, "From"),
              until: timeOf(config.until, "To"),
            }),
          },
        });
        return { output: listOutput(result) };
      },
    },
    get_file: {
      label: "Get File",
      description: "Read a text file from a repository.",
      keyPrefix: "file",
      install: "token",
      docs: {
        result:
          "{ path, name, sha, size, content, htmlUrl, downloadUrl }. content is the text of the file. Files over 1 MB and folders cannot be read. sha identifies this version of the file.",
      },
      output: fileOutput,
      sample: githubSamples.file,
      config: z.object({
        repository: z.json().default(""),
        path: z.json().default(""),
        branch: z.json().default(""),
      }),
      fields: [
        repositoryField,
        { kind: "text", name: "path", label: "File path", placeholder: "docs/readme.md" },
        {
          ...branchField,
          help: "Optional. A branch, tag or commit. Empty means the default branch.",
        },
      ],
      validate: (config) =>
        requireRepository(config) ?? (isBlank(config.path) ? "Enter a file path." : null),
      run: async ({ config, installed, http, signal }) => {
        const path = filePathOf(config.path);
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Contents",
          missing: "that file",
          request: {
            url: repositoryUrl(config, `/contents/${path}`),
            query: queryOf({ ref: optionalText(config.branch) }),
          },
        });
        if (Array.isArray(body)) {
          throw new Error(`${textOf(config.path)} is a folder. Enter the path of a file.`);
        }
        if (!isRecord(body) || body.type !== "file") {
          throw new Error(`${textOf(config.path)} is not a file this node can read.`);
        }
        const encoded = stringOf(body.content) ?? "";
        if (body.encoding !== "base64" || (!encoded && body.size !== 0)) {
          throw new Error("The file is larger than 1 MB, which is the most this node reads.");
        }
        return {
          output: {
            path: body.path ?? null,
            name: body.name ?? null,
            sha: body.sha ?? null,
            size: body.size ?? null,
            content: decodeFile(encoded),
            htmlUrl: body.html_url ?? null,
            downloadUrl: body.download_url ?? null,
          },
        };
      },
    },
    write_file: {
      label: "Write File",
      description: "Create a file or replace its content with a new commit.",
      keyPrefix: "written_file",
      install: "token",
      docs: {
        result:
          "{ created, path, sha, htmlUrl, commit { sha, message, htmlUrl } }. created is true when the file did not exist before. The file is replaced as a whole, so read it first with Get File to change only part of it. Up to 1 MB of text.",
      },
      output: writeFileOutput,
      sample: githubSamples.writtenFile,
      config: z.object({
        repository: z.json().default(""),
        path: z.json().default(""),
        content: z.json().default(""),
        message: z.json().default(""),
        branch: z.json().default(""),
      }),
      fields: [
        repositoryField,
        { kind: "text", name: "path", label: "File path", placeholder: "docs/changelog.md" },
        { kind: "textarea", name: "content", label: "Content", rows: 8 },
        {
          kind: "text",
          name: "message",
          label: "Commit message",
          placeholder: "Update changelog",
        },
        branchField,
      ],
      validate: (config) => {
        if (isBlank(config.path)) return "Enter a file path.";
        if (isBlank(config.message)) return "Enter a commit message.";
        return requireRepository(config);
      },
      run: async ({ config, installed, http, signal }) => {
        const url = repositoryUrl(config, `/contents/${filePathOf(config.path)}`);
        const branch = optionalText(config.branch);
        const content = encodeFile(textOf(config.content));
        const message = requiredText(config.message, "a commit message");
        const existing = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Contents",
          allowMissing: true,
          request: { url, query: queryOf({ ref: branch }) },
        });
        if (Array.isArray(existing)) {
          throw new Error(`${textOf(config.path)} is a folder. Enter the path of a file.`);
        }
        const sha = isRecord(existing) ? stringOf(existing.sha) : null;
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Contents",
          writes: true,
          missing: "that repository or branch",
          request: { method: "PUT", url, json: withoutEmpty({ message, content, branch, sha }) },
        });
        const file = isRecord(body) && isRecord(body.content) ? body.content : {};
        const commit = isRecord(body) && isRecord(body.commit) ? body.commit : {};
        return {
          output: {
            created: sha === null,
            path: file.path ?? null,
            sha: file.sha ?? null,
            htmlUrl: file.html_url ?? null,
            commit: {
              sha: commit.sha ?? null,
              message: commit.message ?? null,
              htmlUrl: commit.html_url ?? null,
            },
          },
        };
      },
    },
    list_releases: {
      label: "List Releases",
      description: "See the releases of a repository, newest first.",
      keyPrefix: "releases",
      install: "token",
      docs: {
        result: `${listDocs} Each item has ${releaseDocs}. Drafts show only when the token may write to the repository.`,
      },
      output: releaseListOutput,
      sample: githubSamples.releaseList,
      config: z.object({ repository: z.json().default(""), limit: limitConfig }),
      fields: [repositoryField, limitField],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Contents",
          missing: "that repository",
          max: limitOf(config.limit, defaultLimit),
          request: { url: repositoryUrl(config, "/releases") },
        });
        return { output: listOutput(result) };
      },
    },
    create_release: {
      label: "Create Release",
      description: "Publish a release for a tag, or save it as a draft.",
      keyPrefix: "release",
      install: "token",
      docs: {
        result: `The new release with ${releaseDocs}. A tag that does not exist yet is created on the target.`,
      },
      output: releaseOutput,
      sample: githubSamples.release,
      config: z.object({
        repository: z.json().default(""),
        tag: z.json().default(""),
        name: z.json().default(""),
        body: z.json().default(""),
        target: z.json().default(""),
        generateNotes: z.enum(choices).default("no"),
        draft: z.enum(choices).default("no"),
        prerelease: z.enum(choices).default("no"),
      }),
      fields: [
        repositoryField,
        { kind: "text", name: "tag", label: "Tag", placeholder: "v1.2.0" },
        {
          kind: "text",
          name: "name",
          label: "Title",
          help: "Optional. Leave empty to use the tag.",
        },
        {
          kind: "textarea",
          name: "body",
          label: "Notes",
          rows: 5,
          help: "Optional. Markdown works here.",
        },
        {
          kind: "text",
          name: "target",
          label: "Target",
          placeholder: "main",
          help: "Optional. The branch or commit to tag when the tag is new. Empty means the default branch.",
        },
        {
          kind: "select",
          name: "generateNotes",
          label: "Write notes from merged pull requests",
          options: yesNoOptions,
        },
        { kind: "select", name: "draft", label: "Save as a draft", options: yesNoOptions },
        {
          kind: "select",
          name: "prerelease",
          label: "Mark as a pre-release",
          options: yesNoOptions,
        },
      ],
      validate: (config) =>
        requireRepository(config) ?? (isBlank(config.tag) ? "Enter a tag." : null),
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Contents",
          writes: true,
          missing: "that repository",
          request: {
            method: "POST",
            url: repositoryUrl(config, "/releases"),
            json: withoutEmpty({
              tag_name: requiredText(config.tag, "a tag"),
              name: optionalText(config.name),
              body: optionalText(config.body),
              target_commitish: optionalText(config.target),
              generate_release_notes: config.generateNotes === "yes",
              draft: config.draft === "yes",
              prerelease: config.prerelease === "yes",
            }),
          },
        });
        return { output: shapeOf(body) };
      },
    },
    run_workflow: {
      label: "Run Workflow",
      description: "Start a GitHub Actions workflow that has a workflow_dispatch trigger.",
      keyPrefix: "workflow_start",
      install: "token",
      docs: {
        result:
          "{ started, workflow, ref }. GitHub starts the run in the background and does not say which run it is, so use List Workflow Runs afterwards to find it.",
      },
      output: runWorkflowOutput,
      sample: githubSamples.runWorkflow,
      config: z.object({
        repository: z.json().default(""),
        workflow: z.json().default(""),
        ref: z.json().default(""),
        inputs: z.array(pairSchema).default([]),
      }),
      fields: [
        repositoryField,
        {
          kind: "text",
          name: "workflow",
          label: "Workflow",
          placeholder: "deploy.yml",
          help: "The file name of the workflow in .github/workflows, or its ID.",
        },
        {
          kind: "text",
          name: "ref",
          label: "Branch or tag",
          placeholder: "main",
          help: "The branch or tag whose version of the workflow runs.",
        },
        {
          kind: "pairs",
          name: "inputs",
          label: "Inputs",
          keyPlaceholder: "environment",
          valuePlaceholder: "production",
          help: "Optional. The inputs the workflow declares under workflow_dispatch.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.workflow)) return "Enter a workflow.";
        if (isBlank(config.ref)) return "Enter a branch or tag.";
        return requireRepository(config);
      },
      run: async ({ config, installed, http, signal }) => {
        const workflow = requiredText(config.workflow, "a workflow file name or ID");
        const ref = requiredText(config.ref, "a branch or tag");
        const inputs: Record<string, JsonValue> = {};
        for (const pair of config.inputs) {
          if (pair.key.trim()) inputs[pair.key.trim()] = pair.value;
        }
        await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Actions",
          writes: true,
          missing: "that workflow",
          request: {
            method: "POST",
            url: repositoryUrl(
              config,
              `/actions/workflows/${workflowPathOf(config.workflow)}/dispatches`,
            ),
            json: { ref, inputs },
          },
        });
        return { output: { started: true, workflow, ref } };
      },
    },
    list_workflow_runs: {
      label: "List Workflow Runs",
      description: "See the latest GitHub Actions runs of a repository or of one workflow.",
      keyPrefix: "workflow_runs",
      install: "token",
      docs: {
        result: `${listDocs} Each item is a run with ${runDocs}. conclusion is null until the run has finished.`,
      },
      output: workflowRunListOutput,
      sample: githubSamples.workflowRunList,
      config: z.object({
        repository: z.json().default(""),
        workflow: z.json().default(""),
        branch: z.json().default(""),
        status: z.enum(runStatuses).default("any"),
        limit: limitConfig,
      }),
      fields: [
        repositoryField,
        {
          kind: "text",
          name: "workflow",
          label: "Workflow",
          placeholder: "deploy.yml",
          help: "Optional. The file name or ID of one workflow. Empty means every workflow.",
        },
        { ...branchField, help: "Optional. Only runs on this branch." },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "queued", label: "Queued" },
            { value: "in_progress", label: "In progress" },
            { value: "completed", label: "Finished" },
            { value: "success", label: "Succeeded" },
            { value: "failure", label: "Failed" },
            { value: "cancelled", label: "Cancelled" },
          ],
        },
        limitField,
      ],
      validate: requireRepository,
      run: async ({ config, installed, http, signal }) => {
        const path = isBlank(config.workflow)
          ? "/actions/runs"
          : `/actions/workflows/${workflowPathOf(config.workflow)}/runs`;
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "Actions",
          missing: "that repository or workflow",
          max: limitOf(config.limit, defaultLimit),
          itemsKey: "workflow_runs",
          request: {
            url: repositoryUrl(config, path),
            query: queryOf({
              branch: optionalText(config.branch),
              status: config.status === "any" ? null : config.status,
            }),
          },
        });
        return { output: listOutput(result) };
      },
    },
    get_workflow_run: {
      label: "Get Workflow Run",
      description: "Check whether a GitHub Actions run has finished and how it went.",
      keyPrefix: "workflow_run",
      install: "token",
      docs: {
        result: `A run with ${runDocs}. status is queued, in_progress or completed. conclusion is success, failure, cancelled, skipped or timed_out once the run has finished, and null before that.`,
      },
      output: workflowRunOutput,
      sample: githubSamples.workflowRun,
      config: z.object(runConfig),
      fields: [repositoryField, runField],
      validate: requireRun,
      run: async ({ config, installed, http, signal }) => {
        const body = await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Actions",
          missing: "that run",
          request: { url: runUrl(config) },
        });
        return { output: shapeOf(body) };
      },
    },
    rerun_workflow_run: {
      label: "Re-run Workflow Run",
      description: "Run a finished GitHub Actions run again, all of it or only the failed jobs.",
      keyPrefix: "rerun",
      install: "token",
      docs: {
        result:
          "{ rerun, runId }. The run keeps its ID and gets a new attempt. Use Get Workflow Run to follow it.",
      },
      output: rerunOutput,
      sample: githubSamples.rerun,
      config: z.object({ ...runConfig, failedOnly: z.enum(choices).default("no") }),
      fields: [
        repositoryField,
        runField,
        {
          kind: "select",
          name: "failedOnly",
          label: "Only the failed jobs",
          options: yesNoOptions,
        },
      ],
      validate: requireRun,
      run: async ({ config, installed, http, signal }) => {
        await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Actions",
          writes: true,
          missing: "that run",
          request: {
            method: "POST",
            url: runUrl(config, config.failedOnly === "yes" ? "/rerun-failed-jobs" : "/rerun"),
          },
        });
        return { output: { rerun: true, runId: numberOf(config.runId, "a run ID") } };
      },
    },
    cancel_workflow_run: {
      label: "Cancel Workflow Run",
      description: "Stop a GitHub Actions run that is queued or in progress.",
      keyPrefix: "cancelled_run",
      install: "token",
      docs: {
        result:
          "{ cancelled, runId }. GitHub stops the jobs shortly after. The node fails when the run has already finished.",
      },
      output: cancelOutput,
      sample: githubSamples.cancel,
      config: z.object(runConfig),
      fields: [repositoryField, runField],
      validate: requireRun,
      run: async ({ config, installed, http, signal }) => {
        await callGitHub({
          http,
          values: installed,
          signal,
          permission: "Actions",
          writes: true,
          missing: "that run",
          request: { method: "POST", url: runUrl(config, "/cancel") },
        });
        return { output: { cancelled: true, runId: numberOf(config.runId, "a run ID") } };
      },
    },
  },
});
