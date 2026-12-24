export type XmlNode = {
  name: string;
  attributes: Record<string, string>;
  children: XmlNode[];
  text: string;
};

const entities: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

const tokenPattern =
  /<!\[CDATA\[([\s\S]*?)\]\]>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s>]+)\s*>|<([^\s>/]+)((?:"[^"]*"|'[^']*'|[^<>"'])*?)(\/?)>|([^<]+)/g;

const attributePattern = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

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
    return entities[code.toLowerCase()] ?? whole;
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
  for (const match of source.matchAll(tokenPattern)) {
    const top = stack[stack.length - 1]!;
    const [, cdata, closing, opening, attributes, selfClosing, text] = match;
    if (cdata !== undefined) {
      top.text += cdata;
    } else if (closing !== undefined) {
      if (stack.length > 1) stack.pop();
    } else if (opening !== undefined) {
      const node: XmlNode = {
        name: localNameOf(opening),
        attributes: attributesOf(attributes ?? ""),
        children: [],
        text: "",
      };
      top.children.push(node);
      if (!selfClosing) stack.push(node);
    } else if (text !== undefined) {
      top.text += decodeXml(text);
    }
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
