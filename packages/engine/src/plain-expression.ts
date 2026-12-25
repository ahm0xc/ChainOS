import type { JsonValue } from "./graph.ts";

type Primitive = string | number | boolean | null | undefined;
type Value = JsonValue | undefined;
type Access = { key: Plain; isOptional: boolean };

export type Plain =
  | { kind: "literal"; value: Primitive }
  | { kind: "root"; name: PlainRoot }
  | { kind: "chain"; from: Plain; path: Access[] }
  | { kind: "unary"; operator: string; operand: Plain }
  | { kind: "binary"; operator: string; left: Plain; right: Plain }
  | { kind: "choice"; test: Plain; yes: Plain; no: Plain };

export type PlainRoot = "trigger" | "nodes" | "secrets" | "loop" | "run";

export type PlainScope = {
  valueOf: (root: PlainRoot) => JsonValue;
  isUnchanged: (root: PlainRoot, nodeKey?: string) => boolean;
  hasPlainPrototypes: boolean;
};

const maxLength = 2000;
const maxDepth = 50;
const roots = new Set<string>(["trigger", "nodes", "secrets", "loop", "run"]);
const literals = new Map<string, Primitive>([
  ["true", true],
  ["false", false],
  ["null", null],
  ["undefined", undefined],
]);
const precedence: Record<string, number> = {
  "??": 1,
  "||": 2,
  "&&": 3,
  "==": 4,
  "!=": 4,
  "===": 4,
  "!==": 4,
  "<": 5,
  ">": 5,
  "<=": 5,
  ">=": 5,
  "+": 6,
  "-": 6,
  "*": 7,
  "/": 7,
  "%": 7,
};
const tokenPattern =
  /\s*(?:((?:0|[1-9]\d*)(?:\.\d+)?)(?![\w.$])|([A-Za-z_$][\w$]*)|"([^"\\\n\r]*)"|'([^'\\\n\r]*)'|(\?\.(?!\d)|\?\?(?!=)|===|!==|==|!=|<=|>=|\|\|(?!=)|&&(?!=)|[-+*/%](?![-+*/%=])|[<>](?![<>])|[!?:.()[\]]))/y;

const unsupported = Symbol("unsupported");

type Token =
  | { kind: "literal"; value: Primitive }
  | { kind: "word"; value: string }
  | { kind: "sign"; value: string };

function tokensOf(source: string): Token[] {
  const tokens: Token[] = [];
  const text = source.trimEnd();
  tokenPattern.lastIndex = 0;
  while (tokenPattern.lastIndex < text.length) {
    const match = tokenPattern.exec(text);
    if (!match) throw unsupported;
    const [, number, word, double, single, sign] = match;
    if (number !== undefined) tokens.push({ kind: "literal", value: Number(number) });
    else if (word !== undefined) tokens.push({ kind: "word", value: word });
    else if (sign !== undefined) tokens.push({ kind: "sign", value: sign });
    else tokens.push({ kind: "literal", value: double ?? single });
  }
  return tokens;
}

function parse(tokens: Token[]): Plain {
  let index = 0;
  let depth = 0;

  function takes(sign: string) {
    const token = tokens[index];
    if (token?.kind !== "sign" || token.value !== sign) return false;
    index++;
    return true;
  }

  function expect(sign: string) {
    if (!takes(sign)) throw unsupported;
  }

  function choice(): Plain {
    if (++depth > maxDepth) throw unsupported;
    const test = binary(1);
    let result = test;
    if (takes("?")) {
      const yes = choice();
      expect(":");
      result = { kind: "choice", test, yes, no: choice() };
    }
    depth--;
    return result;
  }

  function binary(lowest: number): Plain {
    let left = unary();
    let mixes = "";
    for (;;) {
      const token = tokens[index];
      const level = token?.kind === "sign" ? precedence[token.value] : undefined;
      if (token?.kind !== "sign" || level === undefined || level < lowest) return left;
      const operator = token.value;
      // JavaScript refuses ?? next to || or && without brackets, and so does the sandbox.
      if (level <= 3) {
        if (mixes && (operator === "??") !== (mixes === "??")) throw unsupported;
        mixes = operator;
      }
      index++;
      const from = index;
      const right = binary(level + 1);
      if (operator === "??" && hasBareLogic(from, index)) throw unsupported;
      left = { kind: "binary", operator, left, right };
    }
  }

  function hasBareLogic(from: number, to: number) {
    let open = 0;
    for (const token of tokens.slice(from, to)) {
      if (token.kind !== "sign") continue;
      if (token.value === "(" || token.value === "[") open++;
      else if (token.value === ")" || token.value === "]") open--;
      else if (open === 0 && (token.value === "||" || token.value === "&&")) return true;
    }
    return false;
  }

  function unary(): Plain {
    for (const operator of ["!", "-", "+"]) {
      if (!takes(operator)) continue;
      if (++depth > maxDepth) throw unsupported;
      const operand = unary();
      depth--;
      return { kind: "unary", operator, operand };
    }
    return chain();
  }

  function chain(): Plain {
    const from = primary();
    const path: Access[] = [];
    for (;;) {
      const isOptional = takes("?.");
      if (takes("[")) {
        path.push({ key: choice(), isOptional });
        expect("]");
      } else if (isOptional || takes(".")) {
        const name = tokens[index++];
        if (name?.kind !== "word") throw unsupported;
        path.push({ key: { kind: "literal", value: name.value }, isOptional });
      } else break;
    }
    return path.length > 0 ? { kind: "chain", from, path } : from;
  }

  function primary(): Plain {
    if (takes("(")) {
      const inner = choice();
      expect(")");
      return inner;
    }
    const token = tokens[index++];
    if (token?.kind === "literal") return token;
    if (token?.kind !== "word") throw unsupported;
    if (roots.has(token.value)) return { kind: "root", name: token.value as PlainRoot };
    if (literals.has(token.value)) return { kind: "literal", value: literals.get(token.value) };
    throw unsupported;
  }

  const result = choice();
  if (index !== tokens.length) throw unsupported;
  return result;
}

