import type { z } from "zod";

import { hasExpression } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { out, shapeOfValue } from "../output.ts";
import type { OutputShape } from "../output.ts";
import type { coreConfigSchemas } from "./schemas.ts";

type ConfigOf<TName extends keyof typeof coreConfigSchemas> = z.output<
  (typeof coreConfigSchemas)[TName]
>;

function parsedJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

function literalShape(value: JsonValue): OutputShape {
  if (typeof value === "string") {
    return hasExpression(value) ? out.unknown() : shapeOfValue(value);
  }
  if (Array.isArray(value)) {
    return value.length > 0 ? out.list(literalShape(value[0]!)) : out.list(out.unknown());
  }
  if (value && typeof value === "object") {
    return out.object(
      Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, literalShape(inner)])),
    );
  }
  return shapeOfValue(value);
}

function jsonTextShape(text: string, description: string) {
  const parsed = parsedJson(text.trim() || "{}");
  if (parsed === undefined) return out.unknown(description);
  return { ...literalShape(parsed), description };
}

export const coreOutputs = {
  manual_trigger: (config: ConfigOf<"manual_trigger">): OutputShape => {
    const shape = jsonTextShape(config.input, "The input JSON the run was started with.");
    return shape.type === "object" ? { ...shape, open: true } : shape;
  },
  webhook_trigger: (config: ConfigOf<"webhook_trigger">) =>
    out.object(
      {
        method: out.string("The HTTP method of the request.", "POST"),
        headers: out.record("The request headers, keyed by lower-case name."),
        query: out.record("The query string values, keyed by name."),
        body: out.unknown(
          config.files === "yes"
            ? "The request body. Parsed JSON when the request sent JSON, and the text fields of a multipart form."
            : "The request body. Parsed JSON when the request sent JSON.",
        ),
        ...(config.rawBody === "yes"
          ? { rawBody: out.string("The request body as the exact text that was sent.") }
          : {}),
        ...(config.files === "yes"
          ? {
              files: out.record(
                "The uploaded files, keyed by form field name. A binary body is under data.",
              ),
            }
          : {}),
        ...(config.auth === "jwt"
          ? { jwt: out.record("The claims of the token the request was signed in with.") }
          : {}),
      },
      "The HTTP request that started the run.",
    ),
  form_trigger: (config: ConfigOf<"form_trigger">) =>
    out.object(
      Object.fromEntries(
        config.fields
          .filter((field) => field.name.trim() !== "")
          .map((field) => {
            const label = field.label.trim() || field.name;
            const description = `The value submitted for ${label}.`;
            if (field.type === "checkbox") return [field.name, out.boolean(description)];
            if (field.type === "number") return [field.name, out.number(description)];
            return [field.name, out.string(description)];
          }),
      ),
      "The submitted values, keyed by field name.",
    ),
  schedule_trigger: out.object(
    {
      scheduledAt: out.string("When the run was due, as an ISO date.", "2026-01-15T09:00:00.000Z"),
      firedAt: out.string(
        "When the run really started, as an ISO date.",
        "2026-01-15T09:00:02.000Z",
      ),
      cron: out.string("The schedule as a cron expression.", "0 9 * * 1-5"),
      timezone: out.string("The time zone the schedule runs in.", "Europe/Berlin"),
    },
    "The schedule tick that started the run.",
  ),
  http_request: out.object(
    {
      status: out.number("The HTTP status code of the response.", 200),
      headers: out.record("The response headers, keyed by lower-case name."),
      body: out.unknown(
        "The response body. Parsed JSON when the response is JSON, otherwise text.",
      ),
    },
    "The response to the request.",
  ),
  code: out.unknown("Whatever the code returns."),
  error_trigger: out.object(
    {
      workflow: out.object({
        id: out.string("The id of the workflow that failed."),
        name: out.string("The name of the workflow that failed.", "Sync orders"),
      }),
      run: out.object({
        id: out.string("The id of the failed run."),
        url: out.string("A link to the failed run."),
        trigger: out.string("What started the failed run.", "schedule"),
        startedAt: out.nullable(out.string("When the failed run started.")),
        finishedAt: out.string("When the failed run ended."),
      }),
      error: out.object({
        message: out.string("The error message.", "The request failed with status 503."),
        nodeId: out.nullable(out.string("The id of the node that failed.")),
        nodeKey: out.nullable(out.string("The key of the node that failed.", "http_1")),
        nodeType: out.nullable(out.string("The type of the node that failed.", "http_request")),
      }),
    },
    "The workflow and run that failed, and the error.",
  ),
  stop_and_error: out.unknown("Nothing. The run stops here with an error."),
  set: (config: ConfigOf<"set">) => {
    if (config.mode === "json") return jsonTextShape(config.json, "The JSON value that was built.");
    return out.object(
      Object.fromEntries(
        config.fields
          .filter((field) => field.key.trim() !== "" && !hasExpression(field.key))
          .map((field) => [field.key.trim(), literalShape(field.value)]),
      ),
      "The object built from the fields.",
    );
  },
  if: out.object({ result: out.boolean("Whether the condition was true.") }),
  switch: out.object({
    value: out.unknown("The value that was matched against the cases."),
    matched: out.string("The ID of the case that matched, or default.", "default"),
  }),
  loop: out.list(out.unknown(), "One result per item, after the loop has finished."),
  wait: out.object({
    resumedBy: out.string("What ended the wait: time, webhook, form, timeout or manual.", "time"),
    waitedSeconds: out.number("How many seconds the node waited.", 5),
  }),
  respond_webhook: out.object({ status: out.number("The status code that was sent.", 200) }),
  run_workflow: out.unknown("The output of the workflow that was called."),
  storage: (config: ConfigOf<"storage">) => {
    if (config.operation === "delete") return { type: "null" as const, nullable: true };
    if (config.operation === "increment") return out.number("The value after adding the amount.");
    return out.unknown("The stored value.");
  },
};
