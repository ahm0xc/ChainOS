import { z } from "zod";

import type { Evaluate } from "../../expressions.ts";
import type { GraphNode, JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec } from "../contract.ts";
import { googleHttpAuth } from "../google/api.ts";
import { accountOf, googleAuthorizeUrl, googleTokenUrl, isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import { callSheets } from "./api.ts";
import type { SheetsCall } from "./api.ts";
import {
  appendOutput,
  clearOutput,
  deleteOutput,
  getRowsOutput,
  rowOutput,
  sheetOutput,
  spreadsheetOutput,
  updateOutput,
  upsertOutput,
} from "./outputs.ts";
import { sheetsSamples } from "./samples.ts";
import {
  a1RowRangeOf,
  columnIndexOf,
  columnLetterOf,
  isBlank,
  matches,
  openSheet,
  ownFormulasIn,
  quotedTitleOf,
  readTable,
  rowObjectOf,
  rowsInput,
  spreadsheetOf,
  spreadsheetRefOf,
  textIn,
  valuesPath,
  wholeNumberOf,
} from "./sheet.ts";
import type { SheetInfo, Spreadsheet } from "./sheet.ts";
import { pollChangedRows, pollRows } from "./triggers.ts";
import { appendTo, updateIn } from "./write.ts";
import type { Target } from "./write.ts";

const defaultScope = "https://www.googleapis.com/auth/spreadsheets";
const readScope = "spreadsheets.readonly";
const writeScope = "spreadsheets";
const maxSheets = 50;

const intervals = ["1", "5", "15", "30", "60"] as const;

const pairSchema = z.object({ key: z.json(), value: z.json() });

const spreadsheetFields = {
  spreadsheetId: z.json().default(""),
  sheet: z.json().default(""),
};

const headerRowSchema = { headerRow: z.json().default("1") };

const rowFields = {
  ...spreadsheetFields,
  ...headerRowSchema,
  mapping: z.enum(["columns", "json"]).default("columns"),
  columns: z.array(pairSchema).default([]),
  data: z.json().default(""),
  unknownColumns: z.enum(["add", "ignore", "error"]).default("add"),
  cellFormat: z.enum(["user_entered", "formulas", "raw"]).default("user_entered"),
};

const spreadsheetField: FieldSpec = {
  kind: "text",
  name: "spreadsheetId",
  label: "Spreadsheet",
  placeholder: "https://docs.google.com/spreadsheets/d/…/edit",
  help: "The link or the ID of the spreadsheet.",
};

const sheetField: FieldSpec = {
  kind: "text",
  name: "sheet",
  label: "Sheet",
  placeholder: "Sheet1",
  help: "The name of the tab. Leave empty for the tab in the link, or the first tab.",
};

const headerRowField: FieldSpec = {
  kind: "text",
  name: "headerRow",
  label: "Header row",
  placeholder: "1",
  help: "The row that holds the column names. Data starts on the row below it.",
};

const mappingField: FieldSpec = {
  kind: "select",
  name: "mapping",
  label: "Values",
  options: [
    { value: "columns", label: "Set each column" },
    { value: "json", label: "From JSON" },
  ],
  help: "From JSON takes an object, or a list of objects for several rows, whose keys are column names.",
};

const columnsField: FieldSpec = {
  kind: "pairs",
  name: "columns",
  label: "Columns",
  keyPlaceholder: "Email",
  valuePlaceholder: "{{ trigger.body.email }}",
  help: "The column name from the header row, and the value to put in it.",
  showWhen: { field: "mapping", equals: ["columns"] },
};

const dataField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "data",
  label: "Row data",
  placeholder: '{{ trigger.body.rows }}  or  { "Name": "Ada", "Email": "ada@example.com" }',
  showWhen: { field: "mapping", equals: ["json"] },
};

const unknownColumnsField: FieldSpec = {
  kind: "select",
  name: "unknownColumns",
  label: "Columns not in the sheet",
  options: [
    { value: "add", label: "Add them as new columns" },
    { value: "ignore", label: "Leave them out" },
    { value: "error", label: "Stop with an error" },
  ],
};

