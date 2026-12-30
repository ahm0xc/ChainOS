import { resolveTemplate, textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { ActionDefinition, PluginFiles } from "../contract.ts";
import { isFileValue } from "../files.ts";
import {
  capped,
  isRecord,
  listOf,
  maxListItems,
  namesOfPaths,
  pathsOf,
  uniqueNames,
  valueAt,
} from "./lists.ts";
import { coreOutputs } from "./outputs.ts";
import { done } from "./resolve.ts";
import { coreConfigSchemas } from "./schemas.ts";
import type { csvDelimiters } from "./schemas.ts";

type Delimiter = (typeof csvDelimiters)[number];

const delimiterChars: Record<Delimiter, string> = {
  comma: ",",
  semicolon: ";",
  tab: "\t",
  pipe: "|",
};

const numberPattern = /^-?(0|[1-9]\d*)(\.\d+)?(e[+-]?\d+)?$/i;

export function parseCsvRows(source: string, delimiter: string) {
  const text = source.startsWith("\uFEFF") ? source.slice(1) : source;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let isQuoted = false;
  let wasQuoted = false;
  const endRow = () => {
    row.push(cell);
    if (row.length > 1 || row[0] !== "" || wasQuoted) rows.push(row);
    if (rows.length > maxListItems) {
      throw new Error(`The CSV has more than ${maxListItems} rows, which is the most it can have.`);
    }
    row = [];
    cell = "";
    wasQuoted = false;
  };
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!;
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (text[at + 1] === '"') {
        cell += '"';
        at++;
      } else isQuoted = false;
    } else if (char === '"' && cell === "") {
      isQuoted = true;
      wasQuoted = true;
    } else if (char === delimiter) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[at + 1] === "\n") at++;
      endRow();
    } else {
      cell += char;
    }
  }
  if (isQuoted) throw new Error("The CSV has a quoted value that is never closed.");
  if (cell !== "" || row.length > 0 || wasQuoted) endRow();
  return rows;
}

function typedOf(cell: string): JsonValue {
  if (numberPattern.test(cell)) {
    const parsed = Number(cell);
    const isExact = Number.isInteger(parsed) ? Number.isSafeInteger(parsed) : true;
    return Number.isFinite(parsed) && isExact && String(parsed) === cell ? parsed : cell;
  }
  if (cell === "true") return true;
  if (cell === "false") return false;
  return cell;
}

function headerNames(header: string[]) {
  return uniqueNames(header.map((raw, index) => raw.trim() || `column_${index + 1}`));
}

export function csvToItems(
  source: string,
  options: { delimiter: string; hasHeader: boolean; typed: boolean },
): JsonValue[] {
  const rows = parseCsvRows(source, options.delimiter);
  const cellOf = (cell: string) => (options.typed ? typedOf(cell) : cell);
  if (!options.hasHeader) return rows.map((row) => row.map(cellOf));
  const [header, ...body] = rows;
  if (!header) return [];
  const names = headerNames(header);
  return body.map((row) =>
    Object.fromEntries(names.map((name, index) => [name, cellOf(row[index] ?? "")])),
  );
}

