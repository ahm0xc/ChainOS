import { z } from "zod";

import { conditionOperators } from "./lists.ts";
import {
  ifConfigSchema,
  loopConfigSchema,
  stopLoopConfigSchema,
  switchConfigSchema,
} from "./logic-schemas.ts";

export const pairSchema = z.object({ key: z.string(), value: z.string() });

export const httpMethods = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export const webhookMethods = ["ANY", ...httpMethods, "HEAD"] as const;
export const webhookAuthTypes = ["none", "basic", "header", "jwt", "hmac"] as const;
export const webhookRespondModes = ["immediately", "finished", "node"] as const;
export const jwtAlgorithms = [
  "HS256",
  "HS384",
  "HS512",
  "RS256",
  "RS384",
  "RS512",
  "PS256",
  "PS384",
  "PS512",
  "ES256",
  "ES384",
  "ES512",
] as const;
export const hmacAlgorithms = ["sha256", "sha1", "sha512"] as const;
export const hmacEncodings = ["hex", "base64"] as const;

const secretReferencePattern = /^\{\{\s*secrets\.([A-Z_][A-Z0-9_]*)\s*\}\}$/;

export function secretNameOf(value: string) {
  return secretReferencePattern.exec(value.trim())?.[1] ?? null;
}

// A credential is never written into the workflow. The field holds the name of a project secret.
const secretReference = z
  .string()
  .refine(
    (value) => value.trim() === "" || secretNameOf(value) !== null,
    "Use a project secret here, like {{ secrets.WEBHOOK_SECRET }}.",
  )
  .default("");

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
export const dateUnits = [
  "seconds",
  "minutes",
  "hours",
  "days",
  "weeks",
  "months",
  "years",
] as const;
export const dateParts = [
  "year",
  "quarter",
  "month",
  "week",
  "day",
  "dayOfYear",
  "weekday",
  "hour",
  "minute",
  "second",
  "millisecond",
] as const;
export const dateRoundUnits = ["minute", "hour", "day", "week", "month", "year"] as const;
export const dateFormats = ["iso", "date", "time", "dateTime", "unix", "unixMs", "custom"] as const;
export const summaryOperations = [
  "count",
  "countUnique",
  "sum",
  "average",
  "min",
  "max",
  "concatenate",
  "list",
] as const;
export const hashAlgorithms = ["md5", "sha1", "sha256", "sha384", "sha512"] as const;
export const csvDelimiters = ["comma", "semicolon", "tab", "pipe"] as const;

const yesNo = z.enum(["yes", "no"]);

