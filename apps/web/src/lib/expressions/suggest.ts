import type { SyntaxNode } from "@lezer/common";
import type { OutputShape } from "@repo/engine/plugins";

import { envOf, localNamesAt, resolveName, stringValueOf, textOf, valueOf } from "./analyze";
import type { Env, ExpressionScope, ExpressionSource } from "./analyze";
import { globalValues, membersOf, nameOf, ownOf, shapeIn, typeLabel, valueLabel } from "./members";
import type { Value } from "./members";

export type SuggestionKind =
  | "field"
  | "property"
  | "index"
  | "method"
  | "function"
  | "variable"
  | "namespace"
  | "keyword";

export type Suggestion = {
  label: string;
  insert: string;
  from: number | null;
  caretBack: number;
  kind: SuggestionKind;
  detail: string;
  description: string | null;
  shape: OutputShape | null;
  boost: number;
};

export type SuggestionList = { from: number; to: number; items: Suggestion[] };

export type Description = {
  from: number;
  to: number;
  title: string;
  detail: string;
  description: string | null;
  shape: OutputShape | null;
};

export type Problem = {
  from: number;
  to: number;
  severity: "error" | "warning" | "info";
  message: string;
};

const identifierPattern = /^[A-Za-z_$][\w$]*$/;
const silentNodes = new Set([
  "String",
  "TemplateString",
  "LineComment",
  "BlockComment",
  "RegExp",
  "Number",
  "PropertyDefinition",
  "VariableDefinition",
]);
const keywords = [
  "return",
  "const",
  "let",
  "if",
  "else",
  "for",
  "of",
  "await",
  "true",
  "false",
  "null",
];
const rootNotes: Record<string, string> = {
  trigger: "What started this run.",
  nodes: "The output of every node that ran before this one.",
  secrets: "The project’s secrets. Their values stay hidden in run logs.",
  loop: "The current item of the loop this node is in.",
};

function quoted(name: string) {
  return JSON.stringify(name);
}

function callInsert(value: Value, name: string) {
  if (value.kind !== "callable") return { insert: name, caretBack: 0 };
  const takesArguments = !value.callable.signature.endsWith("()");
  return { insert: `${name}()`, caretBack: takesArguments ? 1 : 0 };
}

function describe(value: Value): string | null {
  if (value.kind === "callable") return value.callable.description;
  if (value.kind === "namespace") return value.description;
  return value.shape.description ?? null;
}

function detailOf(value: Value, name: string) {
  if (value.kind !== "callable") return valueLabel(value);
  return value.callable.signature.slice(nameOf(value.callable).length) || `(${name})`;
}

function memberSuggestions(owner: Value, link: SyntaxNode, shift: number): Suggestion[] {
  const optional = link.name === "?.";
  const items: Suggestion[] = [];
  const shape = shapeIn(owner);
  if (owner.kind === "shape" && shape.type === "list") {
    items.push({
      label: "[0]",
      insert: optional ? "?.[0]" : "[0]",
      from: link.from + shift,
      caretBack: 0,
      kind: "index",
      detail: typeLabel(shape.items ?? { type: "unknown" }),
      description: "The first item in the list. Change 0 to read another one.",
      shape: shape.items ?? null,
      boost: 70,
    });
  }
  for (const [index, member] of membersOf(owner).entries()) {
    const value = member.value;
    const isField = member.kind === "field";
    const needsBrackets = isField && !identifierPattern.test(member.name);
    const call = callInsert(value, member.name);
    items.push({
      label: member.name,
      insert: needsBrackets ? `${optional ? "?." : ""}[${quoted(member.name)}]` : call.insert,
      from: needsBrackets ? link.from + shift : null,
      caretBack: call.caretBack,
      kind: value.kind === "callable" ? "method" : member.kind,
      detail: detailOf(value, member.name),
      description: describe(value),
      shape: value.kind === "shape" ? value.shape : null,
      boost: (isField ? 60 : member.kind === "property" ? 40 : 20) - index * 0.01,
    });
  }
  return items;
}

function keySuggestions(owner: Value, from: number, closes: boolean): Suggestion[] {
  if (owner.kind !== "shape" || owner.shape.type !== "object") return [];
  return Object.entries(owner.shape.fields ?? {}).map(([name, shape], index) => ({
    label: name,
    insert: `${quoted(name)}${closes ? "" : "]"}`,
    from,
    caretBack: 0,
    kind: "field",
    detail: typeLabel(shape),
    description: shape.description ?? null,
    shape,
    boost: 60 - index * 0.01,
  }));
}

function shapeSuggestion(
  label: string,
  shape: OutputShape,
  boost: number,
  note?: string,
): Suggestion {
  return {
    label,
    insert: label,
    from: null,
    caretBack: 0,
    kind: "variable",
    detail: typeLabel(shape),
    description: shape.description ?? note ?? null,
    shape,
    boost,
  };
}

