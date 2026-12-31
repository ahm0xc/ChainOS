import type { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { sleep } from "../../sleep.ts";
import type { FieldSpec, NodeContext, NodeResult } from "../contract.ts";
import { timeOfWall, wallOfUtc } from "./date-time.ts";
import { done, resolveText } from "./resolve.ts";
import { httpMethods, options } from "./schemas.ts";
import type { coreConfigSchemas, waitUnits } from "./schemas.ts";

type WaitConfig = z.output<typeof coreConfigSchemas.wait>;
type WaitUnit = (typeof waitUnits)[number];

const unitMs: Record<WaitUnit, number> = {
  seconds: 1000,
  minutes: 60_000,
  hours: 60 * 60_000,
  days: 24 * 60 * 60_000,
};

export const unitOptions = [
  { value: "seconds", label: "Seconds" },
  { value: "minutes", label: "Minutes" },
  { value: "hours", label: "Hours" },
  { value: "days", label: "Days" },
];

export const waitFields: FieldSpec[] = [
  {
    kind: "select",
    name: "resume",
    label: "Resume",
    options: [
      { value: "interval", label: "After a time interval" },
      { value: "time", label: "At a set time" },
      { value: "webhook", label: "On a webhook call" },
      { value: "form", label: "On a form submission" },
    ],
  },
  {
    kind: "text",
    name: "amount",
    label: "Wait for",
    placeholder: "5",
    showWhen: { field: "resume", equals: ["interval"] },
  },
  {
    kind: "select",
    name: "unit",
    label: "Unit",
    options: unitOptions,
    showWhen: { field: "resume", equals: ["interval"] },
  },
  {
    kind: "text",
    name: "dateTime",
    label: "Date and time",
    placeholder: "2027-01-31T09:00:00Z",
    help: "An ISO date and time. Without a time zone it is read in the project's time zone.",
    showWhen: { field: "resume", equals: ["time"] },
  },
  {
    kind: "select",
    name: "method",
    label: "Method",
    help: "Call {{ run.resumeUrl }} to resume. Send that link from a node before this one.",
    options: options(["ANY", ...httpMethods]),
    showWhen: { field: "resume", equals: ["webhook"] },
  },
  {
    kind: "text",
    name: "title",
    label: "Form title",
    placeholder: "Approve the request",
    help: "The form is at {{ run.resumeFormUrl }}. Send that link from a node before this one.",
    showWhen: { field: "resume", equals: ["form"] },
  },
  {
    kind: "textarea",
    name: "description",
    label: "Description",
    rows: 3,
    showWhen: { field: "resume", equals: ["form"] },
  },
  {
    kind: "formFields",
    name: "fields",
    label: "Form fields",
    showWhen: { field: "resume", equals: ["form"] },
  },
  {
    kind: "text",
    name: "completionTitle",
    label: "Completion title",
    placeholder: "Thank you",
    showWhen: { field: "resume", equals: ["form"] },
  },
  {
    kind: "textarea",
    name: "completionMessage",
    label: "Completion message",
    rows: 3,
    placeholder: "Your response has been recorded.",
    showWhen: { field: "resume", equals: ["form"] },
  },
  {
    kind: "text",
    name: "limitAmount",
    label: "Give up after",
    placeholder: "No limit",
    help: "When this much time passes the run goes on with resumedBy set to timeout. Leave empty to wait as long as the server allows.",
    showWhen: { field: "resume", equals: ["webhook", "form"] },
  },
  {
    kind: "select",
    name: "limitUnit",
    label: "Unit",
    options: unitOptions,
    showWhen: { field: "resume", equals: ["webhook", "form"] },
  },
];

function recordOf(value: JsonValue): Record<string, JsonValue> {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

export function daysOf(ms: number) {
  const days = Math.floor(ms / unitMs.days);
  return days >= 1 ? `${days} ${days === 1 ? "day" : "days"}` : `${Math.round(ms / 1000)} seconds`;
}

export function durationOf(text: string, unit: WaitUnit, label: string) {
  const amount = Number(text.trim());
  if (text.trim() === "" || !Number.isFinite(amount) || amount < 0) {
    throw new Error(`${label} must be a number of zero or more.`);
  }
  return amount * unitMs[unit];
}

function timeOf(text: string, zone: string) {
  const value = text
    .trim()
    .replace(/^(\d{4}-\d{2}-\d{2}) +(?=\d{2}:\d{2}(:\d{2}(\.\d+)?)?$)/, "$1T");
  const hasZone = /(z|[+-]\d{2}:?\d{2})$/i.test(value);
  const time = Date.parse(hasZone || !value.includes("T") ? value : `${value}Z`);
  if (!value || Number.isNaN(time)) {
    throw new Error("Write the date and time like 2027-01-31T09:00:00Z.");
  }
  return hasZone ? time : timeOfWall(wallOfUtc(time), zone);
}

// Nodes saved before units existed hold their length in seconds only.
export function upgradeWait(config: Record<string, JsonValue>) {
  if (config.amount !== undefined || typeof config.seconds !== "string") return config;
  return { amount: config.seconds, unit: "seconds", ...config };
}

export async function runWait({
  config,
  evaluate,
  limits,
  signal,
  setInput,
  resumed,
  suspend,
  timezone,
}: NodeContext<WaitConfig>): Promise<NodeResult> {
  if (resumed) {
    setInput(resumed.state);
    const payload = recordOf(resumed.payload);
    return done({
      ...recordOf(payload.data ?? null),
      resumedBy: typeof payload.resumedBy === "string" ? payload.resumedBy : "time",
      waitedSeconds: Math.round((Date.now() - resumed.startedAt) / 1000),
    });
  }

  const tooLong = (ms: number) => {
    if (ms > limits.maxWaitMs) {
      throw new Error(`Wait can pause for at most ${daysOf(limits.maxWaitMs)}.`);
    }
  };

  if (config.resume === "interval" || config.resume === "time") {
    let ms: number;
    const now = Date.now();
    if (config.resume === "interval") {
      const amount = await resolveText(config.amount, evaluate);
      setInput({ resume: "interval", amount: Number(amount), unit: config.unit });
      ms = durationOf(amount, config.unit, "Wait for");
    } else {
      const dateTime = await resolveText(config.dateTime, evaluate);
      setInput({ resume: "time", dateTime });
      ms = Math.max(timeOf(dateTime, timezone) - now, 0);
    }
    tooLong(ms);
    if (ms <= limits.inlineWaitMs) {
      await sleep(ms, signal);
      return done({ resumedBy: "time", waitedSeconds: ms / 1000 });
    }
    const until = now + ms;
    const input: JsonValue =
      config.resume === "interval"
        ? { resume: "interval", seconds: ms / 1000, until: new Date(until).toISOString() }
        : { resume: "time", until: new Date(until).toISOString() };
    return suspend({ kind: "time", until }, input);
  }

  const limitText = (await resolveText(config.limitAmount, evaluate)).trim();
  const limitMs = limitText ? durationOf(limitText, config.limitUnit, "Give up after") : null;
  if (limitMs !== null) tooLong(limitMs);
  const until = Date.now() + (limitMs ?? limits.maxWaitMs);
  const gaveUpAt = limitMs === null ? null : new Date(until).toISOString();

  if (config.resume === "webhook") {
    const input = { resume: "webhook", method: config.method, givesUpAt: gaveUpAt };
    setInput(input);
    return suspend({ kind: "webhook", until, method: config.method }, input);
  }

  const form = {
    title: await resolveText(config.title, evaluate),
    description: await resolveText(config.description, evaluate),
    fields: config.fields,
    completionTitle: await resolveText(config.completionTitle, evaluate),
    completionMessage: await resolveText(config.completionMessage, evaluate),
  };
  const input = { resume: "form", title: form.title, givesUpAt: gaveUpAt };
  setInput(input);
  return suspend({ kind: "form", until, form }, input);
}
