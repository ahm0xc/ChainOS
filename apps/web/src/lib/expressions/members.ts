import { mergeShapes } from "@repo/engine/plugins";
import type { OutputShape } from "@repo/engine/plugins";

export type CallInfo = {
  argument: (index: number) => OutputShape | null;
  callbackReturn: (index: number) => OutputShape;
};

export type Callable = {
  signature: string;
  description: string;
  returns: (self: OutputShape, call: CallInfo) => Value;
  params?: (self: OutputShape, call: CallInfo, index: number) => OutputShape[];
};

export type Value =
  | { kind: "shape"; shape: OutputShape }
  | { kind: "callable"; callable: Callable; self: OutputShape }
  | { kind: "namespace"; description: string; members: Record<string, Value>; instance?: Value };

export type Member = {
  name: string;
  kind: "field" | "property" | "method" | "namespace";
  value: Value;
};

export const unknownShape: OutputShape = { type: "unknown" };
const textShape: OutputShape = { type: "string" };
const numberShape: OutputShape = { type: "number" };
const booleanShape: OutputShape = { type: "boolean" };

// People choose these names, and one such as toString must not find what every object inherits.
export function ownOf<T>(record: Record<string, T> | undefined, name: string): T | undefined {
  return record && Object.hasOwn(record, name) ? record[name] : undefined;
}

export function shapeValue(shape: OutputShape): Value {
  return { kind: "shape", shape };
}

export function shapeIn(value: Value): OutputShape {
  return value.kind === "shape" ? value.shape : unknownShape;
}

function itemsOf(shape: OutputShape) {
  return shape.items ?? unknownShape;
}

function maybe(shape: OutputShape): OutputShape {
  return { ...shape, nullable: true };
}

type Returns = OutputShape | ((self: OutputShape, call: CallInfo) => OutputShape);

function method(
  signature: string,
  description: string,
  returns: Returns,
  params?: Callable["params"],
): Callable {
  return {
    signature,
    description,
    returns: (self, call) =>
      shapeValue(typeof returns === "function" ? returns(self, call) : returns),
    ...(params ? { params } : {}),
  };
}

const eachItem: Callable["params"] = (self) => [itemsOf(self), numberShape, self];
const same: Returns = (self) => self;
const oneItem: Returns = (self) => maybe(itemsOf(self));

const listMethods: Callable[] = [
  method(
    "map(item => …)",
    "Builds a new list by changing every item.",
    (_self, call) => ({ type: "list", items: call.callbackReturn(0) }),
    eachItem,
  ),
  method("filter(item => …)", "Keeps only the items that pass the test.", same, eachItem),
  method("find(item => …)", "Returns the first item that passes the test.", oneItem, eachItem),
  method("some(item => …)", "True when at least one item passes the test.", booleanShape, eachItem),
  method("every(item => …)", "True when every item passes the test.", booleanShape, eachItem),
  method("includes(value)", "True when the list holds this value.", booleanShape),
  method("join(separator)", "Joins the items into one piece of text.", textShape),
  method("slice(start, end)", "Returns part of the list.", same),
  method("at(index)", "Returns the item at a position. -1 is the last item.", oneItem),
  method("concat(other)", "Joins this list with another one.", same),
  method(
    "flatMap(item => …)",
    "Changes every item into a list and joins the results.",
    (_self, call) => {
      const made = call.callbackReturn(0);
      return made.type === "list" ? made : { type: "list", items: made };
    },
    eachItem,
  ),
  method("flat()", "Joins lists inside this list into one list.", (self) => {
    const inner = itemsOf(self);
    return inner.type === "list" ? inner : self;
  }),
  method(
    "reduce((total, item) => …, start)",
    "Combines every item into one value.",
    (_self, call) => call.argument(1) ?? call.callbackReturn(0),
    (self, call) => [call.argument(1) ?? itemsOf(self), itemsOf(self), numberShape],
  ),
  method("sort((a, b) => …)", "Sorts the list.", same, (self) => [itemsOf(self), itemsOf(self)]),
  method("reverse()", "Reverses the order of the list.", same),
  method(
    "findIndex(item => …)",
    "The position of the first item that passes, or -1.",
    numberShape,
    eachItem,
  ),
  method("indexOf(value)", "The position of this value, or -1.", numberShape),
  method("forEach(item => …)", "Runs code once for every item.", unknownShape, eachItem),
];

