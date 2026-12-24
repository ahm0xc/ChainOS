import { javascriptLanguage } from "@codemirror/lang-javascript";
import type { SyntaxNode, Tree } from "@lezer/common";
import { mergeShapes } from "@repo/engine/plugins";
import type { OutputShape } from "@repo/engine/plugins";

import { globalValues, memberOf, ownOf, shapeIn, shapeValue, unknownShape } from "./members";
import type { CallInfo, Value } from "./members";

export type ScopeFunction = {
  name: string;
  signature: string;
  description: string;
  returns: OutputShape;
};

export type ExpressionScope = {
  roots: Record<string, OutputShape>;
  functions: ScopeFunction[];
  unreachable: Record<string, string>;
};

// shift is what to subtract from a document position to get a tree position.
export type ExpressionSource = { text: string; tree: Tree; shift: number };

export type Env = { source: ExpressionSource; scope: ExpressionScope; depth: number };

const maxDepth = 60;
const functionNodes = new Set(["ArrowFunction", "FunctionExpression", "FunctionDeclaration"]);
const tokenNodes = new Set(["(", ")", ",", "[", "]", "{", "}", ":"]);

export function parseExpression(body: string, bodyFrom: number): ExpressionSource {
  const text = `(${body}\n)`;
  return { text, tree: javascriptLanguage.parser.parse(text), shift: bodyFrom - 1 };
}

export function parseCode(code: string): ExpressionSource {
  return { text: code, tree: javascriptLanguage.parser.parse(code), shift: 0 };
}

export function textOf(node: SyntaxNode, source: ExpressionSource) {
  return source.text.slice(node.from, node.to);
}

export function stringValueOf(node: SyntaxNode, source: ExpressionSource) {
  const raw = textOf(node, source);
  const quote = raw[0];
  const closed = raw.length > 1 && raw.endsWith(quote ?? "");
  return raw.slice(1, closed ? -1 : undefined).replace(/\\(.)/g, "$1");
}

function childrenOf(node: SyntaxNode) {
  const children: SyntaxNode[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) children.push(child);
  return children;
}

function expressionsOf(node: SyntaxNode) {
  return childrenOf(node).filter((child) => !tokenNodes.has(child.name) && child.name !== "⚠");
}

export function argumentsOf(call: SyntaxNode) {
  const list = call.getChild("ArgList");
  return list ? expressionsOf(list) : [];
}

function itemsOf(shape: OutputShape): OutputShape {
  return shape.type === "list" ? (shape.items ?? unknownShape) : unknownShape;
}

function returnsOf(block: SyntaxNode, env: Env): OutputShape {
  let merged: OutputShape | null = null;
  const visit = (node: SyntaxNode) => {
    for (const child of childrenOf(node)) {
      if (functionNodes.has(child.name)) continue;
      if (child.name === "ReturnStatement") {
        const value = expressionsOf(child).find((item) => item.name !== "return");
        const shape = value ? shapeIn(valueOf(value, env)) : unknownShape;
        merged = merged ? mergeShapes(merged, shape) : shape;
        continue;
      }
      visit(child);
    }
  };
  visit(block);
  return merged ?? unknownShape;
}

function callbackReturnOf(call: SyntaxNode, index: number, env: Env): OutputShape {
  const callback = argumentsOf(call)[index];
  if (!callback || !functionNodes.has(callback.name)) return unknownShape;
  const body = callback.lastChild;
  if (!body) return unknownShape;
  return body.name === "Block" ? returnsOf(body, env) : shapeIn(valueOf(body, env));
}

function callInfoOf(call: SyntaxNode, env: Env): CallInfo {
  return {
    argument: (index) => {
      const argument = argumentsOf(call)[index];
      return argument ? shapeIn(valueOf(argument, env)) : null;
    },
    callbackReturn: (index) => callbackReturnOf(call, index, env),
  };
}

function patternField(pattern: SyntaxNode, name: string, source: ExpressionSource) {
  for (const property of pattern.getChildren("PatternProperty")) {
    const target = property.getChild("VariableDefinition");
    if (!target || textOf(target, source) !== name) continue;
    const key = property.getChild("PropertyName");
    return key ? textOf(key, source) : name;
  }
  return null;
}

