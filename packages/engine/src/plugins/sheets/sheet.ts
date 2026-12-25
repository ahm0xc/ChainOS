import { parseTemplate, textOf } from "../../expressions.ts";
import type { Evaluate, TemplatePart } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { callSheets } from "./api.ts";
import type { SheetsCall } from "./api.ts";

export type SheetInfo = {
  sheetId: number;
  title: string;
  index: number;
  rowCount: number;
  columnCount: number;
};

export type Spreadsheet = {
  spreadsheetId: string;
  title: string;
  url: string;
  sheets: SheetInfo[];
};

export type Cell = string | number | boolean;

export type Table = {
  headers: string[];
  rows: { rowNumber: number; cells: JsonValue[] }[];
};

export type OwnFormulas = (value: string) => boolean;

export type ColumnPair = { key: JsonValue; value: JsonValue };

export const rowNumberKey = "rowNumber";
export const rowNumberColumnKey = "rowNumber_column";

const idPattern = /^[\w-]{10,}$/;
const formulaStart = /^\s*[=+-]/;
const numberPattern = /^\s*-?(\d+(\.\d+)?|\.\d+)([eE][+-]?\d+)?\s*$/;
export const maxColumns = 18278;

export const renderOptions = {
  formatted: "FORMATTED_VALUE",
  unformatted: "UNFORMATTED_VALUE",
  formula: "FORMULA",
} as const;

export type RenderOption = keyof typeof renderOptions;

export function isBlank(value: JsonValue | undefined) {
  return value === undefined || value === null || (typeof value === "string" && !value.trim());
}

export function textIn(value: JsonValue | undefined) {
  return value === undefined ? "" : textOf(value).trim();
}

