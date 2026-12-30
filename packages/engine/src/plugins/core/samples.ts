import type { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { nextRunsOf, schedulePayloadOf, scheduleOf } from "../../schedule.ts";
import type { Schedule } from "../../schedule.ts";
import type { coreConfigSchemas } from "./schemas.ts";

type ConfigOf<TName extends keyof typeof coreConfigSchemas> = z.output<
  (typeof coreConfigSchemas)[TName]
>;

const sampleFrom = new Date("2026-01-15T00:00:00.000Z");
const defaultSchedule: Schedule = { cron: "0 9 * * *", timezone: "UTC" };

function scheduleSampleOf(config: ConfigOf<"schedule_trigger">) {
  try {
    return scheduleOf(config);
  } catch {
    return defaultSchedule;
  }
}

export const coreSamples = {
  webhook_trigger: (config: ConfigOf<"webhook_trigger">): JsonValue => {
    const method = config.method === "ANY" ? "POST" : config.method;
    return {
      method,
      headers: {
        host: "chainos.example.com",
        "user-agent": "curl/8.7.1",
        accept: "*/*",
        ...(method === "GET" || method === "HEAD"
          ? {}
          : { "content-type": "application/json", "content-length": "51" }),
      },
      query: { source: "website" },
      body:
        method === "GET" || method === "HEAD"
          ? null
          : { email: "jane@example.com", plan: "pro", seats: 3 },
      ...(config.rawBody === "yes"
        ? {
            rawBody:
              method === "GET" || method === "HEAD"
                ? ""
                : '{"email":"jane@example.com","plan":"pro","seats":3}',
          }
        : {}),
      ...(config.files === "yes" ? { files: {} } : {}),
      ...(config.auth === "jwt"
        ? { jwt: { sub: "user_123", iss: "example", exp: 1768467600 } }
        : {}),
    };
  },
  schedule_trigger: (config: ConfigOf<"schedule_trigger">): JsonValue => {
    const schedule = scheduleSampleOf(config);
    const scheduledAt = nextRunsOf(schedule, sampleFrom, 1)[0] ?? sampleFrom;
    return schedulePayloadOf(schedule, scheduledAt, new Date(scheduledAt.getTime() + 1200));
  },
  http_request: {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-length": "91",
      date: "Thu, 15 Jan 2026 09:00:01 GMT",
      "cache-control": "no-cache",
    },
    body: {
      id: 4821,
      name: "Jane Doe",
      email: "jane@example.com",
      createdAt: "2026-01-12T14:03:22Z",
    },
  } satisfies JsonValue,
  if: { result: true } satisfies JsonValue,
  error_trigger: {
    workflow: { id: "wf_sample", name: "Sync orders" },
    run: {
      id: "run_sample",
      url: "https://chainos.example.com/p/default/wf_sample/runs/run_sample",
      trigger: "schedule",
      startedAt: "2026-01-15T09:00:00.000Z",
      finishedAt: "2026-01-15T09:00:02.000Z",
    },
    error: {
      message: "The request failed with status 503.",
      nodeId: "node_sample",
      nodeKey: "http_1",
      nodeType: "http_request",
    },
  } satisfies JsonValue,
};