function bindingIn(
  target: SyntaxNode,
  name: string,
  from: () => OutputShape,
  env: Env,
): OutputShape | null {
  if (target.name === "VariableDefinition") {
    return textOf(target, env.source) === name ? from() : null;
  }
  if (target.name === "ObjectPattern") {
    const key = patternField(target, name, env.source);
    if (key === null) return null;
    return shapeIn(memberOf(shapeValue(from()), key));
  }
  if (target.name === "ArrayPattern") {
    const found = target
      .getChildren("VariableDefinition")
      .some((item) => textOf(item, env.source) === name);
    return found ? itemsOf(from()) : null;
  }
  return null;
}

function parameterShapes(callback: SyntaxNode, env: Env): OutputShape[] {
  const list = callback.parent;
  const call = list?.parent;
  if (!list || list.name !== "ArgList" || !call || call.name !== "CallExpression") return [];
  const callee = call.firstChild;
  if (!callee) return [];
  const value = valueOf(callee, env);
  if (value.kind !== "callable" || !value.callable.params) return [];
  const index = expressionsOf(list).findIndex((item) => item.from === callback.from);
  return value.callable.params(value.self, callInfoOf(call, env), index);
}

function parameterBinding(callback: SyntaxNode, name: string, env: Env): OutputShape | null {
  const list = callback.getChild("ParamList");
  if (!list) return null;
  const targets = expressionsOf(list);
  for (const [index, target] of targets.entries()) {
    const shape = bindingIn(
      target,
      name,
      () => parameterShapes(callback, env)[index] ?? unknownShape,
      env,
    );
    if (shape) return shape;
  }
  return null;
}

function declarationBinding(
  scopeNode: SyntaxNode,
  name: string,
  before: number,
  env: Env,
): OutputShape | null {
  let found: OutputShape | null = null;
  for (const child of childrenOf(scopeNode)) {
    if (child.to > before) break;
    if (child.name === "FunctionDeclaration") {
      const target = child.getChild("VariableDefinition");
      if (target && textOf(target, env.source) === name) found = unknownShape;
      continue;
    }
    if (child.name !== "VariableDeclaration") continue;
    const parts = childrenOf(child);
    for (const [index, part] of parts.entries()) {
      if (parts[index + 1]?.name !== "Equals") {
        if (part.name === "VariableDefinition" && textOf(part, env.source) === name) {
          found = unknownShape;
        }
        continue;
      }
      const init = parts[index + 2];
      const shape = bindingIn(
        part,
        name,
        () => (init ? shapeIn(valueOf(init, env)) : unknownShape),
        env,
      );
      if (shape) found = shape;
    }
  }
  return found;
}

function loopBinding(statement: SyntaxNode, name: string, env: Env): OutputShape | null {
  const spec = statement.getChild("ForOfSpec");
  if (!spec) return null;
  const parts = expressionsOf(spec);
  const ofIndex = parts.findIndex((part) => part.name === "of");
  const list = parts[ofIndex + 1];
  for (const part of parts.slice(0, Math.max(ofIndex, 0))) {
    const shape = bindingIn(
      part,
      name,
      () => (list ? itemsOf(shapeIn(valueOf(list, env))) : unknownShape),
      env,
    );
    if (shape) return shape;
  }
  return null;
}

function localBinding(name: string, at: SyntaxNode, env: Env): OutputShape | null {
  for (let parent = at.parent; parent; parent = parent.parent) {
    if (functionNodes.has(parent.name)) {
      const shape = parameterBinding(parent, name, env);
      if (shape) return shape;
    } else if (parent.name === "Block" || parent.name === "Script") {
      const shape = declarationBinding(parent, name, at.from, env);
      if (shape) return shape;
    } else if (parent.name === "ForStatement") {
      const shape = loopBinding(parent, name, env);
      if (shape) return shape;
    }
  }
  return null;
}

export function resolveName(name: string, at: SyntaxNode, env: Env): Value | null {
  const local = localBinding(name, at, env);
  if (local) return shapeValue(local);
  const root = ownOf(env.scope.roots, name);
  if (root) return shapeValue(root);
  const helper = env.scope.functions.find((item) => item.name === name);
  if (helper) {
    return {
      kind: "callable",
      self: unknownShape,
      callable: {
        signature: helper.signature,
        description: helper.description,
        returns: () => shapeValue(helper.returns),
      },
    };
  }
  return ownOf(globalValues, name) ?? null;
}

