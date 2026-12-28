import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "../google/api.ts";
import {
  cellOf,
  enteredCellOf,
  isBlank,
  rowNumberColumnKey,
  rowNumberKey,
  rowObjectOf,
  textIn,
  valueIn,
} from "../sheets/sheet.ts";
import type { Cell, OwnFormulas } from "../sheets/sheet.ts";
import { callExcel } from "./api.ts";
import type { ExcelCall } from "./api.ts";
import { blockAddressOf, maxColumns, maxRows, rangeUrlOf, readUsed, tableOf } from "./workbook.ts";
import type { Table } from "./workbook.ts";

export type UnknownColumns = "add" | "ignore" | "error";

export type CellFormat = "user_entered" | "formulas";

export type Writer = {
  cellFormat: CellFormat;
  ownFormulas: OwnFormulas;
};

export type Target = Writer & {
  call: ExcelCall;
  sheetUrl: string;
  sheetName: string;
  headerRow: number;
  unknownColumns: UnknownColumns;
};

export type Match = { by: "column"; column: string } | { by: "rowNumber" };

type Written = Cell | null;

const maxWriteCells = 50_000;
const maxRowCells = 1_000_000;

function assertRowCells(rows: number, columns: number) {
  if (rows * columns > maxRowCells) {
    throw new Error("That is too many cells to write at once. Send fewer rows at a time.");
  }
}

// Excel runs a value that starts like a formula, and a formula can pull in data from elsewhere.
// Only formulas written in the node itself are kept, so data cannot bring its own.
export function writtenCellOf(writer: Writer, value: JsonValue | undefined): Cell {
  const cell = cellOf(value);
  return writer.cellFormat === "user_entered" ? enteredCellOf(cell, writer.ownFormulas) : cell;
}

export async function writeBlock(
  target: Pick<Target, "call" | "sheetUrl">,
  column: number,
  row: number,
  values: Written[][],
) {
  const width = values.reduce((widest, cells) => Math.max(widest, cells.length), 1);
  const perWrite = Math.max(1, Math.floor(maxWriteCells / width));
  for (let start = 0; start < values.length; start += perWrite) {
    const rows = values
      .slice(start, start + perWrite)
      .map((cells) => [
        ...cells,
        ...Array.from({ length: width - cells.length }, (): Written => null),
      ]);
    await callExcel(target.call, {
      method: "PATCH",
      url: rangeUrlOf(target.sheetUrl, blockAddressOf(column, row + start, width, rows.length)),
      json: { values: rows },
    });
  }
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
        `Row ${target.headerRow} of ${target.sheetName} is empty, so no column matches. Add column names to the header row, or let the node add new columns.`,
      );
    }
    return { headers, added: [] };
  }
  if (target.unknownColumns === "error") {
    throw new Error(
      `${target.sheetName} has no column called ${missing.join(", ")}. The header row has: ${headers.filter(Boolean).join(", ") || "nothing"}.`,
    );
  }
  while (headers.length > 0 && !headers[headers.length - 1]) headers.pop();
  if (headers.length + missing.length > maxColumns) {
    throw new Error(
      `A worksheet has at most ${maxColumns} columns, so the new ones were not added.`,
    );
  }
  return { headers: [...headers, ...missing], added: missing };
}

async function prepare(target: Target, rows: JsonRecord[], table: Table) {
  const { headers, added } = headersFor(target, table, rows);
  if (added.length > 0) {
    await writeBlock(target, headers.length - added.length, target.headerRow, [added]);
  }
  return headers;
}

function writableRowOf(headers: string[], row: JsonRecord, byRowNumber: boolean): JsonRecord {
  if (!headers.includes(rowNumberKey)) return row;
  const { [rowNumberKey]: _, [rowNumberColumnKey]: own, ...rest } = row;
  if (own !== undefined) return { ...rest, [rowNumberKey]: own };
  return byRowNumber ? rest : row;
}

function mergedRowOf(headers: string[], cells: JsonValue[], row: JsonRecord, rowNumber: number) {
  const merged = headers.map((header, index) =>
    header && Object.hasOwn(row, header) ? cellOf(row[header]) : (cells[index] ?? ""),
  );
  return rowObjectOf(headers, merged, rowNumber);
}

async function appendRows(target: Target, headers: string[], rows: JsonRecord[], lastRow: number) {
  if (rows.length === 0) return [];
  if (!headers.some(Boolean)) {
    throw new Error(
      `Row ${target.headerRow} of ${target.sheetName} is empty, so there are no columns to write to.`,
    );
  }
  assertRowCells(rows.length, headers.length);
  const first = Math.max(lastRow, target.headerRow) + 1;
  if (first + rows.length - 1 > maxRows) {
    throw new Error(`${target.sheetName} has no room for more rows.`);
  }
  const values = rows.map((row) =>
    headers.map((header) => (header ? writtenCellOf(target, valueIn(row, header)) : null)),
  );
  await writeBlock(target, 0, first, values);
  return rows.map((row, index) => mergedRowOf(headers, [], row, first + index));
}

