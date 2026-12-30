import { z } from "zod";

import type { Evaluate } from "../../expressions.ts";
import type { GraphNode, JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec } from "../contract.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { microsoftHttpAuth } from "../outlook/api.ts";
import { accountOf, graphRoot, microsoftAuthorizeUrl, microsoftTokenUrl } from "../outlook/api.ts";
import { microsoftSetup } from "../outlook/setup.ts";
import {
  columnIndexOf,
  columnLetterOf,
  isBlank,
  matches,
  ownFormulasIn,
  rowObjectOf,
  rowsInput,
  textIn,
  valueIn,
  wholeNumberOf,
} from "../sheets/sheet.ts";
import type { OwnFormulas } from "../sheets/sheet.ts";
import { pollRows } from "../sheets/triggers.ts";
import { callExcel, filesScope, listIn } from "./api.ts";
import type { ExcelCall } from "./api.ts";
import {
  addTableRowOutput,
  appendOutput,
  clearOutput,
  deleteOutput,
  getRowsOutput,
  newRowOutput,
  newTableRowOutput,
  rangeOutput,
  tableOutput,
  tableRowsOutput,
  tablesOutput,
  updateOutput,
  updateRangeOutput,
  upsertOutput,
  workbooksOutput,
  worksheetOutput,
  worksheetsOutput,
} from "./outputs.ts";
import { excelSamples } from "./samples.ts";
import {
  blockAddressOf,
  cellFields,
  cellRefOf,
  isBlankRow,
  loadWorksheets,
  maxColumns,
  maxRows,
  openWorksheet,
  rangeUrlOf,
  readExcelTable,
  readUsed,
  splitRange,
  tableHeadersOf,
  tableOf,
  tableUrlOf,
  usedOf,
  workbookUrlOf,
  worksheetIn,
  worksheetNameOf,
  worksheetOf,
  worksheetUrlOf,
} from "./workbook.ts";
import { appendTo, updateIn, writeBlock, writtenCellOf } from "./write.ts";
import type { Target, Writer } from "./write.ts";

const maxWorkbooks = 200;
const defaultWorkbooks = 50;
const searchPageSize = 200;
const maxSearchPages = 5;
const maxHeaders = 500;
const maxRangeCells = 1_000_000;
const workbookSelect = "id,name,webUrl,size,lastModifiedDateTime,parentReference";
const tableSelect = "id,name,showHeaders,showTotals,style";

const intervals = ["1", "5", "15", "30", "60"] as const;

const pairSchema = z.object({ key: z.json(), value: z.json() });

const worksheetFields = {
  workbook: z.json().default(""),
  sheet: z.json().default(""),
};

const headerRowSchema = { headerRow: z.json().default("1") };

const valueFields = {
  mapping: z.enum(["columns", "json"]).default("columns"),
  columns: z.array(pairSchema).default([]),
  data: z.json().default(""),
  cellFormat: z.enum(["user_entered", "formulas"]).default("user_entered"),
};

const rowFields = {
  ...worksheetFields,
  ...headerRowSchema,
  ...valueFields,
  unknownColumns: z.enum(["add", "ignore", "error"]).default("add"),
};

const filterFields = {
  filters: z.array(pairSchema).default([]),
  combine: z.enum(["all", "any"]).default("all"),
  returnAll: z.enum(["all", "first"]).default("all"),
  render: z.enum(["formatted", "unformatted", "formula"]).default("formatted"),
};

const workbookField: FieldSpec = {
  kind: "text",
  name: "workbook",
  label: "Workbook",
  placeholder: "/Reports/Budget.xlsx",
  help: "The path of the workbook in OneDrive, its sharing link, or its ID. List Workbooks returns the IDs.",
};

const sheetField: FieldSpec = {
  kind: "text",
  name: "sheet",
  label: "Worksheet",
  placeholder: "Sheet1",
  help: "The name of the worksheet. Leave empty for the first one.",
};

const tableField: FieldSpec = {
  kind: "text",
  name: "table",
  label: "Table",
  placeholder: "Orders",
  help: "The name or the ID of the table. List Tables returns both.",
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
  label: "Columns not in the worksheet",
  options: [
    { value: "add", label: "Add them as new columns" },
    { value: "ignore", label: "Leave them out" },
    { value: "error", label: "Stop with an error" },
  ],
};