const cellFormatField: FieldSpec = {
  kind: "select",
  name: "cellFormat",
  label: "Cell format",
  options: [
    { value: "user_entered", label: "As if typed in Sheets" },
    { value: "formulas", label: "As if typed, formulas from data too" },
    { value: "raw", label: "Exactly as given" },
  ],
  help: "As if typed turns 3.5 into a number, 2026-01-31 into a date and a formula written here, such as =SUM(A:A), into a formula. A formula that comes from data is kept as text unless you allow it, because it could send the contents of the sheet elsewhere. So a value put into your formula has to be a number, or sit inside quotes without quotes of its own. Exactly as given stores everything as it is.",
};

const matchByField: FieldSpec = {
  kind: "select",
  name: "matchBy",
  label: "Find rows by",
  options: [
    { value: "column", label: "A column value" },
    { value: "rowNumber", label: "Row number" },
  ],
  help: "Row number reads rowNumber from the values, as Get Rows returns it.",
};

const matchColumnField: FieldSpec = {
  kind: "text",
  name: "matchColumn",
  label: "Column to match on",
  placeholder: "Email",
  help: "Rows whose value in this column equals the value you give for it are updated.",
  showWhen: { field: "matchBy", equals: ["column"] },
};

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Check every",
  options: intervals.map((value) => ({
    value,
    label: value === "1" ? "1 minute" : `${value} minutes`,
  })),
};

const rowDocs =
  "Each row is an object keyed by the column names of the header row, plus rowNumber, the row it is on in the sheet. A column of your own called rowNumber is returned as rowNumber_column.";

type CallContext = Omit<SheetsCall, "scope">;

function callOf(context: CallContext, scope: string): SheetsCall {
  return { http: context.http, installed: context.installed, signal: context.signal, scope };
}

function headerRowOf(value: JsonValue) {
  return wholeNumberOf(value, "Header row", { fallback: 1 });
}

function sheetSummaryOf(spreadsheet: Spreadsheet, sheet: SheetInfo) {
  return {
    spreadsheetId: spreadsheet.spreadsheetId,
    sheetId: sheet.sheetId,
    title: sheet.title,
    index: sheet.index,
    url: `https://docs.google.com/spreadsheets/d/${spreadsheet.spreadsheetId}/edit#gid=${sheet.sheetId}`,
  };
}

function spreadsheetValidation(config: Record<string, JsonValue>) {
  return isBlank(config.spreadsheetId) ? "Enter a spreadsheet." : null;
}

async function watchedRowsOf(
  context: CallContext,
  config: { spreadsheetId: JsonValue; sheet: JsonValue; headerRow: JsonValue },
  { withFormulas = false } = {},
) {
  const call = callOf(context, readScope);
  const { spreadsheet, sheet } = await openSheet(call, config);
  const headerRow = headerRowOf(config.headerRow);
  const [table, formulas] = await Promise.all([
    readTable(call, spreadsheet.spreadsheetId, sheet, headerRow),
    withFormulas
      ? readTable(call, spreadsheet.spreadsheetId, sheet, headerRow, { render: "formula" })
      : null,
  ]);
  return {
    sheet,
    headers: table.headers,
    entries: table.rows.map((row, index) => ({
      position: row.rowNumber,
      row: rowObjectOf(table.headers, row.cells, row.rowNumber),
      isBlank: row.cells.every((cell) => textIn(cell) === ""),
      ...(formulas
        ? {
            compared: rowObjectOf(table.headers, formulas.rows[index]?.cells ?? [], row.rowNumber),
          }
        : {}),
    })),
  };
}

function rowsValidation(config: Record<string, JsonValue>) {
  if (isBlank(config.spreadsheetId)) return "Enter a spreadsheet.";
  if (config.mapping === "json") return isBlank(config.data) ? "Enter the row data." : null;
  const columns = Array.isArray(config.columns) ? config.columns : [];
  return columns.some((pair) => isRecord(pair) && !isBlank(pair.key))
    ? null
    : "Add at least one column.";
}

function listOf(value: JsonValue) {
  return textIn(value)
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter(Boolean);
}

function sheetNamesOf(value: JsonValue) {
  const names = listOf(value);
  if (names.length > maxSheets) throw new Error(`Add at most ${maxSheets} sheets.`);
  return names;
}

