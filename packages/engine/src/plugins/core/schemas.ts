import { z } from "zod";

export const pairSchema = z.object({ key: z.string(), value: z.string() });

export const httpMethods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export const formFieldTypes = [
  "text",
  "email",
  "number",
  "textarea",
  "select",
  "checkbox",
] as const;

export const formFieldSchema = z.object({
  id: z.string().min(1),
  label: z.string().default(""),
  name: z.string().default(""),
  type: z.enum(formFieldTypes).default("text"),
  required: z.boolean().default(false),
  placeholder: z.string().default(""),
  options: z.array(z.string()).default([]),
});

export const scheduleFrequencies = ["minutes", "hours", "days", "weeks", "cron"] as const;
export const minuteSteps = ["1", "2", "5", "10", "15", "20", "30"] as const;
export const hourSteps = ["1", "2", "3", "4", "6", "8", "12"] as const;

export const waitResumeModes = ["interval", "time", "webhook", "form"] as const;
export const waitUnits = ["seconds", "minutes", "hours", "days"] as const;

export const mergeModes = [
  "append",
  "object",
  "match",
  "position",
  "combinations",
  "choose",
] as const;
export const mergeKeeps = ["matches", "all", "first", "unmatched"] as const;
export const mergeClashes = ["later", "earlier", "deepLater", "deepEarlier", "nest"] as const;
export const maxMergeInputs = 10;

export const mergeInputSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(64).default(""),
  value: z.string().default(""),
  matchOn: z.string().default(""),
});

export const coreConfigSchemas = {
  manual_trigger: z.object({
    input: z.string().default("{}"),
  }),
  error_trigger: z.object({}),
  webhook_trigger: z.object({
    method: z.enum(["ANY", ...httpMethods]).default("ANY"),
    respond: z.enum(["immediately", "node"]).default("immediately"),
  }),
  form_trigger: z.object({
    title: z.string().default("Submit a response"),
    description: z.string().default(""),
    fields: z.array(formFieldSchema).max(20).default([]),
    completionTitle: z.string().default("Thank you"),
    completionMessage: z.string().default("Your response has been recorded."),
    redirectUrl: z.string().default(""),
  }),
  schedule_trigger: z.object({
    frequency: z.enum(scheduleFrequencies).default("days"),
    everyMinutes: z.enum(minuteSteps).default("15"),
    everyHours: z.enum(hourSteps).default("1"),
    minute: z.string().default("0"),
    time: z.string().default("09:00"),
    weekday: z.enum(["0", "1", "2", "3", "4", "5", "6"]).default("1"),
    cron: z.string().default("0 9 * * 1-5"),
    timezone: z.string().default("UTC"),
  }),
  http_request: z.object({
    method: z.enum(httpMethods).default("GET"),
    url: z.string().default(""),
    headers: z.array(pairSchema).default([]),
    query: z.array(pairSchema).default([]),
    bodyType: z.enum(["none", "json", "text", "form"]).default("none"),
    body: z.string().default(""),
    timeoutSeconds: z.coerce.number().min(1).max(120).default(30),
    retries: z.coerce.number().int().min(0).max(3).default(0),
    failOnErrorStatus: z.enum(["yes", "no"]).default("yes"),
  }),
  code: z.object({
    code: z.string().default(""),
  }),
  set: z.object({
    mode: z.enum(["fields", "json"]).default("fields"),
    fields: z.array(pairSchema).default([]),
    json: z.string().default("{}"),
  }),
  if: z.object({
    condition: z.string().default(""),
  }),
  switch: z.object({
    value: z.string().default(""),
    cases: z
      .array(z.object({ id: z.string().min(1), value: z.string() }))
      .max(20)
      .default([]),
  }),
  loop: z.object({
    items: z.string().default(""),
  }),
  wait: z.object({
    resume: z.enum(waitResumeModes).default("interval"),
    amount: z.string().default("5"),
    unit: z.enum(waitUnits).default("seconds"),
    dateTime: z.string().default(""),
    method: z.enum(["ANY", ...httpMethods]).default("ANY"),
    limitAmount: z.string().default(""),
    limitUnit: z.enum(waitUnits).default("hours"),
    title: z.string().default("Continue the workflow"),
    description: z.string().default(""),
    fields: z.array(formFieldSchema).max(20).default([]),
    completionTitle: z.string().default("Thank you"),
    completionMessage: z.string().default("Your response has been recorded."),
  }),
  respond_webhook: z.object({
    status: z.string().default("200"),
    headers: z.array(pairSchema).default([]),
    body: z.string().default(""),
  }),
  run_workflow: z.object({
    workflowId: z.string().default(""),
    input: z.string().default(""),
  }),
  merge: z.object({
    mode: z.enum(mergeModes).default("append"),
    inputs: z
      .array(mergeInputSchema)
      .min(2)
      .max(maxMergeInputs)
      .default([
        { id: "input_1", name: "input_1", value: "", matchOn: "" },
        { id: "input_2", name: "input_2", value: "", matchOn: "" },
      ]),
    matchOn: z.string().default(""),
    keep: z.enum(mergeKeeps).default("matches"),
    multiple: z.enum(["all", "first"]).default("all"),
    clash: z.enum(mergeClashes).default("later"),
    choose: z.string().default(""),
    missing: z.enum(["ignore", "skip", "fail"]).default("ignore"),
  }),
  stop_and_error: z.object({
    message: z.string().default(""),
  }),
  storage: z.object({
    operation: z.enum(["get", "set", "delete", "increment"]).default("get"),
    key: z.string().default(""),
    value: z.string().default(""),
  }),
};

export function options(values: readonly string[]) {
  return values.map((value) => ({ value, label: value }));
}
