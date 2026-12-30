import type { z } from "zod";

import { conditionsIssue, evaluateConditions } from "../../conditions.ts";
import type { ConditionOutcome } from "../../conditions.ts";
import { resolveTemplate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { FieldSpec, NodeContext, NodeResult, OutputHandle } from "../contract.ts";
import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import { switchConfigSchema } from "./logic-schemas.ts";
import type { ifConfigSchema } from "./logic-schemas.ts";
import { done, matches, truthy } from "./resolve.ts";

type IfConfig = z.output<typeof ifConfigSchema>;
type SwitchConfig = z.output<typeof switchConfigSchema>;

const fallbackHandle = "default";

const combinatorOptions = [
  { value: "and", label: "All conditions are true (AND)" },
  { value: "or", label: "Any condition is true (OR)" },
];

function conditionOptionFields(modeField: string, mode: string): FieldSpec[] {
  return [
    {
      kind: "select",
      name: "caseSensitive",
      label: "Upper and lower case",
      options: [
        { value: "yes", label: "Must match" },
        { value: "no", label: "Ignore" },
      ],
      showWhen: { field: modeField, equals: [mode] },
    },
    {
      kind: "select",
      name: "looseTypes",
      label: "Convert types",
      options: [
        { value: "no", label: "No, a value must already have the chosen type" },
        { value: "yes", label: "Yes, convert a value to the chosen type" },
      ],
      help: 'With conversion the text "5" compares as the number 5.',
      showWhen: { field: modeField, equals: [mode] },
    },
  ];
}

function optionsOf(config: { caseSensitive: "yes" | "no"; looseTypes: "yes" | "no" }) {
  return { caseSensitive: config.caseSensitive === "yes", looseTypes: config.looseTypes === "yes" };
}

export const ifFields: FieldSpec[] = [
  {
    kind: "select",
    name: "mode",
    label: "Check",
    options: [
      { value: "expression", label: "An expression" },
      { value: "conditions", label: "A list of conditions" },
    ],
  },
  {
    kind: "text",
    name: "condition",
    label: "Condition",
    placeholder: "{{ nodes.http_1.status === 200 }}",
    showWhen: { field: "mode", equals: ["expression"] },
  },
  {
    kind: "conditions",
    name: "conditions",
    label: "Conditions",
    showWhen: { field: "mode", equals: ["conditions"] },
  },
  {
    kind: "select",
    name: "combinator",
    label: "True when",
    options: combinatorOptions,
    showWhen: { field: "mode", equals: ["conditions"] },
  },
  ...conditionOptionFields("mode", "conditions"),
];

export function validateIf(config: Record<string, JsonValue>) {
  if (config.mode !== "conditions") return null;
  return conditionsIssue(config.conditions, "Add at least one condition.");
}

export async function runIf({
  config,
  evaluate,
  setInput,
}: NodeContext<IfConfig>): Promise<NodeResult> {
  if (config.mode === "conditions") {
    const outcome = await evaluateConditions(config, optionsOf(config), evaluate);
    setInput({ combinator: config.combinator, conditions: outcome.conditions });
    return done({ result: outcome.result }, outcome.result ? "true" : "false");
  }
  const value = await resolveTemplate(config.condition, evaluate);
  setInput({ condition: value });
  const result = truthy(value);
  return done({ result }, result ? "true" : "false");
}

export const switchFields: FieldSpec[] = [
  {
    kind: "select",
    name: "mode",
    label: "Route by",
    options: [
      { value: "value", label: "Matching a value against cases" },
      { value: "rules", label: "Rules with their own conditions" },
      { value: "expression", label: "An expression that gives the output number" },
    ],
  },
  {
    kind: "text",
    name: "value",
    label: "Value",
    placeholder: "{{ trigger.body.type }}",
    showWhen: { field: "mode", equals: ["value"] },
  },
  { kind: "cases", name: "cases", label: "Cases", showWhen: { field: "mode", equals: ["value"] } },
  { kind: "rules", name: "rules", label: "Rules", showWhen: { field: "mode", equals: ["rules"] } },
  {
    kind: "text",
    name: "output",
    label: "Output number",
    placeholder: "{{ trigger.body.priority > 5 ? 0 : 1 }}",
    help: "The number of the output to follow, starting at 0.",
    showWhen: { field: "mode", equals: ["expression"] },
  },
  {
    kind: "text",
    name: "outputCount",
    label: "Number of outputs",
    placeholder: "2",
    help: "From 1 to 20.",
    showWhen: { field: "mode", equals: ["expression"] },
  },
  {
    kind: "select",
    name: "matching",
    label: "Send to",
    options: [
      { value: "first", label: "The first output that matches" },
      { value: "all", label: "Every output that matches" },
    ],
    showWhen: { field: "mode", equals: ["value", "rules"] },
  },
  {
    kind: "select",
    name: "fallback",
    label: "When nothing matches",
    options: [
      { value: "default", label: "Follow the Default output" },
      { value: "none", label: "Follow no output" },
    ],
  },
  ...conditionOptionFields("mode", "rules"),
];

export function switchOutputs(config: SwitchConfig): OutputHandle[] {
  const fallback = config.fallback === "default" ? [{ id: fallbackHandle, label: "Default" }] : [];
  if (config.mode === "rules") {
    return [
      ...config.rules.map((rule, index) => ({
        id: rule.id,
        label: rule.name.trim() || `Rule ${index + 1}`,
      })),
      ...fallback,
    ];
  }
  if (config.mode === "expression") {
    return [
      ...Array.from({ length: config.outputCount }, (_, index) => ({
        id: String(index),
        label: String(index),
      })),
      ...fallback,
    ];
  }
  return [
    ...config.cases.map((item) => ({ id: item.id, label: item.value || "Case" })),
    ...fallback,
  ];
}

export function switchOutput(config: SwitchConfig) {
  const matched = out.nullable(
    out.string("The ID of the first output that was followed, or default.", "default"),
  );
  const outputs: Record<string, OutputShape> =
    config.matching === "all" && config.mode !== "expression"
      ? { outputs: out.list(out.string(), "The IDs of every output that was followed.") }
      : {};
  if (config.mode === "rules") return out.object({ matched, ...outputs });
  return out.object({
    value:
      config.mode === "expression"
        ? out.unknown("What the output number expression returned.")
        : out.unknown("The value that was matched against the cases."),
    matched,
    ...outputs,
  });
}

export function validateSwitch(config: Record<string, JsonValue>) {
  if (config.mode !== "rules") return null;
  const parsed = switchConfigSchema.shape.rules.safeParse(config.rules ?? []);
  if (!parsed.success) return "A rule is not valid. Give every rule an id and conditions.";
  if (parsed.data.length === 0) return "Add at least one rule.";
  const ids = new Set<string>();
  for (const [index, rule] of parsed.data.entries()) {
    const name = rule.name.trim() || `Rule ${index + 1}`;
    if (rule.id === fallbackHandle) return `${name} uses the id default, which is reserved.`;
    if (ids.has(rule.id)) return `Two rules share the id ${rule.id}.`;
    ids.add(rule.id);
    const issue = conditionsIssue(rule.conditions, "Add at least one condition.");
    if (issue) return `${name}: ${issue}`;
  }
  return null;
}

function routed(config: SwitchConfig, output: { [key: string]: JsonValue }, hits: string[]) {
  const taken = config.matching === "all" ? hits : hits.slice(0, 1);
  const handles = taken.length > 0 ? taken : config.fallback === "default" ? [fallbackHandle] : [];
  const all: { [key: string]: JsonValue } = config.matching === "all" ? { outputs: handles } : {};
  return { output: { ...output, matched: handles[0] ?? null, ...all }, handles };
}

function outputNumberOf(value: JsonValue) {
  if (typeof value === "number") return value;
  return typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
}

export async function runSwitch({
  config,
  evaluate,
  setInput,
}: NodeContext<SwitchConfig>): Promise<NodeResult> {
  if (config.mode === "rules") {
    const hits: string[] = [];
    const checked: { name: string; conditions: ConditionOutcome[]; result: boolean }[] = [];
    for (const [index, rule] of config.rules.entries()) {
      const name = rule.name.trim() || `Rule ${index + 1}`;
      const outcome = await evaluateConditions(rule, optionsOf(config), evaluate).catch(
        (error: unknown) => {
          throw new Error(`${name}: ${error instanceof Error ? error.message : String(error)}`);
        },
      );
      checked.push({ name, conditions: outcome.conditions, result: outcome.result });
      if (outcome.result) hits.push(rule.id);
      if (outcome.result && config.matching === "first") break;
    }
    setInput({ rules: checked });
    return routed(config, {}, hits);
  }
  if (config.mode === "expression") {
    const value = await resolveTemplate(config.output, evaluate);
    setInput({ output: value });
    const index = outputNumberOf(value);
    const isOutput = Number.isInteger(index) && index >= 0 && index < config.outputCount;
    return routed({ ...config, matching: "first" }, { value }, isOutput ? [String(index)] : []);
  }
  const value = await resolveTemplate(config.value, evaluate);
  const cases: { id: string; value: JsonValue }[] = [];
  for (const item of config.cases) {
    cases.push({ id: item.id, value: await resolveTemplate(item.value, evaluate) });
  }
  setInput({ value, cases: cases.map((item) => item.value) });
  const hits = cases.filter((item) => matches(item.value, value)).map((item) => item.id);
  return routed(config, { value }, hits);
}

export const loopFields: FieldSpec[] = [
  {
    kind: "select",
    name: "mode",
    label: "Repeat",
    options: [
      { value: "items", label: "For each item in a list" },
      { value: "until", label: "Until a condition is true" },
    ],
  },
  {
    kind: "text",
    name: "items",
    label: "Items",
    placeholder: "{{ nodes.http_1.body.items }}",
    help: "Inside the loop, read loop.item and loop.index.",
    showWhen: { field: "mode", equals: ["items"] },
  },
  {
    kind: "text",
    name: "batchSize",
    label: "Batch size",
    placeholder: "1",
    help: "How many items each pass handles. Above 1, read the items of the pass from loop.items.",
    showWhen: { field: "mode", equals: ["items"] },
  },
  {
    kind: "text",
    name: "until",
    label: "Stop when",
    placeholder: '{{ nodes.http_1.body.status === "done" }}',
    help: "Checked after each pass. Leave it empty to repeat a set number of times.",
    showWhen: { field: "mode", equals: ["until"] },
  },
  {
    kind: "text",
    name: "maxPasses",
    label: "Maximum passes",
    placeholder: "100",
    help: "The loop ends after this many passes even when the condition is still false.",
    showWhen: { field: "mode", equals: ["until"] },
  },
];