export function spreadsheetRefOf(value: JsonValue) {
  const text = textIn(value);
  if (!text) throw new Error("Enter a spreadsheet ID.");
  if (!/^https?:\/\//i.test(text)) {
    if (!idPattern.test(text)) {
      throw new Error(
        `${text} is not a spreadsheet ID. Use the ID or the link of the spreadsheet.`,
      );
    }
    return { id: text, gid: null };
  }
  const id = /\/spreadsheets\/d\/([\w-]+)/.exec(text)?.[1];
  if (!id) throw new Error(`${text} is not a link to a Google spreadsheet.`);
  const gid = /[#&?]gid=(\d+)/.exec(text)?.[1];
  return { id, gid: gid === undefined ? null : Number(gid) };
}

export function quotedTitleOf(title: string) {
  return `'${title.replaceAll("'", "''")}'`;
}

export function columnLetterOf(index: number) {
  let letters = "";
  let rest = index + 1;
  while (rest > 0) {
    const remainder = (rest - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    rest = Math.floor((rest - 1) / 26);
  }
  return letters;
}

export function columnIndexOf(value: JsonValue, label: string) {
  const text = textIn(value).toUpperCase();
  if (/^\d+$/.test(text)) {
    const number = Number(text);
    if (number >= 1 && number <= maxColumns) return number - 1;
  } else if (/^[A-Z]{1,3}$/.test(text)) {
    let index = 0;
    for (const letter of text) index = index * 26 + (letter.charCodeAt(0) - 64);
    if (index <= maxColumns) return index - 1;
  }
  throw new Error(`${label} must be a column letter such as C, or a column number such as 3.`);
}

export function wholeNumberOf(
  value: JsonValue,
  label: string,
  {
    fallback,
    min = 1,
    max = Number.MAX_SAFE_INTEGER,
  }: { fallback?: number; min?: number; max?: number },
) {
  const text = textIn(value);
  if (!text && fallback !== undefined) return fallback;
  const number = Number(text);
  if (!text || !Number.isInteger(number) || number < min || number > max) {
    throw new Error(
      max === Number.MAX_SAFE_INTEGER
        ? `${label} must be a whole number of at least ${min}.`
        : `${label} must be a whole number from ${min} to ${max}.`,
    );
  }
  return number;
}

function numberIn(value: JsonValue | undefined, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function sheetInfoOf(value: JsonValue): SheetInfo | null {
  const properties = isRecord(value) && isRecord(value.properties) ? value.properties : null;
  if (!properties || typeof properties.title !== "string") return null;
  const grid = isRecord(properties.gridProperties) ? properties.gridProperties : {};
  return {
    sheetId: numberIn(properties.sheetId, 0),
    title: properties.title,
    index: numberIn(properties.index, 0),
    rowCount: numberIn(grid.rowCount, 1000),
    columnCount: numberIn(grid.columnCount, 26),
  };
}

export function spreadsheetOf(value: JsonValue): Spreadsheet {
  const record = isRecord(value) ? value : {};
  const properties = isRecord(record.properties) ? record.properties : {};
  const spreadsheetId = typeof record.spreadsheetId === "string" ? record.spreadsheetId : "";
  return {
    spreadsheetId,
    title: typeof properties.title === "string" ? properties.title : "",
    url:
      typeof record.spreadsheetUrl === "string"
        ? record.spreadsheetUrl
        : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    sheets: (Array.isArray(record.sheets) ? record.sheets : [])
      .map(sheetInfoOf)
      .filter((sheet): sheet is SheetInfo => sheet !== null),
  };
}

export async function loadSpreadsheet(call: SheetsCall, id: string) {
  return spreadsheetOf(
    await callSheets({
      ...call,
      request: {
        path: `/${id}`,
        query: {
          fields:
            "spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title,index,gridProperties)",
        },
      },
    }),
  );
}

export function sheetIn(spreadsheet: Spreadsheet, value: JsonValue, gid: number | null) {
  const name = textIn(value);
  if (!name) {
    const sheet =
      (gid === null ? undefined : spreadsheet.sheets.find((item) => item.sheetId === gid)) ??
      [...spreadsheet.sheets].sort((a, b) => a.index - b.index)[0];
    if (!sheet) throw new Error("This spreadsheet has no sheets.");
    return sheet;
  }
  const sheet =
    spreadsheet.sheets.find((item) => item.title === name) ??
    spreadsheet.sheets.find((item) => item.title.toLowerCase() === name.toLowerCase()) ??
    (/^\d+$/.test(name)
      ? spreadsheet.sheets.find((item) => item.sheetId === Number(name))
      : undefined);
  if (!sheet) {
    const names = spreadsheet.sheets.map((item) => item.title).join(", ");
    throw new Error(`The spreadsheet has no sheet called ${name}. Its sheets are: ${names}.`);
  }
  return sheet;
}

export async function openSheet(
  call: SheetsCall,
  config: { spreadsheetId: JsonValue; sheet: JsonValue },
) {
  const ref = spreadsheetRefOf(config.spreadsheetId);
  const spreadsheet = await loadSpreadsheet(call, ref.id);
  return { spreadsheet, sheet: sheetIn(spreadsheet, config.sheet, ref.gid) };
}

export function valuesPath(spreadsheetId: string, range: string, suffix = "") {
  return `/${spreadsheetId}/values/${encodeURIComponent(range)}${suffix}`;
}

export async function readTable(
  call: SheetsCall,
  spreadsheetId: string,
  sheet: SheetInfo,
  headerRow: number,
  {
    render = "formatted",
    headersOnly = false,
  }: { render?: RenderOption; headersOnly?: boolean } = {},
): Promise<Table> {
  const lastRow = headersOnly ? headerRow : Math.max(sheet.rowCount, headerRow);
  const read = await callSheets({
    ...call,
    request: {
      path: valuesPath(spreadsheetId, `${quotedTitleOf(sheet.title)}!${headerRow}:${lastRow}`),
      query: {
        majorDimension: "ROWS",
        valueRenderOption: renderOptions[render],
        dateTimeRenderOption: "FORMATTED_STRING",
      },
    },
  });
  const values = isRecord(read) && Array.isArray(read.values) ? read.values : [];
  const [first, ...rest] = values;
  const headers = (Array.isArray(first) ? first : []).map((cell) => textOf(cell).trim());
  return {
    headers,
    rows: rest.map((cells, index) => ({
      rowNumber: headerRow + 1 + index,
      cells: Array.isArray(cells) ? cells : [],
    })),
  };
}

export function rowObjectOf(headers: string[], cells: JsonValue[], rowNumber: number): JsonRecord {
  const row: JsonRecord = {};
  headers.forEach((header, index) => {
    const key = header === rowNumberKey ? rowNumberColumnKey : header;
    if (key && !Object.hasOwn(row, key)) row[key] = cells[index] ?? "";
  });
  row[rowNumberKey] = rowNumber;
  return row;
}

export function valueIn(row: JsonRecord, header: string) {
  return Object.hasOwn(row, header) ? row[header] : undefined;
}

export function cellOf(value: JsonValue | undefined): Cell {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return value;
}

export function matches(cell: JsonValue | undefined, value: JsonValue) {
  return textIn(cell) === textIn(value);
}

function isFormula(text: string) {
  if (/^\s*=/.test(text)) return true;
  return /^\s*[+-]/.test(text) && /[\p{L}(]/u.test(text) && Number.isNaN(Number(text));
}

function quoteAfter(text: string, open: string | null) {
  let quote = open;
  for (const character of text) {
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") {
      quote = character;
    }
  }
  return quote;
}

// The text a template from the node produces, or null when it cannot be trusted as a formula. The
// author has to type the =, + or - that starts it, and a value put into it has to be a number or
// stay inside a quoted string the author wrote, so data can change an argument but not add a call.
async function ownTextOf(parts: TemplatePart[], evaluate: Evaluate) {
  if (parts.every((part) => part.kind === "text")) return parts.map((part) => part.value).join("");
  const [first] = parts;
  if (first?.kind !== "text" || !formulaStart.test(first.value)) return null;
  let output = "";
  let quote: string | null = null;
  for (const part of parts) {
    if (part.kind === "text") {
      output += part.value;
      quote = quoteAfter(part.value, quote);
      continue;
    }
    const value = await evaluate(part.value);
    const text = textOf(value);
    const isInert =
      text === "" ||
      typeof value === "boolean" ||
      numberPattern.test(text) ||
      (quote === '"' && !text.includes('"'));
    if (!isInert) return null;
    output += text;
  }
  return output;
}

function decodedPartOf(part: TemplatePart): TemplatePart {
  if (part.kind === "expression") return part;
  return { kind: "text", value: JSON.parse(`"${part.value}"`) as string };
}

function jsonStringsOf(source: string) {
  const strings: TemplatePart[][] = [];
  let current = null as TemplatePart[] | null;
  for (const part of parseTemplate(source)) {
    if (part.kind === "expression") {
      current?.push(part);
      continue;
    }
    let text = "";
    for (let index = 0; index < part.value.length; index++) {
      const character = part.value[index]!;
      if (character === '"') {
        if (current) {
          current.push({ kind: "text", value: text });
          strings.push(current);
          current = null;
        } else {
          current = [];
        }
        text = "";
      } else if (current) {
        text += character === "\\" ? `${character}${part.value[++index] ?? ""}` : character;
      }
    }
    current?.push({ kind: "text", value: text });
  }
  return strings.flatMap((parts) => {
    try {
      return [parts.map(decodedPartOf)];
    } catch {
      return [];
    }
  });
}

function stringsIn(value: JsonValue | undefined): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  return isRecord(value) ? Object.values(value).flatMap(stringsIn) : [];
}

export async function ownFormulasIn(
  source: Record<string, JsonValue>,
  mapping: "columns" | "json",
  evaluate: Evaluate,
): Promise<OwnFormulas> {
  let templates: TemplatePart[][];
  if (mapping === "json") {
    templates =
      typeof source.data === "string"
        ? jsonStringsOf(source.data)
        : stringsIn(source.data).map(parseTemplate);
  } else {
    const pairs = Array.isArray(source.columns) ? source.columns : [];
    templates = pairs.flatMap((pair) =>
      isRecord(pair) && typeof pair.value === "string" ? [parseTemplate(pair.value)] : [],
    );
  }
  const written = new Set<string>();
  for (const parts of templates) {
    const text = await ownTextOf(parts, evaluate);
    if (text !== null) written.add(text);
  }
  return (value) => written.has(value);
}

// Google Sheets runs a typed value that starts like a formula, and a formula can send the sheet's
// data elsewhere. Only formulas written in the node itself are kept, so data cannot bring its own.
export function enteredCellOf(value: Cell, ownFormulas: OwnFormulas) {
  if (typeof value !== "string" || !isFormula(value) || ownFormulas(value)) return value;
  return `'${value}`;
}

function recordsOf(value: JsonValue): JsonRecord[] {
  const parsed =
    typeof value === "string" && value.trim() ? (JSON.parse(value) as JsonValue) : value;
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0 || !list.every(isRecord)) {
    throw new Error(
      'Row data must be an object such as { "Name": "Ada" }, or a list of such objects.',
    );
  }
  return list as JsonRecord[];
}

const prototypeKey = "__proto__";

export function rowsInput(config: { mapping: string; columns: ColumnPair[]; data: JsonValue }) {
  if (config.mapping === "json") {
    let records: JsonRecord[];
    try {
      records = recordsOf(config.data);
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error("Row data is not valid JSON.");
      throw error;
    }
    return records.map((record) => {
      const row: JsonRecord = {};
      for (const [key, value] of Object.entries(record)) {
        const name = key.trim();
        if (name && name !== prototypeKey) row[name] = value;
      }
      return row;
    });
  }
  const row: JsonRecord = {};
  for (const pair of config.columns) {
    const key = textIn(pair.key);
    if (key && key !== prototypeKey) row[key] = pair.value;
  }
  if (Object.keys(row).length === 0) throw new Error("Add at least one column and its value.");
  return [row];
}

export function a1RowRangeOf(sheet: SheetInfo, start: number, end: number) {
  return `${quotedTitleOf(sheet.title)}!${start}:${end}`;
}

export function firstRowOf(updatedRange: JsonValue | undefined) {
  const match =
    typeof updatedRange === "string" ? /![A-Z]+(\d+)(?::[A-Z]+\d*)?$/.exec(updatedRange) : null;
  return match ? Number(match[1]) : null;
}
