import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { callSheets } from "./api.ts";
import type { SheetsCall } from "./api.ts";
import {
  cellOf,
  columnLetterOf,
  enteredCellOf,
  firstRowOf,
  isBlank,
  maxColumns,
  quotedTitleOf,
  readTable,
  rowObjectOf,
  textIn,
  valueIn,
  valuesPath,
} from "./sheet.ts";
import type { Cell, OwnFormulas, SheetInfo, Table } from "./sheet.ts";

export type UnknownColumns = "add" | "ignore" | "error";

export type CellFormat = "user_entered" | "formulas" | "raw";

export type Target = {
  call: SheetsCall;
  spreadsheetId: string;
  sheet: SheetInfo;
  headerRow: number;
  unknownColumns: UnknownColumns;
  cellFormat: CellFormat;
  ownFormulas: OwnFormulas;
};

export type Match = { by: "column"; column: string } | { by: "rowNumber" };

type CellWrite = { range: string; values: Cell[][] };

const inputOptions = {
  user_entered: "USER_ENTERED",
  formulas: "USER_ENTERED",
  raw: "RAW",
} as const;

const maxUpdatedCells = 200_000;
const maxRowCells = 2_000_000;

const rowNumberKey = "rowNumber";

function assertRowCells(rows: number, columns: number) {
  if (rows * columns > maxRowCells) {
    throw new Error("That is too many cells to write at once. Send fewer rows at a time.");
  }
}

function writtenCellOf(target: Target, value: JsonValue | undefined) {
  const cell = cellOf(value);
  return target.cellFormat === "user_entered" ? enteredCellOf(cell, target.ownFormulas) : cell;
}

function headersFor(target: Target, table: Table, rows: JsonRecord[]) {
  const headers = [...table.headers];
  const known = new Set(headers);
  const unknown = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!known.has(key) && key !== rowNumberKey) unknown.add(key);
    }
  }
  const missing = [...unknown];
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
  if (headers.length + missing.length > maxColumns) {
    throw new Error(`A sheet has at most ${maxColumns} columns, so the new ones were not added.`);
  }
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

async function writeCells(target: Target, data: CellWrite[], format: CellFormat) {
  if (data.length === 0) return;
  await callSheets({
    ...target.call,
    request: {
      method: "POST",
      path: `/${target.spreadsheetId}/values:batchUpdate`,
      json: { valueInputOption: inputOptions[format], data },
    },
  });
}

async function prepare(target: Target, rows: JsonRecord[], table: Table) {
  const { headers, added } = headersFor(target, table, rows);
  if (added.length > 0) {
    await ensureColumns(target, headers.length);
    const start = headers.length - added.length;
    await writeCells(
      target,
      [{ range: cellRange(target, start, target.headerRow), values: [added] }],
      "raw",
    );
  }
  return headers;
}

async function appendRows(target: Target, headers: string[], rows: JsonRecord[]) {
  if (rows.length === 0) return [];
  assertRowCells(rows.length, headers.length);
  const values = rows.map((row) =>
    headers.map((header) => writtenCellOf(target, valueIn(row, header))),
  );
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
  return rows.map((row, index) => mergedRowOf(headers, [], row, first + index));
}

export async function appendTo(target: Target, rows: JsonRecord[]) {
  const table = await readTable(target.call, target.spreadsheetId, target.sheet, target.headerRow, {
    headersOnly: true,
  });
  const headers = await prepare(target, rows, table);
  return appendRows(target, headers, rows);
}

function rowsByValueOf(table: Table, column: number) {
  const byValue = new Map<string, Table["rows"]>();
  for (const row of table.rows) {
    const value = textIn(row.cells[column]);
    if (!value) continue;
    const found = byValue.get(value);
    if (found) found.push(row);
    else byValue.set(value, [row]);
  }
  return byValue;
}

function targetsOf(
  target: Target,
  table: Table,
  rowsByValue: Map<string, Table["rows"]>,
  row: JsonRecord,
  match: Match,
) {
  if (match.by === "rowNumber") {
    const value = valueIn(row, rowNumberKey);
    const number = typeof value === "number" ? value : Number(textIn(value));
    if (!Number.isInteger(number) || number <= target.headerRow) {
      throw new Error(
        `Each row needs a rowNumber below the header row (row ${target.headerRow}) to match on.`,
      );
    }
    const found = table.rows[number - target.headerRow - 1];
    return [found ?? { rowNumber: number, cells: [] }];
  }
  if (!Object.hasOwn(row, match.column)) {
    throw new Error(`Each row needs a value for ${match.column}, the column to match on.`);
  }
  const value = valueIn(row, match.column);
  return isBlank(value) ? [] : (rowsByValue.get(textIn(value)) ?? []);
}

function updatesOf(
  target: Target,
  columns: Map<string, number>,
  row: JsonRecord,
  rowNumber: number,
): CellWrite[] {
  return Object.entries(row).flatMap(([key, value]) => {
    const column = columns.get(key);
    if (column === undefined) return [];
    const range = cellRange(target, column, rowNumber);
    return [{ range, values: [[writtenCellOf(target, value)]] }];
  });
}

function mergedRowOf(headers: string[], cells: JsonValue[], row: JsonRecord, rowNumber: number) {
  const merged = headers.map((header, index) =>
    header && Object.hasOwn(row, header) ? cellOf(row[header]) : (cells[index] ?? ""),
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
  const columns = new Map<string, number>();
  headers.forEach((header, index) => {
    if (header && !columns.has(header)) columns.set(header, index);
  });
  const rowsByValue: Map<string, Table["rows"]> =
    match.by === "column" ? rowsByValueOf(table, columns.get(match.column) ?? -1) : new Map();
  const writes: CellWrite[] = [];
  const updated: JsonRecord[] = [];
  const missing: JsonRecord[] = [];
  for (const row of rows) {
    const found = targetsOf(target, table, rowsByValue, row, match);
    if (found.length === 0) {
      missing.push(row);
      continue;
    }
    for (const item of found) {
      for (const write of updatesOf(target, columns, row, item.rowNumber)) writes.push(write);
      if (writes.length > maxUpdatedCells) {
        throw new Error("That is too many cells to write at once. Send fewer rows at a time.");
      }
      assertRowCells(updated.length + 1, headers.length);
      updated.push(mergedRowOf(headers, item.cells, row, item.rowNumber));
    }
  }
  await writeCells(target, writes, target.cellFormat);
  const appended = appendMissing ? await appendRows(target, headers, missing) : [];
  return { updated, appended, unmatched: appendMissing ? 0 : missing.length };
}
