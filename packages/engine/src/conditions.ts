import { z } from "zod";

import { resolveTemplate } from "./expressions.ts";
import type { Evaluate } from "./expressions.ts";
import type { JsonValue } from "./graph.ts";

export const conditionTypes = ["string", "number", "date", "boolean", "list", "object"] as const;

export type ConditionType = (typeof conditionTypes)[number];

export type ConditionOperator = { value: string; label: string; unary?: true };

const presence: ConditionOperator[] = [
  { value: "exists", label: "exists", unary: true },
  { value: "notExists", label: "does not exist", unary: true },
  { value: "isEmpty", label: "is empty", unary: true },
  { value: "isNotEmpty", label: "is not empty", unary: true },
];

export const conditionOperators: Record<ConditionType, ConditionOperator[]> = {
  string: [
    { value: "equals", label: "is equal to" },
    { value: "notEquals", label: "is not equal to" },
    { value: "contains", label: "contains" },
    { value: "notContains", label: "does not contain" },
    { value: "startsWith", label: "starts with" },
    { value: "notStartsWith", label: "does not start with" },
    { value: "endsWith", label: "ends with" },
    { value: "notEndsWith", label: "does not end with" },
    { value: "regex", label: "matches regex" },
    { value: "notRegex", label: "does not match regex" },
    ...presence,
  ],
  number: [
    { value: "equals", label: "is equal to" },
    { value: "notEquals", label: "is not equal to" },
    { value: "gt", label: "is greater than" },
    { value: "lt", label: "is less than" },
    { value: "gte", label: "is greater than or equal to" },
    { value: "lte", label: "is less than or equal to" },
    ...presence,
  ],
  date: [
    { value: "equals", label: "is equal to" },
    { value: "notEquals", label: "is not equal to" },
    { value: "after", label: "is after" },
    { value: "before", label: "is before" },
    { value: "afterOrEquals", label: "is after or equal to" },
    { value: "beforeOrEquals", label: "is before or equal to" },
    ...presence,
  ],
  boolean: [
    { value: "isTrue", label: "is true", unary: true },
    { value: "isFalse", label: "is false", unary: true },
    { value: "equals", label: "is equal to" },
    { value: "notEquals", label: "is not equal to" },
    ...presence,
  ],
  list: [
    { value: "contains", label: "contains" },
    { value: "notContains", label: "does not contain" },
    { value: "lengthEquals", label: "length is equal to" },
    { value: "lengthNotEquals", label: "length is not equal to" },
    { value: "lengthGt", label: "length is greater than" },
    { value: "lengthLt", label: "length is less than" },
    { value: "lengthGte", label: "length is greater than or equal to" },
    { value: "lengthLte", label: "length is less than or equal to" },
    ...presence,
  ],
  object: [...presence],
};

export const conditionTypeLabels: Record<ConditionType, string> = {
  string: "Text",
  number: "Number",
  date: "Date",
  boolean: "Boolean",
  list: "List",
  object: "Object",
};

export const combinators = ["and", "or"] as const;

export type Combinator = (typeof combinators)[number];

export const maxConditions = 20;

export const conditionSchema = z.object({
  id: z.string().min(1),
  left: z.string().default(""),
  type: z.enum(conditionTypes).default("string"),
  operator: z.string().default("equals"),
  right: z.string().default(""),
});

export const conditionsSchema = z.array(conditionSchema).max(maxConditions).default([]);

export type Condition = z.output<typeof conditionSchema>;

export type ConditionOptions = { caseSensitive: boolean; looseTypes: boolean };

export type ConditionGroup = { combinator: Combinator; conditions: Condition[] };

export type ConditionOutcome = {
  left: JsonValue;
  operator: string;
  right: JsonValue;
  result: boolean;
};

export type MatchRegex = (pattern: string, flags: string, text: string) => Promise<boolean>;

export function operatorOf(type: ConditionType, operator: string) {
  return conditionOperators[type].find((item) => item.value === operator) ?? null;
}

export function conditionsIssue(conditions: JsonValue | undefined, emptyMessage: string) {
  const parsed = conditionsSchema.safeParse(conditions ?? []);
  if (!parsed.success) return "A condition is not valid. Check its type and operator.";
  if (parsed.data.length === 0) return emptyMessage;
  for (const [index, condition] of parsed.data.entries()) {
    if (!operatorOf(condition.type, condition.operator)) {
      return `Condition ${index + 1} uses ${condition.operator}, which ${conditionTypeLabels[condition.type].toLowerCase()} values do not support.`;
    }
  }
  return null;
}