const cellFormatField: FieldSpec = {
  kind: "select",
  name: "cellFormat",
  label: "Formulas",
  options: [
    { value: "user_entered", label: "Only the ones written here" },
    { value: "formulas", label: "From data too" },
  ],
  help: "Excel reads every value as if it was typed, so 3.5 becomes a number and a formula written here, such as =SUM(A:A), a formula. A formula that comes from data is kept as text unless you allow it, because it could pull other data into the workbook. So a value put into your formula has to be a number, or sit inside quotes without quotes of its own.",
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

const filtersField: FieldSpec = {
  kind: "pairs",
  name: "filters",
  label: "Filters",
  keyPlaceholder: "Status",
  valuePlaceholder: "Paid",
  help: "Optional. Keep only rows whose value in the column equals the value given. Leave empty for every row.",
};

const combineField: FieldSpec = {
  kind: "select",
  name: "combine",
  label: "Rows must match",
  options: [
    { value: "all", label: "Every filter" },
    { value: "any", label: "Any filter" },
  ],
};

const returnAllField: FieldSpec = {
  kind: "select",
  name: "returnAll",
  label: "Return",
  options: [
    { value: "all", label: "All matching rows" },
    { value: "first", label: "The first matching row" },
  ],
};

const renderField: FieldSpec = {
  kind: "select",
  name: "render",
  label: "Values as",
  options: [
    { value: "formatted", label: "Shown in the worksheet" },
    { value: "unformatted", label: "Unformatted values" },
    { value: "formula", label: "Formulas" },
  ],
  help: "Shown in the worksheet gives text such as $1,200.00. Unformatted gives the number 1200, and a date as its serial number.",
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
  "Each row is an object keyed by the column names of the header row, plus rowNumber, the row it is on in the worksheet. A column of your own called rowNumber is returned as rowNumber_column.";

const tableRowDocs =
  "Each row is an object keyed by the column names of the table, plus index, its position in the table starting at 0.";

type Context = ExcelCall;

type Filtering = {
  filters: { key: JsonValue; value: JsonValue }[];
  combine: "all" | "any";
  returnAll: "all" | "first";
};

function callOf({ http, installed, saveInstalled, signal }: Context): ExcelCall {
  return { http, installed, saveInstalled, signal };
}

function headerRowOf(value: JsonValue) {
  return wholeNumberOf(value, "Header row", { fallback: 1, max: maxRows });
}

function workbookValidation(config: Record<string, JsonValue>) {
  return isBlank(config.workbook) ? "Enter a workbook." : null;
}

function tableValidation(config: Record<string, JsonValue>) {
  return workbookValidation(config) ?? (isBlank(config.table) ? "Enter a table." : null);
}

function valuesValidation(config: Record<string, JsonValue>) {
  if (config.mapping === "json") return isBlank(config.data) ? "Enter the row data." : null;
  const columns = Array.isArray(config.columns) ? config.columns : [];
  return columns.some((pair) => isRecord(pair) && !isBlank(pair.key))
    ? null
    : "Add at least one column.";
}

function rowsValidation(config: Record<string, JsonValue>) {
  return workbookValidation(config) ?? valuesValidation(config);
}

function listOf(value: JsonValue) {
  return textIn(value)
    .split(/[\n,]/)
    .map((name) => name.trim())
    .filter(Boolean);
}

function keptRows<TRow extends { cells: JsonValue[] }>(
  headers: string[],
  rows: TRow[],
  config: Filtering,
  place: string,
) {
  const filters = config.filters
    .map((pair) => ({ column: textIn(pair.key), value: pair.value }))
    .filter((filter) => filter.column);
  const indexes = filters.map((filter) => {
    const index = headers.indexOf(filter.column);
    if (index === -1) {
      throw new Error(
        `${place} has no column called ${filter.column}. Its columns are: ${headers.filter(Boolean).join(", ") || "none"}.`,
      );
    }
    return index;
  });
  const kept = rows.filter((row) => {
    if (isBlankRow(row.cells)) return false;
    if (filters.length === 0) return true;
    const results = filters.map((filter, position) =>
      matches(row.cells[indexes[position]!], filter.value),
    );
    return config.combine === "all" ? results.every(Boolean) : results.some(Boolean);
  });
  return config.returnAll === "first" ? kept.slice(0, 1) : kept;
}

async function ownFormulasOf(
  context: { node: GraphNode; evaluate: Evaluate },
  config: { mapping: "columns" | "json"; cellFormat: "user_entered" | "formulas" },
): Promise<OwnFormulas> {
  return config.cellFormat === "user_entered"
    ? ownFormulasIn(context.node.config, config.mapping, context.evaluate)
    : () => false;
}

async function targetOf(
  context: Context & { node: GraphNode; evaluate: Evaluate },
  config: z.output<z.ZodObject<typeof rowFields>>,
): Promise<Target> {
  const call = callOf(context);
  const { sheet, url } = await openWorksheet(call, config);
  return {
    call,
    sheetUrl: url,
    sheetName: sheet.name,
    headerRow: headerRowOf(config.headerRow),
    unknownColumns: config.unknownColumns,
    cellFormat: config.cellFormat,
    ownFormulas: await ownFormulasOf(context, config),
  };
}

async function openRange(
  call: ExcelCall,
  config: { workbook: JsonValue; sheet: JsonValue; range: JsonValue },
) {
  const workbook = await workbookUrlOf(call, config.workbook);
  const given = isBlank(config.range) ? null : splitRange(config.range);
  const sheet = worksheetIn(await loadWorksheets(call, workbook), given?.sheet || config.sheet);
  return { workbook, sheet, url: worksheetUrlOf(workbook, sheet), address: given?.address ?? null };
}

function workbookOf(value: JsonValue): JsonRecord | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.name !== "string") {
    return null;
  }
  if (!/\.xlsx$/i.test(value.name)) return null;
  const parent = isRecord(value.parentReference) ? value.parentReference : {};
  const folder = typeof parent.path === "string" ? parent.path.split("root:")[1] : undefined;
  return {
    id: value.id,
    name: value.name,
    path: folder === undefined ? null : `${folder}/${value.name}`,
    url: typeof value.webUrl === "string" ? value.webUrl : "",
    size: typeof value.size === "number" ? value.size : 0,
    modifiedAt: typeof value.lastModifiedDateTime === "string" ? value.lastModifiedDateTime : null,
  };
}

