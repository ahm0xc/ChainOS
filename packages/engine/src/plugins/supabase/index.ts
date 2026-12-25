import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { pairSchema } from "../core/schemas.ts";
import { isFileValue, megabytesOf, mimeHeaderOf } from "../files.ts";
import {
  callSupabase,
  failureOf,
  isRecord,
  keyOf,
  listOf,
  numberOf,
  projectUrlOf,
  requestOf,
  stringOf,
} from "./api.ts";
import type { SupabaseRequest } from "./api.ts";
import {
  columnListOf,
  columnOf,
  filterParamsOf,
  filtersOf,
  functionNameOf,
  headerPairsOf,
  integerOf,
  isBlank,
  objectOf,
  objectPathOf,
  optionalTextOf,
  requiredFiltersOf,
  requireText,
  rowsOf,
  schemaNameOf,
  segmentOf,
  userIdOf,
} from "./input.ts";
import {
  changeOutput,
  deletedFileOutput,
  deletedUserOutput,
  downloadOutput,
  fileListOutput,
  functionOutput,
  newRowOutput,
  rowsOutput,
  rpcOutput,
  signedUrlOutput,
  singleRowOutput,
  uploadOutput,
  userListOutput,
  userOutput,
} from "./outputs.ts";
import { supabaseSamples } from "./samples.ts";
import { supabaseSetup, supabaseWebhookSetup } from "./setup.ts";
import { changeOf, isSignedWith, isWantedTable, webhookSecretOf } from "./webhook.ts";

const yesNo = ["yes", "no"] as const;
const directions = ["asc", "desc"] as const;
const functionMethods = ["POST", "GET", "PUT", "PATCH", "DELETE"] as const;
const intervals = ["1", "5", "15", "30", "60"] as const;

const defaultLimit = 100;
const maxLimit = 1000;
const maxOffset = 1_000_000_000;
const defaultExpirySeconds = 3600;
const maxExpirySeconds = 31_536_000;
const defaultPerPage = 50;
const transferTimeoutMs = 120_000;
const replyTooLarge = "The response is larger than";

const yesNoOptions = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const tableField: FieldSpec = {
  kind: "text",
  name: "table",
  label: "Table",
  placeholder: "orders",
  help: "The name of a table or view.",
};

const schemaField: FieldSpec = {
  kind: "text",
  name: "schema",
  label: "Schema",
  placeholder: "public",
  help: "A schema other than public must be exposed in the Data API settings.",
};

const filtersField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "filters",
  label: "Filters",
  placeholder: '[{ "column": "status", "operator": "eq", "value": "paid" }]',
  help: "A list of filters that must all match. Operators: eq, neq, gt, gte, lt, lte, like, ilike, is, in.",
};

const rowsField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "rows",
  label: "Rows",
  placeholder: '{ "status": "new", "total": 20 }',
  help: "One JSON object, or a list of objects with the same keys.",
};

const returnRowsField: FieldSpec = {
  kind: "select",
  name: "returnRows",
  label: "Return the rows",
  options: yesNoOptions,
};

const bucketField: FieldSpec = {
  kind: "text",
  name: "bucket",
  label: "Bucket",
  placeholder: "avatars",
};

const pathField: FieldSpec = {
  kind: "text",
  name: "path",
  label: "File path",
  placeholder: "users/ada.png",
  help: "The path inside the bucket.",
};

const userIdField: FieldSpec = {
  kind: "text",
  name: "userId",
  label: "User ID",
  placeholder: "{{ trigger.record.user_id }}",
};

const tableConfig = {
  table: z.json().default(""),
  schema: z.json().default("public"),
};

const requireTable = (config: Record<string, JsonValue>) =>
  isBlank(config.table) ? "Enter a table." : null;

const requireRows = (config: Record<string, JsonValue>) =>
  requireTable(config) ?? (isBlank(config.rows) ? "Enter the rows." : null);

const requireFilters = (config: Record<string, JsonValue>) =>
  requireTable(config) ?? (isBlank(config.filters) ? "Add at least one filter." : null);

const requireObject = (config: Record<string, JsonValue>) => {
  if (isBlank(config.bucket)) return "Enter a bucket.";
  return isBlank(config.path) ? "Enter a file path." : null;
};

const requireUser = (config: Record<string, JsonValue>) =>
  isBlank(config.userId) ? "Enter a user ID." : null;

function tablePathOf(table: JsonValue) {
  return `/rest/v1/${segmentOf(table, "a table")}`;
}

function rowsResult(body: JsonValue) {
  const rows = listOf(body);
  return { output: { rows, count: rows.length } };
}

