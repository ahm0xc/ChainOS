import { resolveTemplate, textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { ActionDefinition, FieldSpec } from "../contract.ts";
import {
  aggregateKeysOf,
  capped,
  compareValues,
  isRecord,
  listOrEmpty,
  matchKeyOf,
  matchesCondition,
  numberOf,
  pathOf,
  pathsOf,
  pick,
  resolveList,
  stableJson,
  summaryKeysOf,
  valueAt,
  withValueAt,
  withoutValueAt,
} from "./lists.ts";
import type { Condition, JsonRecord } from "./lists.ts";
import { coreOutputs } from "./outputs.ts";
import { done, resolveText } from "./resolve.ts";
import { coreConfigSchemas } from "./schemas.ts";
import type { summaryOperations } from "./schemas.ts";

type CoreAction<TName extends keyof typeof coreConfigSchemas> = ActionDefinition<
  (typeof coreConfigSchemas)[TName]
>;

type SummaryOperation = (typeof summaryOperations)[number];

const itemsField: FieldSpec = {
  kind: "text",
  name: "items",
  label: "Items",
  placeholder: "{{ nodes.http_1.body.items }}",
  help: "An expression that gives a list.",
};

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const operatorOptions = [
  { value: "equals", label: "is equal to" },
  { value: "notEquals", label: "is not equal to" },
  { value: "contains", label: "contains" },
  { value: "notContains", label: "does not contain" },
  { value: "startsWith", label: "starts with" },
  { value: "endsWith", label: "ends with" },
  { value: "greaterThan", label: "is greater than" },
  { value: "greaterOrEqual", label: "is greater than or equal to" },
  { value: "lessThan", label: "is less than" },
  { value: "lessOrEqual", label: "is less than or equal to" },
  { value: "exists", label: "exists" },
  { value: "notExists", label: "does not exist" },
  { value: "isEmpty", label: "is empty" },
  { value: "isNotEmpty", label: "is not empty" },
];

const summaryOptions: { value: SummaryOperation; label: string }[] = [
  { value: "count", label: "Count" },
  { value: "countUnique", label: "Count unique" },
  { value: "sum", label: "Sum" },
  { value: "average", label: "Average" },
  { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" },
  { value: "concatenate", label: "Join as text" },
  { value: "list", label: "Collect as list" },
];

function combined(a: JsonValue, b: JsonValue, clash: "preferA" | "preferB") {
  if (isRecord(a) && isRecord(b)) return clash === "preferA" ? { ...b, ...a } : { ...a, ...b };
  return clash === "preferA" ? a : b;
}

function indexOf(items: JsonValue[], paths: string[][]) {
  const index = new Map<string, number[]>();
  items.forEach((item, at) => {
    const key = matchKeyOf(item, paths);
    if (key === null) return;
    const found = index.get(key);
    if (found) found.push(at);
    else index.set(key, [at]);
  });
  return index;
}

function mergedByFields(
  a: JsonValue[],
  b: JsonValue[],
  pathsA: string[][],
  pathsB: string[][],
  join: "inner" | "left" | "right" | "outer",
  clash: "preferA" | "preferB",
) {
  const index = indexOf(b, pathsB);
  const matchedB = new Set<number>();
  const merged: JsonValue[] = [];
  for (const item of a) {
    const key = matchKeyOf(item, pathsA);
    const matches = key === null ? [] : (index.get(key) ?? []);
    if (matches.length === 0) {
      if (join === "left" || join === "outer") merged.push(item);
      continue;
    }
    for (const at of matches) {
      matchedB.add(at);
      merged.push(combined(item, b[at]!, clash));
    }
    capped(merged, "The merged list");
  }
  if (join === "right" || join === "outer") {
    b.forEach((item, at) => {
      if (!matchedB.has(at)) merged.push(item);
    });
  }
  return merged;
}

function mergedByPosition(
  a: JsonValue[],
  b: JsonValue[],
  clash: "preferA" | "preferB",
  keepUnpaired: boolean,
) {
  const length = keepUnpaired ? Math.max(a.length, b.length) : Math.min(a.length, b.length);
  const merged: JsonValue[] = [];
  for (let at = 0; at < length; at++) {
    if (at >= a.length) merged.push(b[at]!);
    else if (at >= b.length) merged.push(a[at]!);
    else merged.push(combined(a[at]!, b[at]!, clash));
  }
  return merged;
}

function numbersOf(values: JsonValue[]) {
  return values.flatMap((value) => {
    const parsed = numberOf(value);
    return parsed === null ? [] : [parsed];
  });
}

function extremeOf(values: JsonValue[], direction: 1 | -1): JsonValue {
  const numbers = numbersOf(values);
  const pool: JsonValue[] = numbers.length === values.length ? numbers : values;
  let found: JsonValue | undefined;
  for (const value of pool) {
    if (found === undefined || compareValues(value, found) * direction > 0) found = value;
  }
  return found ?? null;
}

function summaryOf(
  items: JsonValue[],
  summary: { field: string; operation: SummaryOperation },
  separator: string,
): JsonValue {
  const path = pathOf(summary.field);
  const values = items.flatMap((item) => {
    const value = valueAt(item, path);
    return value === undefined || value === null ? [] : [value];
  });
  const numbers = numbersOf(values);
  switch (summary.operation) {
    case "count":
      return values.length;
    case "countUnique":
      return new Set(values.map((value) => stableJson(value))).size;
    case "sum":
      return numbers.reduce((total, value) => total + value, 0);
    case "average":
      return numbers.length === 0
        ? null
        : numbers.reduce((total, value) => total + value, 0) / numbers.length;
    case "min":
      return extremeOf(values, -1);
    case "max":
      return extremeOf(values, 1);
    case "concatenate":
      return values.map(textOf).join(separator);
    case "list":
      return values;
  }
}

function summarized(
  items: JsonValue[],
  groupPaths: string[][],
  summaries: { field: string; operation: SummaryOperation }[],
  separator: string,
): JsonValue {
  const keys = summaryKeysOf(groupPaths, summaries);
  const rowOf = (group: JsonValue[], head: [string, JsonValue][]) =>
    Object.fromEntries([
      ...head,
      ...summaries.map((summary, index): [string, JsonValue] => [
        keys.summaries[index]!,
        summaryOf(group, summary, separator),
      ]),
    ]);
  if (groupPaths.length === 0) return rowOf(items, []);
  const groups = new Map<string, { head: [string, JsonValue][]; items: JsonValue[] }>();
  for (const item of items) {
    const head = groupPaths.map((path, index): [string, JsonValue] => [
      keys.groups[index]!,
      valueAt(item, path) ?? null,
    ]);
    const key = stableJson(head.map(([, value]) => value));
    const group = groups.get(key);
    if (group) group.items.push(item);
    else groups.set(key, { head, items: [item] });
  }
  return [...groups.values()].map((group) => rowOf(group.items, group.head));
}

function splitOut(
  items: JsonValue[],
  path: string[],
  include: "none" | "all" | "selected",
  includePaths: string[][],
  destination: string[],
) {
  const target = destination.length > 0 ? destination : path;
  const split: JsonValue[] = [];
  for (const item of items) {
    const found = valueAt(item, path);
    if (found === undefined || found === null) continue;
    const entries = Array.isArray(found) ? found : [found];
    for (const entry of entries) {
      if (include === "none") {
        split.push(destination.length > 0 ? withValueAt({}, destination, entry) : entry);
      } else {
        const base = include === "all" ? withoutValueAt(item, path) : pick(item, includePaths);
        split.push(withValueAt(base, target, entry));
      }
    }
    capped(split, "The split list");
  }
  return split;
}

function withoutDuplicates(items: JsonValue[], paths: string[][], keep: "first" | "last") {
  const ordered = keep === "last" ? [...items].reverse() : items;
  const seen = new Set<string>();
  const unique = ordered.filter((item) => {
    const key =
      paths.length === 0
        ? stableJson(item)
        : JSON.stringify(paths.map((path) => stableJson(valueAt(item, path))));
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return keep === "last" ? unique.reverse() : unique;
}

function without(item: JsonValue, paths: string[][]) {
  return paths.reduce((current, path) => withoutValueAt(current, path), item);
}

function changedKeysOf(a: JsonValue, b: JsonValue) {
  if (!isRecord(a) || !isRecord(b)) return [];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (key) =>
      stableJson(Object.hasOwn(a, key) ? a[key] : undefined) !==
      stableJson(Object.hasOwn(b, key) ? b[key] : undefined),
  );
}

function compared(
  a: JsonValue[],
  b: JsonValue[],
  pathsA: string[][],
  pathsB: string[][],
  skip: string[][],
) {
  const index = indexOf(b, pathsB);
  const usedB = new Set<number>();
  const result = {
    onlyInA: [] as JsonValue[],
    onlyInB: [] as JsonValue[],
    same: [] as JsonValue[],
    different: [] as JsonValue[],
  };
  for (const item of a) {
    const key = matchKeyOf(item, pathsA);
    const at = key === null ? undefined : index.get(key)?.find((other) => !usedB.has(other));
    if (at === undefined) {
      result.onlyInA.push(item);
      continue;
    }
    usedB.add(at);
    const other = b[at]!;
    const left = without(item, skip);
    const right = without(other, skip);
    if (stableJson(left) === stableJson(right)) result.same.push(item);
    else result.different.push({ a: item, b: other, changed: changedKeysOf(left, right) });
  }
  b.forEach((item, at) => {
    if (!usedB.has(at)) result.onlyInB.push(item);
  });
  return result;
}

const merge: CoreAction<"merge"> = {
  label: "Merge",
  description: "Join two lists into one.",
  category: "data",
  keyPrefix: "merge",
  icon: "GitMerge",
  templates: "raw",
  docs: {
    result:
      "The merged list. inputA and inputB are expressions that each give a list; a value of null counts as an empty list. mode append puts B after A, matchFields joins items whose fieldA and fieldB values are equal, position joins items at the same index, choose returns one of the two lists.",
  },
  config: coreConfigSchemas.merge,
  output: coreOutputs.merge,
  fields: [
    {
      kind: "select",
      name: "mode",
      label: "Mode",
      options: [
        { value: "append", label: "Append" },
        { value: "matchFields", label: "Combine by matching field" },
        { value: "position", label: "Combine by position" },
        { value: "choose", label: "Choose one input" },
      ],
    },
    {
      kind: "text",
      name: "inputA",
      label: "Input A",
      placeholder: "{{ nodes.http_1.body.items }}",
      help: "An expression that gives a list. An input that is empty or was skipped counts as an empty list.",
    },
    {
      kind: "text",
      name: "inputB",
      label: "Input B",
      placeholder: "{{ nodes.http_2.body.items }}",
    },
    {
      kind: "text",
      name: "fieldA",
      label: "Field in A",
      placeholder: "id",
      help: "The field to match on. Separate several fields with commas.",
      showWhen: { field: "mode", equals: ["matchFields"] },
    },
    {
      kind: "text",
      name: "fieldB",
      label: "Field in B",
      placeholder: "customerId",
      help: "Leave empty when B uses the same field names as A.",
      showWhen: { field: "mode", equals: ["matchFields"] },
    },
    {
      kind: "select",
      name: "join",
      label: "Keep",
      options: [
        { value: "inner", label: "Only items that match" },
        { value: "left", label: "Everything from A" },
        { value: "right", label: "Everything from B" },
        { value: "outer", label: "Everything from both" },
      ],
      showWhen: { field: "mode", equals: ["matchFields"] },
    },
    {
      kind: "select",
      name: "unpaired",
      label: "Items without a partner",
      options: [
        { value: "drop", label: "Leave out" },
        { value: "keep", label: "Keep" },
      ],
      showWhen: { field: "mode", equals: ["position"] },
    },
    {
      kind: "select",
      name: "clash",
      label: "When both have the same field",
      options: [
        { value: "preferB", label: "Use the value from B" },
        { value: "preferA", label: "Use the value from A" },
      ],
      showWhen: { field: "mode", equals: ["matchFields", "position"] },
    },
    {
      kind: "select",
      name: "choose",
      label: "Output",
      options: [
        { value: "firstWithData", label: "The first input that has items" },
        { value: "a", label: "Input A" },
        { value: "b", label: "Input B" },
      ],
      showWhen: { field: "mode", equals: ["choose"] },
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const a = listOrEmpty(await resolveTemplate(config.inputA, evaluate), "Input A");
    const b = listOrEmpty(await resolveTemplate(config.inputB, evaluate), "Input B");
    setInput({ mode: config.mode, inputA: a, inputB: b });
    if (config.mode === "append") return done(capped([...a, ...b], "The merged list"));
    if (config.mode === "choose") {
      if (config.choose === "a") return done(a);
      if (config.choose === "b") return done(b);
      return done(a.length > 0 ? a : b);
    }
    if (config.mode === "position") {
      return done(mergedByPosition(a, b, config.clash, config.unpaired === "keep"));
    }
    const pathsA = pathsOf(config.fieldA);
    const pathsB = config.fieldB.trim() ? pathsOf(config.fieldB) : pathsA;
    if (pathsA.length === 0) throw new Error("Enter the field to match on.");
    if (pathsA.length !== pathsB.length) {
      throw new Error("Field in A and Field in B must name the same number of fields.");
    }
    return done(mergedByFields(a, b, pathsA, pathsB, config.join, config.clash));
  },
};

const filter: CoreAction<"filter"> = {
  label: "Filter",
  description: "Keep the items that match conditions.",
  category: "data",
  keyPrefix: "filter",
  icon: "Funnel",
  templates: "raw",
  docs: {
    result:
      "The list of items that matched. Each condition names a field of an item (dots reach nested fields, empty means the item itself), an operator and a value. match all needs every condition, any needs one.",
  },
  config: coreConfigSchemas.filter,
  output: coreOutputs.filter,
  fields: [
    itemsField,
    {
      kind: "select",
      name: "match",
      label: "Keep an item when",
      options: [
        { value: "all", label: "All conditions match" },
        { value: "any", label: "Any condition matches" },
      ],
    },
    {
      kind: "rows",
      name: "conditions",
      max: 20,
      label: "Conditions",
      addLabel: "Add condition",
      help: "Name a field of each item, such as status or customer.email. Leave the field empty to test the item itself.",
      columns: [
        { kind: "text", name: "field", label: "Field", placeholder: "status" },
        { kind: "select", name: "operator", label: "Operator", options: operatorOptions },
        { kind: "text", name: "value", label: "Value", placeholder: "paid", expression: true },
      ],
    },
    {
      kind: "select",
      name: "ignoreCase",
      label: "Ignore upper and lower case",
      options: yesNoOptions,
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const items = await resolveList(config.items, evaluate);
    const conditions: Condition[] = [];
    for (const condition of config.conditions) {
      conditions.push({
        field: condition.field,
        operator: condition.operator,
        value: await resolveTemplate(condition.value, evaluate),
      });
    }
    setInput({ items, match: config.match, conditions });
    const ignoreCase = config.ignoreCase === "yes";
    const isKept = (item: JsonValue) =>
      config.match === "any"
        ? conditions.some((condition) => matchesCondition(item, condition, ignoreCase))
        : conditions.every((condition) => matchesCondition(item, condition, ignoreCase));
    return done(conditions.length === 0 ? items : items.filter(isKept));
  },
};

const sort: CoreAction<"sort"> = {
  label: "Sort",
  description: "Put a list in order by one or more fields.",
  category: "data",
  keyPrefix: "sort",
  icon: "SortAscending",
  templates: "raw",
  docs: {
    result:
      "The sorted list. by lists the fields to sort on, first one first, each with order asc or desc. With no fields the items themselves are compared. Empty values go last.",
  },
  config: coreConfigSchemas.sort,
  output: coreOutputs.sort,
  fields: [
    itemsField,
    {
      kind: "rows",
      name: "by",
      max: 10,
      label: "Sort by",
      addLabel: "Add field",
      help: "Later fields break ties in earlier ones. With no fields, the items themselves are compared.",
      columns: [
        { kind: "text", name: "field", label: "Field", placeholder: "createdAt" },
        {
          kind: "select",
          name: "order",
          label: "Order",
          options: [
            { value: "asc", label: "Ascending" },
            { value: "desc", label: "Descending" },
          ],
        },
      ],
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const items = await resolveList(config.items, evaluate);
    setInput({ items, by: config.by });
    const keys =
      config.by.length > 0
        ? config.by.map((row) => ({ path: pathOf(row.field), sign: row.order === "desc" ? -1 : 1 }))
        : [{ path: [] as string[], sign: 1 }];
    const sorted = [...items].sort((left, right) => {
      for (const key of keys) {
        const a = valueAt(left, key.path);
        const b = valueAt(right, key.path);
        const isMissingA = a === undefined || a === null;
        const isMissingB = b === undefined || b === null;
        if (isMissingA || isMissingB) {
          if (isMissingA !== isMissingB) return isMissingA ? 1 : -1;
          continue;
        }
        const order = compareValues(a, b) * key.sign;
        if (order !== 0) return order;
      }
      return 0;
    });
    return done(sorted);
  },
};

const limit: CoreAction<"limit"> = {
  label: "Limit",
  description: "Keep the first or last items of a list.",
  category: "data",
  keyPrefix: "limit",
  icon: "Scissors",
  templates: "raw",
  docs: {
    result: "The list cut down to at most max items, taken from the start or the end.",
  },
  config: coreConfigSchemas.limit,
  output: coreOutputs.limit,
  fields: [
    itemsField,
    { kind: "text", name: "max", label: "Maximum items", placeholder: "10" },
    {
      kind: "select",
      name: "keep",
      label: "Keep",
      options: [
        { value: "first", label: "The first items" },
        { value: "last", label: "The last items" },
      ],
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const items = await resolveList(config.items, evaluate);
    const max = Number((await resolveText(config.max, evaluate)).trim() || "NaN");
    setInput({ items, max: Number.isFinite(max) ? max : null, keep: config.keep });
    if (!Number.isInteger(max) || max < 0) {
      throw new Error("Maximum items must be a whole number, 0 or more.");
    }
    if (max === 0) return done([]);
    return done(config.keep === "last" ? items.slice(-max) : items.slice(0, max));
  },
};

const aggregate: CoreAction<"aggregate"> = {
  label: "Aggregate",
  description: "Gather a field, or whole items, from many items into one object.",
  category: "data",
  keyPrefix: "aggregate",
  icon: "Stack",
  templates: "raw",
  docs: {
    result:
      "One object. In mode fields it has one list per row of fields, named by as or by the last part of the field. In mode items it has one list of the items under destination.",
  },
  config: coreConfigSchemas.aggregate,
  output: coreOutputs.aggregate,
  fields: [
    itemsField,
    {
      kind: "select",
      name: "mode",
      label: "Gather",
      options: [
        { value: "fields", label: "Chosen fields" },
        { value: "items", label: "Whole items" },
      ],
    },
    {
      kind: "rows",
      name: "fields",
      max: 20,
      label: "Fields",
      addLabel: "Add field",
      help: "Each field becomes one list of its values. Name the list, or leave the name empty to use the field name.",
      columns: [
        { kind: "text", name: "field", label: "Field", placeholder: "email" },
        { kind: "text", name: "as", label: "List name", placeholder: "emails" },
      ],
      showWhen: { field: "mode", equals: ["fields"] },
    },
    {
      kind: "select",
      name: "mergeLists",
      label: "When a value is a list, add its entries one by one",
      options: yesNoOptions,
      showWhen: { field: "mode", equals: ["fields"] },
    },
    {
      kind: "select",
      name: "keepMissing",
      label: "Keep a place for items without the field",
      options: yesNoOptions,
      showWhen: { field: "mode", equals: ["fields"] },
    },
    {
      kind: "text",
      name: "destination",
      label: "List name",
      placeholder: "data",
      showWhen: { field: "mode", equals: ["items"] },
    },
    {
      kind: "text",
      name: "only",
      label: "Only these fields",
      placeholder: "id, email",
      help: "Leave empty to keep every field of each item.",
      showWhen: { field: "mode", equals: ["items"] },
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const items = await resolveList(config.items, evaluate);
    setInput({ items, mode: config.mode });
    if (config.mode === "items") {
      const destination = config.destination.trim() || "data";
      const only = pathsOf(config.only);
      const entries = only.length > 0 ? items.map((item) => pick(item, only)) : items;
      return done(Object.fromEntries([[destination, entries]]));
    }
    const rows = config.fields.filter((row) => pathOf(row.field).length > 0);
    if (rows.length === 0) throw new Error("Add at least one field to gather.");
    const keys = aggregateKeysOf(rows);
    const gathered = rows.map((row, index): [string, JsonValue] => {
      const path = pathOf(row.field);
      const values: JsonValue[] = [];
      for (const item of items) {
        const value = valueAt(item, path);
        if (value === undefined || value === null) {
          if (config.keepMissing === "yes") values.push(null);
        } else if (config.mergeLists === "yes" && Array.isArray(value)) {
          for (const inner of value) values.push(inner);
        } else {
          values.push(value);
        }
        capped(values, "A gathered list");
      }
      return [keys[index]!, values];
    });
    return done(Object.fromEntries(gathered));
  },
};

const summarize: CoreAction<"summarize"> = {
  label: "Summarize",
  description: "Count, sum or average items, grouped by fields.",
  category: "data",
  keyPrefix: "summarize",
  icon: "Calculator",
  templates: "raw",
  docs: {
    result:
      "Without groupBy, one object with a value per summary, named <operation>_<field>, such as sum_amount (a count with no field is named count). With groupBy, a list with one such object per group, which also holds the group fields.",
  },
  config: coreConfigSchemas.summarize,
  output: coreOutputs.summarize,
  fields: [
    itemsField,
    {
      kind: "text",
      name: "groupBy",
      label: "Group by",
      placeholder: "country, plan",
      help: "Fields to group on, separated by commas. Leave empty to summarize the whole list.",
    },
    {
      kind: "rows",
      name: "summaries",
      max: 20,
      label: "Summaries",
      addLabel: "Add summary",
      help: "Each value is named after the operation and the field, such as sum_amount. Count with no field counts the items.",
      columns: [
        { kind: "select", name: "operation", label: "Operation", options: summaryOptions },
        { kind: "text", name: "field", label: "Field", placeholder: "amount" },
      ],
    },
    {
      kind: "text",
      name: "separator",
      label: "Separator for Join as text",
      placeholder: ", ",
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const items = await resolveList(config.items, evaluate);
    setInput({ items, groupBy: config.groupBy, summaries: config.summaries });
    const summaries = config.summaries.filter(
      (summary) => summary.operation === "count" || pathOf(summary.field).length > 0,
    );
    if (summaries.length === 0) throw new Error("Add at least one summary with a field.");
    return done(summarized(items, pathsOf(config.groupBy), summaries, config.separator));
  },
};

const splitOutNode: CoreAction<"split_out"> = {
  label: "Split Out",
  description: "Turn a list inside an item into separate items.",
  category: "data",
  keyPrefix: "split",
  icon: "Rows",
  templates: "raw",
  docs: {
    result:
      "A list with one entry per entry of the list found at field. items is one object or a list of objects. include none gives the bare entries, all keeps the other fields of the item beside each entry, selected keeps includeFields.",
  },
  config: coreConfigSchemas.split_out,
  output: coreOutputs.split_out,
  fields: [
    {
      kind: "text",
      name: "items",
      label: "Items",
      placeholder: "{{ nodes.http_1.body.orders }}",
      help: "An expression that gives one object or a list of objects.",
    },
    {
      kind: "text",
      name: "field",
      label: "Field to split out",
      placeholder: "lineItems",
      help: "The field of each item that holds a list.",
    },
    {
      kind: "select",
      name: "include",
      label: "Include",
      options: [
        { value: "none", label: "Only the entries" },
        { value: "all", label: "All other fields of the item" },
        { value: "selected", label: "Chosen fields of the item" },
      ],
    },
    {
      kind: "text",
      name: "includeFields",
      label: "Fields to include",
      placeholder: "id, customer.email",
      showWhen: { field: "include", equals: ["selected"] },
    },
    {
      kind: "text",
      name: "destination",
      label: "Name for the entry",
      placeholder: "lineItem",
      help: "The field each entry is stored under. Leave empty to keep the name of the field that was split.",
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const source = await resolveTemplate(config.items, evaluate);
    const items = isRecord(source) ? [source] : listOrEmpty(source, "Items");
    const path = pathOf(await resolveText(config.field, evaluate));
    setInput({ items, field: path.join("."), include: config.include });
    if (path.length === 0) throw new Error("Enter the field to split out.");
    return done(
      splitOut(
        items,
        path,
        config.include,
        pathsOf(config.includeFields),
        pathOf(config.destination),
      ),
    );
  },
};

const removeDuplicates: CoreAction<"remove_duplicates"> = {
  label: "Remove Duplicates",
  description: "Drop items that repeat an earlier one.",
  category: "data",
  keyPrefix: "dedupe",
  icon: "CopySimple",
  templates: "raw",
  docs: {
    result:
      "The list without repeats. compare all treats items as equal when every field matches, selected looks only at fields.",
  },
  config: coreConfigSchemas.remove_duplicates,
  output: coreOutputs.remove_duplicates,
  fields: [
    itemsField,
    {
      kind: "select",
      name: "compare",
      label: "Compare",
      options: [
        { value: "all", label: "All fields" },
        { value: "selected", label: "Chosen fields" },
      ],
    },
    {
      kind: "text",
      name: "fields",
      label: "Fields to compare",
      placeholder: "email",
      help: "Separate several fields with commas.",
      showWhen: { field: "compare", equals: ["selected"] },
    },
    {
      kind: "select",
      name: "keep",
      label: "Of each set of repeats, keep",
      options: [
        { value: "first", label: "The first item" },
        { value: "last", label: "The last item" },
      ],
    },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const items = await resolveList(config.items, evaluate);
    setInput({ items, compare: config.compare, fields: config.fields, keep: config.keep });
    const paths = config.compare === "selected" ? pathsOf(config.fields) : [];
    if (config.compare === "selected" && paths.length === 0) {
      throw new Error("Enter at least one field to compare.");
    }
    return done(withoutDuplicates(items, paths, config.keep));
  },
};

const compareHandles = ["onlyInA", "onlyInB", "same", "different"] as const;

const compareDatasets: CoreAction<"compare_datasets"> = {
  label: "Compare Datasets",
  description: "Find what two lists share and where they differ.",
  category: "data",
  keyPrefix: "compare",
  icon: "Scales",
  templates: "raw",
  docs: {
    result:
      "{ onlyInA, onlyInB, same, different }. Items are paired by the fields to match on. same holds the pairs that are equal, as the item from A. different holds { a, b, changed } for pairs that are not, where changed lists the fields that differ. Only the outputs whose list has items continue.",
    outputs: "onlyInA, onlyInB, same, different",
  },
  config: coreConfigSchemas.compare_datasets,
  output: coreOutputs.compare_datasets,
  fields: [
    {
      kind: "text",
      name: "inputA",
      label: "Input A",
      placeholder: "{{ nodes.http_1.body.items }}",
      help: "An expression that gives a list.",
    },
    {
      kind: "text",
      name: "inputB",
      label: "Input B",
      placeholder: "{{ nodes.http_2.body.items }}",
    },
    {
      kind: "text",
      name: "fields",
      label: "Fields to match on",
      placeholder: "id",
      help: "The fields that say two items are the same record, separated by commas. Leave empty to pair only items that are equal in every field.",
    },
    {
      kind: "text",
      name: "fieldsB",
      label: "Fields to match on in B",
      placeholder: "customerId",
      help: "Leave empty when B uses the same field names as A.",
    },
    {
      kind: "text",
      name: "skip",
      label: "Fields to ignore",
      placeholder: "updatedAt",
      help: "Fields that may differ without making two items different.",
    },
  ],
  outputs: () => [
    { id: "onlyInA", label: "Only in A" },
    { id: "onlyInB", label: "Only in B" },
    { id: "same", label: "Same" },
    { id: "different", label: "Different" },
  ],
  run: async ({ config, evaluate, setInput }) => {
    const a = listOrEmpty(await resolveTemplate(config.inputA, evaluate), "Input A");
    const b = listOrEmpty(await resolveTemplate(config.inputB, evaluate), "Input B");
    setInput({ inputA: a, inputB: b, fields: config.fields });
    const pathsA = pathsOf(config.fields);
    const pathsB = config.fieldsB.trim() ? pathsOf(config.fieldsB) : pathsA;
    if (pathsA.length !== pathsB.length) {
      throw new Error("Both inputs must be matched on the same number of fields.");
    }
    const result: JsonRecord = compared(a, b, pathsA, pathsB, pathsOf(config.skip));
    const handles = compareHandles.filter((handle) => (result[handle] as JsonValue[]).length > 0);
    return { output: result, handles };
  },
};

export const listActions = {
  merge,
  filter,
  sort,
  limit,
  aggregate,
  summarize,
  split_out: splitOutNode,
  remove_duplicates: removeDuplicates,
  compare_datasets: compareDatasets,
};