const kindNames: Record<ConditionType, string> = {
  string: "text",
  number: "a number",
  date: "a date",
  boolean: "true or false",
  list: "a list",
  object: "an object",
};

function describe(value: JsonValue) {
  if (value === null) return "nothing";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object") return "an object";
  const text = String(value);
  const shown = text.length > 40 ? `${text.slice(0, 40)}…` : text;
  if (typeof value === "string") return `the text "${shown}"`;
  return typeof value === "number" ? `the number ${shown}` : `the value ${shown}`;
}

function mismatch(type: ConditionType, value: JsonValue, side: "first" | "second", loose: boolean) {
  const hint =
    side === "first" && !loose ? " Turn on Convert types to compare values of other types." : "";
  return new Error(`needs ${kindNames[type]}, but its ${side} value is ${describe(value)}.${hint}`);
}

function parsedJson(text: string): JsonValue | undefined {
  try {
    return JSON.parse(text) as JsonValue;
  } catch {
    return undefined;
  }
}

function isRecord(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function timeOf(text: string) {
  const time = Date.parse(text.trim());
  return Number.isNaN(time) ? undefined : time;
}

const converters: Record<
  ConditionType,
  (value: JsonValue, loose: boolean) => JsonValue | undefined
> = {
  string: (value, loose) => {
    if (typeof value === "string") return value;
    if (!loose) return undefined;
    return typeof value === "object" ? JSON.stringify(value) : String(value);
  },
  number: (value, loose) => {
    if (typeof value === "number") return value;
    if (!loose) return undefined;
    if (typeof value === "boolean") return value ? 1 : 0;
    if (typeof value !== "string" || value.trim() === "") return undefined;
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  },
  date: (value, loose) => {
    if (typeof value === "string") return timeOf(value);
    return loose && typeof value === "number" ? value : undefined;
  },
  boolean: (value, loose) => {
    if (typeof value === "boolean") return value;
    if (!loose) return undefined;
    if (value === 1 || value === 0) return value === 1;
    if (typeof value !== "string") return undefined;
    const text = value.trim().toLowerCase();
    if (text === "true" || text === "1") return true;
    return text === "false" || text === "0" ? false : undefined;
  },
  list: (value, loose) => {
    if (Array.isArray(value)) return value;
    if (!loose || typeof value !== "string") return undefined;
    const parsed = parsedJson(value);
    return Array.isArray(parsed) ? parsed : undefined;
  },
  object: (value, loose) => {
    if (isRecord(value)) return value;
    if (!loose || typeof value !== "string") return undefined;
    const parsed = parsedJson(value);
    return isRecord(parsed) ? parsed : undefined;
  },
};

function isEmpty(value: JsonValue) {
  if (value === null || value === "") return true;
  if (Array.isArray(value)) return value.length === 0;
  return typeof value === "object" && Object.keys(value).length === 0;
}

function sameText(left: JsonValue, right: JsonValue, caseSensitive: boolean) {
  const text = (value: JsonValue) => {
    const raw = value !== null && typeof value === "object" ? JSON.stringify(value) : String(value);
    return caseSensitive ? raw : raw.toLowerCase();
  };
  return text(left) === text(right);
}

const regexFlags = /^(?!.*(.).*\1)[dgimsuvy]*$/;

// Text between slashes is a regex literal only when what follows the last slash can be its flags, so a path such as /users/list stays a plain pattern.
function regexOf(source: string, caseSensitive: boolean) {
  const literal = /^\/(.+)\/([a-z]*)$/s.exec(source);
  const isLiteral = literal !== null && regexFlags.test(literal[2]!);
  const pattern = isLiteral ? literal[1]! : source;
  const flags = isLiteral ? literal[2]! : "";
  return { pattern, flags: caseSensitive || flags.includes("i") ? flags : `${flags}i` };
}

const negated: Record<string, string> = {
  notEquals: "equals",
  notContains: "contains",
  notStartsWith: "startsWith",
  notEndsWith: "endsWith",
  notRegex: "regex",
  lengthNotEquals: "lengthEquals",
};

const numberTests: Record<string, (left: number, right: number) => boolean> = {
  equals: (left, right) => left === right,
  gt: (left, right) => left > right,
  lt: (left, right) => left < right,
  gte: (left, right) => left >= right,
  lte: (left, right) => left <= right,
  after: (left, right) => left > right,
  before: (left, right) => left < right,
  afterOrEquals: (left, right) => left >= right,
  beforeOrEquals: (left, right) => left <= right,
  lengthEquals: (left, right) => left === right,
  lengthGt: (left, right) => left > right,
  lengthLt: (left, right) => left < right,
  lengthGte: (left, right) => left >= right,
  lengthLte: (left, right) => left <= right,
};

export async function checkCondition(
  condition: { type: ConditionType; operator: string; left: JsonValue; right: JsonValue },
  options: ConditionOptions,
  matchRegex: MatchRegex,
): Promise<boolean> {
  const { type, left, right } = condition;
  if (!operatorOf(type, condition.operator)) {
    throw new Error(`uses ${condition.operator}, which ${kindNames[type]} does not support.`);
  }
  if (condition.operator === "exists") return left !== null;
  if (condition.operator === "notExists") return left === null;
  if (condition.operator === "isEmpty") return isEmpty(left);
  if (condition.operator === "isNotEmpty") return !isEmpty(left);

  const operator = negated[condition.operator] ?? condition.operator;
  const isNegated = operator !== condition.operator;
  if (left === null) return isNegated;
  const value = converters[type](left, options.looseTypes);
  if (value === undefined) throw mismatch(type, left, "first", options.looseTypes);

  function second(kind: ConditionType) {
    const converted = converters[kind](right, true);
    if (converted === undefined || converted === null) throw mismatch(kind, right, "second", true);
    return converted;
  }

  async function positive(): Promise<boolean> {
    if (operator === "isTrue") return value === true;
    if (operator === "isFalse") return value === false;
    if (type === "list" && Array.isArray(value)) {
      if (operator === "contains") {
        return value.some((item) => sameText(item, right, options.caseSensitive));
      }
      return numberTests[operator]!(value.length, second("number") as number);
    }
    if (type === "number" || type === "date") {
      return numberTests[operator]!(value as number, second(type) as number);
    }
    if (type === "boolean") return value === second("boolean");
    const text = options.caseSensitive ? String(value) : String(value).toLowerCase();
    const other = second("string") as string;
    if (operator === "regex") {
      const { pattern, flags } = regexOf(other, options.caseSensitive);
      return matchRegex(pattern, flags, String(value));
    }
    const wanted = options.caseSensitive ? other : other.toLowerCase();
    if (operator === "contains") return text.includes(wanted);
    if (operator === "startsWith") return text.startsWith(wanted);
    if (operator === "endsWith") return text.endsWith(wanted);
    return text === wanted;
  }

  return (await positive()) !== isNegated;
}

// A pattern runs where expressions run, so one that never finishes is stopped by the same time limit.
export function sandboxedRegex(evaluate: Evaluate): MatchRegex {
  return async (pattern, flags, text) => {
    const call = `new RegExp(${JSON.stringify(pattern)}, ${JSON.stringify(flags)}).test(${JSON.stringify(text)})`;
    try {
      return (await evaluate(call)) === true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // The failure quotes the expression it ran, which holds the whole tested text.
      const reason = message
        .split(call)
        .at(-1)!
        .replace(/^\s*\}\}\s*failed:\s*/, "");
      throw new Error(`has a regex that could not run. ${reason.slice(0, 300)}`);
    }
  };
}

export async function evaluateConditions(
  group: ConditionGroup,
  options: ConditionOptions,
  evaluate: Evaluate,
): Promise<{ result: boolean; conditions: ConditionOutcome[] }> {
  const matchRegex = sandboxedRegex(evaluate);
  const outcomes: ConditionOutcome[] = [];
  for (const [index, condition] of group.conditions.entries()) {
    const left = (await resolveTemplate(condition.left, evaluate)) ?? null;
    const unary = operatorOf(condition.type, condition.operator)?.unary === true;
    const right = unary ? null : ((await resolveTemplate(condition.right, evaluate)) ?? null);
    try {
      const result = await checkCondition(
        { type: condition.type, operator: condition.operator, left, right },
        options,
        matchRegex,
      );
      outcomes.push({ left, operator: `${condition.type}.${condition.operator}`, right, result });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Condition ${index + 1} ${reason}`);
    }
  }
  const results = outcomes.map((outcome) => outcome.result);
  const result =
    results.length > 0 &&
    (group.combinator === "or" ? results.some(Boolean) : results.every(Boolean));
  return { result, conditions: outcomes };
}
