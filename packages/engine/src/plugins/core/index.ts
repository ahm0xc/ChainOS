import { resolveJsonSource, resolveTemplate, textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { scheduleOf } from "../../schedule.ts";
import { corePluginId, definePlugin } from "../contract.ts";
import { convertAction } from "./convert.ts";
import { cryptoAction } from "./crypto.ts";
import { dateTimeAction } from "./date-time.ts";
import { listActions } from "./list-nodes.ts";
import {
  isRecord,
  listOf,
  pathOf,
  pathsOf,
  valueAt,
  withValueAt,
  withoutValueAt,
} from "./lists.ts";
import {
  ifFields,
  loopFields,
  runIf,
  runSwitch,
  switchFields,
  switchOutput,
  switchOutputs,
  validateIf,
  validateSwitch,
} from "./logic.ts";
import { mergeFields, mergeInputsOf, mergeIssueOf, mergeOutputShape, runMerge } from "./merge.ts";
import { coreOutputs } from "./outputs.ts";
import { done, resolveJsonText, resolvePairs, resolveText } from "./resolve.ts";
import { coreSamples } from "./samples.ts";
import { coreConfigSchemas, hourSteps, httpMethods, minuteSteps, options } from "./schemas.ts";
import { runWait, upgradeWait, waitFields } from "./wait.ts";
import { webhookAccessOf, webhookFields, webhookIssue, webhookPayloadOf } from "./webhook.ts";

const weekdays = [
  { value: "1", label: "Monday" },
  { value: "2", label: "Tuesday" },
  { value: "3", label: "Wednesday" },
  { value: "4", label: "Thursday" },
  { value: "5", label: "Friday" },
  { value: "6", label: "Saturday" },
  { value: "0", label: "Sunday" },
];

function formFieldsIssue(value: JsonValue | undefined) {
  const fields = Array.isArray(value) ? value : [];
  const names = new Set<string>();
  for (const field of fields) {
    if (!field || typeof field !== "object" || Array.isArray(field)) continue;
    const raw = typeof field.name === "string" ? field.name : "";
    const name = raw.trim();
    if (!name) return "Give every form field a name.";
    if (raw !== name) {
      return "A form field name starts or ends with a space. Remove it.";
    }
    if (name === "__proto__" || name === "constructor") {
      return `The field name ${name} is reserved. Rename it.`;
    }
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || name.length > 64) {
      return `The field name ${name} is not valid. Use letters, numbers and underscores, starting with a letter.`;
    }
    if (names.has(name)) return `Two form fields share the name ${name}.`;
    names.add(name);
  }
  return null;
}

function childOutcomeOf(payload: JsonValue) {
  const record = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  return {
    output: record.output ?? null,
    error: typeof record.error === "string" ? record.error : null,
  };
}

function signedHeadersOf(headers: Record<string, string>, signed: Record<string, string>) {
  const names = new Set(Object.keys(signed).map((name) => name.toLowerCase()));
  const kept = Object.entries(headers).filter(([name]) => !names.has(name.toLowerCase()));
  return { ...Object.fromEntries(kept), ...signed };
}

function reshaped(
  item: JsonValue,
  renames: { from: string[]; to: string[] }[],
  removed: string[][],
  fields: Record<string, JsonValue>,
) {
  if (!isRecord(item)) {
    throw new Error("Start from must give an object or a list of objects.");
  }
  let result: JsonValue = item;
  for (const rename of renames) {
    const value = valueAt(result, rename.from);
    if (value === undefined) continue;
    result = withValueAt(withoutValueAt(result, rename.from), rename.to, value);
  }
  for (const path of removed) result = withoutValueAt(result, path);
  return isRecord(result) ? { ...result, ...fields } : result;
}

function isValidHeader(header: [string, string]) {
  try {
    new Headers([header]);
    return true;
  } catch {
    return false;
  }
}