function withoutNull(shape: OutputShape): OutputShape {
  if (!shape.nullable && !shape.optional) return shape;
  const { nullable: _nullable, optional: _optional, ...rest } = shape;
  return rest;
}

function binaryValue(node: SyntaxNode, env: Env): OutputShape {
  const [left, operator, right] = childrenOf(node);
  if (!left || !operator || !right) return unknownShape;
  const symbol = textOf(operator, env.source);
  if (operator.name === "CompareOp" || symbol === "in" || symbol === "instanceof") {
    return { type: "boolean" };
  }
  if (operator.name === "LogicOp") {
    const second = shapeIn(valueOf(right, env));
    if (symbol === "&&") return second;
    return mergeShapes(withoutNull(shapeIn(valueOf(left, env))), second);
  }
  if (symbol !== "+") return { type: "number" };
  const first = shapeIn(valueOf(left, env));
  const second = shapeIn(valueOf(right, env));
  if (first.type === "number" && second.type === "number") return { type: "number" };
  if (first.type === "string" || second.type === "string") return { type: "string" };
  return unknownShape;
}

function objectValue(node: SyntaxNode, env: Env): OutputShape {
  let fields: Record<string, OutputShape> = {};
  let open = false;
  for (const property of node.getChildren("Property")) {
    const parts = childrenOf(property);
    const [first] = parts;
    if (!first) continue;
    if (first.name === "Spread") {
      const spread = parts[1] ? shapeIn(valueOf(parts[1], env)) : unknownShape;
      if (spread.type === "object") fields = { ...fields, ...spread.fields };
      if (spread.type !== "object" || spread.open) open = true;
      continue;
    }
    if (first.name !== "PropertyDefinition" && first.name !== "String") {
      open = true;
      continue;
    }
    const key =
      first.name === "String" ? stringValueOf(first, env.source) : textOf(first, env.source);
    const colon = parts.findIndex((part) => part.name === ":");
    const value = colon === -1 ? null : parts[colon + 1];
    if (value) fields[key] = shapeIn(valueOf(value, env));
    else if (colon === -1)
      fields[key] = shapeIn(resolveName(key, property, env) ?? shapeValue(unknownShape));
  }
  return open ? { type: "object", fields, open: true } : { type: "object", fields };
}

function listValue(node: SyntaxNode, env: Env): OutputShape {
  let items: OutputShape | null = null;
  for (const item of expressionsOf(node)) {
    if (item.name === "Spread") continue;
    const shape = shapeIn(valueOf(item, env));
    items = items ? mergeShapes(items, shape) : shape;
  }
  return { type: "list", items: items ?? unknownShape };
}

function memberValue(node: SyntaxNode, env: Env): Value {
  const target = node.firstChild;
  const link = target?.nextSibling;
  const key = link?.nextSibling;
  if (!target || !link || !key) return shapeValue(unknownShape);
  const owner = valueOf(target, env);
  if (link.name !== "[") {
    return key.name === "PropertyName"
      ? memberOf(owner, textOf(key, env.source))
      : shapeValue(unknownShape);
  }
  if (key.name === "String") return memberOf(owner, stringValueOf(key, env.source));
  const shape = shapeIn(owner);
  if (shape.type === "list") return shapeValue(itemsOf(shape));
  if (key.name === "Number") return memberOf(owner, textOf(key, env.source));
  return shapeValue(unknownShape);
}

