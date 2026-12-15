import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { callSheets } from "./api.ts";
import type { SheetsCall } from "./api.ts";
import {
  cellOf,
  columnLetterOf,
  firstRowOf,
  matches,
  quotedTitleOf,
  readTable,
  rowObjectOf,
  textIn,
  valuesPath,
} from "./sheet.ts";
import type { Cell, SheetInfo, Table } from "./sheet.ts";

export type UnknownColumns = "add" | "ignore" | "error";

export type CellFormat = "user_entered" | "raw";

export type Target = {
  call: SheetsCall;
  spreadsheetId: string;
  sheet: SheetInfo;
  headerRow: number;
  unknownColumns: UnknownColumns;
  cellFormat: CellFormat;
};

export type Match = { by: "column"; column: string } | { by: "rowNumber" };

type CellWrite = { range: string; values: Cell[][] };

const inputOptions = { user_entered: "USER_ENTERED", raw: "RAW" } as const;

const rowNumberKey = "rowNumber";

function writableKeysOf(row: JsonRecord, headers: string[]) {
  return Object.keys(row).filter((key) => key !== rowNumberKey || headers.includes(key));
}

function headersFor(target: Target, table: Table, rows: JsonRecord[]) {
  const headers = [...table.headers];
  const missing: string[] = [];
  for (const row of rows) {
    for (const key of writableKeysOf(row, headers)) {
      if (!headers.includes(key) && !missing.includes(key)) missing.push(key);
    }
  }
  if (missing.length === 0) return { headers, added: [] };
  if (target.unknownColumns === "ignore") {
    if (headers.every((header) => !header)) {
      throw new Error(
        `Row ${target.headerRow} of ${target.sheet.title} is empty, so no column matches. Add column names to the header row, or let the node add new columns.`,
      );
    }
    return { headers, added: [] };
  }
  if (target.unknownColumns === "error") {
    throw new Error(
      `${target.sheet.title} has no column called ${missing.join(", ")}. The header row has: ${headers.filter(Boolean).join(", ") || "nothing"}.`,
    );
  }
  while (headers.length > 0 && !headers[headers.length - 1]) headers.pop();
  return { headers: [...headers, ...missing], added: missing };
}

async function ensureColumns(target: Target, count: number) {
  if (count <= target.sheet.columnCount) return;
  await callSheets({
    ...target.call,
    request: {
      method: "POST",
      path: `/${target.spreadsheetId}:batchUpdate`,
      json: {
        requests: [
          {
            appendDimension: {
              sheetId: target.sheet.sheetId,
              dimension: "COLUMNS",
              length: count - target.sheet.columnCount,
            },
          },
        ],
      },
    },
  });
  target.sheet.columnCount = count;
}

function cellRange(target: Target, column: number, row: number) {
  return `${quotedTitleOf(target.sheet.title)}!${columnLetterOf(column)}${row}`;
}

async function writeCells(target: Target, data: CellWrite[]) {
  if (data.length === 0) return;
  await callSheets({
    ...target.call,
    request: {
      method: "POST",
      path: `/${target.spreadsheetId}/values:batchUpdate`,
      json: { valueInputOption: inputOptions[target.cellFormat], data },
    },
  });
}

async function prepare(target: Target, rows: JsonRecord[], table: Table) {
  const { headers, added } = headersFor(target, table, rows);
  if (added.length > 0) {
    await ensureColumns(target, headers.length);
    const start = headers.length - added.length;
    await writeCells(target, [
      { range: cellRange(target, start, target.headerRow), values: [added] },
    ]);
  }
  return headers;
}

async function appendRows(target: Target, headers: string[], rows: JsonRecord[]) {
  if (rows.length === 0) return [];
  const values = rows.map((row) => headers.map((header) => cellOf(row[header] ?? "")));
  const last = columnLetterOf(Math.max(headers.length, 1) - 1);
  const title = quotedTitleOf(target.sheet.title);
  const appended = await callSheets({
    ...target.call,
    request: {
      method: "POST",
      path: valuesPath(
        target.spreadsheetId,
        `${title}!A${target.headerRow}:${last}${target.headerRow}`,
        ":append",
      ),
      query: {
        valueInputOption: inputOptions[target.cellFormat],
        insertDataOption: "INSERT_ROWS",
      },
      json: { majorDimension: "ROWS", values },
    },
  });
  const updates = isRecord(appended) && isRecord(appended.updates) ? appended.updates : {};
  const first = firstRowOf(updates.updatedRange) ?? target.headerRow + 1;
  return values.map((cells, index) => rowObjectOf(headers, cells, first + index));
}

export async function appendTo(target: Target, rows: JsonRecord[]) {
  const table = await readTable(target.call, target.spreadsheetId, target.sheet, target.headerRow, {
    headersOnly: true,
  });
  const headers = await prepare(target, rows, table);
  return appendRows(target, headers, rows);
}

function targetsOf(target: Target, table: Table, headers: string[], row: JsonRecord, match: Match) {
  if (match.by === "rowNumber") {
    const value = row[rowNumberKey];
    const number = typeof value === "number" ? value : Number(textIn(value));
    if (!Number.isInteger(number) || number <= target.headerRow) {
      throw new Error(
        `Each row needs a rowNumber below the header row (row ${target.headerRow}) to match on.`,
      );
    }
    const found = table.rows.find((item) => item.rowNumber === number);
    return [found ?? { rowNumber: number, cells: [] }];
  }
  const index = headers.indexOf(match.column);
  if (index === -1) {
    throw new Error(`${target.sheet.title} has no column called ${match.column} to match on.`);
  }
  if (!(match.column in row)) {
    throw new Error(`Each row needs a value for ${match.column}, the column to match on.`);
  }
  const value = row[match.column] ?? "";
  return table.rows.filter((item) => matches(item.cells[index], value));
}

function updatesOf(target: Target, headers: string[], row: JsonRecord, rowNumber: number) {
  return writableKeysOf(row, headers)
    .map((key) => headers.indexOf(key))
    .filter((index) => index !== -1)
    .map((index) => ({
      range: cellRange(target, index, rowNumber),
      values: [[cellOf(row[headers[index]!] ?? "")]],
    }));
}

function mergedRowOf(headers: string[], cells: JsonValue[], row: JsonRecord, rowNumber: number) {
  const merged = headers.map((header, index) =>
    header in row && header !== "" ? cellOf(row[header]) : (cells[index] ?? ""),
  );
  return rowObjectOf(headers, merged, rowNumber);
}

export async function updateIn(
  target: Target,
  rows: JsonRecord[],
  match: Match,
  appendMissing: boolean,
) {
  const table = await readTable(target.call, target.spreadsheetId, target.sheet, target.headerRow);
  if (match.by === "column" && !table.headers.includes(match.column)) {
    throw new Error(`${target.sheet.title} has no column called ${match.column} to match on.`);
  }
  const headers = await prepare(target, rows, table);
  const writes: CellWrite[] = [];
  const updated: JsonRecord[] = [];
  const missing: JsonRecord[] = [];
  for (const row of rows) {
    const found = targetsOf(target, table, headers, row, match);
    if (found.length === 0) {
      missing.push(row);
      continue;
    }
    for (const item of found) {
      writes.push(...updatesOf(target, headers, row, item.rowNumber));
      updated.push(mergedRowOf(headers, item.cells, row, item.rowNumber));
    }
  }
  await writeCells(target, writes);
  const appended = appendMissing ? await appendRows(target, headers, missing) : [];
  return { updated, appended, unmatched: appendMissing ? 0 : missing.length };
}