function csvCell(value: JsonValue | undefined, delimiter: string) {
  const text = value === undefined ? "" : textOf(value);
  const needsQuotes = text.includes(delimiter) || /["\r\n]/.test(text) || text !== text.trim();
  if (!needsQuotes) return text;
  return `"${text.replaceAll('"', '""')}"`;
}

export function itemsToCsv(
  items: JsonValue[],
  options: { delimiter: string; hasHeader: boolean; columns: string[][] },
) {
  const line = (cells: (JsonValue | undefined)[]) =>
    cells.map((cell) => csvCell(cell, options.delimiter)).join(options.delimiter);
  if (items.length > 0 && items.every((item) => Array.isArray(item))) {
    return items.map((item) => line(item as JsonValue[])).join("\n");
  }
  const keys = new Set<string>();
  for (const item of items) {
    if (isRecord(item)) for (const key of Object.keys(item)) keys.add(key);
  }
  const columns =
    options.columns.length > 0
      ? options.columns.map((path) => ({ name: path.join("."), path }))
      : [...keys].map((key) => ({ name: key, path: [key] }));
  if (columns.length === 0) {
    const lines = items.map((item) => line([item]));
    return (options.hasHeader ? ["value", ...lines] : lines).join("\n");
  }
  const lines = items.map((item) => line(columns.map((column) => valueAt(item, column.path))));
  const header = line(
    options.columns.length > 0
      ? uniqueNames(namesOfPaths(options.columns, "."))
      : columns.map((column) => column.name),
  );
  return (options.hasHeader ? [header, ...lines] : lines).join("\n");
}

async function textFrom(value: JsonValue, files: PluginFiles, maxBytes: number) {
  if (isFileValue(value)) return new TextDecoder().decode(await files.bytes(value, maxBytes));
  return textOf(value);
}

const yesNoOptions = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

export const convertAction: ActionDefinition<typeof coreConfigSchemas.convert> = {
  label: "Convert",
  description: "Read CSV or JSON text into data, or write data as CSV or JSON text.",
  category: "data",
  keyPrefix: "convert",
  icon: "FileCsv",
  templates: "raw",
  docs: {
    result:
      "csvToItems gives a list with one object per row, keyed by the header (or one list per row when header is no). itemsToCsv and toJson give text. parseJson gives the parsed value. text may also be a file, such as the file an HTTP download returns.",
  },
  config: coreConfigSchemas.convert,
  output: coreOutputs.convert,
  fields: [
    {
      kind: "select",
      name: "operation",
      label: "Operation",
      options: [
        { value: "csvToItems", label: "CSV text to a list" },
        { value: "itemsToCsv", label: "A list to CSV text" },
        { value: "parseJson", label: "JSON text to a value" },
        { value: "toJson", label: "A value to JSON text" },
      ],
    },
    {
      kind: "textarea",
      name: "text",
      label: "Text",
      rows: 4,
      placeholder: "{{ nodes.http_1.body }}",
      help: "The text to read. A file works too.",
      showWhen: { field: "operation", equals: ["csvToItems", "parseJson"] },
    },
    {
      kind: "text",
      name: "data",
      label: "Data",
      placeholder: "{{ nodes.filter_1 }}",
      help: "For CSV, a list of objects. For JSON, any value.",
      showWhen: { field: "operation", equals: ["itemsToCsv", "toJson"] },
    },
    {
      kind: "select",
      name: "delimiter",
      label: "Delimiter",
      options: [
        { value: "comma", label: "Comma" },
        { value: "semicolon", label: "Semicolon" },
        { value: "tab", label: "Tab" },
        { value: "pipe", label: "Pipe" },
      ],
      showWhen: { field: "operation", equals: ["csvToItems", "itemsToCsv"] },
    },
    {
      kind: "select",
      name: "header",
      label: "First row holds the column names",
      options: yesNoOptions,
      showWhen: { field: "operation", equals: ["csvToItems", "itemsToCsv"] },
    },
    {
      kind: "select",
      name: "types",
      label: "Read numbers, true and false as values",
      options: yesNoOptions,
      showWhen: { field: "operation", equals: ["csvToItems"] },
    },
    {
      kind: "text",
      name: "columns",
      label: "Columns",
      placeholder: "id, email, plan",
      help: "The fields to write, in order. Leave empty to write every field.",
      showWhen: { field: "operation", equals: ["itemsToCsv"] },
    },
    {
      kind: "select",
      name: "pretty",
      label: "Indent the JSON",
      options: yesNoOptions,
      showWhen: { field: "operation", equals: ["toJson"] },
    },
  ],
  run: async ({ config, evaluate, files, limits, setInput }) => {
    const delimiter = delimiterChars[config.delimiter];
    if (config.operation === "csvToItems" || config.operation === "parseJson") {
      const source = await resolveTemplate(config.text, evaluate);
      setInput({ operation: config.operation, text: source });
      if (config.operation === "parseJson" && typeof source !== "string" && !isFileValue(source)) {
        return done(source);
      }
      const text = await textFrom(source, files, limits.maxFileBytes);
      if (config.operation === "csvToItems") {
        return done(
          csvToItems(text, {
            delimiter,
            hasHeader: config.header === "yes",
            typed: config.types === "yes",
          }),
        );
      }
      try {
        return done(JSON.parse(text) as JsonValue);
      } catch {
        throw new Error("The text is not valid JSON. Check for a missing quote, comma or bracket.");
      }
    }
    const data = await resolveTemplate(config.data, evaluate);
    setInput({ operation: config.operation, data });
    if (config.operation === "toJson") {
      return done(JSON.stringify(data, null, config.pretty === "yes" ? 2 : undefined));
    }
    const items = capped(listOf(data, "Data"), "The CSV");
    return done(
      itemsToCsv(items, {
        delimiter,
        hasHeader: config.header === "yes",
        columns: pathsOf(config.columns),
      }),
    );
  },
};