async function targetOf(
  context: CallContext & { node: GraphNode; evaluate: Evaluate },
  config: z.output<z.ZodObject<typeof rowFields>>,
): Promise<Target> {
  const call = callOf(context, writeScope);
  const { spreadsheet, sheet } = await openSheet(call, config);
  return {
    call,
    spreadsheetId: spreadsheet.spreadsheetId,
    sheet,
    headerRow: headerRowOf(config.headerRow),
    unknownColumns: config.unknownColumns,
    cellFormat: config.cellFormat,
    ownFormulas:
      config.cellFormat === "user_entered"
        ? await ownFormulasIn(context.node.config, config.mapping, context.evaluate)
        : () => false,
  };
}

export const sheetsPlugin = definePlugin({
  id: "sheets",
  name: "Google Sheets",
  description: "Read, add, update and clear rows in Google Sheets spreadsheets.",
  icon: "GoogleSheetsLogo",
  hosts: ["sheets.googleapis.com", "oauth2.googleapis.com", "openidconnect.googleapis.com"],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "Google Sheets account",
      description: "Read, add, update and clear rows in the spreadsheets of one Google account.",
      setupGuide: "/plugins/google-sheets/#set-up",
      setup: googleSetup({ name: "Google Sheets API", id: "sheets.googleapis.com" }),
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "1234567890-abc.apps.googleusercontent.com",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        apiName: "Google Sheets API",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [defaultScope],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_row: {
      kind: "poll",
      label: "New Row",
      description: "Start the workflow when a row is added to the end of a sheet.",
      keyPrefix: "sheets_new_row",
      install: "account",
      docs: {
        result: `The new row. ${rowDocs} Only rows added below the last row are noticed, and rows added while the workflow is off are skipped.`,
      },
      output: rowOutput,
      sample: sheetsSamples.new_row,
      config: z.object({
        ...spreadsheetFields,
        ...headerRowSchema,
        interval: z.enum(intervals).default("5"),
      }),
      fields: [spreadsheetField, sheetField, headerRowField, intervalField],
      validate: spreadsheetValidation,
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) => {
        const { entries } = await watchedRowsOf(context, context.config);
        return pollRows(context.state, entries, context.limit);
      },
    },
    new_or_updated_row: {
      kind: "poll",
      label: "New or Updated Row",
      description:
        "Start the workflow when a row is added to a sheet or one of its values changes.",
      keyPrefix: "sheets_row_changed",
      install: "account",
      docs: {
        result: `The row as it is now. ${rowDocs} It starts for a row added anywhere in the sheet and for a row that was edited, and not for rows that only moved or whose formulas show a new result. Changes made while the workflow is off are skipped.`,
      },
      output: rowOutput,
      sample: sheetsSamples.new_or_updated_row,
      config: z.object({
        ...spreadsheetFields,
        ...headerRowSchema,
        columns: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        spreadsheetField,
        sheetField,
        {
          kind: "text",
          name: "columns",
          label: "Columns to watch",
          placeholder: "Status, Amount",
          help: "Optional. Column names, separated by commas. An existing row then only starts the workflow when one of these columns changes. Leave empty to watch every column.",
        },
        headerRowField,
        intervalField,
      ],
      validate: spreadsheetValidation,
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) => {
        // Rows are compared by their formulas and not by what the formulas show, so a cell such
        // as =NOW() or =TODAY()-A2 does not make its row look edited on its own.
        const { sheet, headers, entries } = await watchedRowsOf(context, context.config, {
          withFormulas: true,
        });
        const columns = listOf(context.config.columns);
        const unknown = columns.find((column) => !headers.includes(column));
        if (unknown) {
          throw new Error(
            `${sheet.title} has no column called ${unknown}. The header row has: ${headers.filter(Boolean).join(", ") || "nothing"}.`,
          );
        }
        return pollChangedRows(context.state, entries, {
          headers,
          watch: columns,
          limit: context.limit,
        });
      },
    },
  },
  actions: {
    get_rows: {
      label: "Get Rows",
      description: "Read the rows of a sheet, all of them or the ones that match a filter.",
      keyPrefix: "sheets_get",
      install: "account",
      docs: { result: `{ rows, count }. ${rowDocs}` },
      output: getRowsOutput,
      sample: sheetsSamples.get_rows,
      config: z.object({
        ...spreadsheetFields,
        ...headerRowSchema,
        filters: z.array(pairSchema).default([]),
        combine: z.enum(["all", "any"]).default("all"),
        returnAll: z.enum(["all", "first"]).default("all"),
        render: z.enum(["formatted", "unformatted", "formula"]).default("formatted"),
      }),
      fields: [
        spreadsheetField,
        sheetField,
        {
          kind: "pairs",
          name: "filters",
          label: "Filters",
          keyPlaceholder: "Status",
          valuePlaceholder: "Paid",
          help: "Optional. Keep only rows whose value in the column equals the value given. Leave empty for every row.",
        },
        {
          kind: "select",
          name: "combine",
          label: "Rows must match",
          options: [
            { value: "all", label: "Every filter" },
            { value: "any", label: "Any filter" },
          ],
        },
        {
          kind: "select",
          name: "returnAll",
          label: "Return",
          options: [
            { value: "all", label: "All matching rows" },
            { value: "first", label: "The first matching row" },
          ],
        },
        {
          kind: "select",
          name: "render",
          label: "Values as",
          options: [
            { value: "formatted", label: "Shown in the sheet" },
            { value: "unformatted", label: "Unformatted numbers" },
            { value: "formula", label: "Formulas" },
          ],
          help: "Shown in the sheet gives text such as $1,200.00. Unformatted gives the number 1200.",
        },
        headerRowField,
      ],
      validate: (config) => (isBlank(config.spreadsheetId) ? "Enter a spreadsheet." : null),
      run: async (context) => {
        const { config } = context;
        const call = callOf(context, readScope);
        const { spreadsheet, sheet } = await openSheet(call, config);
        const table = await readTable(
          call,
          spreadsheet.spreadsheetId,
          sheet,
          headerRowOf(config.headerRow),
          { render: config.render },
        );
        const filters = config.filters
          .map((pair) => ({ column: textIn(pair.key), value: pair.value }))
          .filter((filter) => filter.column);
        const indexes = filters.map((filter) => {
          const index = table.headers.indexOf(filter.column);
          if (index === -1) {
            throw new Error(
              `${sheet.title} has no column called ${filter.column}. The header row has: ${table.headers.filter(Boolean).join(", ") || "nothing"}.`,
            );
          }
          return index;
        });
        const kept = table.rows.filter((row) => {
          if (row.cells.every((cell) => textIn(cell) === "")) return false;
          if (filters.length === 0) return true;
          const results = filters.map((filter, position) =>
            matches(row.cells[indexes[position]!], filter.value),
          );
          return config.combine === "all" ? results.every(Boolean) : results.some(Boolean);
        });
        const picked = config.returnAll === "first" ? kept.slice(0, 1) : kept;
        const rows = picked.map((row) => rowObjectOf(table.headers, row.cells, row.rowNumber));
        return { output: { rows, count: rows.length } };
      },
    },
    append_row: {
      label: "Append Row",
      description: "Add one or more rows to the end of a sheet.",
      keyPrefix: "sheets_append",
      install: "account",
      docs: { result: `{ rows, count } of the rows added. ${rowDocs}` },
      output: appendOutput,
      sample: sheetsSamples.append_row,
      config: z.object(rowFields),
      fields: [
        spreadsheetField,
        sheetField,
        mappingField,
        columnsField,
        dataField,
        unknownColumnsField,
        cellFormatField,
        headerRowField,
      ],
      validate: rowsValidation,
      run: async (context) => {
        const rows = rowsInput(context.config);
        const appended = await appendTo(await targetOf(context, context.config), rows);
        return { output: { rows: appended, count: appended.length } };
      },
    },
    update_row: {
      label: "Update Row",
      description: "Change the values of the rows that match a column value or a row number.",
      keyPrefix: "sheets_update",
      install: "account",
      docs: {
        result: `{ rows, count, unmatched }. rows are the updated rows with their new values, and unmatched counts the given rows that found no row to update. ${rowDocs}`,
      },
      output: updateOutput,
      sample: sheetsSamples.update_row,
      config: z.object({
        ...rowFields,
        matchBy: z.enum(["column", "rowNumber"]).default("column"),
        matchColumn: z.json().default(""),
      }),
      fields: [
        spreadsheetField,
        sheetField,
        matchByField,
        matchColumnField,
        mappingField,
        columnsField,
        dataField,
        unknownColumnsField,
        cellFormatField,
        headerRowField,
      ],
      validate: (config) =>
        rowsValidation(config) ??
        (config.matchBy !== "rowNumber" && isBlank(config.matchColumn)
          ? "Enter the column to match on."
          : null),
      run: async (context) => {
        const { config } = context;
        const rows = rowsInput(config);
        const match =
          config.matchBy === "rowNumber"
            ? ({ by: "rowNumber" } as const)
            : ({ by: "column", column: textIn(config.matchColumn) } as const);
        const result = await updateIn(await targetOf(context, config), rows, match, false);
        return {
          output: {
            rows: result.updated,
            count: result.updated.length,
            unmatched: result.unmatched,
          },
        };
      },
    },
    append_or_update_row: {
      label: "Append or Update Row",
      description: "Update the rows that match a column value, or add a new row when none match.",
      keyPrefix: "sheets_upsert",
      install: "account",
      docs: {
        result: `{ rows, count, updated, appended }. rows holds the updated rows, then the added ones, and updated and appended count each. ${rowDocs}`,
      },
      output: upsertOutput,
      sample: sheetsSamples.append_or_update_row,
      config: z.object({ ...rowFields, matchColumn: z.json().default("") }),
      fields: [
        spreadsheetField,
        sheetField,
        {
          kind: "text",
          name: "matchColumn",
          label: "Column to match on",
          placeholder: "Email",
          help: "Rows whose value in this column equals the value you give for it are updated. A new row is added when none match.",
        },
        mappingField,
        columnsField,
        dataField,
        unknownColumnsField,
        cellFormatField,
        headerRowField,
      ],
      validate: (config) =>
        rowsValidation(config) ??
        (isBlank(config.matchColumn) ? "Enter the column to match on." : null),
      run: async (context) => {
        const { config } = context;
        const rows = rowsInput(config);
        const column = textIn(config.matchColumn);
        const result = await updateIn(
          await targetOf(context, config),
          rows,
          { by: "column", column },
          true,
        );
        const all: JsonRecord[] = [...result.updated, ...result.appended];
        return {
          output: {
            rows: all,
            count: all.length,
            updated: result.updated.length,
            appended: result.appended.length,
          },
        };
      },
    },
    clear: {
      label: "Clear",
      description: "Empty the values of a whole sheet, some rows or columns, or a range.",
      keyPrefix: "sheets_clear",
      install: "account",
      docs: {
        result:
          "{ spreadsheetId, sheet, clearedRange }. Only values are cleared; formatting stays.",
      },
      output: clearOutput,
      sample: sheetsSamples.clear,
      config: z.object({
        ...spreadsheetFields,
        ...headerRowSchema,
        target: z.enum(["data", "sheet", "rows", "columns", "range"]).default("data"),
        start: z.json().default(""),
        count: z.json().default("1"),
        range: z.json().default(""),
      }),
      fields: [
        spreadsheetField,
        sheetField,
        {
          kind: "select",
          name: "target",
          label: "Clear",
          options: [
            { value: "data", label: "Everything below the header row" },
            { value: "sheet", label: "The whole sheet" },
            { value: "rows", label: "Some rows" },
            { value: "columns", label: "Some columns" },
            { value: "range", label: "A range" },
          ],
        },
        {
          ...headerRowField,
          help: "The row that holds the column names. It is kept, and everything below it is cleared.",
          showWhen: { field: "target", equals: ["data"] },
        },
        {
          kind: "text",
          name: "start",
          label: "Start at",
          placeholder: "2",
          help: "The first row number, or the first column letter such as C.",
          showWhen: { field: "target", equals: ["rows", "columns"] },
        },
        {
          kind: "text",
          name: "count",
          label: "How many",
          placeholder: "1",
          showWhen: { field: "target", equals: ["rows", "columns"] },
        },
        {
          kind: "text",
          name: "range",
          label: "Range",
          placeholder: "A2:D50",
          help: "In A1 notation. The sheet above is used unless the range names one, as in Sheet2!A1:B9.",
          showWhen: { field: "target", equals: ["range"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.spreadsheetId)) return "Enter a spreadsheet.";
        if ((config.target === "rows" || config.target === "columns") && isBlank(config.start)) {
          return config.target === "rows" ? "Enter the first row." : "Enter the first column.";
        }
        return config.target === "range" && isBlank(config.range) ? "Enter a range." : null;
      },
      run: async (context) => {
        const { config } = context;
        const call = callOf(context, writeScope);
        const { spreadsheet, sheet } = await openSheet(call, config);
        const title = quotedTitleOf(sheet.title);
        const count = () =>
          wholeNumberOf(config.count, "How many", { fallback: 1, max: 10_000_000 });
        let range = title;
        if (config.target === "data") {
          const headerRow = headerRowOf(config.headerRow);
          range = a1RowRangeOf(sheet, headerRow + 1, Math.max(sheet.rowCount, headerRow + 1));
        } else if (config.target === "rows") {
          const start = wholeNumberOf(config.start, "Start at", {});
          range = a1RowRangeOf(sheet, start, start + count() - 1);
        } else if (config.target === "columns") {
          const start = columnIndexOf(config.start, "Start at");
          range = `${title}!${columnLetterOf(start)}:${columnLetterOf(start + count() - 1)}`;
        } else if (config.target === "range") {
          const given = textIn(config.range);
          range = given.includes("!") ? given : `${title}!${given}`;
        }
        const cleared = await callSheets({
          ...call,
          request: {
            method: "POST",
            path: valuesPath(spreadsheet.spreadsheetId, range, ":clear"),
            json: {},
          },
        });
        const clearedRange =
          isRecord(cleared) && typeof cleared.clearedRange === "string"
            ? cleared.clearedRange
            : range;
        return {
          output: { spreadsheetId: spreadsheet.spreadsheetId, sheet: sheet.title, clearedRange },
        };
      },
    },
    delete_rows_or_columns: {
      label: "Delete Rows or Columns",
      description: "Remove rows or columns from a sheet. The cells below or to the right move up.",
      keyPrefix: "sheets_delete",
      install: "account",
      docs: {
        result:
          "{ spreadsheetId, sheet, dimension, start, count }. The rows or columns are removed for good; use the spreadsheet's version history to get them back.",
      },
      output: deleteOutput,
      sample: sheetsSamples.delete_rows_or_columns,
      config: z.object({
        ...spreadsheetFields,
        dimension: z.enum(["rows", "columns"]).default("rows"),
        start: z.json().default(""),
        count: z.json().default("1"),
      }),
      fields: [
        spreadsheetField,
        sheetField,
        {
          kind: "select",
          name: "dimension",
          label: "Delete",
          options: [
            { value: "rows", label: "Rows" },
            { value: "columns", label: "Columns" },
          ],
        },
        {
          kind: "text",
          name: "start",
          label: "Start at",
          placeholder: "{{ nodes.sheets_get_1.rows[0].rowNumber }}",
          help: "The first row number, or the first column letter such as C.",
        },
        { kind: "text", name: "count", label: "How many", placeholder: "1" },
      ],
      validate: (config) => {
        if (isBlank(config.spreadsheetId)) return "Enter a spreadsheet.";
        return isBlank(config.start) ? "Enter where to start." : null;
      },
      run: async (context) => {
        const { config } = context;
        const call = callOf(context, writeScope);
        const { spreadsheet, sheet } = await openSheet(call, config);
        const isRows = config.dimension === "rows";
        const size = isRows ? sheet.rowCount : sheet.columnCount;
        const startIndex = isRows
          ? wholeNumberOf(config.start, "Start at", { max: size }) - 1
          : columnIndexOf(config.start, "Start at");
        if (startIndex >= size) {
          throw new Error(`${sheet.title} has only ${size} ${config.dimension}.`);
        }
        const count = wholeNumberOf(config.count, "How many", { fallback: 1 });
        const endIndex = Math.min(startIndex + count, size);
        await callSheets({
          ...call,
          request: {
            method: "POST",
            path: `/${spreadsheet.spreadsheetId}:batchUpdate`,
            json: {
              requests: [
                {
                  deleteDimension: {
                    range: {
                      sheetId: sheet.sheetId,
                      dimension: isRows ? "ROWS" : "COLUMNS",
                      startIndex,
                      endIndex,
                    },
                  },
                },
              ],
            },
          },
        });
        return {
          output: {
            spreadsheetId: spreadsheet.spreadsheetId,
            sheet: sheet.title,
            dimension: config.dimension,
            start: isRows ? startIndex + 1 : columnLetterOf(startIndex),
            count: endIndex - startIndex,
          },
        };
      },
    },
    create_sheet: {
      label: "Create Sheet",
      description: "Add a new tab to a spreadsheet.",
      keyPrefix: "sheets_tab",
      install: "account",
      docs: { result: "{ spreadsheetId, sheetId, title, index, url } of the new tab." },
      output: sheetOutput,
      sample: sheetsSamples.create_sheet,
      config: z.object({
        spreadsheetId: z.json().default(""),
        title: z.json().default(""),
        headers: z.json().default(""),
        hidden: z.enum(["no", "yes"]).default("no"),
      }),
      fields: [
        spreadsheetField,
        {
          kind: "text",
          name: "title",
          label: "Name",
          placeholder: "Orders {{ trigger.body.month }}",
        },
        {
          kind: "text",
          name: "headers",
          label: "Column names",
          placeholder: "Name, Email, Plan",
          help: "Optional. Written to the first row, separated by commas.",
        },
        {
          kind: "select",
          name: "hidden",
          label: "Visibility",
          options: [
            { value: "no", label: "Shown" },
            { value: "yes", label: "Hidden" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.spreadsheetId)) return "Enter a spreadsheet.";
        return isBlank(config.title) ? "Enter a name for the sheet." : null;
      },
      run: async (context) => {
        const { config } = context;
        const call = callOf(context, writeScope);
        const { id } = spreadsheetRefOf(config.spreadsheetId);
        const title = textIn(config.title);
        const created = await callSheets({
          ...call,
          request: {
            method: "POST",
            path: `/${id}:batchUpdate`,
            json: {
              requests: [{ addSheet: { properties: { title, hidden: config.hidden === "yes" } } }],
            },
          },
        });
        const reply =
          isRecord(created) && Array.isArray(created.replies) ? created.replies[0] : null;
        const added = isRecord(reply) && isRecord(reply.addSheet) ? reply.addSheet : {};
        const spreadsheet = spreadsheetOf({ spreadsheetId: id, sheets: [added] });
        const sheet = spreadsheet.sheets[0];
        if (!sheet) throw new Error("Google Sheets did not return the new sheet.");
        const headers = listOf(config.headers);
        if (headers.length > 0) {
          await callSheets({
            ...call,
            request: {
              method: "PUT",
              path: valuesPath(id, `${quotedTitleOf(sheet.title)}!A1`),
              query: { valueInputOption: "RAW" },
              json: { values: [headers] },
            },
          });
        }
        return { output: sheetSummaryOf(spreadsheet, sheet) };
      },
    },
    create_spreadsheet: {
      label: "Create Spreadsheet",
      description: "Create a new spreadsheet in My Drive.",
      keyPrefix: "sheets_create",
      install: "account",
      docs: {
        result:
          "{ spreadsheetId, title, url, sheets } where each sheet is { sheetId, title, index }.",
      },
      output: spreadsheetOutput,
      sample: sheetsSamples.create_spreadsheet,
      config: z.object({ title: z.json().default(""), sheets: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "title",
          label: "Title",
          placeholder: "Sales report {{ trigger.body.month }}",
        },
        {
          kind: "text",
          name: "sheets",
          label: "Sheets",
          placeholder: "Orders, Customers",
          help: "Optional. The names of the tabs, separated by commas. One tab called Sheet1 is made when empty.",
        },
      ],
      validate: (config) => (isBlank(config.title) ? "Enter a title." : null),
      run: async (context) => {
        const { config } = context;
        const names = sheetNamesOf(config.sheets);
        const created = spreadsheetOf(
          await callSheets({
            ...callOf(context, writeScope),
            request: {
              method: "POST",
              json: {
                properties: { title: textIn(config.title) },
                ...(names.length > 0
                  ? { sheets: names.map((title) => ({ properties: { title } })) }
                  : {}),
              },
            },
          }),
        );
        return {
          output: {
            spreadsheetId: created.spreadsheetId,
            title: created.title,
            url: created.url,
            sheets: created.sheets.map(({ sheetId, title, index }) => ({ sheetId, title, index })),
          },
        };
      },
    },
  },
});