async function writeRows(call: {
  http: PluginHttp;
  values: InstallValues | null;
  request: SupabaseRequest;
  schema: JsonValue;
  prefer: string[];
  returnRows: boolean;
}) {
  try {
    const response = await callSupabase({
      http: call.http,
      values: call.values,
      request: {
        ...call.request,
        headers: {
          "Content-Profile": schemaNameOf(call.schema),
          Prefer: [
            ...call.prefer,
            call.returnRows ? "return=representation" : "return=minimal",
          ].join(","),
        },
      },
    });
    return rowsResult(response.body);
  } catch (error) {
    // The change is already saved by the time the reply is read, so failing here would invite a retry
    // that writes it twice.
    if (!(error instanceof Error && error.message.startsWith(replyTooLarge))) throw error;
    return { output: { rows: [], count: null, tooLarge: true } };
  }
}

function userOf(value: JsonValue) {
  const body = isRecord(value) ? value : {};
  const user = isRecord(body.user) ? body.user : body;
  return {
    id: stringOf(user.id) ?? "",
    email: stringOf(user.email) || null,
    phone: stringOf(user.phone) || null,
    role: stringOf(user.role) || null,
    userMetadata: isRecord(user.user_metadata) ? user.user_metadata : {},
    appMetadata: isRecord(user.app_metadata) ? user.app_metadata : {},
    emailConfirmedAt: stringOf(user.email_confirmed_at),
    lastSignInAt: stringOf(user.last_sign_in_at),
    createdAt: stringOf(user.created_at),
    updatedAt: stringOf(user.updated_at),
  };
}

function storedFileOf(value: JsonValue, folder: string) {
  const item = isRecord(value) ? value : {};
  const metadata = isRecord(item.metadata) ? item.metadata : {};
  const name = stringOf(item.name) ?? "";
  return {
    name,
    path: folder ? `${folder}/${name}` : name,
    isFolder: stringOf(item.id) === null,
    id: stringOf(item.id),
    size: numberOf(metadata.size),
    mimeType: stringOf(metadata.mimetype),
    createdAt: stringOf(item.created_at),
    updatedAt: stringOf(item.updated_at),
  };
}

function cursorValueOf(row: JsonValue | undefined, column: string) {
  const value = isRecord(row) ? row[column] : undefined;
  if (typeof value !== "string" && typeof value !== "number") {
    throw new Error(`The column ${column} must hold numbers or dates to find new rows.`);
  }
  return value;
}

const plainColumnPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

function idOf(row: JsonValue | undefined) {
  const id = isRecord(row) ? row.id : undefined;
  return typeof id === "string" || typeof id === "number" ? id : null;
}

// Without an id, ordering by every plain column keeps rows in the same place from one batch to the next.
function stableOrderOf(row: JsonValue | undefined, column: string) {
  const others = Object.entries(isRecord(row) ? row : {}).flatMap(([name, value]) =>
    name !== column && value !== null && typeof value !== "object" && plainColumnPattern.test(name)
      ? [name]
      : [],
  );
  return [column, ...others].map((name) => `${name}.asc`).join(",");
}

async function pollNewRows(call: {
  http: PluginHttp;
  values: InstallValues | null;
  table: JsonValue;
  schema: JsonValue;
  cursorColumn: JsonValue;
  filters: JsonValue;
  state: JsonValue;
  limit: number;
}) {
  const column = columnOf(optionalTextOf(call.cursorColumn) ?? "id", "a column");
  const state = isRecord(call.state) ? call.state : null;
  const cursor = state?.cursor ?? null;

  async function rowsWhere(
    conditions: [column: string, condition: string][],
    order: string,
    limit: number,
    offset = 0,
  ) {
    const params = filterParamsOf(filtersOf(call.filters));
    params.append(column, "not.is.null");
    for (const [name, condition] of conditions) params.append(name, condition);
    params.set("select", "*");
    params.set("order", order);
    params.set("limit", String(limit));
    if (offset > 0) params.set("offset", String(offset));
    const response = await callSupabase({
      http: call.http,
      values: call.values,
      request: {
        path: tablePathOf(call.table),
        params,
        headers: { "Accept-Profile": schemaNameOf(call.schema) },
      },
    });
    return listOf(response.body);
  }

  // More rows share one value than a check may return, so that value is read in batches,
  // by id where there is one, until every row holding it has been passed on.
  async function tiedBatch(
    value: string | number,
    mark: { after: string | number | null } | { skip: number; order: string },
  ) {
    const equal: [string, string] = [column, `eq.${textOf(value)}`];
    if ("skip" in mark) {
      const items = await rowsWhere([equal], mark.order, call.limit, mark.skip);
      const next = { cursor: value, skip: mark.skip + items.length, order: mark.order };
      return { items, state: items.length < call.limit ? { cursor: value } : next };
    }
    const after: [string, string][] =
      mark.after === null ? [] : [["id", `gt.${textOf(mark.after)}`]];
    const items = await rowsWhere([equal, ...after], "id.asc", call.limit);
    const next = { cursor: value, after: idOf(items.at(-1)) };
    return { items, state: items.length < call.limit ? { cursor: value } : next };
  }

  if (!state) {
    const newest = await rowsWhere([], `${column}.desc`, 1);
    return {
      items: [],
      state: { cursor: newest.length > 0 ? cursorValueOf(newest[0], column) : null },
    };
  }
  if (typeof cursor === "string" || typeof cursor === "number") {
    const { after, skip, order } = state;
    const mark =
      typeof after === "string" || typeof after === "number"
        ? { after }
        : typeof skip === "number" && typeof order === "string"
          ? { skip, order }
          : null;
    if (mark) {
      const tied = await tiedBatch(cursor, mark);
      if (tied.items.length > 0) return tied;
    }
  }
  const newer: [string, string][] = cursor === null ? [] : [[column, `gt.${textOf(cursor)}`]];
  const rows = await rowsWhere(newer, `${column}.asc`, call.limit + 1);
  let items = rows.slice(0, call.limit);
  if (rows.length > call.limit) {
    const next = cursorValueOf(rows[call.limit], column);
    const complete = items.filter((row) => cursorValueOf(row, column) !== next);
    if (complete.length === 0) {
      return column !== "id" && rows.every((row) => idOf(row) !== null)
        ? tiedBatch(next, { after: null })
        : tiedBatch(next, { skip: 0, order: stableOrderOf(rows[0], column) });
    }
    items = complete;
  }
  const last = items.at(-1);
  return { items, state: { cursor: last ? cursorValueOf(last, column) : cursor } };
}