export const corePlugin = definePlugin({
  id: corePluginId,
  name: "Core",
  description: "The built-in triggers, logic and data nodes.",
  icon: "Cube",
  hosts: [],
  triggers: {
    manual_trigger: {
      kind: "manual",
      label: "Manual Trigger",
      description: "Start the workflow from the Run button.",
      category: "trigger",
      keyPrefix: "manual",
      icon: "CursorClick",
      docs: {
        result: "The run input JSON.",
      },
      config: coreConfigSchemas.manual_trigger,
      output: coreOutputs.manual_trigger,
      fields: [
        {
          kind: "code",
          language: "json",
          name: "input",
          label: "Input",
          help: "JSON passed to the workflow as trigger when it is run by hand.",
        },
      ],
    },
    webhook_trigger: {
      kind: "webhook",
      label: "Webhook Trigger",
      description: "Start the workflow from an HTTP request.",
      category: "trigger",
      keyPrefix: "webhook",
      icon: "WebhooksLogo",
      docs: {
        result:
          "{ method, headers, query, body } of the HTTP request. headers never includes cookie, authorization, proxy-authorization or the header used for header authentication. rawBody is the body as text when Raw body is on. files holds each upload as a file, keyed by form field name or data for a binary body, when Accept files is on. jwt holds the token's claims with JWT authentication. authPassword, authHeaderValue, jwtKey and hmacSecret each take one project secret, written {{ secrets.NAME }}, and nothing else.",
      },
      config: coreConfigSchemas.webhook_trigger,
      output: coreOutputs.webhook_trigger,
      sample: coreSamples.webhook_trigger,
      validate: webhookIssue,
      fields: webhookFields,
      method: (config) => config.method,
      respondsLater: (config) => config.respond !== "immediately",
      access: webhookAccessOf,
      parse: ({ request, config }) => ({ payload: webhookPayloadOf(request, config) }),
    },
    form_trigger: {
      kind: "form",
      label: "Form Trigger",
      description: "Start the workflow from a hosted form.",
      category: "trigger",
      keyPrefix: "form",
      icon: "ClipboardText",
      docs: {
        result: "The submitted values, keyed by field name, for example {{ trigger.email }}.",
      },
      config: coreConfigSchemas.form_trigger,
      output: coreOutputs.form_trigger,
      validate: (config) => {
        const issue = formFieldsIssue(config.fields);
        if (issue) return issue;
        const redirectUrl = typeof config.redirectUrl === "string" ? config.redirectUrl.trim() : "";
        if (redirectUrl && !/^https?:\/\//.test(redirectUrl)) {
          return "The redirect URL must start with http:// or https://.";
        }
        return null;
      },
      fields: [
        {
          kind: "text",
          name: "title",
          label: "Form title",
          placeholder: "Contact us",
        },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 3,
          placeholder: "We usually reply within a day.",
        },
        { kind: "formFields", name: "fields", label: "Form fields" },
        {
          kind: "text",
          name: "completionTitle",
          label: "Completion title",
          placeholder: "Thank you",
        },
        {
          kind: "textarea",
          name: "completionMessage",
          label: "Completion message",
          rows: 3,
          placeholder: "Your response has been recorded.",
          help: "Shown on the form page after a submission.",
        },
        {
          kind: "text",
          name: "redirectUrl",
          label: "Redirect URL",
          placeholder: "https://example.com/thanks",
          help: "Send the visitor here after a submission instead of showing the completion message.",
        },
      ],
    },
    error_trigger: {
      kind: "error",
      label: "Error Trigger",
      description: "Start when another workflow fails.",
      category: "trigger",
      keyPrefix: "error",
      icon: "Warning",
      docs: {
        result:
          "{ workflow: { id, name }, run: { id, url, trigger, startedAt, finishedAt }, error: { message, nodeId, nodeKey, nodeType } }. Pick this workflow as the error workflow in another workflow's settings, and publish it. It runs when that workflow fails, except for runs started by hand.",
      },
      config: coreConfigSchemas.error_trigger,
      output: coreOutputs.error_trigger,
      sample: coreSamples.error_trigger,
      fields: [],
    },
    schedule_trigger: {
      kind: "schedule",
      label: "Schedule Trigger",
      description: "Start the workflow on a schedule.",
      category: "trigger",
      keyPrefix: "schedule",
      icon: "Clock",
      docs: {
        result:
          "{ scheduledAt, firedAt, cron, timezone }. Runs only while the workflow is published and on. Set timezone to an IANA name such as Europe/Berlin; a node added without one starts in the project's time zone. With frequency cron, cron takes five fields and runs at most once a minute.",
      },
      config: coreConfigSchemas.schedule_trigger,
      output: coreOutputs.schedule_trigger,
      sample: coreSamples.schedule_trigger,
      validate: (config) => {
        try {
          scheduleOf(config);
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : "The schedule is not valid.";
        }
      },
      fields: [
        {
          kind: "select",
          name: "frequency",
          label: "Run",
          options: [
            { value: "minutes", label: "Every few minutes" },
            { value: "hours", label: "Every few hours" },
            { value: "days", label: "Every day" },
            { value: "weeks", label: "Every week" },
            { value: "cron", label: "Custom cron expression" },
          ],
        },
        {
          kind: "select",
          name: "everyMinutes",
          label: "Every",
          options: minuteSteps.map((step) => ({
            value: step,
            label: step === "1" ? "1 minute" : `${step} minutes`,
          })),
          showWhen: { field: "frequency", equals: ["minutes"] },
        },
        {
          kind: "select",
          name: "everyHours",
          label: "Every",
          options: hourSteps.map((step) => ({
            value: step,
            label: step === "1" ? "1 hour" : `${step} hours`,
          })),
          showWhen: { field: "frequency", equals: ["hours"] },
        },
        {
          kind: "text",
          name: "minute",
          label: "Minute past the hour",
          placeholder: "0",
          showWhen: { field: "frequency", equals: ["hours"] },
        },
        {
          kind: "select",
          name: "weekday",
          label: "Day",
          options: weekdays,
          showWhen: { field: "frequency", equals: ["weeks"] },
        },
        {
          kind: "text",
          name: "time",
          label: "Time",
          placeholder: "09:00",
          help: "In 24-hour time, for example 17:30.",
          showWhen: { field: "frequency", equals: ["days", "weeks"] },
        },
        {
          kind: "text",
          name: "cron",
          label: "Cron expression",
          placeholder: "0 9 * * 1-5",
          help: "Five fields: minute, hour, day of month, month, day of week.",
          showWhen: { field: "frequency", equals: ["cron"] },
        },
        { kind: "timezone", name: "timezone", label: "Time zone" },
      ],
    },
  },
  actions: {
    http_request: {
      label: "HTTP Request",
      description: "Call an API or fetch a URL.",
      category: "action",
      keyPrefix: "http",
      icon: "Globe",
      templates: "raw",
      docs: {
        result: "{ status, headers, body }. body is parsed JSON when the response is JSON.",
      },
      config: coreConfigSchemas.http_request,
      output: coreOutputs.http_request,
      sample: coreSamples.http_request,
      fields: [
        {
          kind: "select",
          name: "method",
          label: "Method",
          options: options(httpMethods),
        },
        {
          kind: "text",
          name: "url",
          label: "URL",
          placeholder: "https://api.example.com/users/{{ trigger.body.id }}",
        },
        {
          kind: "credential",
          name: "credential",
          label: "Authentication",
          help: "A saved credential signs the request. It is sent only to the domains it allows, and its value never appears in run data.",
        },
        {
          kind: "pairs",
          name: "headers",
          label: "Headers",
          keyPlaceholder: "Authorization",
          valuePlaceholder: "Bearer {{ secrets.API_KEY }}",
        },
        {
          kind: "pairs",
          name: "query",
          label: "Query",
          keyPlaceholder: "page",
          valuePlaceholder: "1",
        },
        {
          kind: "select",
          name: "bodyType",
          label: "Body",
          options: [
            { value: "none", label: "None" },
            { value: "json", label: "JSON" },
            { value: "text", label: "Text" },
            { value: "form", label: "Form" },
          ],
        },
        {
          kind: "textarea",
          name: "body",
          label: "Body content",
          rows: 6,
          placeholder: '{ "email": "{{ trigger.body.email }}" }',
          help: "For Form, write one key=value pair per line.",
          showWhen: { field: "bodyType", equals: ["json", "text", "form"] },
        },
        {
          kind: "text",
          name: "timeoutSeconds",
          label: "Timeout in seconds",
        },
        {
          kind: "select",
          name: "retries",
          label: "Retries",
          options: options(["0", "1", "2", "3"]),
        },
        {
          kind: "select",
          name: "failOnErrorStatus",
          label: "On a 4xx or 5xx status",
          options: [
            { value: "yes", label: "Fail the node" },
            { value: "no", label: "Return the response" },
          ],
        },
      ],
      run: async ({ config, evaluate, http, httpAuth, setInput }) => {
        const url = (await resolveText(config.url, evaluate)).trim();
        const headers = await resolvePairs(config.headers, evaluate);
        const query = await resolvePairs(config.query, evaluate);
        let body: string | null = null;
        if (config.bodyType !== "none" && config.method !== "GET") {
          const resolved =
            config.bodyType === "json"
              ? textOf(await resolveJsonSource(config.body, evaluate))
              : await resolveText(config.body, evaluate);
          const hasContentType = Object.keys(headers).some(
            (key) => key.toLowerCase() === "content-type",
          );
          if (config.bodyType === "form") {
            const form = new URLSearchParams();
            for (const line of resolved.split("\n")) {
              const separator = line.indexOf("=");
              if (separator > 0) {
                form.append(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
              }
            }
            body = form.toString();
            if (!hasContentType) headers["Content-Type"] = "application/x-www-form-urlencoded";
          } else {
            body = resolved;
            if (!hasContentType) {
              headers["Content-Type"] =
                config.bodyType === "json" ? "application/json" : "text/plain";
            }
          }
        }
        setInput({ method: config.method, url, headers, query, body });
        if (!url) throw new Error("Enter a URL for the request.");
        const auth = config.credential ? await httpAuth(config.credential, url) : null;
        if (auth) {
          setInput({ method: config.method, url, credential: auth.name, headers, query, body });
        }
        const response = await http.request({
          method: config.method,
          url,
          headers: auth ? signedHeadersOf(headers, auth.headers) : headers,
          query: auth ? { ...query, ...auth.query } : query,
          body,
          timeoutMs: config.timeoutSeconds * 1000,
          retries: config.retries,
          failOnErrorStatus: config.failOnErrorStatus === "yes",
        });
        return done(response);
      },
    },
    code: {
      label: "Code",
      description: "Run JavaScript and return a value.",
      category: "data",
      keyPrefix: "code",
      icon: "Code",
      templates: "raw",
      docs: {
        result: "Whatever the code returns.",
      },
      config: coreConfigSchemas.code,
      output: coreOutputs.code,
      fields: [
        {
          kind: "code",
          language: "javascript",
          name: "code",
          label: "JavaScript",
          help: "trigger, nodes, secrets and loop are available, with today() and daysAgo(n) for dates. Return the value this node outputs.",
        },
      ],
      run: async ({ config, runCode, setInput }) => {
        setInput({ code: config.code });
        return done(await runCode(config.code));
      },
    },
    set: {
      label: "Set",
      description: "Build or reshape a JSON value.",
      category: "data",
      keyPrefix: "set",
      icon: "BracketsCurly",
      templates: "raw",
      docs: {
        result:
          "The object built from fields, or the parsed JSON. With source set to an object or a list of objects, that value with rename applied, then remove, then fields set on top; the same change is made to every object of a list.",
      },
      config: coreConfigSchemas.set,
      output: coreOutputs.set,
      fields: [
        {
          kind: "select",
          name: "mode",
          label: "Mode",
          options: [
            { value: "fields", label: "Fields" },
            { value: "json", label: "JSON" },
          ],
        },
        {
          kind: "pairs",
          name: "fields",
          label: "Fields",
          keyPlaceholder: "email",
          valuePlaceholder: "{{ trigger.body.email }}",
          showWhen: { field: "mode", equals: ["fields"] },
        },
        {
          kind: "text",
          name: "source",
          label: "Start from",
          placeholder: "{{ nodes.http_1.body }}",
          help: "An object, or a list of objects, to change. Leave empty to build a new object from the fields.",
          showWhen: { field: "mode", equals: ["fields"] },
        },
        {
          kind: "pairs",
          name: "rename",
          label: "Rename",
          keyPlaceholder: "first_name",
          valuePlaceholder: "firstName",
          help: "The field to rename and its new name. Used with Start from.",
          showWhen: { field: "mode", equals: ["fields"] },
        },
        {
          kind: "text",
          name: "remove",
          label: "Remove",
          placeholder: "password, internal.notes",
          help: "Fields to drop, separated by commas. Used with Start from.",
          showWhen: { field: "mode", equals: ["fields"] },
        },
        {
          kind: "code",
          language: "json",
          name: "json",
          label: "JSON",
          showWhen: { field: "mode", equals: ["json"] },
        },
      ],
      run: async ({ config, evaluate, setInput }) => {
        if (config.mode === "json") {
          const value = await resolveJsonText(config.json, evaluate);
          setInput({ mode: "json", json: value });
          return done(value);
        }
        const value: Record<string, JsonValue> = {};
        for (const field of config.fields) {
          const key = (await resolveText(field.key, evaluate)).trim();
          if (!key) continue;
          value[key] = await resolveTemplate(field.value, evaluate);
        }
        if (!config.source.trim()) {
          setInput({ mode: "fields", fields: value });
          return done(value);
        }
        const source = await resolveTemplate(config.source, evaluate);
        const renames: { from: string[]; to: string[] }[] = [];
        for (const pair of config.rename) {
          const from = pathOf(await resolveText(pair.key, evaluate));
          const to = pathOf(await resolveText(pair.value, evaluate));
          if (from.length > 0 && to.length > 0) renames.push({ from, to });
        }
        const removed = pathsOf(await resolveText(config.remove, evaluate));
        setInput({
          mode: "fields",
          source,
          fields: value,
          rename: renames.map((rename) => ({
            from: rename.from.join("."),
            to: rename.to.join("."),
          })),
          remove: removed.map((path) => path.join(".")),
        });
        if (isRecord(source)) return done(reshaped(source, renames, removed, value));
        return done(
          listOf(source, "Start from").map((item) => reshaped(item, renames, removed, value)),
        );
      },
    },
    if: {
      label: "If",
      description: "Take one of two branches.",
      category: "logic",
      keyPrefix: "if",
      icon: "GitBranch",
      templates: "raw",
      docs: {
        result: "The condition result.",
        outputs: "true, false",
      },
      config: coreConfigSchemas.if,
      output: coreOutputs.if,
      sample: coreSamples.if,
      fields: ifFields,
      outputs: () => [
        { id: "true", label: "True" },
        { id: "false", label: "False" },
      ],
      validate: validateIf,
      run: runIf,
    },
    switch: {
      label: "Switch",
      description: "Route by matching a value against cases.",
      category: "logic",
      keyPrefix: "switch",
      icon: "ArrowsSplit",
      templates: "raw",
      docs: {
        result:
          "matched is the id of the output that was followed. With matching set to all, outputs lists every one.",
        outputs:
          "mode value: one output per case id in config.cases. mode rules: one per rule id in config.rules. mode expression: 0 up to outputCount - 1. Plus default unless fallback is none",
      },
      config: coreConfigSchemas.switch,
      output: switchOutput,
      fields: switchFields,
      outputs: switchOutputs,
      validate: validateSwitch,
      run: runSwitch,
    },
    loop: {
      label: "Loop",
      description: "Repeat the nodes after Each, per item, per batch or until a condition is true.",
      category: "logic",
      keyPrefix: "loop",
      icon: "Repeat",
      templates: "raw",
      docs: {
        result:
          "Inside the each branch, read loop.item, loop.index and loop.items (the batch). After done, a list with the result of each pass.",
        outputs:
          "each (runs once per pass), done (runs after the last pass, or after a Stop Loop node ran)",
      },
      config: coreConfigSchemas.loop,
      output: coreOutputs.loop,
      fields: loopFields,
      outputs: () => [
        { id: "each", label: "Each" },
        { id: "done", label: "Done" },
      ],
      run: async () => {
        throw new Error("Loop nodes are run by the engine.");
      },
    },
    merge: {
      label: "Merge",
      description: "Bring branches back together and combine what they returned.",
      category: "logic",
      keyPrefix: "merge",
      icon: "ArrowsMerge",
      templates: "raw",
      docs: {
        result:
          "Depends on mode. append: one list of every input's items. object: { <input name>: value }. match, position and combinations: a list of joined items. choose: the value of one input.",
        inputs:
          "One input per entry in config.inputs. Connect a node to an input with the input's id or name as toInput. Each input takes one connection.",
      },
      config: coreConfigSchemas.merge,
      output: (config) => mergeOutputShape(config),
      validate: mergeIssueOf,
      fields: mergeFields,
      inputs: mergeInputsOf,
      run: runMerge,
    },
    stop_loop: {
      label: "Stop Loop",
      description: "End the loop this node is in after the current pass.",
      category: "logic",
      keyPrefix: "stop_loop",
      icon: "StopCircle",
      docs: {
        result:
          "{ stopped: true }. The loop starts no further pass and its done output runs with the results so far.",
        outputs: "none",
      },
      config: coreConfigSchemas.stop_loop,
      output: coreOutputs.stop_loop,
      fields: [],
      outputs: () => [],
      run: async ({ setInput }) => {
        setInput(null);
        return done({ stopped: true });
      },
    },
    wait: {
      label: "Wait",
      description: "Pause for a while, until a time, or until a webhook call or form submission.",
      category: "logic",
      keyPrefix: "wait",
      icon: "Hourglass",
      templates: "raw",
      suspends: true,
      docs: {
        result:
          "{ resumedBy, waitedSeconds }, plus { method, headers, query, body } after a webhook call or the submitted values after a form. resumedBy is time, webhook, form, timeout or manual. Send run.resumeUrl or run.resumeFormUrl to whoever should resume the run, from a node before the Wait.",
      },
      config: coreConfigSchemas.wait,
      output: coreOutputs.wait,
      validate: (config) => (config.resume === "form" ? formFieldsIssue(config.fields) : null),
      upgrade: upgradeWait,
      fields: waitFields,
      run: runWait,
    },
    respond_webhook: {
      label: "Respond to Webhook",
      description: "Send the reply for a held webhook request.",
      category: "action",
      keyPrefix: "respond",
      icon: "PaperPlaneTilt",
      templates: "raw",
      docs: {
        result: "The response that was sent.",
      },
      config: coreConfigSchemas.respond_webhook,
      output: coreOutputs.respond_webhook,
      fields: [
        { kind: "text", name: "status", label: "Status code" },
        {
          kind: "pairs",
          name: "headers",
          label: "Headers",
          keyPlaceholder: "Content-Type",
          valuePlaceholder: "application/json",
        },
        {
          kind: "textarea",
          name: "body",
          label: "Body",
          rows: 6,
          placeholder: "{{ nodes.set_1 }}",
        },
      ],
      run: async ({ config, evaluate, host, setInput }) => {
        const status = Number(await resolveText(config.status, evaluate));
        const headers = await resolvePairs(config.headers, evaluate);
        const body = await resolveTemplate(config.body, evaluate);
        setInput({ status: Number.isFinite(status) ? status : null, headers, body });
        if (!Number.isInteger(status) || status < 200 || status > 599) {
          throw new Error("Status code must be a number from 200 to 599.");
        }
        const badHeader = Object.entries(headers).find((header) => !isValidHeader(header));
        if (badHeader) throw new Error(`The header ${badHeader[0]} is not valid.`);
        host.respond({ status, headers, body });
        return done({ status });
      },
    },
    run_workflow: {
      label: "Run Workflow",
      description: "Call another workflow in this project.",
      category: "action",
      keyPrefix: "workflow",
      icon: "TreeStructure",
      templates: "raw",
      suspends: true,
      docs: {
        result: "The output of the called workflow.",
      },
      config: coreConfigSchemas.run_workflow,
      output: coreOutputs.run_workflow,
      fields: [
        { kind: "workflow", name: "workflowId", label: "Workflow" },
        {
          kind: "textarea",
          name: "input",
          label: "Input",
          rows: 4,
          placeholder: "{{ nodes.set_1 }}",
          help: "Passed to the other workflow as its trigger.",
        },
      ],
      run: async ({ config, evaluate, host, signal, setInput, resumed, suspend }) => {
        if (resumed) {
          setInput(resumed.state);
          const { output, error } = childOutcomeOf(resumed.payload);
          if (error) throw new Error(error);
          return done(output);
        }
        const input = config.input.trim() ? await resolveTemplate(config.input, evaluate) : {};
        setInput({ workflowId: config.workflowId, input });
        if (!config.workflowId) throw new Error("Choose a workflow to run.");
        const result = await host.runWorkflow(config.workflowId, input, signal);
        if ("waitingRunId" in result) {
          return suspend(
            { kind: "workflow", until: null, runId: result.waitingRunId },
            { workflowId: config.workflowId, input },
          );
        }
        return done(result.output);
      },
    },
    stop_and_error: {
      label: "Stop and Error",
      description: "Fail the run on purpose with your own message.",
      category: "logic",
      keyPrefix: "stop",
      icon: "Warning",
      docs: {
        result:
          "Nothing. The run fails with the message, and the error workflow runs if one is set.",
        outputs: "none",
      },
      config: coreConfigSchemas.stop_and_error,
      output: coreOutputs.stop_and_error,
      fields: [
        {
          kind: "textarea",
          name: "message",
          label: "Error message",
          placeholder: "The order {{ trigger.id }} has no customer.",
        },
      ],
      outputs: () => [],
      run: async ({ config, evaluate, setInput }) => {
        const message = String((await resolveTemplate(config.message, evaluate)) ?? "").trim();
        setInput({ message });
        throw new Error(message === "" ? "The workflow was stopped." : message);
      },
    },
    storage: {
      label: "Storage",
      description: "Keep a value between runs.",
      category: "data",
      keyPrefix: "storage",
      icon: "Database",
      templates: "raw",
      docs: {
        result: "The stored value (get, set, increment) or null (delete).",
      },
      config: coreConfigSchemas.storage,
      output: coreOutputs.storage,
      fields: [
        {
          kind: "select",
          name: "operation",
          label: "Operation",
          options: [
            { value: "get", label: "Get" },
            { value: "set", label: "Set" },
            { value: "delete", label: "Delete" },
            { value: "increment", label: "Increment" },
          ],
        },
        { kind: "text", name: "key", label: "Key", placeholder: "last_seen_id" },
        {
          kind: "text",
          name: "value",
          label: "Value",
          placeholder: "{{ nodes.http_1.body.id }}",
          help: "For Increment, the amount to add. Defaults to 1.",
          showWhen: { field: "operation", equals: ["set", "increment"] },
        },
      ],
      run: async ({ config, evaluate, storage, setInput }) => {
        const key = (await resolveText(config.key, evaluate)).trim();
        const value = await resolveTemplate(config.value, evaluate);
        setInput({
          operation: config.operation,
          key,
          value: config.operation === "get" || config.operation === "delete" ? null : value,
        });
        if (!key) throw new Error("Enter a key.");
        if (key.length > 200) throw new Error("A key can be at most 200 characters.");
        if (config.operation === "get") return done(await storage.get(key));
        if (config.operation === "set") {
          await storage.set(key, value);
          return done(value);
        }
        if (config.operation === "delete") {
          await storage.delete(key);
          return done(null);
        }
        const amount = value === "" || value === null ? 1 : Number(value);
        if (!Number.isFinite(amount)) throw new Error("The amount to add must be a number.");
        return done(await storage.increment(key, amount));
      },
    },
    ...listActions,
    date_time: dateTimeAction,
    convert: convertAction,
    crypto: cryptoAction,
  },
});
