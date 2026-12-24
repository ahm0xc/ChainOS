import type { JsonValue } from "../../graph.ts";

export type Statement = { text: string; params: JsonValue[] };

export type Assignment = { column: string; value: JsonValue };

export type TableName = { schema: string | null; name: string };

export type OnConflict = { action: "error" | "ignore" | "update"; columns: string[] };

const maxParams = 65_535;

export function quoteIdentifier(name: string) {
  if (!name) throw new Error("A table or column name is empty.");
  if (name.includes("\0")) throw new Error("A table or column name cannot contain a null byte.");
  return `"${name.replaceAll('"', '""')}"`;
}

export function tableOf(source: string): TableName {
  const text = source.trim();
  if (!text) throw new Error("Enter a table name.");
  const part = /\s*(?:"((?:[^"]|"")*)"|([^".]+))\s*(\.|$)/y;
  const parts: string[] = [];
  let separator = ".";
  while (separator === ".") {
    const match = part.exec(text);
    if (!match) break;
    parts.push(match[1] === undefined ? match[2]!.trim() : match[1].replaceAll('""', '"'));
    separator = match[3]!;
  }
  if (separator !== "" || parts.length > 2 || parts.some((item) => !item)) {
    throw new Error(
      `${text} is not a table name. Use users or public.users, and quote a name that holds a dot.`,
    );
  }
  return parts.length === 2
    ? { schema: parts[0]!, name: parts[1]! }
    : { schema: null, name: parts[0]! };
}

export function quoteTable(source: string) {
  const { schema, name } = tableOf(source);
  return schema === null
    ? quoteIdentifier(name)
    : `${quoteIdentifier(schema)}.${quoteIdentifier(name)}`;
}

function assertParamCount(params: JsonValue[]) {
  if (params.length > maxParams) {
    throw new Error(
      `This needs ${params.length} values and PostgreSQL takes at most ${maxParams} in one query. Send fewer rows at a time.`,
    );
  }
}

function placeholderFor(params: JsonValue[]) {
  return (value: JsonValue) => {
    params.push(value);
    return `$${params.length}`;
  };
}

function conditionsOf(where: Assignment[], bind: (value: JsonValue) => string) {
  return where
    .map(({ column, value }) =>
      value === null
        ? `${quoteIdentifier(column)} is null`
        : `${quoteIdentifier(column)} = ${bind(value)}`,
    )
    .join(" and ");
}

function requiredConditionsOf(where: Assignment[], verb: string) {
  if (where.length === 0) {
    throw new Error(
      `Add at least one condition. This node will not ${verb} every row in a table. Use Execute Query for that.`,
    );
  }
  const missing = where.find((item) => item.value === null);
  if (missing) {
    throw new Error(
      `The condition on ${missing.column} has no value, so nothing was changed. Use Execute Query to match NULL.`,
    );
  }
  return where;
}

export function selectStatement(input: {
  table: string;
  where: Assignment[];
  orderBy: string;
  direction: "asc" | "desc";
  limit: number;
}): Statement {
  const params: JsonValue[] = [];
  const bind = placeholderFor(params);
  const conditions = conditionsOf(input.where, bind);
  const clauses = [
    `select * from ${quoteTable(input.table)}`,
    conditions ? `where ${conditions}` : "",
    input.orderBy ? `order by ${quoteIdentifier(input.orderBy)} ${input.direction}` : "",
    `limit ${bind(input.limit)}`,
  ];
  assertParamCount(params);
  return { text: clauses.filter(Boolean).join(" "), params };
}

export function insertStatement(input: {
  table: string;
  rows: Record<string, JsonValue>[];
  onConflict: OnConflict;
}): Statement {
  const { rows, onConflict } = input;
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const params: JsonValue[] = [];
  const bind = placeholderFor(params);
  const head = `insert into ${quoteTable(input.table)}`;
  if (columns.length === 0 && rows.length > 1) {
    throw new Error("The rows have no columns.");
  }
  const body =
    columns.length === 0
      ? "default values"
      : `(${columns.map(quoteIdentifier).join(", ")}) values ${rows
          .map(
            (row) =>
              `(${columns
                .map((column) => (Object.hasOwn(row, column) ? bind(row[column]!) : "default"))
                .join(", ")})`,
          )
          .join(", ")}`;
  const conflict = conflictClauseOf(onConflict, columns, rows);
  assertParamCount(params);
  return { text: [head, body, conflict, "returning *"].filter(Boolean).join(" "), params };
}

