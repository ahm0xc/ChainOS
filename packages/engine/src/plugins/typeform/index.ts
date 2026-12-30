import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import {
  apiBaseOf,
  apiHosts,
  authorizationOf,
  callTypeform,
  isRecord,
  listOf,
  listPages,
  maxListResults,
  numberOf,
  stringOf,
  tokenOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  choiceLabelsOf,
  fileNameOf,
  fileUrlOf,
  formIdOf,
  formStates,
  idOf,
  isBlank,
  jsonListOf,
  limitOf,
  responseIdsOf,
  orders,
  responseStatuses,
  timeOf,
} from "./input.ts";
import {
  choicesOutput,
  deletedFormOutput,
  deletedResponsesOutput,
  fileOutput,
  formOutput,
  formsOutput,
  insightsOutput,
  responseEventOutput,
  responseOutput,
  responsesOutput,
  updatedFormOutput,
  workspacesOutput,
} from "./outputs.ts";
import { typeformSamples } from "./samples.ts";
import { typeformSetup } from "./setup.ts";
import {
  fieldsOf,
  formOf,
  formSummaryOf,
  insightsOf,
  responseOf,
  titlesOf,
  workspaceOf,
} from "./shape.ts";
import {
  eventPayloadOf,
  eventTypesOf,
  rejectionOf,
  webhookSecretOf,
  webhookTagOf,
} from "./webhook.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

const defaultLimit = 100;

const maxDeletedResponses = 1000;

const choiceFieldTypes = ["dropdown", "multiple_choice", "ranking"];

const copiedFormDropKeys = ["id", "_links", "created_at", "last_updated_at", "published_at"];

const sortFields: Record<(typeof responseStatuses)[number], string> = {
  completed: "submitted_at",
  partial: "staged_at",
  both: "landed_at",
};

const responseTypes: Record<(typeof responseStatuses)[number], string> = {
  completed: "completed",
  partial: "partial",
  both: "completed,partial",
};

const formField: FieldSpec = {
  kind: "text",
  name: "formId",
  label: "Form ID",
  placeholder: "abc123",
  help: "The ID in the form's address, such as abc123 in form.typeform.com/to/abc123. The whole address works too.",
};