export function valueOf(node: SyntaxNode, outer: Env): Value {
  if (outer.depth > maxDepth) return shapeValue(unknownShape);
  const env = { ...outer, depth: outer.depth + 1 };
  switch (node.name) {
    case "VariableName":
      return resolveName(textOf(node, env.source), node, env) ?? shapeValue(unknownShape);
    case "MemberExpression":
      return memberValue(node, env);
    case "CallExpression": {
      const callee = node.firstChild;
      const value = callee ? valueOf(callee, env) : null;
      return value?.kind === "callable"
        ? value.callable.returns(value.self, callInfoOf(node, env))
        : shapeValue(unknownShape);
    }
    case "NewExpression": {
      const target = node.getChild("VariableName");
      const value = target ? globalValues[textOf(target, env.source)] : null;
      return value?.kind === "namespace" && value.instance
        ? value.instance
        : shapeValue(unknownShape);
    }
    case "ParenthesizedExpression":
    case "AwaitExpression":
    case "SequenceExpression":
    case "AssignmentExpression": {
      const inner = expressionsOf(node).at(-1);
      return inner && inner.name !== "await" ? valueOf(inner, env) : shapeValue(unknownShape);
    }
    case "String":
      return shapeValue({ type: "string", example: stringValueOf(node, env.source) });
    case "TemplateString":
      return shapeValue({ type: "string" });
    case "Number": {
      const number = Number(textOf(node, env.source));
      return shapeValue(
        Number.isFinite(number) ? { type: "number", example: number } : { type: "number" },
      );
    }
    case "BooleanLiteral":
      return shapeValue({ type: "boolean" });
    case "null":
      return shapeValue({ type: "null", nullable: true });
    case "ObjectExpression":
      return shapeValue(objectValue(node, env));
    case "ArrayExpression":
      return shapeValue(listValue(node, env));
    case "BinaryExpression":
      return shapeValue(binaryValue(node, env));
    case "UnaryExpression": {
      const operator = node.firstChild;
      if (!operator) return shapeValue(unknownShape);
      if (operator.name === "typeof") return shapeValue({ type: "string" });
      return shapeValue({ type: operator.name === "ArithOp" ? "number" : "boolean" });
    }
    case "ConditionalExpression": {
      const parts = expressionsOf(node).filter((part) => part.name !== "LogicOp");
      const [, whenTrue, whenFalse] = parts;
      if (!whenTrue || !whenFalse) return shapeValue(unknownShape);
      return shapeValue(
        mergeShapes(shapeIn(valueOf(whenTrue, env)), shapeIn(valueOf(whenFalse, env))),
      );
    }
    default:
      return shapeValue(unknownShape);
  }
}

function bindingNames(target: SyntaxNode, source: ExpressionSource, names: Set<string>) {
  if (target.name === "VariableDefinition") names.add(textOf(target, source));
  target.cursor().iterate((inner) => {
    if (inner.name === "VariableDefinition") names.add(source.text.slice(inner.from, inner.to));
  });
}

export function localNamesAt(at: SyntaxNode, source: ExpressionSource) {
  const names = new Set<string>();
  for (let parent: SyntaxNode | null = at; parent; parent = parent.parent) {
    if (functionNodes.has(parent.name)) {
      const list = parent.getChild("ParamList");
      if (list) bindingNames(list, source, names);
    } else if (parent.name === "Block" || parent.name === "Script") {
      for (const child of childrenOf(parent)) {
        if (child.from >= at.from) break;
        if (child.name === "VariableDeclaration") {
          for (const part of childrenOf(child)) {
            if (part.name === "Equals") continue;
            if (["VariableDefinition", "ObjectPattern", "ArrayPattern"].includes(part.name)) {
              bindingNames(part, source, names);
            }
          }
        }
      }
    } else if (parent.name === "ForStatement") {
      const spec = parent.getChild("ForOfSpec");
      const target = spec?.getChild("VariableDefinition");
      if (target) names.add(textOf(target, source));
    }
  }
  return [...names];
}

export function envOf(source: ExpressionSource, scope: ExpressionScope): Env {
  return { source, scope, depth: 0 };
}

export function shapeOfExpression(body: string, scope: ExpressionScope): OutputShape {
  const source = parseExpression(body, 0);
  const wrapper = source.tree.topNode.firstChild?.firstChild;
  if (!wrapper || wrapper.name !== "ParenthesizedExpression") return unknownShape;
  const inner = expressionsOf(wrapper)[0];
  return inner ? shapeIn(valueOf(inner, envOf(source, scope))) : unknownShape;
}

export function shapeOfCode(code: string, scope: ExpressionScope): OutputShape {
  const source = parseCode(code);
  return returnsOf(source.tree.topNode, envOf(source, scope));
}