const textMethods: Callable[] = [
  method("trim()", "Removes spaces from both ends.", textShape),
  method("toLowerCase()", "Changes the text to lower case.", textShape),
  method("toUpperCase()", "Changes the text to upper case.", textShape),
  method("includes(text)", "True when the text contains this.", booleanShape),
  method("startsWith(text)", "True when the text starts with this.", booleanShape),
  method("endsWith(text)", "True when the text ends with this.", booleanShape),
  method("split(separator)", "Cuts the text into a list.", { type: "list", items: textShape }),
  method("replace(find, with)", "Replaces the first match.", textShape),
  method("replaceAll(find, with)", "Replaces every match.", textShape),
  method("slice(start, end)", "Returns part of the text.", textShape),
  method("substring(start, end)", "Returns part of the text.", textShape),
  method(
    "padStart(length, fill)",
    "Adds characters at the start until it is this long.",
    textShape,
  ),
  method("padEnd(length, fill)", "Adds characters at the end until it is this long.", textShape),
  method("indexOf(text)", "The position of this text, or -1.", numberShape),
  method(
    "match(pattern)",
    "Finds a pattern in the text.",
    maybe({ type: "list", items: textShape }),
  ),
  method("repeat(count)", "Repeats the text.", textShape),
  method("at(index)", "The character at a position. -1 is the last one.", textShape),
  method("trimStart()", "Removes spaces from the start.", textShape),
  method("trimEnd()", "Removes spaces from the end.", textShape),
];

const numberMethods: Callable[] = [
  method("toFixed(digits)", "Text with a fixed number of decimals.", textShape),
  method("toString()", "The number as text.", textShape),
  method("toLocaleString()", "The number as text with separators.", textShape),
];

const dateMethods: Callable[] = [
  method("toISOString()", "The date as ISO text.", textShape),
  method("getTime()", "The date as milliseconds since 1970.", numberShape),
  method("getFullYear()", "The year.", numberShape),
  method("getMonth()", "The month, where January is 0.", numberShape),
  method("getDate()", "The day of the month.", numberShape),
  method("getDay()", "The day of the week, where Sunday is 0.", numberShape),
  method("getHours()", "The hour.", numberShape),
  method("getMinutes()", "The minute.", numberShape),
  method("toLocaleDateString()", "The date as readable text.", textShape),
  method("toLocaleString()", "The date and time as readable text.", textShape),
];

export function nameOf(callable: Callable) {
  return callable.signature.slice(0, callable.signature.indexOf("("));
}

function callables(methods: Callable[], self: OutputShape): Record<string, Value> {
  return Object.fromEntries(
    methods.map((item) => [nameOf(item), { kind: "callable", callable: item, self } as Value]),
  );
}

function namespace(description: string, methods: Callable[], instance?: Value): Value {
  return { kind: "namespace", description, members: callables(methods, unknownShape), instance };
}

function valuesOf(shape: OutputShape | null): OutputShape {
  const fields = Object.values(shape?.fields ?? {});
  const [first, ...rest] = fields;
  if (!first) return unknownShape;
  return rest.reduce((merged, next) => mergeShapes(merged, next), first);
}

const dateValue: Value = {
  kind: "namespace",
  description: "A date.",
  members: callables(dateMethods, unknownShape),
};

function plainFunction(signature: string, description: string, returns: Returns): Value {
  return {
    kind: "callable",
    self: unknownShape,
    callable: method(signature, description, returns),
  };
}

