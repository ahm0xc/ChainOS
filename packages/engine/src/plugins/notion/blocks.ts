import type { JsonValue } from "../../graph.ts";
import { isRecord, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { jsonOf } from "./input.ts";

export const textBlockTypes = [
  "paragraph",
  "heading_1",
  "heading_2",
  "heading_3",
  "toggle",
  "to_do",
  "bulleted_list_item",
  "numbered_list_item",
  "quote",
  "callout",
  "code",
  "image",
  "divider",
] as const;

export type TextBlockType = (typeof textBlockTypes)[number];

type Annotations = { bold?: true; italic?: true; strikethrough?: true; code?: true };

type Segment = { content: string; annotations: Annotations; link: string | null };

type Line = { indent: number; block: JsonRecord; canNest: boolean };

const maxTextLength = 2000;

export const maxArrayLength = 100;

const maxDepth = 2;

const lineBreakPattern = /\r\n?|[\n\u2028\u2029]/;

const codeLanguages = new Set([
  "abap",
  "abc",
  "agda",
  "arduino",
  "ascii art",
  "assembly",
  "bash",
  "basic",
  "bnf",
  "c",
  "c#",
  "c++",
  "clojure",
  "coffeescript",
  "coq",
  "css",
  "dart",
  "dhall",
  "diff",
  "docker",
  "ebnf",
  "elixir",
  "elm",
  "erlang",
  "f#",
  "flow",
  "fortran",
  "gherkin",
  "glsl",
  "go",
  "graphql",
  "groovy",
  "haskell",
  "hcl",
  "html",
  "idris",
  "java",
  "javascript",
  "json",
  "julia",
  "kotlin",
  "latex",
  "less",
  "lisp",
  "livescript",
  "llvm ir",
  "lua",
  "makefile",
  "markdown",
  "markup",
  "matlab",
  "mathematica",
  "mermaid",
  "nix",
  "notion formula",
  "objective-c",
  "ocaml",
  "pascal",
  "perl",
  "php",
  "plain text",
  "powershell",
  "prolog",
  "protobuf",
  "purescript",
  "python",
  "r",
  "racket",
  "reason",
  "ruby",
  "rust",
  "sass",
  "scala",
  "scheme",
  "scss",
  "shell",
  "smalltalk",
  "solidity",
  "sql",
  "swift",
  "toml",
  "typescript",
  "vb.net",
  "verilog",
  "vhdl",
  "visual basic",
  "webassembly",
  "xml",
  "yaml",
]);

const languageAliases: Record<string, string> = {
  js: "javascript",
  jsx: "javascript",
  ts: "typescript",
  tsx: "typescript",
  sh: "shell",
  zsh: "shell",
  console: "shell",
  py: "python",
  rb: "ruby",
  rs: "rust",
  yml: "yaml",
  md: "markdown",
  cs: "c#",
  csharp: "c#",
  cpp: "c++",
  dockerfile: "docker",
  objc: "objective-c",
  kt: "kotlin",
  text: "plain text",
  txt: "plain text",
  plaintext: "plain text",
};

const inlinePatterns: { pattern: RegExp; apply: (match: RegExpExecArray) => Partial<Segment> }[] = [
  { pattern: /`([^`\n]+)`/g, apply: () => ({ annotations: { code: true } }) },
  {
    pattern: /\[([^[\]\n]+)\]\(([^\s)]{1,2048})\)/g,
    apply: (match) => ({ link: match[2] ?? null }),
  },
  { pattern: /\*\*(.+?)\*\*|__(.+?)__/g, apply: () => ({ annotations: { bold: true } }) },
  { pattern: /~~(.+?)~~/g, apply: () => ({ annotations: { strikethrough: true } }) },
  {
    pattern: /\*([^*\n]+)\*|(?<![\w])_([^_\n]+)_(?![\w])/g,
    apply: () => ({ annotations: { italic: true } }),
  },
];

function innerOf(match: RegExpExecArray) {
  return match.slice(1).find((group) => group !== undefined) ?? "";
}

function matchFrom(pattern: RegExp, text: string, position: number) {
  pattern.lastIndex = position;
  return pattern.exec(text);
}

function segmentsOf(text: string, annotations: Annotations, link: string | null): Segment[] {
  if (annotations.code) return [{ content: text, annotations, link }];
  const segments: Segment[] = [];
  const upcoming = inlinePatterns.map(({ pattern, apply }) => ({
    apply,
    match: matchFrom(pattern, text, 0),
    pattern,
  }));
  let position = 0;
  for (;;) {
    let match: RegExpExecArray | null = null;
    let change: Partial<Segment> = {};
    for (const item of upcoming) {
      if (item.match && item.match.index < position) {
        item.match = matchFrom(item.pattern, text, position);
      }
      if (item.match && (!match || item.match.index < match.index)) {
        match = item.match;
        change = item.apply(item.match);
      }
    }
    if (!match) break;
    if (match.index > position) {
      segments.push({ content: text.slice(position, match.index), annotations, link });
    }
    const inner = segmentsOf(
      innerOf(match),
      { ...annotations, ...change.annotations },
      change.link ?? link,
    );
    for (const segment of inner) segments.push(segment);
    position = match.index + match[0].length;
  }
  if (position < text.length) {
    segments.push({ content: text.slice(position), annotations, link });
  }
  return segments;
}

function chunksOf(text: string) {
  const chunks: string[] = [];
  for (let index = 0; index < text.length;) {
    let end = index + maxTextLength;
    const last = text.charCodeAt(end - 1);
    if (end < text.length && last >= 0xd800 && last <= 0xdbff) end--;
    chunks.push(text.slice(index, end));
    index = end;
  }
  return chunks;
}

function richItemOf(content: string, annotations: Annotations, link: string | null): JsonRecord {
  const item: JsonRecord = {
    type: "text",
    text: link ? { content, link: { url: link } } : { content },
  };
  if (Object.keys(annotations).length > 0) item.annotations = { ...annotations };
  return item;
}

export function plainRichText(text: string): JsonRecord[] {
  return chunksOf(text).map((chunk) => richItemOf(chunk, {}, null));
}

export function richTextOf(text: string, inline = true): JsonRecord[] {
  if (!inline) return plainRichText(text);
  return segmentsOf(text, {}, null).flatMap((segment) =>
    chunksOf(segment.content).map((chunk) => richItemOf(chunk, segment.annotations, segment.link)),
  );
}

export function languageOf(value: string) {
  const name = value.trim().toLowerCase();
  const known = languageAliases[name] ?? name;
  return codeLanguages.has(known) ? known : "plain text";
}

function blockOf(type: string, body: JsonRecord): JsonRecord {
  return { object: "block", type, [type]: body };
}

function textBlock(type: string, text: string, extra: JsonRecord = {}): JsonRecord {
  return blockOf(type, { rich_text: richTextOf(text), ...extra });
}

function imageBlock(url: string, caption = ""): JsonRecord {
  return blockOf("image", {
    type: "external",
    external: { url },
    ...(caption ? { caption: richTextOf(caption) } : {}),
  });
}

function codeBlock(code: string, language: string): JsonRecord {
  return blockOf("code", { rich_text: plainRichText(code), language: languageOf(language) });
}

function splitLongBlock(block: JsonRecord): JsonRecord[] {
  const type = stringOf(block.type) ?? "";
  const body = block[type];
  if (!isRecord(body) || !Array.isArray(body.rich_text)) return [block];
  const items = body.rich_text;
  const blocks: JsonRecord[] = [];
  for (let index = 0; index === 0 || index < items.length; index += maxArrayLength) {
    blocks.push(blockOf(type, { ...body, rich_text: items.slice(index, index + maxArrayLength) }));
  }
  return blocks;
}

function childCountOf(block: JsonRecord) {
  const body = block[stringOf(block.type) ?? ""];
  return isRecord(body) && Array.isArray(body.children) ? body.children.length : 0;
}

function indentOf(raw: string) {
  const leading = raw.match(/^[ \t]*/)?.[0] ?? "";
  return leading.replace(/\t/g, "    ").length;
}

function nest(lines: Line[]): JsonRecord[] {
  const roots: JsonRecord[] = [];
  const stack: { indent: number; line: Line; depth: number }[] = [];
  for (const line of lines) {
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= line.indent) stack.pop();
    let parent = stack[stack.length - 1];
    while (
      parent &&
      (parent.depth >= maxDepth || childCountOf(parent.line.block) >= maxArrayLength)
    ) {
      stack.pop();
      parent = stack[stack.length - 1];
    }
    if (!parent || !parent.line.canNest || line.indent === 0) {
      stack.length = 0;
      roots.push(line.block);
      stack.push({ indent: line.indent, line, depth: 1 });
      continue;
    }
    const type = stringOf(parent.line.block.type) ?? "";
    const body = parent.line.block[type];
    if (isRecord(body)) {
      if (Array.isArray(body.children)) body.children.push(line.block);
      else body.children = [line.block];
    }
    stack.push({ indent: line.indent, line, depth: parent.depth + 1 });
  }
  return roots;
}

export function blocksFromMarkdown(markdown: string): JsonRecord[] {
  const lines: Line[] = [];
  const rows = markdown.split(lineBreakPattern);
  let paragraph: string[] = [];
  let quote: string[] = [];

  // Indented lines that follow belong under the last piece of a block that had to be split.
  function add(block: JsonRecord, indent = 0, canNest = false) {
    const pieces = splitLongBlock(block);
    pieces.forEach((piece, index) => {
      lines.push({ indent, block: piece, canNest: canNest && index === pieces.length - 1 });
    });
  }

  function flush() {
    if (paragraph.length > 0) {
      add(textBlock("paragraph", paragraph.join("\n")));
      paragraph = [];
    }
    if (quote.length > 0) {
      add(textBlock("quote", quote.join("\n")));
      quote = [];
    }
  }

  for (let index = 0; index < rows.length; index++) {
    const raw = rows[index]!;
    const indent = indentOf(raw);
    const line = raw.trim();
    const fence = line.match(/^```([\w#+.\- \t]*)$/);
    if (fence) {
      flush();
      const code: string[] = [];
      index++;
      while (index < rows.length && !rows[index]!.trim().startsWith("```")) {
        code.push(rows[index]!);
        index++;
      }
      add(codeBlock(code.join("\n"), fence[1] ?? ""));
      continue;
    }
    if (!line) {
      flush();
      continue;
    }
    const quoted = line.match(/^>\s?(.*)$/);
    if (quoted) {
      if (paragraph.length > 0) flush();
      quote.push(quoted[1] ?? "");
      continue;
    }
    if (quote.length > 0) flush();
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    const todo = line.match(/^[-*+]\s+\[( |x|X)\]\s+(.*)$/);
    const bullet = line.match(/^[-*+]\s+(.*)$/);
    const numbered = line.match(/^\d+[.)]\s+(.*)$/);
    const image = line.match(/^!\[([^\]]*)\]\((\S+?)\)$/);
    const isDivider = /^([-*_])(\s*\1){2,}$/.test(line);
    let block: JsonRecord | null = null;
    let canNest = false;
    if (heading) {
      const level = Math.min(3, heading[1]!.length);
      block = textBlock(`heading_${level}`, heading[2] ?? "");
    } else if (isDivider) {
      block = blockOf("divider", {});
    } else if (todo) {
      block = textBlock("to_do", todo[2] ?? "", { checked: todo[1] !== " " });
      canNest = true;
    } else if (bullet) {
      block = textBlock("bulleted_list_item", bullet[1] ?? "");
      canNest = true;
    } else if (numbered) {
      block = textBlock("numbered_list_item", numbered[1] ?? "");
      canNest = true;
    } else if (image) {
      block = imageBlock(image[2] ?? "", image[1] ?? "");
    }
    if (block) {
      flush();
      add(block, canNest ? indent : 0, canNest);
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return nest(lines);
}

export function blocksFromText(text: string, type: TextBlockType): JsonRecord[] {
  if (type === "divider") return [blockOf("divider", {})];
  if (type === "code") {
    return splitLongBlock(codeBlock(text.replace(/\r\n?/g, "\n"), "plain text"));
  }
  const lines = text
    .split(lineBreakPattern)
    .map((line) => line.trim())
    .filter(Boolean);
  const blocks = lines.map((line) => {
    if (type === "image") return imageBlock(line);
    if (type === "to_do") {
      const match = line.match(/^(?:[-*+]\s+)?\[( |x|X)\]\s*(.*)$/);
      return textBlock("to_do", match ? (match[2] ?? "") : line, {
        checked: match ? match[1] !== " " : false,
      });
    }
    return textBlock(type, line);
  });
  return blocks.flatMap(splitLongBlock);
}

export function blocksFromJson(value: JsonValue | undefined): JsonRecord[] {
  const parsed = jsonOf(value, "Blocks (JSON)");
  if (parsed === null) return [];
  const list = Array.isArray(parsed) ? parsed : [parsed];
  return list.map((item) => {
    if (!isRecord(item) || typeof item.type !== "string") {
      throw new Error(
        'Blocks (JSON) must be a list of Notion block objects, such as [{ "type": "paragraph", "paragraph": { "rich_text": [{ "text": { "content": "Hello" } }] } }].',
      );
    }
    return item.object ? item : { object: "block", ...item };
  });
}

export function plainTextOf(value: JsonValue | undefined) {
  if (!Array.isArray(value)) return "";
  return value
    .map((item) => {
      if (!isRecord(item)) return "";
      const plain = stringOf(item.plain_text);
      if (plain !== null) return plain;
      return isRecord(item.text) ? (stringOf(item.text.content) ?? "") : "";
    })
    .join("");
}

function fileUrlOf(body: JsonRecord) {
  const kind = stringOf(body.type);
  const holder = kind ? body[kind] : null;
  return isRecord(holder) ? stringOf(holder.url) : null;
}

function parentIdOf(parent: JsonValue | undefined) {
  if (!isRecord(parent)) return null;
  const kind = stringOf(parent.type);
  return kind ? stringOf(parent[kind]) : null;
}

export function simplifyBlock(block: JsonValue, rootId: string | null): JsonValue {
  if (!isRecord(block)) return block;
  const type = stringOf(block.type) ?? "unsupported";
  const body = isRecord(block[type]) ? (block[type] as JsonRecord) : {};
  let content: string | null = null;
  if (type === "child_page" || type === "child_database") content = stringOf(body.title);
  else if (type === "equation") content = stringOf(body.expression);
  else if (Array.isArray(body.rich_text)) content = plainTextOf(body.rich_text);
  else if (Array.isArray(body.caption)) content = plainTextOf(body.caption);
  const url = stringOf(body.url) ?? fileUrlOf(body);
  const simple: JsonRecord = {
    id: block.id ?? null,
    type,
    content,
    hasChildren: block.has_children === true,
    parentId: parentIdOf(block.parent),
    rootId,
  };
  if (type === "to_do") simple.checked = body.checked === true;
  if (type === "code") simple.language = stringOf(body.language);
  if (url) simple.url = url;
  return simple;
}
