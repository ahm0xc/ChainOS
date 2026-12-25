export type XmlNode = {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
};

const entities = new Map([
  ["lt", "<"],
  ["gt", ">"],
  ["amp", "&"],
  ["quot", '"'],
  ["apos", "'"],
]);

// Servers choose what is parsed, so every step stays linear: a tag cannot run past the next "<",
// and a section that never ends stops the parse instead of being scanned for again.
const skippedSections = [
  ["<![CDATA[", "]]>"],
  ["<!--", "-->"],
  ["<?", "?>"],
  ["<!", ">"],
] as const;

const closingTagPattern = /<\/([^\s<>]+)\s*>/y;

const openingTagPattern = /<([^\s<>/"']+)(?![^\s<>/"'])((?:"[^"<]*"|'[^'<]*'|[^<>"'])*)>/y;

const attributePattern = /(?<![^\s="'])([^\s="']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

function matchAt(pattern: RegExp, source: string, position: number) {
  pattern.lastIndex = position;
  return pattern.exec(source);
}

function codePointOf(code: number, fallback: string) {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

export function decodeXml(text: string) {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (/^#x/i.test(code)) return codePointOf(Number.parseInt(code.slice(2), 16), whole);
    if (code.startsWith("#")) return codePointOf(Number(code.slice(1)), whole);
    return entities.get(code.toLowerCase()) ?? whole;
  });
}

export function escapeXml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function localNameOf(name: string) {
  return name.slice(name.indexOf(":") + 1);
}

function attributesOf(source: string) {
  const attributes: Record<string, string> = {};
  for (const match of source.matchAll(attributePattern)) {
    attributes[localNameOf(match[1] ?? "")] = decodeXml(match[2] ?? match[3] ?? "");
  }
  return attributes;
}

// Element names lose their namespace prefix, because servers pick their own prefixes for DAV and CalDAV.
export function parseXml(source: string): XmlNode {
  const root: XmlNode = { name: "", attributes: {}, children: [], text: "" };
  const stack = [root];
  let position = 0;
  while (position < source.length) {
    const top = stack[stack.length - 1]!;
    if (source[position] !== "<") {
      const next = source.indexOf("<", position);
      const end = next === -1 ? source.length : next;
      top.text += decodeXml(source.slice(position, end));
      position = end;
      continue;
    }
    const section = skippedSections.find(([open]) => source.startsWith(open, position));
    if (section) {
      const [open, close] = section;
      const end = source.indexOf(close, position + open.length);
      if (end === -1) break;
      if (open === "<![CDATA[") top.text += source.slice(position + open.length, end);
      position = end + close.length;
      continue;
    }
    const closing = matchAt(closingTagPattern, source, position);
    if (closing) {
      if (stack.length > 1) stack.pop();
      position += closing[0].length;
      continue;
    }
    const opening = matchAt(openingTagPattern, source, position);
    if (!opening) {
      position += 1;
      continue;
    }
    const [tag, name = "", attributes = ""] = opening;
    const node: XmlNode = {
      name: localNameOf(name),
      attributes: attributesOf(attributes),
      children: [],
      text: "",
    };
    top.children.push(node);
    if (!attributes.endsWith("/")) stack.push(node);
    position += tag.length;
  }
  return root;
}

export function childOf(node: XmlNode | null | undefined, name: string) {
  return node?.children.find((child) => child.name === name) ?? null;
}

export function childrenOf(node: XmlNode | null | undefined, name: string) {
  return node?.children.filter((child) => child.name === name) ?? [];
}

export function descendantOf(node: XmlNode, name: string): XmlNode | null {
  for (const child of node.children) {
    if (child.name === name) return child;
    const found = descendantOf(child, name);
    if (found) return found;
  }
  return null;
}