export async function appendTo(target: Target, rows: JsonRecord[]) {
  const table = tableOf(
    await readUsed(target.call, target.sheetUrl, ["text"]),
    "text",
    target.headerRow,
  );
  const writable = rows.map((row) => writableRowOf(table.headers, row, false));
  const headers = await prepare(target, writable, table);
  return appendRows(target, headers, writable, table.lastRow);
}

function rowsByValueOf(table: Table, stored: Table, column: number) {
  const byValue = new Map<string, Table["rows"]>();
  table.rows.forEach((row, index) => {
    const shown = textIn(row.cells[column]);
    const raw = textIn(stored.rows[index]?.cells[column]);
    for (const value of new Set([shown, raw])) {
      if (!value) continue;
      const found = byValue.get(value);
      if (found) found.push(row);
      else byValue.set(value, [row]);
    }
  });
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
    if (!Number.isInteger(number) || number <= target.headerRow || number > maxRows) {
      throw new Error(
        `Each row needs a rowNumber below the header row (row ${target.headerRow}) to match on.`,
      );
    }
    const found = table.rows.find((item) => item.rowNumber === number);
    return [found ?? { rowNumber: number, cells: [] }];
  }
  if (!Object.hasOwn(row, match.column)) {
    throw new Error(`Each row needs a value for ${match.column}, the column to match on.`);
  }
  const value = valueIn(row, match.column);
  return isBlank(value) ? [] : (rowsByValue.get(textIn(value)) ?? []);
}

// A null cell is left as it is, so the rows between two changed rows can ride along in one request.
async function writeChanges(target: Target, changes: Map<number, Written[]>, width: number) {
  const numbers = [...changes.keys()].sort((a, b) => a - b);
  const perBlock = Math.max(1, Math.floor(maxWriteCells / Math.max(width, 1)));
  let start = 0;
  while (start < numbers.length) {
    const first = numbers[start]!;
    let end = start;
    while (end + 1 < numbers.length && numbers[end + 1]! - first < perBlock) end++;
    const last = numbers[end]!;
    const values = Array.from(
      { length: last - first + 1 },
      (_, offset) =>
        changes.get(first + offset) ?? Array.from({ length: width }, (): Written => null),
    );
    await writeBlock(target, 0, first, values);
    start = end + 1;
  }
}

export async function updateIn(
  target: Target,
  rows: JsonRecord[],
  match: Match,
  appendMissing: boolean,
) {
  const used = await readUsed(target.call, target.sheetUrl, ["text", "values"]);
  const table = tableOf(used, "text", target.headerRow);
  if (match.by === "column" && !table.headers.includes(match.column)) {
    throw new Error(`${target.sheetName} has no column called ${match.column} to match on.`);
  }
  const byRowNumber = match.by === "rowNumber";
  const given = rows.map((row) => ({
    row,
    writable: writableRowOf(table.headers, row, byRowNumber),
  }));
  const headers = await prepare(
    target,
    given.map((item) => item.writable),
    table,
  );
  const columns = new Map<string, number>();
  headers.forEach((header, index) => {
    if (header && !columns.has(header)) columns.set(header, index);
  });
  const rowsByValue: Map<string, Table["rows"]> =
    match.by === "column"
      ? rowsByValueOf(
          table,
          tableOf(used, "values", target.headerRow),
          columns.get(match.column) ?? -1,
        )
      : new Map();
  const changes = new Map<number, Written[]>();
  const updated: JsonRecord[] = [];
  const missing: JsonRecord[] = [];
  for (const { row, writable } of given) {
    const found = targetsOf(target, table, rowsByValue, byRowNumber ? row : writable, match);
    if (found.length === 0) {
      missing.push(writable);
      continue;
    }
    for (const item of found) {
      assertRowCells(updated.length + 1, headers.length);
      const cells =
        changes.get(item.rowNumber) ?? Array.from({ length: headers.length }, (): Written => null);
      for (const [key, value] of Object.entries(writable)) {
        const column = columns.get(key);
        if (column !== undefined) cells[column] = writtenCellOf(target, value);
      }
      changes.set(item.rowNumber, cells);
      updated.push(mergedRowOf(headers, item.cells, writable, item.rowNumber));
    }
  }
  await writeChanges(target, changes, headers.length);
  const appended = appendMissing ? await appendRows(target, headers, missing, table.lastRow) : [];
  return { updated, appended, unmatched: appendMissing ? 0 : missing.length };
}