async function searchWorkbooks(call: ExcelCall, query: string, limit: number) {
  const text = (query || ".xlsx").replaceAll("'", "''");
  const found: JsonRecord[] = [];
  let next: string | null = null;
  for (let page = 0; page < maxSearchPages && found.length < limit; page++) {
    const listed: JsonValue = await callExcel(
      call,
      next
        ? { url: next }
        : {
            url: `${graphRoot}/me/drive/root/search(q='${encodeURIComponent(text)}')`,
            query: { $select: workbookSelect, $top: String(searchPageSize) },
          },
    );
    for (const item of listIn(listed)) {
      const workbook = workbookOf(item);
      if (workbook) found.push(workbook);
    }
    const link = isRecord(listed) ? listed["@odata.nextLink"] : null;
    next = typeof link === "string" && link.startsWith(`${graphRoot}/`) ? link : null;
    if (!next) break;
  }
  return found.slice(0, limit);
}

function tableSummaryOf(value: JsonValue | undefined): JsonRecord | null {
  if (!isRecord(value) || typeof value.id !== "string") return null;
  return {
    id: value.id,
    name: typeof value.name === "string" ? value.name : "",
    showHeaders: value.showHeaders !== false,
    showTotals: value.showTotals === true,
    style: typeof value.style === "string" ? value.style : "",
  };
}