export const supabasePlugin = definePlugin({
  id: "supabase",
  name: "Supabase",
  description: "Read and write your database, files, users and Edge Functions.",
  icon: "Database",
  hosts: ["*"],
  installs: {
    api_key: {
      label: "Supabase project",
      description: "Work with one project using its secret or service_role key.",
      setupGuide: "/general/plugins/supabase/#set-up",
      setup: supabaseSetup,
      fields: [
        {
          kind: "text",
          name: "url",
          label: "Project URL",
          placeholder: "https://abcdefgh.supabase.co",
        },
        {
          kind: "secret",
          name: "apiKey",
          label: "Secret or service_role key",
          placeholder: "sb_secret_...",
        },
      ],
      test: async ({ values, http }) => {
        keyOf(values);
        await callSupabase({
          http,
          values,
          request: {
            path: "/auth/v1/admin/users",
            params: new URLSearchParams({ page: "1", per_page: "1" }),
          },
        });
        return `Connected to ${new URL(projectUrlOf(values)).host}.`;
      },
    },
    webhook: {
      label: "Supabase webhook",
      description: "Receive Database Webhooks, protected by a secret header.",
      setupGuide: "/general/plugins/supabase/#add-the-database-webhook",
      setup: supabaseWebhookSetup,
      fields: [{ kind: "secret", name: "webhookSecret", label: "Webhook secret" }],
      test: async ({ values }) => {
        webhookSecretOf(values);
        return "The secret is long enough. It is checked for real when the first event arrives.";
      },
    },
  },
  triggers: {
    row_changed: {
      kind: "webhook",
      label: "Row Changed",
      description: "Start the workflow when a Database Webhook reports a changed row.",
      keyPrefix: "supabase_change",
      install: "webhook",
      docs: {
        result:
          "{ type, table, schema, record, old_record }. type is INSERT, UPDATE or DELETE. record is null for DELETE and old_record is null for INSERT. Runs only while the workflow is published and on.",
      },
      output: changeOutput,
      sample: supabaseSamples.change,
      config: z.object({
        table: z.json().default(""),
        onInsert: z.enum(yesNo).default("yes"),
        onUpdate: z.enum(yesNo).default("yes"),
        onDelete: z.enum(yesNo).default("yes"),
      }),
      fields: [
        {
          kind: "text",
          name: "table",
          label: "Only this table",
          placeholder: "public.orders",
          help: "Optional. A table name, with or without its schema.",
        },
        { kind: "select", name: "onInsert", label: "Run on inserts", options: yesNoOptions },
        { kind: "select", name: "onUpdate", label: "Run on updates", options: yesNoOptions },
        { kind: "select", name: "onDelete", label: "Run on deletes", options: yesNoOptions },
      ],
      validate: (config) =>
        config.onInsert === "no" && config.onUpdate === "no" && config.onDelete === "no"
          ? "Choose at least one kind of change."
          : null,
      method: () => "POST",
      parse: ({ request, config, installed }): WebhookParseResult => {
        if (!isSignedWith(request.headers, installed)) {
          return {
            response: {
              status: 401,
              headers: {},
              body: { error: "The x-chainos-secret header does not match the webhook secret." },
            },
          };
        }
        const change = changeOf(request.body);
        const wanted = {
          INSERT: config.onInsert,
          UPDATE: config.onUpdate,
          DELETE: config.onDelete,
        }[change.type];
        if (wanted === "no" || !isWantedTable(change, textOf(config.table))) {
          return { response: { status: 200, headers: {}, body: { skipped: true } } };
        }
        return { payload: change };
      },
    },
    new_row: {
      kind: "poll",
      label: "New Row",
      description: "Check a table on a timer and start a run for each new row.",
      keyPrefix: "supabase_new_row",
      install: "api_key",
      docs: {
        result:
          "The new row, with a field for each column. The table is checked on a timer while the workflow is published and on.",
      },
      output: newRowOutput,
      sample: supabaseSamples.order,
      config: z.object({
        ...tableConfig,
        cursorColumn: z.json().default("id"),
        filters: z.json().default(""),
        interval: z.enum(intervals).default("5"),
      }),
      fields: [
        tableField,
        schemaField,
        {
          kind: "text",
          name: "cursorColumn",
          label: "Ordering column",
          placeholder: "id",
          help: "A column that only grows for new rows, such as an identity id or created_at.",
        },
        filtersField,
        {
          kind: "select",
          name: "interval",
          label: "Check every",
          help: "Your plan may set a longer minimum.",
          options: [
            { value: "1", label: "Minute" },
            { value: "5", label: "5 minutes" },
            { value: "15", label: "15 minutes" },
            { value: "30", label: "30 minutes" },
            { value: "60", label: "Hour" },
          ],
        },
      ],
      validate: requireTable,
      everyMinutes: (config) => Number(config.interval),
      poll: ({ config, installed, http, state, limit }) =>
        pollNewRows({
          http,
          values: installed,
          table: config.table,
          schema: config.schema,
          cursorColumn: config.cursorColumn,
          filters: config.filters,
          state,
          limit,
        }),
    },
  },
  actions: {
    select_rows: {
      label: "Select Rows",
      description: "Read rows from a table, with filters and sorting.",
      keyPrefix: "supabase_rows",
      install: "api_key",
      docs: {
        result: "{ rows, count }, or { found, row } when Return a single row is on.",
      },
      output: (config) => (config.single === "yes" ? singleRowOutput : rowsOutput),
      sample: (config) =>
        config.single === "yes" ? supabaseSamples.singleRow : supabaseSamples.rows,
      config: z.object({
        ...tableConfig,
        columns: z.json().default(""),
        filters: z.json().default(""),
        orderBy: z.json().default(""),
        direction: z.enum(directions).default("asc"),
        limit: z.json().default(String(defaultLimit)),
        offset: z.json().default(""),
        single: z.enum(yesNo).default("no"),
      }),
      fields: [
        tableField,
        schemaField,
        {
          kind: "text",
          name: "columns",
          label: "Columns",
          placeholder: "id, status, total",
          help: "Optional. Every column when empty.",
        },
        filtersField,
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
          label: "Most rows",
          help: `From 1 to ${maxLimit}. Default ${defaultLimit}.`,
        },
        { kind: "text", name: "offset", label: "Skip rows", placeholder: "0" },
        { kind: "select", name: "single", label: "Return a single row", options: yesNoOptions },
      ],
      validate: requireTable,
      run: async ({ config, installed, http }) => {
        const limit = integerOf(config.limit, {
          label: "Most rows",
          min: 1,
          max: maxLimit,
          fallback: defaultLimit,
        });
        const offset = integerOf(config.offset, {
          label: "Skip rows",
          min: 0,
          max: maxOffset,
          fallback: 0,
        });
        const params = filterParamsOf(filtersOf(config.filters));
        params.set("select", columnListOf(config.columns) ?? "*");
        if (!isBlank(config.orderBy)) {
          params.set("order", `${columnOf(config.orderBy, "a column")}.${config.direction}`);
        }
        params.set("limit", String(config.single === "yes" ? 1 : limit));
        if (offset > 0) params.set("offset", String(offset));
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            path: tablePathOf(config.table),
            params,
            headers: { "Accept-Profile": schemaNameOf(config.schema) },
          },
        });
        if (config.single !== "yes") return rowsResult(response.body);
        const row = listOf(response.body)[0] ?? null;
        return { output: { found: row !== null, row } };
      },
    },
    insert_rows: {
      label: "Insert Rows",
      description: "Add one or more rows to a table.",
      keyPrefix: "supabase_insert",
      install: "api_key",
      docs: {
        result:
          "{ rows, count }. Both are empty when Return the rows is off. When the rows are over 5 MB they are saved but not returned: count is null and tooLarge is true.",
      },
      output: rowsOutput,
      sample: supabaseSamples.rows,
      config: z.object({
        ...tableConfig,
        rows: z.json().default(""),
        returnRows: z.enum(yesNo).default("yes"),
      }),
      fields: [tableField, schemaField, rowsField, returnRowsField],
      validate: requireRows,
      run: ({ config, installed, http }) =>
        writeRows({
          http,
          values: installed,
          schema: config.schema,
          prefer: [],
          returnRows: config.returnRows === "yes",
          request: { method: "POST", path: tablePathOf(config.table), json: rowsOf(config.rows) },
        }),
    },
    upsert_rows: {
      label: "Upsert Rows",
      description: "Insert rows, or update the ones that already exist.",
      keyPrefix: "supabase_upsert",
      install: "api_key",
      docs: {
        result:
          "{ rows, count }. Rows skipped as duplicates are not returned. When the rows are over 5 MB they are saved but not returned: count is null and tooLarge is true.",
      },
      output: rowsOutput,
      sample: supabaseSamples.rows,
      config: z.object({
        ...tableConfig,
        rows: z.json().default(""),
        onConflict: z.json().default(""),
        ignoreDuplicates: z.enum(yesNo).default("no"),
        returnRows: z.enum(yesNo).default("yes"),
      }),
      fields: [
        tableField,
        schemaField,
        rowsField,
        {
          kind: "text",
          name: "onConflict",
          label: "Conflict columns",
          placeholder: "email",
          help: "Optional. Unique columns that decide whether a row exists. The primary key when empty.",
        },
        {
          kind: "select",
          name: "ignoreDuplicates",
          label: "Ignore duplicates",
          help: "Leaves existing rows unchanged.",
          options: yesNoOptions,
        },
        returnRowsField,
      ],
      validate: requireRows,
      run: ({ config, installed, http }) => {
        const conflict = columnListOf(config.onConflict);
        const resolution = config.ignoreDuplicates === "yes" ? "ignore" : "merge";
        return writeRows({
          http,
          values: installed,
          schema: config.schema,
          prefer: [`resolution=${resolution}-duplicates`],
          returnRows: config.returnRows === "yes",
          request: {
            method: "POST",
            path: tablePathOf(config.table),
            ...(conflict ? { params: new URLSearchParams({ on_conflict: conflict }) } : {}),
            json: rowsOf(config.rows),
          },
        });
      },
    },
    update_rows: {
      label: "Update Rows",
      description: "Change the rows that match the filters.",
      keyPrefix: "supabase_update",
      install: "api_key",
      docs: {
        result:
          "{ rows, count } with the rows after the change. When they are over 5 MB the change is made but they are not returned: count is null and tooLarge is true.",
      },
      output: rowsOutput,
      sample: supabaseSamples.rows,
      config: z.object({
        ...tableConfig,
        filters: z.json().default(""),
        values: z.json().default(""),
      }),
      fields: [
        tableField,
        schemaField,
        filtersField,
        {
          kind: "code",
          language: "json",
          name: "values",
          label: "Values",
          placeholder: '{ "status": "shipped" }',
          help: "The columns to change and their new values.",
        },
      ],
      validate: (config) =>
        requireFilters(config) ?? (isBlank(config.values) ? "Enter the values." : null),
      run: ({ config, installed, http }) => {
        const params = filterParamsOf(requiredFiltersOf(config.filters, "update"));
        const values = objectOf(config.values, "Values");
        if (!values || Object.keys(values).length === 0) throw new Error("Enter the values.");
        return writeRows({
          http,
          values: installed,
          schema: config.schema,
          prefer: [],
          returnRows: true,
          request: { method: "PATCH", path: tablePathOf(config.table), params, json: values },
        });
      },
    },
    delete_rows: {
      label: "Delete Rows",
      description: "Delete the rows that match the filters.",
      keyPrefix: "supabase_delete",
      install: "api_key",
      docs: {
        result:
          "{ rows, count } with the deleted rows. When they are over 5 MB they are deleted but not returned: count is null and tooLarge is true.",
      },
      output: rowsOutput,
      sample: supabaseSamples.rows,
      config: z.object({ ...tableConfig, filters: z.json().default("") }),
      fields: [tableField, schemaField, filtersField],
      validate: requireFilters,
      run: ({ config, installed, http }) =>
        writeRows({
          http,
          values: installed,
          schema: config.schema,
          prefer: [],
          returnRows: true,
          request: {
            method: "DELETE",
            path: tablePathOf(config.table),
            params: filterParamsOf(requiredFiltersOf(config.filters, "delete")),
          },
        }),
    },
    call_function: {
      label: "Call Function",
      description: "Run a database function (RPC).",
      keyPrefix: "supabase_rpc",
      install: "api_key",
      docs: { result: "{ result } with whatever the function returned." },
      output: rpcOutput,
      sample: supabaseSamples.rpc,
      config: z.object({
        name: z.json().default(""),
        schema: z.json().default("public"),
        args: z.json().default(""),
      }),
      fields: [
        { kind: "text", name: "name", label: "Function name", placeholder: "order_total" },
        schemaField,
        {
          kind: "code",
          language: "json",
          name: "args",
          label: "Arguments",
          placeholder: '{ "order_id": 42 }',
          help: "Optional. A JSON object with one field per argument.",
        },
      ],
      validate: (config) => (isBlank(config.name) ? "Enter the function name." : null),
      run: async ({ config, installed, http }) => {
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: "POST",
            path: `/rest/v1/rpc/${segmentOf(config.name, "a function name")}`,
            headers: { "Content-Profile": schemaNameOf(config.schema) },
            json: objectOf(config.args, "Arguments") ?? {},
          },
        });
        return { output: { result: response.body === "" ? null : response.body } };
      },
    },
    upload_file: {
      label: "Upload File",
      description: "Store a file in a Storage bucket.",
      keyPrefix: "supabase_upload",
      install: "api_key",
      docs: { result: "{ bucket, path, id, size, mimeType }." },
      output: uploadOutput,
      sample: supabaseSamples.upload,
      config: z.object({
        bucket: z.json().default(""),
        path: z.json().default(""),
        file: z.json().default(""),
        contentType: z.json().default(""),
        upsert: z.enum(yesNo).default("no"),
      }),
      fields: [
        bucketField,
        pathField,
        {
          kind: "text",
          name: "file",
          label: "File",
          placeholder: "{{ download.file }}",
          help: "A file from an earlier node, of at most 5 MB. For larger files, create a signed URL or use Supabase's own upload tools.",
        },
        {
          kind: "text",
          name: "contentType",
          label: "Content type",
          placeholder: "image/png",
          help: "Optional. The file's own type when empty.",
        },
        {
          kind: "select",
          name: "upsert",
          label: "Replace an existing file",
          options: yesNoOptions,
        },
      ],
      validate: (config) =>
        requireObject(config) ?? (isBlank(config.file) ? "Choose a file." : null),
      run: async ({ config, installed, http, files, limits }) => {
        const bucket = requireText(config.bucket, "Enter a bucket.");
        const { path, encoded } = objectPathOf(config.path);
        if (!isFileValue(config.file)) {
          throw new Error("File must be a file from an earlier node, such as {{ download.file }}.");
        }
        if (config.file.size > limits.maxHttpRequestBytes) {
          throw new Error(
            `${config.file.name || "The file"} is larger than ${megabytesOf(limits.maxHttpRequestBytes)} MB, which is the most Upload File can send.`,
          );
        }
        const bytes = await files.bytes(config.file, limits.maxHttpRequestBytes);
        const mimeType = mimeHeaderOf(
          optionalTextOf(config.contentType) ??
            (config.file.mimeType || "application/octet-stream"),
        );
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: "POST",
            path: `/storage/v1/object/${segmentOf(bucket, "a bucket")}/${encoded}`,
            headers: { "Content-Type": mimeType, "x-upsert": String(config.upsert === "yes") },
            bodyBytes: bytes,
            timeoutMs: transferTimeoutMs,
          },
        });
        const body = isRecord(response.body) ? response.body : {};
        return {
          output: { bucket, path, id: stringOf(body.Id), size: bytes.byteLength, mimeType },
        };
      },
    },
    download_file: {
      label: "Download File",
      description: "Get a file from a Storage bucket.",
      keyPrefix: "supabase_download",
      install: "api_key",
      docs: { result: "{ bucket, path, file }. file can be passed to nodes that take a file." },
      output: downloadOutput,
      sample: supabaseSamples.download,
      config: z.object({ bucket: z.json().default(""), path: z.json().default("") }),
      fields: [bucketField, pathField],
      validate: requireObject,
      run: async ({ config, installed, http }) => {
        const bucket = requireText(config.bucket, "Enter a bucket.");
        const { path, encoded } = objectPathOf(config.path);
        const response = await http.downloadFile(
          {
            ...requestOf(installed, {
              path: `/storage/v1/object/${segmentOf(bucket, "a bucket")}/${encoded}`,
              timeoutMs: transferTimeoutMs,
            }),
            failOnErrorStatus: false,
          },
          { name: path.split("/").at(-1)! },
        );
        if (!response.file) throw new Error(failureOf(response.status, response.body));
        return { output: { bucket, path, file: response.file } };
      },
    },
    create_signed_url: {
      label: "Create Signed URL",
      description: "Make a temporary link to a private file.",
      keyPrefix: "supabase_signed_url",
      install: "api_key",
      docs: { result: "{ url, expiresIn }." },
      output: signedUrlOutput,
      sample: supabaseSamples.signedUrl,
      config: z.object({
        bucket: z.json().default(""),
        path: z.json().default(""),
        expiresIn: z.json().default(String(defaultExpirySeconds)),
      }),
      fields: [
        bucketField,
        pathField,
        {
          kind: "text",
          name: "expiresIn",
          label: "Expires in seconds",
          help: `Default ${defaultExpirySeconds}.`,
        },
      ],
      validate: requireObject,
      run: async ({ config, installed, http }) => {
        const bucket = segmentOf(config.bucket, "a bucket");
        const { encoded } = objectPathOf(config.path);
        const expiresIn = integerOf(config.expiresIn, {
          label: "Expires in seconds",
          min: 1,
          max: maxExpirySeconds,
          fallback: defaultExpirySeconds,
        });
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: "POST",
            path: `/storage/v1/object/sign/${bucket}/${encoded}`,
            json: { expiresIn },
          },
        });
        const signed = isRecord(response.body) ? stringOf(response.body.signedURL) : null;
        if (!signed?.startsWith("/")) throw new Error("Supabase did not return a signed URL.");
        return {
          output: { url: `${projectUrlOf(installed)}/storage/v1${signed}`, expiresIn },
        };
      },
    },
    list_files: {
      label: "List Files",
      description: "List the files and folders in a bucket.",
      keyPrefix: "supabase_files",
      install: "api_key",
      docs: { result: "{ files, count }." },
      output: fileListOutput,
      sample: supabaseSamples.files,
      config: z.object({
        bucket: z.json().default(""),
        prefix: z.json().default(""),
        limit: z.json().default(String(defaultLimit)),
      }),
      fields: [
        bucketField,
        {
          kind: "text",
          name: "prefix",
          label: "Folder",
          placeholder: "users",
          help: "Optional. The top of the bucket when empty.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          help: `From 1 to ${maxLimit}. Default ${defaultLimit}.`,
        },
      ],
      validate: (config) => (isBlank(config.bucket) ? "Enter a bucket." : null),
      run: async ({ config, installed, http }) => {
        const folder = (optionalTextOf(config.prefix) ?? "").replace(/^\/+|\/+$/g, "");
        const limit = integerOf(config.limit, {
          label: "Most results",
          min: 1,
          max: maxLimit,
          fallback: defaultLimit,
        });
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: "POST",
            path: `/storage/v1/object/list/${segmentOf(config.bucket, "a bucket")}`,
            json: { prefix: folder, limit, offset: 0, sortBy: { column: "name", order: "asc" } },
          },
        });
        const files = listOf(response.body).map((item) => storedFileOf(item, folder));
        return { output: { files, count: files.length } };
      },
    },
    delete_file: {
      label: "Delete File",
      description: "Delete a file from a bucket.",
      keyPrefix: "supabase_delete_file",
      install: "api_key",
      docs: { result: "{ deleted, bucket, path }." },
      output: deletedFileOutput,
      sample: supabaseSamples.deletedFile,
      config: z.object({ bucket: z.json().default(""), path: z.json().default("") }),
      fields: [bucketField, pathField],
      validate: requireObject,
      run: async ({ config, installed, http }) => {
        const bucket = requireText(config.bucket, "Enter a bucket.");
        const { path } = objectPathOf(config.path);
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: "DELETE",
            path: `/storage/v1/object/${segmentOf(bucket, "a bucket")}`,
            json: { prefixes: [path] },
          },
        });
        return { output: { deleted: listOf(response.body).length > 0, bucket, path } };
      },
    },
    create_user: {
      label: "Create User",
      description: "Add a user to Supabase Auth.",
      keyPrefix: "supabase_user",
      install: "api_key",
      docs: {
        result:
          "{ id, email, phone, role, userMetadata, appMetadata, emailConfirmedAt, lastSignInAt, createdAt, updatedAt }.",
      },
      output: userOutput,
      sample: supabaseSamples.user,
      config: z.object({
        email: z.json().default(""),
        password: z.json().default(""),
        emailConfirm: z.enum(yesNo).default("no"),
        userMetadata: z.json().default(""),
      }),
      fields: [
        { kind: "text", name: "email", label: "Email", placeholder: "ada@example.com" },
        {
          kind: "text",
          name: "password",
          label: "Password",
          help: "Optional. Without one, the user cannot sign in with a password.",
        },
        {
          kind: "select",
          name: "emailConfirm",
          label: "Mark the email as confirmed",
          options: yesNoOptions,
        },
        {
          kind: "code",
          language: "json",
          name: "userMetadata",
          label: "User metadata",
          placeholder: '{ "name": "Ada" }',
        },
      ],
      validate: (config) => (isBlank(config.email) ? "Enter an email." : null),
      run: async ({ config, installed, http }) => {
        const password = isBlank(config.password) ? null : textOf(config.password);
        const metadata = objectOf(config.userMetadata, "User metadata");
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: "POST",
            path: "/auth/v1/admin/users",
            json: {
              email: requireText(config.email, "Enter an email."),
              email_confirm: config.emailConfirm === "yes",
              ...(password ? { password } : {}),
              ...(metadata ? { user_metadata: metadata } : {}),
            },
          },
        });
        return { output: userOf(response.body) };
      },
    },
    get_user: {
      label: "Get User",
      description: "Look up a user by their ID.",
      keyPrefix: "supabase_get_user",
      install: "api_key",
      docs: { result: "The user, in the same form as Create User returns." },
      output: userOutput,
      sample: supabaseSamples.user,
      config: z.object({ userId: z.json().default("") }),
      fields: [userIdField],
      validate: requireUser,
      run: async ({ config, installed, http }) => {
        const response = await callSupabase({
          http,
          values: installed,
          request: { path: `/auth/v1/admin/users/${userIdOf(config.userId)}` },
        });
        return { output: userOf(response.body) };
      },
    },
    list_users: {
      label: "List Users",
      description: "List the users in Supabase Auth, one page at a time.",
      keyPrefix: "supabase_users",
      install: "api_key",
      docs: { result: "{ users, count, page, total }." },
      output: userListOutput,
      sample: supabaseSamples.users,
      config: z.object({
        page: z.json().default("1"),
        perPage: z.json().default(String(defaultPerPage)),
      }),
      fields: [
        { kind: "text", name: "page", label: "Page", placeholder: "1" },
        {
          kind: "text",
          name: "perPage",
          label: "Users per page",
          help: `From 1 to ${maxLimit}. Default ${defaultPerPage}.`,
        },
      ],
      run: async ({ config, installed, http }) => {
        const page = integerOf(config.page, {
          label: "Page",
          min: 1,
          max: maxOffset,
          fallback: 1,
        });
        const perPage = integerOf(config.perPage, {
          label: "Users per page",
          min: 1,
          max: maxLimit,
          fallback: defaultPerPage,
        });
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            path: "/auth/v1/admin/users",
            params: new URLSearchParams({ page: String(page), per_page: String(perPage) }),
          },
        });
        const body = isRecord(response.body) ? response.body : {};
        const users = listOf(body.users).map(userOf);
        const total = Number(response.headers["x-total-count"] ?? NaN);
        return {
          output: {
            users,
            count: users.length,
            page,
            total: Number.isFinite(total) ? total : null,
          },
        };
      },
    },
    delete_user: {
      label: "Delete User",
      description: "Delete a user from Supabase Auth.",
      keyPrefix: "supabase_delete_user",
      install: "api_key",
      docs: { result: "{ deleted, id }." },
      output: deletedUserOutput,
      sample: supabaseSamples.deletedUser,
      config: z.object({ userId: z.json().default("") }),
      fields: [userIdField],
      validate: requireUser,
      run: async ({ config, installed, http }) => {
        const id = userIdOf(config.userId);
        await callSupabase({
          http,
          values: installed,
          request: { method: "DELETE", path: `/auth/v1/admin/users/${id}` },
        });
        return { output: { deleted: true, id } };
      },
    },
    invoke_function: {
      label: "Invoke Edge Function",
      description: "Call one of your Edge Functions.",
      keyPrefix: "supabase_edge",
      install: "api_key",
      docs: { result: "{ status, body }." },
      output: functionOutput,
      sample: supabaseSamples.function,
      config: z.object({
        name: z.json().default(""),
        method: z.enum(functionMethods).default("POST"),
        body: z.json().default(""),
        headers: z.array(pairSchema).default([]),
      }),
      fields: [
        { kind: "text", name: "name", label: "Function name", placeholder: "hello-world" },
        {
          kind: "select",
          name: "method",
          label: "Method",
          options: functionMethods.map((method) => ({ value: method, label: method })),
        },
        {
          kind: "code",
          language: "json",
          name: "body",
          label: "Body",
          placeholder: '{ "name": "Ada" }',
          help: "Optional. Sent as JSON.",
          showWhen: { field: "method", equals: ["POST", "PUT", "PATCH", "DELETE"] },
        },
        {
          kind: "pairs",
          name: "headers",
          label: "Extra headers",
          keyPlaceholder: "Header",
          valuePlaceholder: "Value",
        },
      ],
      validate: (config) => (isBlank(config.name) ? "Enter the function name." : null),
      run: async ({ config, installed, http }) => {
        let json: JsonValue | undefined;
        if (config.method !== "GET" && !isBlank(config.body)) {
          try {
            json =
              typeof config.body === "string"
                ? (JSON.parse(config.body) as JsonValue)
                : config.body;
          } catch {
            throw new Error("Body is not valid JSON.");
          }
        }
        const response = await callSupabase({
          http,
          values: installed,
          request: {
            method: config.method,
            path: `/functions/v1/${functionNameOf(config.name)}`,
            headers: headerPairsOf(config.headers),
            timeoutMs: transferTimeoutMs,
            ...(json !== undefined ? { json } : {}),
          },
        });
        return { output: { status: response.status, body: response.body } };
      },
    },
  },
});
