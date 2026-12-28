import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin, type FieldSpec, type PluginMysql } from "../contract.ts";
import { connectionOf } from "./connection.ts";
import {
  changedOutput,
  insertedOutput,
  rowOutput,
  rowsOutput,
  tableOutput,
  tablesOutput,
} from "./outputs.ts";
import { pollRows } from "./poll.ts";
import { mysqlSamples } from "./samples.ts";
import { mysqlSetup } from "./setup.ts";
import {
  deleteStatement,
  describeTableStatement,
  insertStatement,
  listTablesStatement,
  selectStatement,
  tableOf,
  updateStatement,
  type Assignment,
  type Statement,
} from "./sql.ts";

const maxRows = 1000;
const defaultSelectLimit = 100;
const defaultTimeoutSeconds = 30;
const maxTimeoutSeconds = 120;

const intervals = ["1", "5", "15", "30", "60"] as const;
const directions = ["asc", "desc"] as const;
const paramSources = ["json", "pairs"] as const;
const duplicateActions = ["error", "ignore", "update"] as const;

const pairSchema = z.object({ key: z.json(), value: z.json() });

function isRecord(value: JsonValue): value is Record<string, JsonValue> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function jsonOf(value: JsonValue, label: string): JsonValue {
  if (typeof value !== "string") return value;
  if (!value.trim()) return null;
  try {
    return JSON.parse(value) as JsonValue;
  } catch {
    throw new Error(`${label} is not valid JSON.`);
  }
}

function assignmentsOf(pairs: z.output<typeof pairSchema>[], label: string): Assignment[] {
  return pairs.flatMap(({ key, value }) => {
    const column = textOf(key).trim();
    if (column) return [{ column, value }];
    if (value === "" || value === null) return [];
    throw new Error(`A row in ${label} has a value but no column name.`);
  });
}

function isTrue(value: JsonValue | undefined) {
  return value === true || Number(value) === 1;
}

function wholeNumberOf(value: JsonValue, fallback: number, max: number, label: string) {
  const text = textOf(value).trim();
  if (!text) return fallback;
  const number = Number(text);
  if (!Number.isInteger(number) || number < 1 || number > max) {
    throw new Error(`${label} must be a whole number from 1 to ${max}.`);
  }
  return number;
}

function paramsOf(config: {
  paramSource: (typeof paramSources)[number];
  params: JsonValue;
  paramPairs: z.output<typeof pairSchema>[];
}): JsonValue[] {
  if (config.paramSource === "json") {
    const parsed = jsonOf(config.params, "Parameters");
    if (parsed === null) return [];
    if (!Array.isArray(parsed)) {
      throw new Error('Parameters must be a JSON array, such as ["ada@example.com", 10].');
    }
    return parsed;
  }
  const numbered = assignmentsOf(config.paramPairs, "Parameters").map(({ column, value }) => ({
    position: Number(column),
    value,
  }));
  numbered.sort((a, b) => a.position - b.position);
  if (numbered.some((item, index) => item.position !== index + 1)) {
    throw new Error("Number the parameters 1, 2, 3 and so on, with none left out or repeated.");
  }
  return numbered.map((item) => item.value);
}

function rowsOf(value: JsonValue) {
  const parsed = jsonOf(value, "Rows");
  const rows = Array.isArray(parsed) ? parsed : parsed === null ? null : [parsed];
  if (!rows || !rows.every(isRecord)) {
    throw new Error(
      'Rows must be an object such as {"email": "ada@example.com"}, or a list of them.',
    );
  }
  return rows;
}

function hasTemplate(query: JsonValue | undefined) {
  return typeof query === "string" && query.includes("{{");
}

const templateMessage =
  "Do not put {{ }} values in the SQL, because they could change what it does. Write ? for each value and pass the values as parameters.";

async function run(
  context: {
    mysql: PluginMysql;
    installed: Record<string, string> | null;
  },
  statement: Statement,
  timeoutMs?: number,
  rowLimit = maxRows,
) {
  return context.mysql.query({
    connection: connectionOf(context.installed),
    ...statement,
    maxRows: rowLimit,
    timeoutMs,
  });
}

const tableField: FieldSpec = {
  kind: "text",
  name: "table",
  label: "Table",
  placeholder: "users",
  help: "A table name, with its database in front when it is not the one you connected to, such as app.users.",
};

function whereField(help: string): FieldSpec {
  return {
    kind: "pairs",
    name: "where",
    label: "Where",
    keyPlaceholder: "Column",
    valuePlaceholder: "Value",
    help,
  };
}

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Check every",
  options: [
    { value: "1", label: "Minute" },
    { value: "5", label: "5 minutes" },
    { value: "15", label: "15 minutes" },
    { value: "30", label: "30 minutes" },
    { value: "60", label: "Hour" },
  ],
};