function pathSuggestions(
  root: string,
  shape: OutputShape | undefined,
  boost: number,
): Suggestion[] {
  if (!shape || shape.type !== "object") return [];
  return Object.entries(shape.fields ?? {})
    .filter(([name]) => identifierPattern.test(name))
    .slice(0, 60)
    .map(([name, inner], index) => shapeSuggestion(`${root}.${name}`, inner, boost - index * 0.01));
}

function rootSuggestions(at: SyntaxNode, env: Env, withKeywords: boolean): Suggestion[] {
  const { scope } = env;
  const items: Suggestion[] = [];
  for (const name of localNamesAt(at, env.source)) {
    const value = resolveName(name, at, env);
    if (value?.kind === "shape") items.push(shapeSuggestion(name, value.shape, 95));
  }
  const order = ["trigger", "nodes", "loop", "secrets"];
  for (const [index, name] of order.entries()) {
    const shape = scope.roots[name];
    if (shape) items.push(shapeSuggestion(name, shape, 90 - index * 2, rootNotes[name]));
  }
  items.push(
    ...pathSuggestions("nodes", scope.roots.nodes, 80),
    ...pathSuggestions("loop", scope.roots.loop, 78),
    ...pathSuggestions("trigger", scope.roots.trigger, 70),
    ...pathSuggestions("secrets", scope.roots.secrets, 60),
  );
  for (const [index, helper] of scope.functions.entries()) {
    const takesArguments = !helper.signature.endsWith("()");
    items.push({
      label: helper.name,
      insert: `${helper.name}()`,
      from: null,
      caretBack: takesArguments ? 1 : 0,
      kind: "function",
      detail: helper.signature.slice(helper.name.length),
      description: helper.description,
      shape: null,
      boost: 50 - index * 0.01,
    });
  }
  for (const [name, value] of Object.entries(globalValues)) {
    const call = callInsert(value, name);
    items.push({
      label: name,
      insert: call.insert,
      from: null,
      caretBack: call.caretBack,
      kind: value.kind === "callable" ? "function" : "namespace",
      detail: detailOf(value, name),
      description: describe(value),
      shape: null,
      boost: 5,
    });
  }
  if (withKeywords) {
    for (const word of keywords) {
      items.push({
        label: word,
        insert: word,
        from: null,
        caretBack: 0,
        kind: "keyword",
        detail: "",
        description: null,
        shape: null,
        boost: 1,
      });
    }
  }
  return items;
}

function memberParts(node: SyntaxNode) {
  const target = node.firstChild;
  const link = target?.nextSibling;
  const key = link?.nextSibling;
  return target && link ? { target, link, key: key ?? null } : null;
}

export function suggestionsAt(
  source: ExpressionSource,
  position: number,
  scope: ExpressionScope,
  options: { explicit: boolean; keywords: boolean; openOnBlank: boolean },
): SuggestionList | null {
  const at = position - source.shift;
  const env = envOf(source, scope);
  const node = source.tree.resolveInner(at, -1);
  const parent = node.parent;
  const parts = parent?.name === "MemberExpression" ? memberParts(parent) : null;

  if (parts && node.name === "String" && parts.link.name === "[") {
    const closes = node.nextSibling?.name === "]";
    const items = keySuggestions(valueOf(parts.target, env), node.from + source.shift, closes);
    if (items.length === 0) return null;
    return { from: Math.min(node.from + 1, at) + source.shift, to: position, items };
  }
  if (silentNodes.has(node.name)) return null;

  if (parts && node.name === "PropertyName") {
    const items = memberSuggestions(valueOf(parts.target, env), parts.link, source.shift);
    return items.length > 0 ? { from: node.from + source.shift, to: position, items } : null;
  }
  if (parts && (node.name === "." || node.name === "?.") && node.to === at) {
    const items = memberSuggestions(valueOf(parts.target, env), parts.link, source.shift);
    return items.length > 0 ? { from: position, to: position, items } : null;
  }
  if (parts && node.name === "[" && node.to === at) {
    const items = keySuggestions(valueOf(parts.target, env), position, false);
    return items.length > 0 ? { from: position, to: position, items } : null;
  }
  if (node.name === "." || node.name === "?.") return null;

  if (node.name === "VariableName") {
    return {
      from: node.from + source.shift,
      to: position,
      items: rootSuggestions(node, env, options.keywords),
    };
  }
  const isBlank = source.text.slice(0, at).replace(/^\(/, "").trim() === "";
  if (!options.explicit && !(isBlank && options.openOnBlank)) return null;
  return { from: position, to: position, items: rootSuggestions(node, env, options.keywords) };
}

function squeezed(text: string) {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 80 ? `${flat.slice(0, 79)}…` : flat;
}

export function describeAt(
  source: ExpressionSource,
  position: number,
  scope: ExpressionScope,
): Description | null {
  const at = position - source.shift;
  const env = envOf(source, scope);
  const candidates = [source.tree.resolveInner(at, 1), source.tree.resolveInner(at, -1)];
  const node = candidates.find(
    (item) => item.name === "PropertyName" || item.name === "VariableName",
  );
  if (!node) return null;
  const isMember = node.name === "PropertyName" && node.parent?.name === "MemberExpression";
  const target = isMember ? node.parent! : node;
  if (node.name === "PropertyName" && !isMember) return null;
  const value = isMember ? valueOf(target, env) : resolveName(textOf(node, source), node, env);
  if (!value) return null;
  if (value.kind === "shape" && value.shape.type === "unknown" && !value.shape.description) {
    return null;
  }
  const name = textOf(node, source);
  const note = isMember ? null : (ownOf(rootNotes, name) ?? null);
  return {
    from: node.from + source.shift,
    to: node.to + source.shift,
    title: squeezed(textOf(target, source)),
    detail: value.kind === "callable" ? value.callable.signature : valueLabel(value),
    description: describe(value) ?? note,
    shape: value.kind === "shape" ? value.shape : null,
  };
}

function distance(first: string, second: string) {
  const row = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let i = 1; i <= first.length; i++) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= second.length; j++) {
      const current = row[j]!;
      row[j] = Math.min(
        row[j]! + 1,
        row[j - 1]! + 1,
        previous + (first[i - 1] === second[j - 1] ? 0 : 1),
      );
      previous = current;
    }
  }
  return row[second.length]!;
}