const workspaceField: FieldSpec = {
  kind: "text",
  name: "workspaceId",
  label: "Workspace ID",
  placeholder: "a1b2c3",
  help: "Optional. List Workspaces shows the IDs.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const limitConfig = z.json().default(String(defaultLimit));

const answerDocs =
  "answers is a list of { fieldId, ref, title, type, value }. byTitle maps each question's title to its answer and byRef maps each question's ref to its answer. A choice answer is its label, a multiple choice answer is a list of labels, and a file upload is a file URL that Download File can fetch. hidden holds the hidden fields, variables the form's variables and score the quiz score. submittedAt is null for a partial response.";

const responseDocs = `{ id, landedAt, submittedAt, answers, byRef, byTitle, hidden, variables, score, metadata }. ${answerDocs}`;

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireForm(config: Record<string, JsonValue>) {
  return isBlank(config.formId) ? "Enter a form ID." : null;
}

function workspaceLinkOf(installed: InstallValues | null, value: JsonValue) {
  if (isBlank(value)) return null;
  return { href: `${apiBaseOf(installed)}/workspaces/${idOf(value, "workspace ID")}` };
}

function getForm(call: Call, formId: string) {
  return callTypeform({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    scope: "forms:read",
    missing: "that form",
    path: `/forms/${formId}`,
  });
}

async function titlesOfForm(call: Call, formId: string) {
  const form = await getForm(call, formId);
  return titlesOf(fieldsOf(isRecord(form) ? form.fields : null));
}

function withoutIds(value: JsonValue): JsonValue {
  if (Array.isArray(value)) return value.map(withoutIds);
  if (!isRecord(value)) return value;
  const copy: JsonRecord = {};
  for (const [key, item] of Object.entries(value)) {
    if (key !== "id") copy[key] = withoutIds(item);
  }
  return copy;
}

function copyOfForm(form: JsonRecord) {
  const copy: JsonRecord = {};
  for (const [key, item] of Object.entries(form)) {
    if (!copiedFormDropKeys.includes(key)) copy[key] = withoutIds(item);
  }
  return copy;
}

function findField(fields: JsonValue | undefined, wanted: string): JsonRecord | null {
  const lowered = wanted.toLowerCase();
  for (const field of listOf(fields)) {
    if (!isRecord(field)) continue;
    const title = stringOf(field.title)?.trim().toLowerCase();
    if (field.id === wanted || field.ref === wanted || title === lowered) return field;
    const nested = findField(isRecord(field.properties) ? field.properties.fields : null, wanted);
    if (nested) return nested;
  }
  return null;
}

export const typeformPlugin = definePlugin({
  id: "typeform",
  name: "Typeform",
  description: "Start workflows from form responses, and read and manage forms and responses.",
  icon: "ClipboardText",
  hosts: apiHosts,
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: authorizationOf(values) }),
      label: "Typeform account",
      description: "Read forms and responses, and react to new submissions.",
      setupGuide: "/plugins/typeform/#set-up",
      setup: typeformSetup,
      fields: [
        {
          kind: "secret",
          name: "token",
          label: "Personal access token",
          placeholder: "tfp_...",
        },
        {
          kind: "text",
          name: "apiBase",
          label: "API address",
          placeholder: "https://api.typeform.com",
          help: "Optional. Only for accounts in an EU data center.",
          optional: true,
        },
      ],
      test: async ({ values, http, signal }) => {
        const body = await callTypeform({
          http,
          values,
          signal,
          scope: "accounts:read",
          path: "/me",
        });
        const name = isRecord(body) ? (stringOf(body.alias) ?? stringOf(body.email)) : null;
        return name ? `Connected to Typeform as ${name}.` : "Connected to Typeform.";
      },
    },
  },
  triggers: {
    response: {
      kind: "webhook",
      label: "New Response",
      description: "Start the workflow when someone submits a form.",
      keyPrefix: "typeform_response",
      install: "token",
      docs: {
        result: `{ eventId, eventType, isPartial, formId, formTitle, id, landedAt, submittedAt, answers, byRef, byTitle, hidden, variables, score, ending, payload }. ${answerDocs} ending is the { id, ref } of the ending the person saw. payload is the full Typeform payload. Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the form and turning it off removes it, so the token needs the webhooks:write scope. Typeform can deliver a response twice, so use eventId to skip repeats. After replacing the token, turn the workflow off and on again.`,
      },
      output: responseEventOutput,
      sample: typeformSamples.response,
      config: z.object({
        formId: z.json().default(""),
        responses: z.enum(responseStatuses).default("completed"),
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "responses",
          label: "Responses",
          help: "Partial responses are sent when someone leaves a form without submitting it, and need a Typeform plan that includes them.",
          options: [
            { value: "completed", label: "Submitted responses" },
            { value: "partial", label: "Partial responses" },
            { value: "both", label: "Submitted and partial responses" },
          ],
        },
      ],
      validate: requireForm,
      method: () => "POST",
      parse: async ({ request, installed, state }) => {
        const secret = savedSecretOf(state) ?? (await webhookSecretOf(tokenOf(installed)));
        const rejection = await rejectionOf(request, secret);
        if (rejection) return answerOf(401, { error: rejection });
        const payload = eventPayloadOf(request.body);
        return payload ? { payload } : answerOf(200, { skipped: true });
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const formId = formIdOf(config.formId);
        const tag = webhookTagOf(webhookUrl);
        const secret = newWebhookSecret();
        await callTypeform({
          http,
          values: installed,
          signal,
          scope: "webhooks:write",
          missing: "that form",
          path: `/forms/${formId}/webhooks/${tag}`,
          request: {
            method: "PUT",
            json: {
              url: webhookUrl,
              enabled: true,
              verify_ssl: true,
              secret,
              event_types: eventTypesOf(config.responses),
            },
          },
        });
        return { formId, tag, secret };
      },
      disable: async ({ installed, http, signal, state }) => {
        const formId = isRecord(state) ? stringOf(state.formId) : null;
        const tag = isRecord(state) ? stringOf(state.tag) : null;
        if (!formId || !tag) return;
        await callTypeform({
          http,
          values: installed,
          signal,
          scope: "webhooks:write",
          allowMissing: true,
          path: `/forms/${formId}/webhooks/${tag}`,
          request: { method: "DELETE" },
        });
      },
    },
  },
  actions: {
    list_responses: {
      label: "List Responses",
      description: "Read the responses of a form, with filters for dates and text.",
      keyPrefix: "responses",
      install: "token",
      docs: {
        result: `{ count, total, hasMore, items }. total is how many responses match and hasMore is true when that is more than the most results asked for. Each item is ${responseDocs} Typeform can take up to 30 minutes to list a new response.`,
      },
      output: responsesOutput,
      sample: typeformSamples.list_responses,
      config: z.object({
        formId: z.json().default(""),
        status: z.enum(responseStatuses).default("completed"),
        since: z.json().default(""),
        until: z.json().default(""),
        query: z.json().default(""),
        order: z.enum(orders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        formField,
        {
          kind: "select",
          name: "status",
          label: "Responses",
          options: [
            { value: "completed", label: "Submitted responses" },
            { value: "partial", label: "Partial responses" },
            { value: "both", label: "Submitted and partial responses" },
          ],
        },
        {
          kind: "text",
          name: "since",
          label: "Since",
          placeholder: "2026-12-01T00:00:00Z",
          help: "Optional. Only responses from this date and time on.",
        },
        {
          kind: "text",
          name: "until",
          label: "Until",
          placeholder: "2026-12-31T23:59:59Z",
          help: "Optional. Only responses up to this date and time.",
        },
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "{{ trigger.body.email }}",
          help: "Optional. Only responses with this exact text in an answer, a hidden field or a variable.",
        },
        {
          kind: "select",
          name: "order",
          label: "Order",
          options: [
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
          ],
        },
        limitField,
      ],
      validate: requireForm,
      run: async ({ config, installed, http, signal }) => {
        const formId = formIdOf(config.formId);
        const limit = limitOf(config.limit, defaultLimit);
        const since = timeOf(config.since, "Since");
        const until = timeOf(config.until, "Until");
        const query = textOf(config.query).trim();
        const call = { http, installed, signal };
        const body = await callTypeform({
          http,
          values: installed,
          signal,
          scope: "responses:read",
          missing: "that form",
          path: `/forms/${formId}/responses`,
          request: {
            query: {
              page_size: String(limit),
              response_type: responseTypes[config.status],
              sort: `${sortFields[config.status]},${config.order === "newest" ? "desc" : "asc"}`,
              ...(since ? { since } : {}),
              ...(until ? { until } : {}),
              ...(query ? { query } : {}),
            },
          },
        });
        const received = isRecord(body) ? listOf(body.items) : [];
        const titles = received.length > 0 ? await titlesOfForm(call, formId) : new Map();
        const items = received.map((item) => responseOf(item, titles));
        const total = (isRecord(body) ? numberOf(body.total_items) : null) ?? items.length;
        return { output: { count: items.length, total, hasMore: total > items.length, items } };
      },
    },
    get_response: {
      label: "Get Response",
      description: "Read one response of a form by its ID.",
      keyPrefix: "response",
      install: "token",
      docs: { result: responseDocs },
      output: responseOutput,
      sample: typeformSamples.get_response,
      config: z.object({ formId: z.json().default(""), responseId: z.json().default("") }),
      fields: [
        formField,
        {
          kind: "text",
          name: "responseId",
          label: "Response ID",
          placeholder: "{{ trigger.id }}",
          help: "The id of a response from the trigger or from List Responses.",
        },
      ],
      validate: (config) =>
        requireForm(config) ?? (isBlank(config.responseId) ? "Enter a response ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const formId = formIdOf(config.formId);
        const responseId = idOf(config.responseId, "response ID");
        const body = await callTypeform({
          http,
          values: installed,
          signal,
          scope: "responses:read",
          missing: "that form",
          path: `/forms/${formId}/responses`,
          request: {
            query: { included_response_ids: responseId, response_type: responseTypes.both },
          },
        });
        const found = isRecord(body) ? listOf(body.items)[0] : undefined;
        if (!found) {
          throw new Error(
            `Typeform has no response ${responseId} on this form. A new response can take up to 30 minutes to show up.`,
          );
        }
        const titles = await titlesOfForm({ http, installed, signal }, formId);
        return { output: responseOf(found, titles) };
      },
    },
    delete_responses: {
      label: "Delete Responses",
      description: "Delete responses of a form for good.",
      keyPrefix: "deleted_responses",
      install: "token",
      docs: {
        result:
          "{ formId, responseIds, count }. Typeform deletes the responses shortly after and ignores IDs it does not know.",
      },
      output: deletedResponsesOutput,
      sample: typeformSamples.delete_responses,
      config: z.object({ formId: z.json().default(""), responseIds: z.json().default("") }),
      fields: [
        formField,
        {
          kind: "textarea",
          name: "responseIds",
          label: "Response IDs",
          rows: 3,
          placeholder: "{{ trigger.id }}",
          help: `One response ID per line, or a list. At most ${maxDeletedResponses} at a time.`,
        },
      ],
      validate: (config) =>
        requireForm(config) ??
        (isBlank(config.responseIds) ? "Enter at least one response ID." : null),
      run: async ({ config, installed, http, signal, node, evaluate }) => {
        const formId = formIdOf(config.formId);
        const found = await responseIdsOf(node.config.responseIds, config.responseIds, evaluate);
        const responseIds = found.map((id) => idOf(id, "response ID"));
        if (responseIds.length === 0) throw new Error("Enter at least one response ID.");
        if (responseIds.length > maxDeletedResponses) {
          throw new Error(
            `Typeform deletes at most ${maxDeletedResponses} responses at a time, and this is ${responseIds.length}.`,
          );
        }
        await callTypeform({
          http,
          values: installed,
          signal,
          scope: "responses:write",
          missing: "that form",
          path: `/forms/${formId}/responses`,
          request: { method: "DELETE", json: { included_response_ids: responseIds } },
        });
        return { output: { formId, responseIds, count: responseIds.length } };
      },
    },
    download_file: {
      label: "Download File",
      description: "Download a file that someone uploaded in a response.",
      keyPrefix: "typeform_file",
      install: "token",
      docs: {
        result:
          "{ file }. file can be passed to any node that takes a file, such as an upload or an email attachment.",
      },
      output: fileOutput,
      config: z.object({ fileUrl: z.json().default(""), name: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "fileUrl",
          label: "File URL",
          placeholder: '{{ trigger.byTitle["Upload your CV"] }}',
          help: "The value of a file upload answer.",
        },
        {
          kind: "text",
          name: "name",
          label: "File name",
          help: "Optional. Leave empty to keep the name Typeform gave the file.",
        },
      ],
      validate: (config) => (isBlank(config.fileUrl) ? "Enter a file URL." : null),
      run: async ({ config, installed, http }) => {
        const url = fileUrlOf(config.fileUrl);
        const name = textOf(config.name).trim() || fileNameOf(url);
        const response = await http.downloadFile(
          {
            url: url.toString(),
            headers: authorizationOf(installed),
            timeoutMs: 60_000,
            failOnErrorStatus: false,
          },
          { name },
        );
        if (response.status >= 400 || !response.file) {
          throw new Error(
            response.status === 404
              ? "Typeform could not find that file. Check the file URL and that the response still exists."
              : `Typeform could not send the file (status ${response.status}). The token needs the responses:read scope.`,
          );
        }
        return { output: { file: response.file } };
      },
    },
    list_forms: {
      label: "List Forms",
      description: "List the forms of the account, or search them by title.",
      keyPrefix: "forms",
      install: "token",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, title, url, isPublic, createdAt, lastUpdatedAt }. url is the address people fill the form in at. isPublic is false for a closed form.",
      },
      output: formsOutput,
      sample: typeformSamples.list_forms,
      config: z.object({
        search: z.json().default(""),
        workspaceId: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "Feedback",
          help: "Optional. Only forms with this text in the title.",
        },
        workspaceField,
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const search = textOf(config.search).trim();
        const workspaceId = isBlank(config.workspaceId)
          ? null
          : idOf(config.workspaceId, "workspace ID");
        const result = await listPages({
          http,
          values: installed,
          signal,
          scope: "forms:read",
          missing: "that workspace",
          max: limitOf(config.limit, defaultLimit),
          path: "/forms",
          request: {
            query: {
              ...(search ? { search } : {}),
              ...(workspaceId ? { workspace_id: workspaceId } : {}),
            },
          },
        });
        const items = result.items.map(formSummaryOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    get_form: {
      label: "Get Form",
      description: "Read a form and its questions.",
      keyPrefix: "form",
      install: "token",
      docs: {
        result:
          "{ id, title, url, isPublic, createdAt, lastUpdatedAt, type, language, workspaceId, fields, hiddenFields, form }. fields is a flat list of { id, ref, title, type, required, choices, group }, where choices holds the labels of a choice question and group is the title of the question group it sits in. form is the full Typeform definition.",
      },
      output: formOutput,
      sample: typeformSamples.get_form,
      config: z.object({ formId: z.json().default("") }),
      fields: [formField],
      validate: requireForm,
      run: async ({ config, installed, http, signal }) => ({
        output: formOf(await getForm({ http, installed, signal }, formIdOf(config.formId))),
      }),
    },
    create_form: {
      label: "Create Form",
      description: "Create a form, empty or with questions.",
      keyPrefix: "new_form",
      install: "token",
      docs: { result: "The new form, as returned by Get Form." },
      output: formOutput,
      sample: typeformSamples.create_form,
      config: z.object({
        title: z.json().default(""),
        workspaceId: z.json().default(""),
        fields: z.json().default(""),
      }),
      fields: [
        { kind: "text", name: "title", label: "Title", placeholder: "Customer feedback" },
        workspaceField,
        {
          kind: "code",
          language: "json",
          name: "fields",
          label: "Questions (JSON)",
          placeholder: '[{ "type": "short_text", "title": "What is your name?" }]',
          help: "Optional. A list of Typeform fields, each with a type and a title. Leave empty for a form without questions.",
        },
      ],
      validate: (config) => (isBlank(config.title) ? "Enter a title." : null),
      run: async ({ config, installed, http, signal }) => {
        const title = textOf(config.title).trim();
        if (!title) throw new Error("Enter a title.");
        const workspace = workspaceLinkOf(installed, config.workspaceId);
        const fields = jsonListOf(config.fields, "Questions (JSON)");
        const body = await callTypeform({
          http,
          values: installed,
          signal,
          scope: "forms:write",
          missing: "that workspace",
          path: "/forms",
          request: {
            method: "POST",
            json: { title, ...(workspace ? { workspace } : {}), ...(fields ? { fields } : {}) },
          },
        });
        return { output: formOf(body) };
      },
    },
    duplicate_form: {
      label: "Duplicate Form",
      description: "Copy a form with its questions, logic and design.",
      keyPrefix: "form_copy",
      install: "token",
      docs: {
        result: "The new form, as returned by Get Form. Responses are not copied.",
      },
      output: formOutput,
      sample: typeformSamples.duplicate_form,
      config: z.object({
        formId: z.json().default(""),
        title: z.json().default(""),
        workspaceId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "title",
          label: "Title",
          help: "Optional. Leave empty to use the title of the form followed by (copy).",
        },
        {
          ...workspaceField,
          help: "Optional. Leave empty to keep the copy in the same workspace.",
        },
      ],
      validate: requireForm,
      run: async ({ config, installed, http, signal }) => {
        const source = await getForm({ http, installed, signal }, formIdOf(config.formId));
        if (!isRecord(source)) throw new Error("Typeform did not return a form.");
        const workspace = workspaceLinkOf(installed, config.workspaceId);
        const title = textOf(config.title).trim() || `${stringOf(source.title) ?? "Form"} (copy)`;
        const body = await callTypeform({
          http,
          values: installed,
          signal,
          scope: "forms:write",
          missing: "that workspace",
          path: "/forms",
          request: {
            method: "POST",
            json: { ...copyOfForm(source), title, ...(workspace ? { workspace } : {}) },
          },
        });
        return { output: formOf(body) };
      },
    },
    update_form: {
      label: "Update Form",
      description: "Rename a form, open or close it, or move it to another workspace.",
      keyPrefix: "updated_form",
      install: "token",
      docs: {
        result:
          "{ formId, changed }. changed lists what was set, from title, isPublic and workspace.",
      },
      output: updatedFormOutput,
      sample: typeformSamples.update_form,
      config: z.object({
        formId: z.json().default(""),
        title: z.json().default(""),
        state: z.enum(formStates).default("keep"),
        workspaceId: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "title",
          label: "Title",
          help: "Optional. Leave empty to keep the title.",
        },
        {
          kind: "select",
          name: "state",
          label: "Accepting responses",
          options: [
            { value: "keep", label: "Leave as it is" },
            { value: "open", label: "Open the form" },
            { value: "closed", label: "Close the form" },
          ],
        },
        {
          ...workspaceField,
          help: "Optional. Moves the form to this workspace.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        const changes =
          !isBlank(config.title) || !isBlank(config.workspaceId) || config.state !== "keep";
        return changes ? null : "Fill in at least one field to change.";
      },
      run: async ({ config, installed, http, signal }) => {
        const formId = formIdOf(config.formId);
        const title = textOf(config.title).trim();
        const workspace = workspaceLinkOf(installed, config.workspaceId);
        const operations: { op: "replace"; path: string; value: JsonValue }[] = [];
        const changed: string[] = [];
        if (title) {
          operations.push({ op: "replace", path: "/title", value: title });
          changed.push("title");
        }
        if (config.state !== "keep") {
          operations.push({
            op: "replace",
            path: "/settings/is_public",
            value: config.state === "open",
          });
          changed.push("isPublic");
        }
        if (workspace) {
          operations.push({ op: "replace", path: "/workspace", value: workspace });
          changed.push("workspace");
        }
        if (operations.length === 0) throw new Error("Fill in at least one field to change.");
        await callTypeform({
          http,
          values: installed,
          signal,
          scope: "forms:write",
          missing: "that form",
          path: `/forms/${formId}`,
          request: { method: "PATCH", json: operations },
        });
        return { output: { formId, changed } };
      },
    },
    set_choices: {
      label: "Set Question Choices",
      description: "Replace the options of a dropdown, multiple choice or ranking question.",
      keyPrefix: "choices",
      install: "token",
      docs: {
        result:
          "{ formId, fieldId, title, choices }. choices is the new list of labels. A choice whose label stays the same keeps its ID, so logic that points at it keeps working.",
      },
      output: choicesOutput,
      sample: typeformSamples.set_choices,
      config: z.object({
        formId: z.json().default(""),
        question: z.json().default(""),
        choices: z.json().default(""),
      }),
      fields: [
        formField,
        {
          kind: "text",
          name: "question",
          label: "Question",
          placeholder: "Which plan are you on?",
          help: "The title, the ref or the ID of the question. Get Form shows all three.",
        },
        {
          kind: "textarea",
          name: "choices",
          label: "Choices",
          rows: 5,
          placeholder: "Free\nPro\nTeam",
          help: "One choice per line, or a list.",
        },
      ],
      validate: (config) => {
        const missing = requireForm(config);
        if (missing) return missing;
        if (isBlank(config.question)) return "Enter a question.";
        return isBlank(config.choices) ? "Enter at least one choice." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const formId = formIdOf(config.formId);
        const wanted = textOf(config.question).trim();
        if (!wanted) throw new Error("Enter a question.");
        const labels = choiceLabelsOf(config.choices);
        if (labels.length === 0) throw new Error("Enter at least one choice.");
        const form = structuredClone(await getForm({ http, installed, signal }, formId));
        if (!isRecord(form)) throw new Error("Typeform did not return a form.");
        const field = findField(form.fields, wanted);
        if (!field) {
          throw new Error(
            `The form has no question ${wanted}. Use the title, the ref or the ID that Get Form shows.`,
          );
        }
        const type = stringOf(field.type) ?? "";
        if (!choiceFieldTypes.includes(type)) {
          throw new Error(
            `${stringOf(field.title) ?? wanted} is a ${type || "question"} without a list of choices. Pick a dropdown, multiple choice or ranking question.`,
          );
        }
        const properties = isRecord(field.properties) ? field.properties : {};
        const existing = listOf(properties.choices).filter(isRecord);
        field.properties = {
          ...properties,
          choices: labels.map(
            (label) => existing.find((choice) => choice.label === label) ?? { label },
          ),
        };
        delete form._links;
        await callTypeform({
          http,
          values: installed,
          signal,
          scope: "forms:write",
          missing: "that form",
          path: `/forms/${formId}`,
          request: { method: "PUT", json: form },
        });
        return {
          output: {
            formId,
            fieldId: stringOf(field.id),
            title: stringOf(field.title),
            choices: labels,
          },
        };
      },
    },
    delete_form: {
      label: "Delete Form",
      description: "Delete a form and all of its responses for good.",
      keyPrefix: "deleted_form",
      install: "token",
      docs: { result: "{ formId, deleted }." },
      output: deletedFormOutput,
      sample: typeformSamples.delete_form,
      config: z.object({ formId: z.json().default("") }),
      fields: [formField],
      validate: requireForm,
      run: async ({ config, installed, http, signal }) => {
        const formId = formIdOf(config.formId);
        await callTypeform({
          http,
          values: installed,
          signal,
          scope: "forms:write",
          missing: "that form",
          path: `/forms/${formId}`,
          request: { method: "DELETE" },
        });
        return { output: { formId, deleted: true } };
      },
    },
    get_insights: {
      label: "Get Form Insights",
      description: "Read the visits, completion rate and drop-offs of a form.",
      keyPrefix: "insights",
      install: "token",
      docs: {
        result:
          "{ responsesCount, totalVisits, uniqueVisits, completionRate, averageTime, platforms, questions }. completionRate is a percentage and averageTime is in seconds. platforms has the same numbers for each device type. questions is a list of { id, ref, title, type, views, dropoffs }, where dropoffs is how many people left the form at that question.",
      },
      output: insightsOutput,
      config: z.object({ formId: z.json().default("") }),
      fields: [formField],
      validate: requireForm,
      run: async ({ config, installed, http, signal }) => {
        const body = await callTypeform({
          http,
          values: installed,
          signal,
          scope: "forms:read",
          missing: "that form",
          path: `/insights/${formIdOf(config.formId)}/summary`,
        });
        return { output: insightsOf(body) };
      },
    },
    list_workspaces: {
      label: "List Workspaces",
      description: "List the workspaces of the account, or search them by name.",
      keyPrefix: "workspaces",
      install: "token",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, name, formCount, isShared, isDefault }.",
      },
      output: workspacesOutput,
      sample: typeformSamples.list_workspaces,
      config: z.object({ search: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          help: "Optional. Only workspaces with this text in the name.",
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const search = textOf(config.search).trim();
        const result = await listPages({
          http,
          values: installed,
          signal,
          scope: "workspaces:read",
          max: limitOf(config.limit, defaultLimit),
          path: "/workspaces",
          request: { query: search ? { search } : {} },
        });
        const items = result.items.map(workspaceOf);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
  },
});