export function parsePlain(source: string): Plain | null {
  if (source.length > maxLength) return null;
  try {
    return parse(tokensOf(source));
  } catch (error) {
    if (error === unsupported) return null;
    throw error;
  }
}

function isPrimitive(value: Value): value is Primitive {
  return value === null || typeof value !== "object";
}

// Values reach the sandbox as JSON, so anything JSON would change is left for the sandbox to read.
function asJson(value: unknown): Value {
  if (value === null || value === undefined) return value;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value + 0;
  if (typeof value !== "object" || "toJSON" in value) throw unsupported;
  if (Array.isArray(value)) return value as JsonValue[];
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw unsupported;
  return value as { [key: string]: JsonValue };
}

function memberOf(target: Value, key: Value, scope: PlainScope): Value {
  if (typeof key !== "string" && typeof key !== "number") throw unsupported;
  const name = String(key);
  if (typeof target === "string") {
    if (name === "length") return target.length;
    throw unsupported;
  }
  if (typeof target !== "object" || target === null) throw unsupported;
  if (Array.isArray(target)) {
    if (name === "length") return target.length;
    if (!/^(?:0|[1-9]\d{0,8})$/.test(name)) throw unsupported;
    const position = Number(name);
    if (position < target.length) {
      const item = asJson(target[position]);
      if (item === undefined) throw unsupported;
      return item;
    }
  } else if (Object.hasOwn(target, name)) {
    return asJson(target[name]);
  }
  if (!scope.hasPlainPrototypes || name in Object.prototype) throw unsupported;
  return undefined;
}

function calculate(operator: string, left: Value, right: Value): Value {
  if (!isPrimitive(left) || !isPrimitive(right)) {
    const isEmptyCheck =
      left === null || left === undefined || right === null || right === undefined;
    if (!isEmptyCheck) throw unsupported;
    if (operator === "==" || operator === "===") return false;
    if (operator === "!=" || operator === "!==") return true;
    throw unsupported;
  }
  const a = left as number;
  const b = right as number;
  switch (operator) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      return a / b;
    case "%":
      return a % b;
    case "<":
      return a < b;
    case ">":
      return a > b;
    case "<=":
      return a <= b;
    case ">=":
      return a >= b;
    case "===":
      return a === b;
    case "!==":
      return a !== b;
    case "==":
      // oxlint-disable-next-line eqeqeq
      return a == b;
    case "!=":
      // oxlint-disable-next-line eqeqeq
      return a != b;
    default:
      throw unsupported;
  }
}

function read(plain: Plain, scope: PlainScope): Value {
  switch (plain.kind) {
    case "literal":
      return plain.value;
    case "root":
      if (plain.name === "nodes" || !scope.isUnchanged(plain.name)) throw unsupported;
      return asJson(scope.valueOf(plain.name));
    case "chain": {
      let { path } = plain;
      let value: Value;
      if (plain.from.kind === "root" && plain.from.name === "nodes") {
        const key = read(path[0]!.key, scope);
        if (typeof key !== "string" || !scope.isUnchanged("nodes", key)) throw unsupported;
        value = memberOf(scope.valueOf("nodes"), key, scope);
        path = path.slice(1);
      } else {
        value = read(plain.from, scope);
      }
      for (const { key, isOptional } of path) {
        if (value === null || value === undefined) {
          if (isOptional) return undefined;
          throw unsupported;
        }
        value = memberOf(value, read(key, scope), scope);
      }
      return value;
    }
    case "unary": {
      const value = read(plain.operand, scope);
      if (plain.operator === "!") return !value;
      if (!isPrimitive(value)) throw unsupported;
      return plain.operator === "-" ? -(value as number) : +(value as number);
    }
    case "choice":
      return read(plain.test, scope) ? read(plain.yes, scope) : read(plain.no, scope);
    case "binary": {
      const left = read(plain.left, scope);
      if (plain.operator === "&&") return left ? read(plain.right, scope) : left;
      if (plain.operator === "||") return left ? left : read(plain.right, scope);
      if (plain.operator === "??") return left ?? read(plain.right, scope);
      return calculate(plain.operator, left, read(plain.right, scope));
    }
  }
}

// Works out an expression that only reads values, without a trip to the sandbox. Everything it does
// not cover, errors included, gives null so that the sandbox decides.
export function evaluatePlain(plain: Plain, scope: PlainScope): { value: JsonValue } | null {
  try {
    const value = read(plain, scope);
    if (typeof value === "string" || typeof value === "boolean") return { value };
    return { value: JSON.parse(JSON.stringify(value ?? null)) as JsonValue };
  } catch (error) {
    if (error === unsupported) return null;
    throw error;
  }
}
