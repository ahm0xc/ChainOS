import type { z } from "zod";

import { resolveTemplate } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type {
  FieldSpec,
  InputHandle,
  NodeContext,
  NodeInputStatus,
  NodeResult,
} from "../contract.ts";
import { mergeShapes, out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import { done } from "./resolve.ts";
import { coreConfigSchemas } from "./schemas.ts";

export type MergeConfig = z.output<typeof coreConfigSchemas.merge>;
type MergeInput = MergeConfig["inputs"][number];
type JsonRecord = { [key: string]: JsonValue };
type Part = { name: string; item: JsonValue };
type InputState = {
  input: MergeInput;
  status: NodeInputStatus;
  from: string | null;
  value: JsonValue;
};

export const maxMergeItems = 100_000;

const inputNamePattern = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const joinModes = ["match", "position", "combinations"];
const matchModes = ["match", "position"];

function isRecord(value: JsonValue | undefined): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function itemsOf(value: JsonValue): JsonValue[] {
  if (Array.isArray(value)) return value;
  return value === null ? [] : [value];
}

function pathsOf(text: string) {
  return text
    .split(",")
    .map((path) => path.trim())
    .filter((path) => path !== "");
}

function matchPathsOf(config: MergeConfig, input: MergeInput) {
  const own = pathsOf(input.matchOn);
  return own.length > 0 ? own : pathsOf(config.matchOn);
}

function valueAt(item: JsonValue, path: string): JsonValue | undefined {
  if (isRecord(item) && Object.hasOwn(item, path)) return item[path];
  let current: JsonValue | undefined = item;
  for (const segment of path.split(".")) {
    if (Array.isArray(current) && /^\d+$/.test(segment)) current = current[Number(segment)];
    else if (isRecord(current) && Object.hasOwn(current, segment)) current = current[segment];
    else return undefined;
  }
  return current;
}

// Numbers and text that read the same match, as they do in a Switch, so an id of 7 joins an id of "7".
function matchKeyOf(item: JsonValue, paths: string[]) {
  const parts: JsonValue[] = [];
  for (const path of paths) {
    const value = valueAt(item, path);
    if (value === undefined || value === null) return null;
    parts.push(typeof value === "object" ? value : String(value));
  }
  return JSON.stringify(parts);
}

function groupsOf(
  states: InputState[],
  keyOf: (item: JsonValue, input: MergeInput, index: number) => string | null,
) {
  const byKey = new Map<string, JsonValue[][]>();
  const groups: JsonValue[][][] = [];
  states.forEach((state, at) => {
    itemsOf(state.value).forEach((item, index) => {
      const key = keyOf(item, state.input, index);
      let group = key === null ? undefined : byKey.get(key);
      if (!group) {
        group = states.map(() => []);
        groups.push(group);
        if (key !== null) byKey.set(key, group);
      }
      group[at]!.push(item);
    });
  });
  return groups;
}

function isKept(group: JsonValue[][], keep: MergeConfig["keep"]) {
  const present = group.filter((items) => items.length > 0).length;
  if (keep === "matches") return present === group.length;
  if (keep === "unmatched") return present < group.length;
  if (keep === "first") return group[0]!.length > 0;
  return true;
}

function mergedRecord(base: JsonRecord, extra: JsonRecord, extraWins: boolean, deep: boolean) {
  const merged = new Map(Object.entries(base));
  for (const [key, value] of Object.entries(extra)) {
    const current = merged.get(key);
    if (current === undefined) merged.set(key, value);
    else if (deep && isRecord(current) && isRecord(value)) {
      merged.set(key, mergedRecord(current, value, extraWins, deep));
    } else if (extraWins) merged.set(key, value);
  }
  return Object.fromEntries(merged);
}

function combine(parts: Part[], clash: MergeConfig["clash"]): JsonValue {
  if (clash === "nest") return Object.fromEntries(parts.map((part) => [part.name, part.item]));
  const laterWins = clash === "later" || clash === "deepLater";
  const deep = clash === "deepLater" || clash === "deepEarlier";
  let combined: JsonRecord = {};
  for (const part of parts) {
    const fields = isRecord(part.item) ? part.item : Object.fromEntries([[part.name, part.item]]);
    combined = mergedRecord(combined, fields, laterWins, deep);
  }
  return combined;
}

function pushCombinations(
  into: JsonValue[],
  lists: Part[][],
  clash: MergeConfig["clash"],
  chosen: Part[] = [],
) {
  if (chosen.length === lists.length) {
    if (into.length >= maxMergeItems) {
      throw new Error(
        `The merge would return more than ${maxMergeItems} items. Narrow the inputs, or keep only the first match.`,
      );
    }
    into.push(combine(chosen, clash));
    return;
  }
  for (const part of lists[chosen.length]!) pushCombinations(into, lists, clash, [...chosen, part]);
}

// An input that did not arrive joins as an empty list, so each choice of what to keep means the
// same thing whichever inputs arrived.
function joined(config: MergeConfig, states: InputState[]) {
  const output: JsonValue[] = [];
  const partsOf = (state: InputState, items: JsonValue[]) =>
    items.map((item) => ({ name: state.input.name, item }));
  if (config.mode === "combinations") {
    pushCombinations(
      output,
      states.map((state) => partsOf(state, itemsOf(state.value))),
      config.clash,
    );
    return output;
  }
  const groups =
    config.mode === "position"
      ? groupsOf(states, (_item, _input, index) => String(index))
      : groupsOf(states, (item, input) => matchKeyOf(item, matchPathsOf(config, input)));
  for (const group of groups) {
    if (!isKept(group, config.keep)) continue;
    const lists = group
      .map((items, at) =>
        partsOf(states[at]!, config.multiple === "first" ? items.slice(0, 1) : items),
      )
      .filter((parts) => parts.length > 0);
    pushCombinations(output, lists, config.clash);
  }
  return output;
}

function chosenOf(config: MergeConfig) {
  const wanted = config.choose.trim();
  if (!wanted) return null;
  return (
    config.inputs.find((input) => input.id === wanted) ??
    config.inputs.find((input) => input.name === wanted) ??
    null
  );
}

function missingReasonOf(state: InputState) {
  if (state.from === null) return `${state.input.name} (nothing is connected to it)`;
  if (state.status === "failed") return `${state.input.name} (${state.from} failed)`;
  return `${state.input.name} (the branch from ${state.from} was not taken)`;
}

export function mergeIssueOf(raw: Record<string, JsonValue>) {
  const parsed = coreConfigSchemas.merge.safeParse(raw);
  if (!parsed.success) return "The inputs are not valid. A Merge takes 2 to 10 inputs.";
  const config = parsed.data;
  const names = new Set<string>();
  const ids = new Set<string>();
  for (const input of config.inputs) {
    const name = input.name;
    if (!name.trim()) return "Give every input a name.";
    if (name === "__proto__" || name === "constructor") {
      return `The input name ${name} is reserved. Rename it.`;
    }
    if (!inputNamePattern.test(name)) {
      return `The input name ${name} is not valid. Use letters, numbers and underscores, starting with a letter.`;
    }
    if (names.has(name)) return `Two inputs share the name ${name}.`;
    if (ids.has(input.id)) return `Two inputs share the id ${input.id}.`;
    names.add(name);
    ids.add(input.id);
  }
  if (config.mode === "match") {
    const counts = config.inputs.map((input) => matchPathsOf(config, input).length);
    if (counts.includes(0)) return "Enter the field to match the items on.";
    if (new Set(counts).size > 1) return "Every input must match on the same number of fields.";
  }
  if (config.mode === "choose" && config.choose.trim() && !chosenOf(config)) {
    return `There is no input named ${config.choose.trim()} to pass through.`;
  }
  return null;
}

export async function runMerge({
  config,
  inputs,
  evaluate,
  setInput,
}: NodeContext<MergeConfig>): Promise<NodeResult> {
  const states: InputState[] = [];
  for (const input of config.inputs) {
    const wired = inputs.filter((candidate) => candidate.handle === input.id);
    const source =
      wired.find((candidate) => candidate.status === "arrived") ??
      wired.find((candidate) => candidate.status === "failed") ??
      wired[0];
    const status = source?.status ?? "skipped";
    let value: JsonValue = null;
    if (source && status === "arrived") {
      value = input.value.trim() ? await resolveTemplate(input.value, evaluate) : source.output;
    }
    states.push({ input, status, from: source?.nodeKey ?? null, value });
  }
  setInput({
    mode: config.mode,
    inputs: Object.fromEntries(
      states.map((state) => [
        state.input.name,
        { status: state.status, from: state.from, value: state.value },
      ]),
    ),
  });
  const issue = mergeIssueOf(config);
  if (issue) throw new Error(issue);

  const missing = states.filter((state) => state.status !== "arrived");
  if (missing.length > 0 && config.missing === "fail") {
    const label =
      missing.length === 1 ? "This input did not arrive" : "These inputs did not arrive";
    throw new Error(`${label}: ${missing.map(missingReasonOf).join(", ")}.`);
  }
  if (missing.length > 0 && config.missing === "skip") return { output: null, handles: [] };

  const arrived = states.filter((state) => state.status === "arrived");
  if (config.mode === "append") return done(arrived.flatMap((state) => itemsOf(state.value)));
  if (config.mode === "object") {
    return done(Object.fromEntries(states.map((state) => [state.input.name, state.value])));
  }
  if (config.mode === "choose") {
    const wanted = chosenOf(config);
    const picked = wanted ? arrived.find((state) => state.input.id === wanted.id) : arrived[0];
    return done(picked?.value ?? null);
  }
  return done(joined(config, states));
}

function itemShapeOf(shape: OutputShape): OutputShape | null {
  if (shape.type === "list") return shape.items ?? out.unknown();
  return shape.type === "null" ? null : shape;
}

function joinedItemShape(config: MergeConfig, items: { name: string; shape: OutputShape }[]) {
  const isLoose = config.mode !== "combinations" && config.keep !== "matches";
  const loose = (shape: OutputShape) => (isLoose ? out.optional(shape) : shape);
  if (config.clash === "nest") {
    return out.object(Object.fromEntries(items.map((item) => [item.name, loose(item.shape)])));
  }
  const laterWins = config.clash === "later" || config.clash === "deepLater";
  const deep = config.clash === "deepLater" || config.clash === "deepEarlier";
  const fields = new Map<string, OutputShape>();
  let isOpen = false;
  for (const item of items) {
    if (item.shape.type === "unknown" || item.shape.open) isOpen = true;
    const own = item.shape.type === "object" ? (item.shape.fields ?? {}) : null;
    if (item.shape.type === "unknown") continue;
    for (const [key, shape] of Object.entries(own ?? { [item.name]: item.shape })) {
      const current = fields.get(key);
      if (!current) fields.set(key, loose(shape));
      else if (deep && current.type === "object" && shape.type === "object") {
        fields.set(key, mergeShapes(current, shape));
      } else if (laterWins) fields.set(key, loose(shape));
    }
  }
  return { ...out.object(Object.fromEntries(fields)), ...(isOpen ? { open: true } : {}) };
}

// shapes holds what is known about the value on each input, by input id. The editor fills it from
// the nodes that are connected, and without it the shape says only what the mode itself fixes.
export function mergeOutputShape(
  config: MergeConfig,
  shapes: Record<string, OutputShape> = {},
): OutputShape {
  const named = config.inputs
    .filter((input) => inputNamePattern.test(input.name))
    .map((input) => ({ id: input.id, name: input.name, shape: shapes[input.id] ?? out.unknown() }));
  if (config.mode === "object") {
    return out.object(
      Object.fromEntries(
        named.map((input) => [
          input.name,
          out.nullable({
            ...input.shape,
            description: `What arrived on ${input.name}, or null when it did not arrive.`,
          }),
        ]),
      ),
      "What arrived on each input, keyed by input name.",
    );
  }
  if (config.mode === "choose") {
    const wanted = chosenOf(config);
    const candidates = wanted ? named.filter((input) => input.id === wanted.id) : named;
    const shape = candidates
      .map((input) => input.shape)
      .reduce<OutputShape | null>(
        (merged, next) => (merged ? mergeShapes(merged, next) : next),
        null,
      );
    return out.nullable({
      ...(shape ?? out.unknown()),
      description: wanted
        ? `What arrived on ${wanted.name}, or null when it did not arrive.`
        : "What arrived on the first input that arrived.",
    });
  }
  const items = named.flatMap((input) => {
    const shape = itemShapeOf(input.shape);
    return shape ? [{ name: input.name, shape }] : [];
  });
  if (config.mode === "append") {
    const item = items
      .map((entry) => entry.shape)
      .reduce<OutputShape | null>(
        (merged, next) => (merged ? mergeShapes(merged, next) : next),
        null,
      );
    return out.list(item ?? out.unknown(), "The items of every input, in input order.");
  }
  return out.list(
    joinedItemShape(config, items),
    config.mode === "combinations"
      ? "One item for every combination of one item from each input."
      : "One item for each set of items that were matched.",
  );
}

export function mergeInputsOf(config: MergeConfig): InputHandle[] {
  return config.inputs.map((input, index) => ({
    id: input.id,
    label: input.name || `Input ${index + 1}`,
  }));
}

export const mergeFields: FieldSpec[] = [
  {
    kind: "select",
    name: "mode",
    label: "Mode",
    options: [
      {
        value: "append",
        label: "Append",
        help: "One list holding the items of every input, in input order. A list adds its items, any other value adds itself and null adds nothing.",
      },
      {
        value: "object",
        label: "Keyed by input name",
        help: "One object with a field per input, such as { orders, customers }. An input that did not arrive is null.",
      },
      {
        value: "match",
        label: "Match by field",
        help: "Joins the items that hold the same value in a field, like a database join.",
      },
      {
        value: "position",
        label: "Match by position",
        help: "Joins the first item of every input, then the second, and so on.",
      },
      {
        value: "combinations",
        label: "All combinations",
        help: "One item for every combination of one item from each input.",
      },
      {
        value: "choose",
        label: "Choose one input",
        help: "Waits for the inputs like any mode, then passes one of them through unchanged.",
      },
    ],
  },
  {
    kind: "inputs",
    name: "inputs",
    label: "Inputs",
    help: "Each input is a connection point on the left of the node. Leave the value empty to use the whole output of the connected node, or pick a part of it, such as {{ nodes.http_1.body.items }}.",
  },
  {
    kind: "text",
    name: "matchOn",
    label: "Match on",
    placeholder: "email",
    help: "The field the items share, such as email or customer.id. Separate several fields with commas. An input can use a different field name, set on the input.",
    showWhen: { field: "mode", equals: ["match"] },
  },
  {
    kind: "select",
    name: "keep",
    label: "Keep",
    options: [
      {
        value: "matches",
        label: "Items found in every input",
        help: "An inner join. Items with no partner in another input are dropped.",
      },
      {
        value: "all",
        label: "All items",
        help: "An outer join. Items with no partner are kept as they are.",
      },
      {
        value: "first",
        label: "Every item of the first input",
        help: "A left join. The first input's items are kept and filled in from the others. Put another input first to keep its items instead.",
      },
      {
        value: "unmatched",
        label: "Items missing from an input",
        help: "The opposite of an inner join: only items that have no partner in at least one input.",
      },
    ],
    showWhen: { field: "mode", equals: matchModes },
  },
  {
    kind: "select",
    name: "multiple",
    label: "When several items match",
    options: [
      {
        value: "all",
        label: "Return every pairing",
        help: "Two orders for one customer give two items.",
      },
      {
        value: "first",
        label: "Use the first match",
        help: "Only the first item of each input is used for a value.",
      },
    ],
    showWhen: { field: "mode", equals: ["match"] },
  },
  {
    kind: "select",
    name: "clash",
    label: "When inputs share a field name",
    options: [
      { value: "later", label: "The later input wins" },
      { value: "earlier", label: "The earlier input wins" },
      {
        value: "deepLater",
        label: "Merge nested objects, later input wins",
        help: "Objects under the same field are merged field by field instead of replaced.",
      },
      {
        value: "deepEarlier",
        label: "Merge nested objects, earlier input wins",
        help: "Objects under the same field are merged field by field instead of replaced.",
      },
      {
        value: "nest",
        label: "Keep each input under its name",
        help: "Nothing is overwritten. Each item looks like { orders: {...}, customers: {...} }.",
      },
    ],
    showWhen: { field: "mode", equals: joinModes },
  },
  {
    kind: "input",
    name: "choose",
    label: "Pass through",
    inputs: "inputs",
    emptyLabel: "The first input that arrived",
    help: "With the first input that arrived, a Merge after an If gives whichever branch ran.",
    showWhen: { field: "mode", equals: ["choose"] },
  },
  {
    kind: "select",
    name: "missing",
    label: "When an input does not arrive",
    options: [
      {
        value: "ignore",
        label: "Merge the inputs that arrived",
        help: "An input does not arrive when its branch was not taken, or when the node before it failed and passed its error on. When items are matched or combined it counts as an input with no items.",
      },
      {
        value: "skip",
        label: "Skip this node and what follows",
        help: "The node returns null and nothing connected after it runs.",
      },
      {
        value: "fail",
        label: "Fail this node",
        help: "The node fails with the names of the inputs that did not arrive.",
      },
    ],
  },
];