function closestName(name: string, options: string[]) {
  const plain = (text: string) => text.toLowerCase().replace(/[_\-\s]/g, "");
  const exact = options.find((option) => plain(option) === plain(name));
  if (exact) return exact;
  if (name.length < 4) return null;
  const scored = options
    .map((option) => ({ option, score: distance(name.toLowerCase(), option.toLowerCase()) }))
    .filter((item) => item.score <= 2)
    .sort((a, b) => a.score - b.score);
  return scored[0]?.option ?? null;
}

function hintFor(name: string, options: string[]) {
  const close = closestName(name, options);
  return close ? ` Did you mean ${close}?` : "";
}

function memberProblem(node: SyntaxNode, env: Env): Problem | null {
  const parts = memberParts(node);
  if (!parts?.key) return null;
  const { target, link, key } = parts;
  const isDotted = link.name !== "[" && key.name === "PropertyName";
  const isQuoted = link.name === "[" && key.name === "String";
  if (!isDotted && !isQuoted) return null;
  const callee =
    node.parent?.name === "CallExpression" && node.parent.firstChild?.from === node.from;
  if (callee && node.parent?.firstChild?.to === node.to) return null;
  const owner = valueOf(target, env);
  if (owner.kind !== "shape") return null;
  const shape = owner.shape;
  if (shape.type !== "object" || shape.open || !shape.fields) return null;
  const name = isQuoted ? stringValueOf(key, env.source) : textOf(key, env.source);
  if (Object.hasOwn(shape.fields, name)) return null;
  const range = { from: key.from + env.source.shift, to: key.to + env.source.shift };
  const names = Object.keys(shape.fields);
  if (shape === env.scope.roots.nodes) {
    const reason = ownOf(env.scope.unreachable, name);
    if (reason) return { ...range, severity: "warning", message: reason };
    return {
      ...range,
      severity: "error",
      message: `There is no node with the key ${name}.${hintFor(name, names)}`,
    };
  }
  if (shape === env.scope.roots.secrets) {
    return {
      ...range,
      severity: "warning",
      message: `There is no secret named ${name}.${hintFor(name, names)} Add secrets on the project’s Secrets page.`,
    };
  }
  const owned = squeezed(textOf(target, env.source));
  const message = shape.seen
    ? `${name} was not in ${owned} on the last run.`
    : `${owned} has no ${name}.`;
  return { ...range, severity: "info", message: `${message}${hintFor(name, names)}` };
}

export function problemsIn(
  source: ExpressionSource,
  scope: ExpressionScope,
  options: { syntax: boolean },
): Problem[] {
  const env = envOf(source, scope);
  const problems: Problem[] = [];
  let hasSyntaxProblem = false;
  source.tree.iterate({
    enter: (ref) => {
      if (ref.name === "⚠") {
        if (!options.syntax || hasSyntaxProblem) return;
        hasSyntaxProblem = true;
        const from = Math.max(ref.from - (ref.from === ref.to ? 1 : 0), 1);
        problems.push({
          from: from + source.shift,
          to: Math.max(ref.to, from + 1) + source.shift,
          severity: "error",
          message: "This is not valid JavaScript. Check for a missing bracket, quote or name.",
        });
        return;
      }
      if (ref.name === "MemberExpression") {
        const problem = memberProblem(ref.node, env);
        if (problem) problems.push(problem);
        return;
      }
      if (ref.name !== "VariableName") return;
      const name = source.text.slice(ref.from, ref.to);
      if (name !== "loop" || resolveName(name, ref.node, env)) return;
      problems.push({
        from: ref.from + source.shift,
        to: ref.to + source.shift,
        severity: "warning",
        message: "loop is only set inside the Each branch of a Loop node.",
      });
    },
  });
  return problems;
}
