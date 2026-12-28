import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import { graphRoot } from "../outlook/api.ts";
import { columnLetterOf, textIn } from "../sheets/sheet.ts";
import { callExcel, listIn } from "./api.ts";
import type { ExcelCall } from "./api.ts";

export type Worksheet = { id: string; name: string; position: number; visibility: string };

export type CellField = "text" | "values" | "formulas";

export type Render = "formatted" | "unformatted" | "formula";

export type Used = {
  address: string;
  rowIndex: number;
  columnIndex: number;
  lastRow: number;
  cells: Partial<Record<CellField, JsonValue[][]>>;
};

export type Table = {
  headers: string[];
  rows: { rowNumber: number; cells: JsonValue[] }[];
  lastRow: number;
};

export type ExcelTable = {
  headers: string[];
  rows: { rowNumber: number; index: number; cells: JsonValue[] }[];
};

export const cellFields: Record<Render, CellField> = {
  formatted: "text",
  unformatted: "values",
  formula: "formulas",
};

export const maxRows = 1_048_576;
export const maxColumns = 16_384;

const idPattern = /^[\w!-]{8,}$/;
const addressPattern = /^\$?[A-Za-z]{0,3}\$?\d{0,7}(:\$?[A-Za-z]{0,3}\$?\d{0,7})?$/;
const cellPattern = /^\$?([A-Za-z]{1,3})\$?(\d{1,7})/;
const sheetNamePattern = /[\\/?*[\]:]/;

function shareIdOf(link: string) {
  let binary = "";
  for (const byte of new TextEncoder().encode(link)) binary += String.fromCharCode(byte);
  const encoded = btoa(binary).replace(/=+$/, "").replaceAll("/", "_").replaceAll("+", "-");
  return `u!${encoded}`;
}

export async function workbookUrlOf(call: ExcelCall, value: JsonValue) {
  const text = textIn(value);
  if (!text) throw new Error("Enter a workbook.");
  if (/^https?:\/\//i.test(text)) {
    const item = await callExcel(call, {
      url: `${graphRoot}/shares/${shareIdOf(text)}/driveItem`,
      query: { $select: "id,name,parentReference" },
    });
    const parent = isRecord(item) && isRecord(item.parentReference) ? item.parentReference : {};
    if (!isRecord(item) || typeof item.id !== "string" || typeof parent.driveId !== "string") {
      throw new Error(`${text} is not a link to a workbook this account can open.`);
    }
    return `${graphRoot}/drives/${encodeURIComponent(parent.driveId)}/items/${encodeURIComponent(item.id)}`;
  }
  if (text.includes("/") || /\.xls\w?$/i.test(text)) {
    const segments = text.split("/").filter(Boolean);
    if (segments.length === 0 || segments.some((segment) => /^\.+$/.test(segment))) {
      throw new Error(`${text} is not the path of a workbook.`);
    }
    return `${graphRoot}/me/drive/root:/${segments.map(encodeURIComponent).join("/")}:`;
  }
  if (!idPattern.test(text)) {
    throw new Error(
      `${text} is not a workbook. Use its path in OneDrive, such as /Reports/Budget.xlsx, its link or its ID.`,
    );
  }
  return `${graphRoot}/me/drive/items/${encodeURIComponent(text)}`;
}

export function worksheetOf(value: JsonValue | undefined): Worksheet | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    position: typeof value.position === "number" ? value.position : 0,
    visibility: typeof value.visibility === "string" ? value.visibility : "Visible",
  };
}

export async function loadWorksheets(call: ExcelCall, workbook: string) {
  const listed = await callExcel(call, {
    url: `${workbook}/workbook/worksheets`,
    query: { $select: "id,name,position,visibility" },
  });
  return listIn(listed)
    .map(worksheetOf)
    .filter((sheet): sheet is Worksheet => sheet !== null)
    .sort((a, b) => a.position - b.position);
}

export function worksheetIn(sheets: Worksheet[], value: JsonValue | undefined) {
  const name = textIn(value);
  if (!name) {
    const [first] = sheets;
    if (!first) throw new Error("This workbook has no worksheets.");
    return first;
  }
  const sheet =
    sheets.find((item) => item.name === name) ??
    sheets.find((item) => item.name.toLowerCase() === name.toLowerCase()) ??
    sheets.find((item) => item.id === name);
  if (!sheet) {
    const names = sheets.map((item) => item.name).join(", ");
    throw new Error(`The workbook has no worksheet called ${name}. Its worksheets are: ${names}.`);
  }
  return sheet;
}

export function worksheetUrlOf(workbook: string, sheet: Worksheet) {
  return `${workbook}/workbook/worksheets/${encodeURIComponent(sheet.id)}`;
}

export async function openWorksheet(
  call: ExcelCall,
  config: { workbook: JsonValue; sheet: JsonValue },
) {
  const workbook = await workbookUrlOf(call, config.workbook);
  const sheet = worksheetIn(await loadWorksheets(call, workbook), config.sheet);
  return { workbook, sheet, url: worksheetUrlOf(workbook, sheet) };
}