function gridInput(value: JsonValue): JsonValue[][] {
  let parsed = value;
  if (typeof value === "string" && /^\s*\[/.test(value)) {
    try {
      parsed = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error("Values is not valid JSON.");
    }
  }
  if (!Array.isArray(parsed)) return [[parsed]];
  if (parsed.length === 0) {
    throw new Error('Values must be a list of rows, such as [["Ada", 3], ["Grace", 5]].');
  }
  return parsed.some(Array.isArray)
    ? parsed.map((row) => (Array.isArray(row) ? row : [row]))
    : [parsed];
}

async function gridFormulasOf(
  context: { node: GraphNode; evaluate: Evaluate },
  cellFormat: "user_entered" | "formulas",
): Promise<OwnFormulas> {
  if (cellFormat !== "user_entered") return () => false;
  const source = context.node.config;
  const inJson = await ownFormulasIn(source, "json", context.evaluate);
  const alone = await ownFormulasIn(
    { columns: [{ key: "cell", value: source.data ?? "" }] },
    "columns",
    context.evaluate,
  );
  return (value) => inJson(value) || alone(value);
}

export const microsoftExcelPlugin = definePlugin({
  id: "microsoft-excel",
  name: "Microsoft Excel",
  description:
    "Read, add, update and clear rows, ranges and tables in Excel workbooks stored in OneDrive.",
  icon: "Database",
  hosts: ["graph.microsoft.com", "login.microsoftonline.com"],
  installs: {
    account: {
      httpAuth: microsoftHttpAuth,
      label: "Microsoft Excel account",
      description:
        "Read and change the Excel workbooks in the OneDrive of one Microsoft work or school account.",
      setupGuide: "/plugins/microsoft-excel/#set-up",
      setup: microsoftSetup,
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "00000000-0000-0000-0000-000000000000",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        provider: "Microsoft",
        apiName: "Microsoft Graph API",
        missingRefreshTokenHelp:
          "Microsoft did not return a refresh token. Remove the app at myapps.microsoft.com, then connect again.",
        storesRequestedScopes: true,
        authorizeUrl: microsoftAuthorizeUrl,
        tokenUrl: microsoftTokenUrl,
        defaultScopes: [filesScope],
        requiredScopes: ["offline_access", "User.Read"],
        authorizeParams: { prompt: "select_account" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    new_row: {
      kind: "poll",
      label: "New Row",
      description: "Start the workflow when a row is added to the end of a worksheet.",
      keyPrefix: "excel_new_row",
      install: "account",
      docs: {
        result: `The new row. ${rowDocs} Rows added while the workflow is off are skipped.`,
      },
      output: newRowOutput,
      sample: excelSamples.new_row,
      config: z.object({
        ...worksheetFields,
        ...headerRowSchema,
        interval: z.enum(intervals).default("5"),
      }),
      fields: [workbookField, sheetField, headerRowField, intervalField],
      validate: workbookValidation,
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, http, installed, saveInstalled, signal, state, limit }) => {
        const call = { http, installed, saveInstalled, signal };
        const { url } = await openWorksheet(call, config);
        const table = tableOf(
          await readUsed(call, url, ["text"]),
          "text",
          headerRowOf(config.headerRow),
        );
        return pollRows(
          state,
          table.rows.map((row) => ({
            position: row.rowNumber,
            row: rowObjectOf(table.headers, row.cells, row.rowNumber),
            isBlank: isBlankRow(row.cells),
          })),
          limit,
        );
      },
    },
    new_table_row: {
      kind: "poll",
      label: "New Table Row",
      description: "Start the workflow when a row is added to the end of a table.",
      keyPrefix: "excel_new_table_row",
      install: "account",
      docs: {
        result: `The new row. ${tableRowDocs} rowNumber is the row it is on in the worksheet. Rows added while the workflow is off are skipped.`,
      },
      output: newTableRowOutput,
      sample: excelSamples.new_table_row,
      config: z.object({
        workbook: z.json().default(""),
        table: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [workbookField, tableField, intervalField],
      validate: tableValidation,
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, http, installed, saveInstalled, signal, state, limit }) => {
        const call = { http, installed, saveInstalled, signal };
        const workbook = await workbookUrlOf(call, config.workbook);
        const table = await readExcelTable(call, tableUrlOf(workbook, config.table), "text");
        return pollRows(
          state,
          table.rows.map((row) => ({
            position: row.index + 1,
            row: { ...rowObjectOf(table.headers, row.cells, row.rowNumber), index: row.index },
            isBlank: isBlankRow(row.cells),
          })),
          limit,
        );
      },
    },
  },
  actions: {
    list_workbooks: {
      label: "List Workbooks",
      description: "Find the Excel workbooks in OneDrive, all of them or the ones a search finds.",
      keyPrefix: "excel_workbooks",
      install: "account",
      docs: {
        result:
          "{ workbooks, count }. Each workbook is { id, name, path, url, size, modifiedAt }. Use id as the Workbook of the other nodes. path is null when OneDrive does not say where the file is.",
      },
      output: workbooksOutput,
      sample: excelSamples.list_workbooks,
      config: z.object({
        query: z.json().default(""),
        limit: z.json().default(String(defaultWorkbooks)),
      }),
      fields: [
        {
          kind: "text",
          name: "query",
          label: "Search",
          placeholder: "Budget",
          help: "Optional. Words from the file name or its contents. Leave empty for every workbook.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Limit",
          placeholder: String(defaultWorkbooks),
          help: `The most workbooks to return, up to ${maxWorkbooks}.`,
        },
      ],
      run: async (context) => {
        const limit = wholeNumberOf(context.config.limit, "Limit", {
          fallback: defaultWorkbooks,
          max: maxWorkbooks,
        });
        const workbooks = await searchWorkbooks(
          callOf(context),
          textIn(context.config.query),
          limit,
        );
        return { output: { workbooks, count: workbooks.length } };
      },
    },
    list_worksheets: {
      label: "List Worksheets",
      description: "Get the worksheets of a workbook.",
      keyPrefix: "excel_worksheets",
      install: "account",
      docs: {
        result:
          "{ worksheets, count }. Each worksheet is { id, name, position, visibility }, in the order of the tabs.",
      },
      output: worksheetsOutput,
      sample: excelSamples.list_worksheets,
      config: z.object({ workbook: z.json().default("") }),
      fields: [workbookField],
      validate: workbookValidation,
      run: async (context) => {
        const call = callOf(context);
        const worksheets = await loadWorksheets(
          call,
          await workbookUrlOf(call, context.config.workbook),
        );
        return { output: { worksheets, count: worksheets.length } };
      },
    },
    get_range: {
      label: "Get Range",
      description: "Read the cells of a range, or of everything that is filled in on a worksheet.",
      keyPrefix: "excel_range",
      install: "account",
      docs: {
        result:
          "{ worksheet, address, values, rowCount, columnCount }. values is a list of rows, and each row is a list of cells.",
      },
      output: rangeOutput,
      sample: excelSamples.get_range,
      config: z.object({
        ...worksheetFields,
        range: z.json().default(""),
        render: filterFields.render,
      }),
      fields: [
        workbookField,
        sheetField,
        {
          kind: "text",
          name: "range",
          label: "Range",
          placeholder: "A1:D50",
          help: "In A1 notation. Leave empty for every cell that is filled in. The worksheet above is used unless the range names one, as in Sheet2!A1:B9.",
        },
        renderField,
      ],
      validate: workbookValidation,
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const { sheet, url, address } = await openRange(call, config);
        const field = cellFields[config.render];
        const read = await callExcel(call, {
          url: address ? rangeUrlOf(url, address) : `${url}/usedRange(valuesOnly=true)`,
          query: { $select: `address,${field}` },
        });
        const used = usedOf(read, [field]);
        const values = used.cells[field] ?? [];
        return {
          output: {
            worksheet: sheet.name,
            address: used.address || `${sheet.name}!${address ?? ""}`,
            values,
            rowCount: values.length,
            columnCount: values[0]?.length ?? 0,
          },
        };
      },
    },
    update_range: {
      label: "Update Range",
      description: "Write a block of cells, starting at the cell you choose.",
      keyPrefix: "excel_write",
      install: "account",
      docs: {
        result:
          "{ worksheet, address, rowCount, columnCount } of the cells that were written. A null in the values leaves that cell as it is.",
      },
      output: updateRangeOutput,
      sample: excelSamples.update_range,
      config: z.object({
        ...worksheetFields,
        range: z.json().default("A1"),
        data: z.json().default(""),
        cellFormat: valueFields.cellFormat,
      }),
      fields: [
        workbookField,
        sheetField,
        {
          kind: "text",
          name: "range",
          label: "Start cell",
          placeholder: "B2",
          help: "The top-left cell. The values fill the cells to the right of it and below it.",
        },
        {
          kind: "code",
          language: "json",
          name: "data",
          label: "Values",
          placeholder: '[["Ada", 3], ["Grace", 5]]  or  {{ nodes.code_1.rows }}',
          help: "A list of rows, where each row is a list of cells. One list is one row, and a single value is one cell. null leaves a cell as it is.",
        },
        cellFormatField,
      ],
      validate: (config) =>
        workbookValidation(config) ??
        (isBlank(config.range) ? "Enter the start cell." : null) ??
        (isBlank(config.data) ? "Enter the values." : null),
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const { sheet, url } = await openRange(call, config);
        const start = cellRefOf(config.range, "Start cell");
        const grid = gridInput(config.data);
        const width = grid.reduce((widest, row) => Math.max(widest, row.length), 1);
        if (grid.length * width > maxRangeCells) {
          throw new Error("That is too many cells to write at once. Send fewer rows at a time.");
        }
        const writer: Writer = {
          cellFormat: config.cellFormat,
          ownFormulas: await gridFormulasOf(context, config.cellFormat),
        };
        const address = blockAddressOf(start.column, start.row, width, grid.length);
        await writeBlock(
          { call, sheetUrl: url },
          start.column,
          start.row,
          grid.map((row) =>
            row.map((cell) => (cell === null ? null : writtenCellOf(writer, cell))),
          ),
        );
        return {
          output: {
            worksheet: sheet.name,
            address: `${sheet.name}!${address}`,
            rowCount: grid.length,
            columnCount: width,
          },
        };
      },
    },
    get_rows: {
      label: "Get Rows",
      description: "Read the rows of a worksheet, all of them or the ones that match a filter.",
      keyPrefix: "excel_get",
      install: "account",
      docs: { result: `{ rows, count }. ${rowDocs}` },
      output: getRowsOutput,
      sample: excelSamples.get_rows,
      config: z.object({ ...worksheetFields, ...headerRowSchema, ...filterFields }),
      fields: [
        workbookField,
        sheetField,
        filtersField,
        combineField,
        returnAllField,
        renderField,
        headerRowField,
      ],
      validate: workbookValidation,
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const { sheet, url } = await openWorksheet(call, config);
        const field = cellFields[config.render];
        const table = tableOf(
          await readUsed(call, url, [field]),
          field,
          headerRowOf(config.headerRow),
        );
        const rows = keptRows(table.headers, table.rows, config, sheet.name).map((row) =>
          rowObjectOf(table.headers, row.cells, row.rowNumber),
        );
        return { output: { rows, count: rows.length } };
      },
    },
    append_row: {
      label: "Append Row",
      description: "Add one or more rows below the last filled row of a worksheet.",
      keyPrefix: "excel_append",
      install: "account",
      docs: { result: `{ rows, count } of the rows added. ${rowDocs}` },
      output: appendOutput,
      sample: excelSamples.append_row,
      config: z.object(rowFields),
      fields: [
        workbookField,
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
      keyPrefix: "excel_update",
      install: "account",
      docs: {
        result: `{ rows, count, unmatched }. rows are the updated rows with their new values, and unmatched counts the given rows that found no row to update. ${rowDocs}`,
      },
      output: updateOutput,
      sample: excelSamples.update_row,
      config: z.object({
        ...rowFields,
        matchBy: z.enum(["column", "rowNumber"]).default("column"),
        matchColumn: z.json().default(""),
      }),
      fields: [
        workbookField,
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
      keyPrefix: "excel_upsert",
      install: "account",
      docs: {
        result: `{ rows, count, updated, appended }. rows holds the updated rows, then the added ones, and updated and appended count each. ${rowDocs}`,
      },
      output: upsertOutput,
      sample: excelSamples.append_or_update_row,
      config: z.object({ ...rowFields, matchColumn: z.json().default("") }),
      fields: [
        workbookField,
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
      description: "Empty the values of a whole worksheet, some rows or columns, or a range.",
      keyPrefix: "excel_clear",
      install: "account",
      docs: {
        result: "{ worksheet, clearedRange }. Only values are cleared; formatting stays.",
      },
      output: clearOutput,
      sample: excelSamples.clear,
      config: z.object({
        ...worksheetFields,
        ...headerRowSchema,
        target: z.enum(["data", "sheet", "rows", "columns", "range"]).default("data"),
        start: z.json().default(""),
        count: z.json().default("1"),
        range: z.json().default(""),
      }),
      fields: [
        workbookField,
        sheetField,
        {
          kind: "select",
          name: "target",
          label: "Clear",
          options: [
            { value: "data", label: "Everything below the header row" },
            { value: "sheet", label: "The whole worksheet" },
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
          help: "In A1 notation. The worksheet above is used unless the range names one, as in Sheet2!A1:B9.",
          showWhen: { field: "target", equals: ["range"] },
        },
      ],
      validate: (config) => {
        if (isBlank(config.workbook)) return "Enter a workbook.";
        if ((config.target === "rows" || config.target === "columns") && isBlank(config.start)) {
          return config.target === "rows" ? "Enter the first row." : "Enter the first column.";
        }
        return config.target === "range" && isBlank(config.range) ? "Enter a range." : null;
      },
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const { sheet, url, address } = await openRange(call, {
          ...config,
          range: config.target === "range" ? config.range : "",
        });
        const count = () => wholeNumberOf(config.count, "How many", { fallback: 1, max: maxRows });
        let range = `A:${columnLetterOf(maxColumns - 1)}`;
        if (config.target === "data") {
          range = `${Math.min(headerRowOf(config.headerRow) + 1, maxRows)}:${maxRows}`;
        } else if (config.target === "rows") {
          const start = wholeNumberOf(config.start, "Start at", { max: maxRows });
          range = `${start}:${Math.min(start + count() - 1, maxRows)}`;
        } else if (config.target === "columns") {
          const start = columnIndexOf(config.start, "Start at");
          const end = Math.min(start + count(), maxColumns) - 1;
          range = `${columnLetterOf(start)}:${columnLetterOf(end)}`;
        } else if (config.target === "range") {
          if (!address) throw new Error("Enter a range.");
          range = address;
        }
        await callExcel(call, {
          method: "POST",
          url: `${rangeUrlOf(url, range)}/clear`,
          json: { applyTo: "Contents" },
        });
        return { output: { worksheet: sheet.name, clearedRange: `${sheet.name}!${range}` } };
      },
    },
    delete_rows_or_columns: {
      label: "Delete Rows or Columns",
      description:
        "Remove rows or columns from a worksheet. The cells below or to the right move up.",
      keyPrefix: "excel_delete",
      install: "account",
      docs: {
        result:
          "{ worksheet, dimension, start, count }. The rows or columns are removed for good; use the workbook's version history to get them back.",
      },
      output: deleteOutput,
      sample: excelSamples.delete_rows_or_columns,
      config: z.object({
        ...worksheetFields,
        dimension: z.enum(["rows", "columns"]).default("rows"),
        start: z.json().default(""),
        count: z.json().default("1"),
      }),
      fields: [
        workbookField,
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
          placeholder: "{{ nodes.excel_get_1.rows[0].rowNumber }}",
          help: "The first row number, or the first column letter such as C.",
        },
        { kind: "text", name: "count", label: "How many", placeholder: "1" },
      ],
      validate: (config) =>
        workbookValidation(config) ?? (isBlank(config.start) ? "Enter where to start." : null),
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const { sheet, url } = await openWorksheet(call, config);
        const isRows = config.dimension === "rows";
        const size = isRows ? maxRows : maxColumns;
        const startIndex = isRows
          ? wholeNumberOf(config.start, "Start at", { max: size }) - 1
          : columnIndexOf(config.start, "Start at");
        if (startIndex >= size) {
          throw new Error(`A worksheet has only ${size} ${config.dimension}.`);
        }
        const count = wholeNumberOf(config.count, "How many", { fallback: 1 });
        const endIndex = Math.min(startIndex + count, size);
        const range = isRows
          ? `${startIndex + 1}:${endIndex}`
          : `${columnLetterOf(startIndex)}:${columnLetterOf(endIndex - 1)}`;
        await callExcel(call, {
          method: "POST",
          url: `${rangeUrlOf(url, range)}/delete`,
          json: { shift: isRows ? "Up" : "Left" },
        });
        return {
          output: {
            worksheet: sheet.name,
            dimension: config.dimension,
            start: isRows ? startIndex + 1 : columnLetterOf(startIndex),
            count: endIndex - startIndex,
          },
        };
      },
    },
    create_worksheet: {
      label: "Create Worksheet",
      description: "Add a new worksheet to a workbook.",
      keyPrefix: "excel_sheet",
      install: "account",
      docs: { result: "{ id, name, position, visibility } of the new worksheet." },
      output: worksheetOutput,
      sample: excelSamples.create_worksheet,
      config: z.object({
        workbook: z.json().default(""),
        name: z.json().default(""),
        headers: z.json().default(""),
      }),
      fields: [
        workbookField,
        {
          kind: "text",
          name: "name",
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
      ],
      validate: (config) =>
        workbookValidation(config) ??
        (isBlank(config.name) ? "Enter a name for the worksheet." : null),
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const name = worksheetNameOf(config.name);
        const headers = listOf(config.headers);
        if (headers.length > maxHeaders) {
          throw new Error(`Add at most ${maxHeaders} column names.`);
        }
        const workbook = await workbookUrlOf(call, config.workbook);
        const sheet = worksheetOf(
          await callExcel(call, {
            method: "POST",
            url: `${workbook}/workbook/worksheets/add`,
            json: { name },
          }),
        );
        if (!sheet) throw new Error("Excel did not return the new worksheet.");
        if (headers.length > 0) {
          await writeBlock({ call, sheetUrl: worksheetUrlOf(workbook, sheet) }, 0, 1, [headers]);
        }
        return { output: sheet };
      },
    },
    list_tables: {
      label: "List Tables",
      description: "Get the tables of a workbook, or of one of its worksheets.",
      keyPrefix: "excel_tables",
      install: "account",
      docs: {
        result: "{ tables, count }. Each table is { id, name, showHeaders, showTotals, style }.",
      },
      output: tablesOutput,
      sample: excelSamples.list_tables,
      config: z.object(worksheetFields),
      fields: [
        workbookField,
        { ...sheetField, help: "Optional. Leave empty for the tables of every worksheet." },
      ],
      validate: workbookValidation,
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const url = isBlank(config.sheet)
          ? `${await workbookUrlOf(call, config.workbook)}/workbook/tables`
          : `${(await openWorksheet(call, config)).url}/tables`;
        const listed = await callExcel(call, { url, query: { $select: tableSelect } });
        const tables = listIn(listed)
          .map(tableSummaryOf)
          .filter((table): table is JsonRecord => table !== null);
        return { output: { tables, count: tables.length } };
      },
    },
    get_table_rows: {
      label: "Get Table Rows",
      description: "Read the rows of a table, all of them or the ones that match a filter.",
      keyPrefix: "excel_table_get",
      install: "account",
      docs: {
        result: `{ rows, count }. ${tableRowDocs} rowNumber is the row it is on in the worksheet.`,
      },
      output: tableRowsOutput,
      sample: excelSamples.get_table_rows,
      config: z.object({
        workbook: z.json().default(""),
        table: z.json().default(""),
        ...filterFields,
      }),
      fields: [workbookField, tableField, filtersField, combineField, returnAllField, renderField],
      validate: tableValidation,
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const workbook = await workbookUrlOf(call, config.workbook);
        const table = await readExcelTable(
          call,
          tableUrlOf(workbook, config.table),
          cellFields[config.render],
        );
        const rows = keptRows(table.headers, table.rows, config, textIn(config.table)).map(
          (row) => ({
            ...rowObjectOf(table.headers, row.cells, row.rowNumber),
            index: row.index,
          }),
        );
        return { output: { rows, count: rows.length } };
      },
    },
    add_table_row: {
      label: "Add Table Row",
      description: "Add one or more rows to the end of a table.",
      keyPrefix: "excel_table_add",
      install: "account",
      docs: { result: `{ rows, count } of the rows added. ${tableRowDocs}` },
      output: addTableRowOutput,
      sample: excelSamples.add_table_row,
      config: z.object({
        workbook: z.json().default(""),
        table: z.json().default(""),
        ...valueFields,
        unknownColumns: z.enum(["ignore", "error"]).default("error"),
      }),
      fields: [
        workbookField,
        tableField,
        mappingField,
        { ...columnsField, help: "The name of a table column, and the value to put in it." },
        dataField,
        {
          kind: "select",
          name: "unknownColumns",
          label: "Columns not in the table",
          options: [
            { value: "error", label: "Stop with an error" },
            { value: "ignore", label: "Leave them out" },
          ],
        },
        cellFormatField,
      ],
      validate: (config) => tableValidation(config) ?? valuesValidation(config),
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const rows = rowsInput(config);
        const tableUrl = tableUrlOf(await workbookUrlOf(call, config.workbook), config.table);
        const headers = await tableHeadersOf(call, tableUrl);
        const unknown = [
          ...new Set(
            rows.flatMap((row) => Object.keys(row).filter((key) => !headers.includes(key))),
          ),
        ];
        if (unknown.length > 0 && config.unknownColumns === "error") {
          throw new Error(
            `${textIn(config.table)} has no column called ${unknown.join(", ")}. Its columns are: ${headers.join(", ") || "none"}.`,
          );
        }
        const writer: Writer = {
          cellFormat: config.cellFormat,
          ownFormulas: await ownFormulasOf(context, config),
        };
        const values = rows.map((row) =>
          headers.map((header) => writtenCellOf(writer, valueIn(row, header))),
        );
        const added = await callExcel(call, {
          method: "POST",
          url: `${tableUrl}/rows`,
          json: { index: null, values },
        });
        const first = isRecord(added) && typeof added.index === "number" ? added.index : 0;
        const output = values.map((cells, position) => {
          const row: JsonRecord = {};
          headers.forEach((header, index) => {
            if (header && header !== "index" && !Object.hasOwn(row, header)) {
              row[header] = cells[index] ?? "";
            }
          });
          row.index = first + position;
          return row;
        });
        return { output: { rows: output, count: output.length } };
      },
    },
    create_table: {
      label: "Create Table",
      description: "Turn a range of a worksheet into a table.",
      keyPrefix: "excel_table_new",
      install: "account",
      docs: { result: "{ id, name, showHeaders, showTotals, style } of the new table." },
      output: tableOutput,
      sample: excelSamples.create_table,
      config: z.object({
        ...worksheetFields,
        range: z.json().default(""),
        hasHeaders: z.enum(["yes", "no"]).default("yes"),
        name: z.json().default(""),
      }),
      fields: [
        workbookField,
        sheetField,
        {
          kind: "text",
          name: "range",
          label: "Range",
          placeholder: "A1:D50",
          help: "In A1 notation. Leave empty for every cell that is filled in on the worksheet.",
        },
        {
          kind: "select",
          name: "hasHeaders",
          label: "First row",
          options: [
            { value: "yes", label: "Holds the column names" },
            { value: "no", label: "Is data" },
          ],
        },
        {
          kind: "text",
          name: "name",
          label: "Name",
          placeholder: "Orders",
          help: "Optional. Letters, numbers and underscores, without spaces. Excel picks a name when empty.",
        },
      ],
      validate: workbookValidation,
      run: async (context) => {
        const { config } = context;
        const call = callOf(context);
        const { workbook, url, address } = await openRange(call, config);
        const range = address ?? (await readUsed(call, url, ["text"])).address;
        if (!range) throw new Error("The worksheet is empty. Enter a range for the table.");
        const created = tableSummaryOf(
          await callExcel(call, {
            method: "POST",
            url: `${url}/tables/add`,
            json: { address: range, hasHeaders: config.hasHeaders === "yes" },
          }),
        );
        if (!created) throw new Error("Excel did not return the new table.");
        const name = textIn(config.name);
        if (!name) return { output: created };
        const renamed = tableSummaryOf(
          await callExcel(call, {
            method: "PATCH",
            url: `${workbook}/workbook/tables/${encodeURIComponent(String(created.id))}`,
            json: { name },
          }),
        );
        return { output: renamed ?? { ...created, name } };
      },
    },
  },
});