export const globalValues: Record<string, Value> = {
  JSON: namespace("Turns values into JSON text and back.", [
    method("stringify(value)", "Turns a value into JSON text.", textShape),
    method("parse(text)", "Turns JSON text into a value.", unknownShape),
  ]),
  Object: namespace("Helpers for objects.", [
    method("keys(object)", "The names of an object's fields, as a list.", {
      type: "list",
      items: textShape,
    }),
    method("values(object)", "The values of an object's fields, as a list.", (_self, call) => ({
      type: "list",
      items: valuesOf(call.argument(0)),
    })),
    method("entries(object)", "A list of [name, value] pairs.", {
      type: "list",
      items: { type: "list", items: unknownShape },
    }),
    method("fromEntries(pairs)", "Builds an object from [name, value] pairs.", {
      type: "object",
      fields: {},
      open: true,
    }),
  ]),
  Math: namespace("Helpers for numbers.", [
    method("round(number)", "Rounds to the nearest whole number.", numberShape),
    method("floor(number)", "Rounds down.", numberShape),
    method("ceil(number)", "Rounds up.", numberShape),
    method("max(a, b)", "The largest of the numbers.", numberShape),
    method("min(a, b)", "The smallest of the numbers.", numberShape),
    method("abs(number)", "The number without its sign.", numberShape),
    method("random()", "A random number from 0 up to 1.", numberShape),
  ]),
  Array: namespace("Helpers for lists.", [
    method("isArray(value)", "True when the value is a list.", booleanShape),
    method("from(value)", "Builds a list from a value.", { type: "list", items: unknownShape }),
  ]),
  Date: namespace(
    "Dates and times.",
    [method("now()", "The current time as milliseconds since 1970.", numberShape)],
    dateValue,
  ),
  Number: plainFunction("Number(value)", "Turns a value into a number.", numberShape),
  String: plainFunction("String(value)", "Turns a value into text.", textShape),
  Boolean: plainFunction("Boolean(value)", "Turns a value into true or false.", booleanShape),
  parseInt: plainFunction("parseInt(text)", "Reads a whole number from text.", numberShape),
  parseFloat: plainFunction("parseFloat(text)", "Reads a number from text.", numberShape),
  encodeURIComponent: plainFunction(
    "encodeURIComponent(text)",
    "Makes text safe to put in a URL.",
    textShape,
  ),
};

function builtInsOf(shape: OutputShape): { methods: Callable[]; hasLength: boolean } {
  if (shape.type === "list") return { methods: listMethods, hasLength: true };
  if (shape.type === "string") return { methods: textMethods, hasLength: true };
  if (shape.type === "number") return { methods: numberMethods, hasLength: false };
  return { methods: [], hasLength: false };
}

export function membersOf(value: Value): Member[] {
  if (value.kind === "callable") return [];
  if (value.kind === "namespace") {
    return Object.entries(value.members).map(([name, inner]) => ({
      name,
      kind: "method",
      value: inner,
    }));
  }
  const shape = value.shape;
  const fields: Member[] =
    shape.type === "object"
      ? Object.entries(shape.fields ?? {}).map(([name, inner]) => ({
          name,
          kind: "field",
          value: shapeValue(inner),
        }))
      : [];
  const builtIns = builtInsOf(shape);
  const length: Member[] = builtIns.hasLength
    ? [{ name: "length", kind: "property", value: shapeValue(numberShape) }]
    : [];
  const methods: Member[] = builtIns.methods.map((item) => ({
    name: nameOf(item),
    kind: "method",
    value: { kind: "callable", callable: item, self: shape },
  }));
  return [...fields, ...length, ...methods];
}

export function memberOf(value: Value, name: string): Value {
  if (value.kind === "callable") return shapeValue(unknownShape);
  if (value.kind === "namespace") return ownOf(value.members, name) ?? shapeValue(unknownShape);
  const shape = value.shape;
  if (shape.type === "object") return shapeValue(ownOf(shape.fields, name) ?? unknownShape);
  const builtIns = builtInsOf(shape);
  if (name === "length" && builtIns.hasLength) return shapeValue(numberShape);
  const found = builtIns.methods.find((item) => nameOf(item) === name);
  return found ? { kind: "callable", callable: found, self: shape } : shapeValue(unknownShape);
}

export function typeLabel(shape: OutputShape): string {
  const { nullable: _nullable, optional: _optional, ...inner } = shape.items ?? unknownShape;
  const base =
    shape.type === "list"
      ? inner.type === "unknown"
        ? "list"
        : `${typeLabel(inner)}[]`
      : shape.type === "unknown"
        ? "any"
        : shape.type;
  return shape.nullable && shape.type !== "null" ? `${base} | null` : base;
}

export function valueLabel(value: Value): string {
  if (value.kind === "callable") return value.callable.signature;
  if (value.kind === "namespace") return "helpers";
  return typeLabel(value.shape);
}