function conflictClauseOf(
  onConflict: OnConflict,
  columns: string[],
  rows: Record<string, JsonValue>[],
) {
  if (onConflict.action === "error") return "";
  const target = onConflict.columns.map(quoteIdentifier).join(", ");
  if (onConflict.action === "ignore") {
    return target ? `on conflict (${target}) do nothing` : "on conflict do nothing";
  }
  if (!target) throw new Error("Enter the conflict columns that decide which row to update.");
  if (rows.some((row) => Object.keys(row).length !== columns.length)) {
    throw new Error(
      "Every row needs the same columns when updating on conflict, or a missing one would be reset to its default.",
    );
  }
  const changed = columns.filter((column) => !onConflict.columns.includes(column));
  const updated = changed.length > 0 ? changed : onConflict.columns;
  const assignments = updated
    .map((column) => `${quoteIdentifier(column)} = excluded.${quoteIdentifier(column)}`)
    .join(", ");
  return `on conflict (${target}) do update set ${assignments}`;
}

export function updateStatement(input: {
  table: string;
  set: Assignment[];
  where: Assignment[];
}): Statement {
  if (input.set.length === 0) throw new Error("Add at least one column to set.");
  const where = requiredConditionsOf(input.where, "update");
  const params: JsonValue[] = [];
  const bind = placeholderFor(params);
  const assignments = input.set
    .map(({ column, value }) => `${quoteIdentifier(column)} = ${bind(value)}`)
    .join(", ");
  const text = `update ${quoteTable(input.table)} set ${assignments} where ${conditionsOf(where, bind)} returning *`;
  assertParamCount(params);
  return { text, params };
}

export function deleteStatement(input: { table: string; where: Assignment[] }): Statement {
  const where = requiredConditionsOf(input.where, "delete");
  const params: JsonValue[] = [];
  const text = `delete from ${quoteTable(input.table)} where ${conditionsOf(where, placeholderFor(params))} returning *`;
  assertParamCount(params);
  return { text, params };
}

export function listTablesStatement(schema: string): Statement {
  const filter = schema
    ? "table_schema = $1"
    : "table_schema not in ('pg_catalog', 'information_schema')";
  return {
    text: `select table_schema as "schema", table_name as "name", case table_type when 'VIEW' then 'view' when 'FOREIGN' then 'foreign table' else 'table' end as "type" from information_schema.tables where ${filter} order by table_schema, table_name`,
    params: schema ? [schema] : [],
  };
}

export function describeTableStatement(table: string): Statement {
  return {
    text: `select a.attname as "name", format_type(a.atttypid, a.atttypmod) as "type", not a.attnotnull as "nullable", pg_get_expr(d.adbin, d.adrelid) as "default", coalesce(a.attnum = any(i.indkey::int2[]), false) as "primaryKey", n.nspname as "schema" from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum left join pg_index i on i.indrelid = a.attrelid and i.indisprimary where a.attrelid = to_regclass($1) and a.attnum > 0 and not a.attisdropped order by a.attnum`,
    params: [quoteTable(table)],
  };
}

export function primaryKeyStatement(table: string): Statement {
  return {
    text: `select a.attname as "name" from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey::int2[]) where i.indrelid = to_regclass($1) and i.indisprimary order by array_position(i.indkey::int2[], a.attnum)`,
    params: [quoteTable(table)],
  };
}

const cursorPrefix = "__chainos_cursor_";

export function cursorAliasOf(index: number) {
  return `${cursorPrefix}${index}`;
}

function cursorSelectOf(columns: string[]) {
  return columns
    .map((column, index) => `${quoteIdentifier(column)}::text as "${cursorAliasOf(index)}"`)
    .join(", ");
}

function filledOf(columns: string[]) {
  return columns.map((column) => `${quoteIdentifier(column)} is not null`).join(" and ");
}

export function latestCursorStatement(table: string, columns: string[]): Statement {
  const order = columns.map((column) => `${quoteIdentifier(column)} desc`).join(", ");
  return {
    text: `select ${cursorSelectOf(columns)} from ${quoteTable(table)} where ${filledOf(columns)} order by ${order} limit 1`,
    params: [],
  };
}

export function newerRowsStatement(input: {
  table: string;
  columns: string[];
  after: string[] | null;
  limit: number;
}): Statement {
  const { columns, after } = input;
  const params: JsonValue[] = [];
  const bind = placeholderFor(params);
  const names = columns.map(quoteIdentifier).join(", ");
  const newer = after ? ` and (${names}) > (${after.map(bind).join(", ")})` : "";
  return {
    text: `select *, ${cursorSelectOf(columns)} from ${quoteTable(input.table)} where ${filledOf(columns)}${newer} order by ${names} limit ${bind(input.limit)}`,
    params,
  };
}