export function worksheetNameOf(value: JsonValue) {
  const name = textIn(value);
  if (!name) throw new Error("Enter a name for the worksheet.");
  if (name.length > 31 || sheetNamePattern.test(name)) {
    throw new Error(
      "A worksheet name can have at most 31 characters and none of these: \\ / ? * [ ] :",
    );
  }
  return name;
}

export function splitRange(value: JsonValue) {
  const text = textIn(value);
  const mark = text.lastIndexOf("!");
  const sheet = mark === -1 ? "" : text.slice(0, mark).trim();
  const address = (mark === -1 ? text : text.slice(mark + 1)).trim();
  if (!addressPattern.test(address) || !/[A-Za-z\d]/.test(address)) {
    throw new Error(`${text} is not a range. Write it in A1 notation, such as A2:D50.`);
  }
  const isQuoted = sheet.startsWith("'") && sheet.endsWith("'") && sheet.length > 1;
  return {
    sheet: isQuoted ? sheet.slice(1, -1).replaceAll("''", "'") : sheet,
    address: address.replaceAll("$", "").toUpperCase(),
  };
}

export function cellRefOf(value: JsonValue, label: string) {
  const match = cellPattern.exec(splitRange(value).address);
  if (!match) throw new Error(`${label} must be one cell, such as A2.`);
  let column = 0;
  for (const letter of match[1]!.toUpperCase()) column = column * 26 + (letter.charCodeAt(0) - 64);
  return { column: column - 1, row: Number(match[2]) };
}

export function blockAddressOf(column: number, row: number, columns: number, rows: number) {
  if (column + columns > maxColumns || row + rows - 1 > maxRows) {
    throw new Error("That does not fit on the worksheet.");
  }
  return `${columnLetterOf(column)}${row}:${columnLetterOf(column + columns - 1)}${row + rows - 1}`;
}

export function rangeUrlOf(sheetUrl: string, address: string) {
  return `${sheetUrl}/range(address='${encodeURIComponent(address)}')`;
}

function gridOf(value: JsonValue | undefined) {
  return Array.isArray(value)
    ? value.map((row) => (Array.isArray(row) ? row : []))
    : ([] as JsonValue[][]);
}

function indexIn(value: JsonValue | undefined) {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : 0;
}

function isEmptyGrid(grid: JsonValue[][]) {
  return grid.every((row) => row.every((cell) => textOf(cell) === ""));
}

export function usedOf(value: JsonValue | undefined, fields: CellField[]): Used {
  const record = isRecord(value) ? value : {};
  const cells: Used["cells"] = {};
  for (const field of fields) cells[field] = gridOf(record[field]);
  const first = cells[fields[0]!] ?? [];
  const rowIndex = indexIn(record.rowIndex);
  return {
    address: typeof record.address === "string" ? record.address : "",
    rowIndex,
    columnIndex: indexIn(record.columnIndex),
    lastRow: isEmptyGrid(first) ? 0 : rowIndex + first.length,
    cells,
  };
}

export async function readUsed(call: ExcelCall, sheetUrl: string, fields: CellField[]) {
  const read = await callExcel(call, {
    url: `${sheetUrl}/usedRange(valuesOnly=true)`,
    query: { $select: ["address", "rowIndex", "columnIndex", ...fields].join(",") },
  });
  return usedOf(read, fields);
}

export function tableOf(used: Used, field: CellField, headerRow: number): Table {
  const padding: JsonValue[] = Array.from({ length: used.columnIndex }, () => "");
  const rows = (used.cells[field] ?? []).map((cells, index) => ({
    rowNumber: used.rowIndex + 1 + index,
    cells: [...padding, ...cells],
  }));
  const header = rows.find((row) => row.rowNumber === headerRow);
  return {
    headers: (header?.cells ?? []).map((cell) => textOf(cell).trim()),
    rows: rows.filter((row) => row.rowNumber > headerRow),
    lastRow: used.lastRow,
  };
}

export function tableUrlOf(workbook: string, value: JsonValue) {
  const name = textIn(value);
  if (!name) throw new Error("Enter a table.");
  return `${workbook}/workbook/tables/${encodeURIComponent(name)}`;
}

export async function tableHeadersOf(call: ExcelCall, tableUrl: string) {
  const listed = await callExcel(call, { url: `${tableUrl}/columns`, query: { $select: "name" } });
  return listIn(listed).map((column) =>
    isRecord(column) && typeof column.name === "string" ? column.name.trim() : "",
  );
}

export async function readExcelTable(
  call: ExcelCall,
  tableUrl: string,
  field: CellField,
): Promise<ExcelTable> {
  const headers = await tableHeadersOf(call, tableUrl);
  const body = await callExcel(call, {
    url: `${tableUrl}/dataBodyRange`,
    query: { $select: `rowIndex,${field}` },
  });
  const used = usedOf(body, [field]);
  return {
    headers,
    rows: (used.cells[field] ?? []).map((cells, index) => ({
      rowNumber: used.rowIndex + 1 + index,
      index,
      cells,
    })),
  };
}

export function isBlankRow(cells: JsonValue[]) {
  return cells.every((cell) => textIn(cell) === "");
}