export const coreConfigSchemas = {
  manual_trigger: z.object({
    input: z.string().default("{}"),
  }),
  error_trigger: z.object({}),
  webhook_trigger: z.object({
    method: z.enum(webhookMethods).default("ANY"),
    respond: z.enum(webhookRespondModes).default("immediately"),
    responseCode: z.string().default(""),
    responseHeaders: z.array(pairSchema).max(20).default([]),
    responseBody: z.string().max(100_000).default(""),
    auth: z.enum(webhookAuthTypes).default("none"),
    authUsername: z.string().max(256).default(""),
    authPassword: secretReference,
    authHeaderName: z.string().max(256).default(""),
    authHeaderValue: secretReference,
    jwtAlgorithm: z.enum(jwtAlgorithms).default("HS256"),
    jwtKey: secretReference,
    jwtIssuer: z.string().max(512).default(""),
    jwtAudience: z.string().max(512).default(""),
    hmacSecret: secretReference,
    hmacHeader: z.string().max(256).default(""),
    hmacAlgorithm: z.enum(hmacAlgorithms).default("sha256"),
    hmacEncoding: z.enum(hmacEncodings).default("hex"),
    hmacPrefix: z.string().max(64).default(""),
    ipAllowlist: z.string().max(4000).default(""),
    allowedOrigins: z.string().max(4000).default(""),
    ignoreBots: z.enum(["no", "yes"]).default("no"),
    files: z.enum(["no", "yes"]).default("no"),
    rawBody: z.enum(["no", "yes"]).default("no"),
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
    credential: z.string().default(""),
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
    source: z.string().default(""),
    rename: z.array(pairSchema).default([]),
    remove: z.string().default(""),
  }),
  if: ifConfigSchema,
  switch: switchConfigSchema,
  loop: loopConfigSchema,
  stop_loop: stopLoopConfigSchema,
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
  filter: z.object({
    items: z.string().default(""),
    match: z.enum(["all", "any"]).default("all"),
    conditions: z
      .array(
        z.object({
          field: z.string().default(""),
          operator: z.enum(conditionOperators).default("equals"),
          value: z.string().default(""),
        }),
      )
      .max(20)
      .default([]),
    ignoreCase: yesNo.default("no"),
  }),
  sort: z.object({
    items: z.string().default(""),
    by: z
      .array(
        z.object({
          field: z.string().default(""),
          order: z.enum(["asc", "desc"]).default("asc"),
        }),
      )
      .max(10)
      .default([]),
  }),
  limit: z.object({
    items: z.string().default(""),
    max: z.string().default("10"),
    keep: z.enum(["first", "last"]).default("first"),
  }),
  aggregate: z.object({
    items: z.string().default(""),
    mode: z.enum(["fields", "items"]).default("fields"),
    fields: z
      .array(z.object({ field: z.string().default(""), as: z.string().default("") }))
      .max(20)
      .default([]),
    mergeLists: yesNo.default("no"),
    keepMissing: yesNo.default("no"),
    destination: z.string().default("data"),
    only: z.string().default(""),
  }),
  summarize: z.object({
    items: z.string().default(""),
    groupBy: z.string().default(""),
    summaries: z
      .array(
        z.object({
          field: z.string().default(""),
          operation: z.enum(summaryOperations).default("count"),
        }),
      )
      .max(20)
      .default([]),
    separator: z.string().default(", "),
  }),
  split_out: z.object({
    items: z.string().default(""),
    field: z.string().default(""),
    include: z.enum(["none", "all", "selected"]).default("none"),
    includeFields: z.string().default(""),
    destination: z.string().default(""),
  }),
  remove_duplicates: z.object({
    items: z.string().default(""),
    compare: z.enum(["all", "selected"]).default("all"),
    fields: z.string().default(""),
    keep: z.enum(["first", "last"]).default("first"),
  }),
  compare_datasets: z.object({
    inputA: z.string().default(""),
    inputB: z.string().default(""),
    fields: z.string().default(""),
    fieldsB: z.string().default(""),
    skip: z.string().default(""),
  }),
  date_time: z.object({
    operation: z
      .enum(["format", "add", "subtract", "difference", "extract", "round"])
      .default("format"),
    date: z.string().default(""),
    timezone: z.string().default("UTC"),
    amount: z.string().default("1"),
    unit: z.enum(dateUnits).default("days"),
    endDate: z.string().default(""),
    part: z.enum(dateParts).default("year"),
    roundTo: z.enum(dateRoundUnits).default("day"),
    roundMode: z.enum(["down", "up", "nearest"]).default("down"),
    format: z.enum(dateFormats).default("iso"),
    custom: z.string().default("yyyy-MM-dd HH:mm"),
  }),
  convert: z.object({
    operation: z.enum(["csvToItems", "itemsToCsv", "parseJson", "toJson"]).default("csvToItems"),
    text: z.string().default(""),
    data: z.string().default(""),
    delimiter: z.enum(csvDelimiters).default("comma"),
    header: yesNo.default("yes"),
    types: yesNo.default("yes"),
    columns: z.string().default(""),
    pretty: yesNo.default("no"),
  }),
  crypto: z.object({
    operation: z.enum(["hash", "hmac", "random"]).default("hash"),
    algorithm: z.enum(hashAlgorithms).default("sha256"),
    value: z.string().default(""),
    secret: z.string().default(""),
    encoding: z.enum(["hex", "base64"]).default("hex"),
    random: z.enum(["uuid", "hex", "base64", "alphanumeric"]).default("uuid"),
    length: z.string().default("32"),
  }),
};

export function options(values: readonly string[]) {
  return values.map((value) => ({ value, label: value }));
}