const uniqueColumnField: FieldSpec = {
  kind: "text",
  name: "uniqueColumn",
  label: "Unique column",
  placeholder: "id",
  help: "Optional. Tells apart rows with the same value. The primary key is used when empty.",
};

function triggerConfig(cursorColumn: string) {
  return z.object({
    table: z.json().default(""),
    cursorColumn: z.json().default(cursorColumn),
    uniqueColumn: z.json().default(""),
    interval: z.enum(intervals).default("5"),
  });
}

function pollInputOf(config: z.output<ReturnType<typeof triggerConfig>>) {
  const uniqueColumn = textOf(config.uniqueColumn).trim();
  return {
    table: textOf(config.table).trim(),
    cursorColumn: textOf(config.cursorColumn).trim(),
    uniqueColumns: uniqueColumn ? [uniqueColumn] : [],
  };
}

export const mysqlPlugin = definePlugin({
  id: "mysql",
  name: "MySQL",
  description: "Read and change rows in a MySQL or MariaDB database, and start runs from new rows.",
  icon: "Database",
  hosts: ["*"],
  installs: {
    database: {
      label: "MySQL database",
      description: "Connect with a connection string, or with a host, user and password.",
      setupGuide: "/plugins/mysql/#set-up",
      setup: mysqlSetup,
      fields: [
        {
          kind: "secret",
          name: "connectionString",
          label: "Connection string",
          placeholder: "mysql://user:password@db.example.com:3306/app",
          help: "Leave empty to fill in the fields below instead.",
          optional: true,
        },
        { kind: "text", name: "host", label: "Host", optional: true, redact: false },
        {
          kind: "text",
          name: "port",
          label: "Port",
          placeholder: "3306",
          optional: true,
          redact: false,
        },
        { kind: "text", name: "database", label: "Database", optional: true, redact: false },
        { kind: "text", name: "user", label: "User", optional: true, redact: false },
        { kind: "secret", name: "password", label: "Password", optional: true },
        {
          kind: "select",
          name: "sslMode",
          label: "SSL mode",
          options: [
            { value: "", label: "Default (require)" },
            { value: "disable", label: "Disable" },
            { value: "require", label: "Require" },
            { value: "verify-full", label: "Verify full" },
          ],
          help: "Require encrypts but does not check who the server is, so someone between you and the database could pose as it. Verify full also checks the certificate and host name against public certificate authorities, so a self-signed certificate is refused. Disable sends everything unencrypted, and so can ssl-mode=PREFERRED in a connection string.",
          optional: true,
          redact: false,
        },
      ],
      test: async ({ values, mysql }) => {
        if (!mysql) throw new Error("This server cannot connect to MySQL.");
        const result = await mysql.query({
          connection: connectionOf(values),
          text: "select version() as version",
          timeoutMs: 15_000,
        });
        return `Connected to MySQL ${textOf(result.rows[0]?.version ?? "")}.`;
      },
    },
  },
  triggers: {
    new_row: {
      kind: "poll",
      label: "New Row",
      description: "Starts a run for each row added to a table.",
      keyPrefix: "mysql_new_row",
      install: "database",
      docs: { result: "The new row, keyed by column name." },
      output: rowOutput,
      sample: mysqlSamples.newRow,
      config: triggerConfig("id"),
      fields: [
        tableField,
        {
          kind: "text",
          name: "cursorColumn",
          label: "Increasing column",
          placeholder: "id",
          help: "A column that only grows for new rows, such as an AUTO_INCREMENT id or created_at.",
        },
        uniqueColumnField,
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: ({ config, installed, mysql, state, limit }) =>
        pollRows({
          mysql,
          connection: connectionOf(installed),
          ...pollInputOf(config),
          state,
          limit,
        }),
    },
    updated_row: {
      kind: "poll",
      label: "Updated Row",
      description: "Starts a run for each row added or changed in a table.",
      keyPrefix: "mysql_updated_row",
      install: "database",
      docs: { result: "The row as it is now, keyed by column name." },
      output: rowOutput,
      sample: mysqlSamples.updatedRow,
      config: triggerConfig("updated_at"),
      fields: [
        tableField,
        {
          kind: "text",
          name: "cursorColumn",
          label: "Updated at column",
          placeholder: "updated_at",
          help: "A timestamp that changes with the row, such as one declared ON UPDATE CURRENT_TIMESTAMP.",
        },
        uniqueColumnField,
        intervalField,
      ],
      everyMinutes: (config) => Number(config.interval),
      poll: ({ config, installed, mysql, state, limit }) =>
        pollRows({
          mysql,
          connection: connectionOf(installed),
          ...pollInputOf(config),
          state,
          limit,
        }),
    },
  },
  actions: {
    execute_query: {
      label: "Execute Query",
      description: "Run one SQL statement with parameters and get the rows back.",
      keyPrefix: "mysql_query",
      install: "database",
      docs: {
        result: `{ rows, rowCount, fields, truncated, insertId }. At most ${maxRows} rows are returned.`,
      },
      output: rowsOutput,
      sample: mysqlSamples.query,
      config: z.object({
        query: z.json().default(""),
        paramSource: z.enum(paramSources).default("json"),
        params: z.json().default(""),
        paramPairs: z.array(pairSchema).default([]),
        timeoutSeconds: z.json().default(""),
      }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "SQL",
          rows: 6,
          placeholder: "select * from users where email = ?",
          help: "One statement. Write ? for each value and pass the values as parameters, in order.",
        },
        {
          kind: "select",
          name: "paramSource",
          label: "Parameters as",
          options: [
            { value: "json", label: "A JSON array" },
            { value: "pairs", label: "Numbered values" },
          ],
        },
        {
          kind: "code",
          language: "json",
          name: "params",
          label: "Parameters",
          placeholder: '["{{ trigger.body.email }}"]',
          showWhen: { field: "paramSource", equals: ["json"] },
        },
        {
          kind: "pairs",
          name: "paramPairs",
          label: "Parameters",
          keyPlaceholder: "1",
          valuePlaceholder: "Value",
          help: "Number them in the order of the ? marks in the SQL.",
          showWhen: { field: "paramSource", equals: ["pairs"] },
        },
        {
          kind: "text",
          name: "timeoutSeconds",
          label: "Timeout in seconds",
          placeholder: String(defaultTimeoutSeconds),
          help: `Up to ${maxTimeoutSeconds}.`,
        },
      ],
      validate: (config) => (hasTemplate(config.query) ? templateMessage : null),
      run: async (context) => {
        const { config, node } = context;
        if (hasTemplate(node.config.query)) throw new Error(templateMessage);
        const text = textOf(config.query).trim();
        if (!text) throw new Error("Enter the SQL to run.");
        const seconds = wholeNumberOf(
          config.timeoutSeconds,
          defaultTimeoutSeconds,
          maxTimeoutSeconds,
          "Timeout in seconds",
        );
        const output = await run(context, { text, params: paramsOf(config) }, seconds * 1000);
        return { output };
      },
    },
    select_rows: {
      label: "Select Rows",
      description: "Read rows from a table, filtered and sorted.",
      keyPrefix: "mysql_rows",
      install: "database",
      docs: { result: "{ rows, rowCount, fields, truncated, insertId }." },
      output: rowsOutput,
      sample: mysqlSamples.select,
      config: z.object({
        table: z.json().default(""),
        where: z.array(pairSchema).default([]),
        orderBy: z.json().default(""),
        direction: z.enum(directions).default("asc"),
        limit: z.json().default(String(defaultSelectLimit)),
      }),
      fields: [
        tableField,
        whereField("Rows must match every condition. Leave empty to read all rows."),
        { kind: "text", name: "orderBy", label: "Order by", placeholder: "created_at" },
        {
          kind: "select",
          name: "direction",
          label: "Direction",
          options: [
            { value: "asc", label: "Ascending" },
            { value: "desc", label: "Descending" },
          ],
        },
        {
          kind: "text",
          name: "limit",
          label: "Limit",
          placeholder: String(defaultSelectLimit),
          help: `Up to ${maxRows}.`,
        },
      ],
      run: async (context) => {
        const { config } = context;
        const limit = wholeNumberOf(config.limit, defaultSelectLimit, maxRows, "Limit");
        const statement = selectStatement({
          table: textOf(config.table),
          where: assignmentsOf(config.where, "Where"),
          orderBy: textOf(config.orderBy).trim(),
          direction: config.direction,
          limit,
        });
        return { output: await run(context, statement) };
      },
    },
    insert_rows: {
      label: "Insert Rows",
      description: "Add one or many rows to a table, or update them when they already exist.",
      keyPrefix: "mysql_insert",
      install: "database",
      docs: {
        result: "{ rowCount, insertId }. MySQL counts a row that replaced an existing one twice.",
      },
      output: insertedOutput,
      sample: mysqlSamples.insert,
      config: z.object({
        table: z.json().default(""),
        rows: z.json().default(""),
        onDuplicate: z.enum(duplicateActions).default("error"),
      }),
      fields: [
        tableField,
        {
          kind: "code",
          language: "json",
          name: "rows",
          label: "Rows",
          placeholder: '{ "email": "{{ trigger.body.email }}" }',
          help: "An object of column names and values, or a list of them.",
        },
        {
          kind: "select",
          name: "onDuplicate",
          label: "On duplicate key",
          options: [
            { value: "error", label: "Fail" },
            { value: "ignore", label: "Skip the row" },
            { value: "update", label: "Update the row" },
          ],
          help: "What to do when a row has the same primary key or unique value as one already there.",
        },
      ],
      run: async (context) => {
        const { config } = context;
        const table = textOf(config.table);
        const rows = rowsOf(config.rows);
        if (rows.length === 0) {
          tableOf(table);
          return { output: { rowCount: 0, insertId: null } };
        }
        const statement = insertStatement({ table, rows, onDuplicate: config.onDuplicate });
        const { rowCount, insertId } = await run(context, statement);
        return { output: { rowCount, insertId } };
      },
    },
    update_rows: {
      label: "Update Rows",
      description: "Change the rows that match your conditions.",
      keyPrefix: "mysql_update",
      install: "database",
      docs: { result: "{ rowCount } with how many rows matched the conditions." },
      output: changedOutput,
      sample: mysqlSamples.update,
      config: z.object({
        table: z.json().default(""),
        where: z.array(pairSchema).default([]),
        set: z.array(pairSchema).default([]),
      }),
      fields: [
        tableField,
        whereField("Rows must match every condition. At least one is required."),
        {
          kind: "pairs",
          name: "set",
          label: "Set",
          keyPlaceholder: "Column",
          valuePlaceholder: "New value",
        },
      ],
      run: async (context) => {
        const { config } = context;
        const statement = updateStatement({
          table: textOf(config.table),
          set: assignmentsOf(config.set, "Set"),
          where: assignmentsOf(config.where, "Where"),
        });
        const { rowCount } = await run(context, statement);
        return { output: { rowCount } };
      },
    },
    delete_rows: {
      label: "Delete Rows",
      description: "Delete the rows that match your conditions.",
      keyPrefix: "mysql_delete",
      install: "database",
      docs: { result: "{ rowCount } with how many rows were deleted." },
      output: changedOutput,
      sample: mysqlSamples.delete,
      config: z.object({
        table: z.json().default(""),
        where: z.array(pairSchema).default([]),
      }),
      fields: [
        tableField,
        whereField("Rows must match every condition. At least one is required."),
      ],
      run: async (context) => {
        const { config } = context;
        const statement = deleteStatement({
          table: textOf(config.table),
          where: assignmentsOf(config.where, "Where"),
        });
        const { rowCount } = await run(context, statement);
        return { output: { rowCount } };
      },
    },
    list_tables: {
      label: "List Tables",
      description: "List the tables and views in a database.",
      keyPrefix: "mysql_tables",
      install: "database",
      docs: { result: "{ tables: [{ schema, name, type }], count }." },
      output: tablesOutput,
      sample: mysqlSamples.tables,
      config: z.object({ database: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "database",
          label: "Database",
          placeholder: "app",
          help: "Optional. Every database the user can see is listed when empty, apart from the system ones.",
        },
      ],
      run: async (context) => {
        const { rows } = await run(
          context,
          listTablesStatement(textOf(context.config.database).trim()),
        );
        return { output: { tables: rows, count: rows.length } };
      },
    },
    describe_table: {
      label: "Describe Table",
      description: "Get the columns of a table, their types and the primary key.",
      keyPrefix: "mysql_table",
      install: "database",
      docs: {
        result:
          "{ schema, table, columns: [{ name, type, nullable, default, primaryKey, autoIncrement }] }.",
      },
      output: tableOutput,
      sample: mysqlSamples.table,
      config: z.object({ table: z.json().default("") }),
      fields: [tableField],
      run: async (context) => {
        const table = textOf(context.config.table);
        const { name } = tableOf(table);
        const { rows } = await run(context, describeTableStatement(table));
        if (rows.length === 0) {
          throw new Error(`There is no table called ${table.trim()}, or it has no columns.`);
        }
        const schema = rows[0]?.schema ?? null;
        const columns = rows.map(({ schema: _schema, ...column }) => ({
          ...column,
          nullable: isTrue(column.nullable),
          primaryKey: isTrue(column.primaryKey),
          autoIncrement: isTrue(column.autoIncrement),
        }));
        return { output: { schema, table: name, columns } };
      },
    },
  },
});
