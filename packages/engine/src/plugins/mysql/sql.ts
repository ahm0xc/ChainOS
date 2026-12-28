import type { JsonValue } from "../../graph.ts";

export type Statement = { text: string; params: JsonValue[] };

export type Assignment = { column: string; value: JsonValue };

export type TableName = { schema: string | null; name: string };

export type OnDuplicate = "error" | "ignore" | "update";

const maxParams = 65_535;

export function quoteIdentifier(name: string) {
  if (!name) throw new Error("A table or column name is empty.");
  if (name.includes("\0")) throw new Error("A table or column name cannot contain a null byte.");
  return `\`${name.replaceAll("`", "``")}\``;
}

export function tableOf(source: string): TableName {
  const text = source.trim();
  if (!text) throw new Error("Enter a table name.");
  const part = /\s*(?:`((?:[^`]|``)*)`|([^`.]+))\s*(\.|$)/y;
  const parts: string[] = [];
  let separator = ".";
  while (separator === ".") {
    const match = part.exec(text);
    if (!match) break;
    parts.push(match[1] === undefined ? match[2]!.trim() : match[1].replaceAll("``", "`"));
    separator = match[3]!;
  }
  if (separator !== "" || parts.length > 2 || parts.some((item) => !item)) {
    throw new Error(
      `${text} is not a table name. Use users or app.users, and put backticks around a name that holds a dot.`,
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
      `This needs ${params.length} values and MySQL takes at most ${maxParams} in one query. Send fewer rows at a time.`,
    );
  }
}

function placeholderFor(params: JsonValue[]) {
  return (value: JsonValue) => {
    params.push(value);
    return "?";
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
  onDuplicate: OnDuplicate;
}): Statement {
  const { rows, onDuplicate } = input;
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const params: JsonValue[] = [];
  const bind = placeholderFor(params);
  if (columns.length === 0 && rows.length > 1) {
    throw new Error("The rows have no columns.");
  }
  const skipsWithoutColumns = onDuplicate === "ignore" && columns.length === 0;
  const head = `insert ${skipsWithoutColumns ? "ignore " : ""}into ${quoteTable(input.table)}`;
  const body =
    columns.length === 0
      ? "() values ()"
      : `(${columns.map(quoteIdentifier).join(", ")}) values ${rows
          .map(
            (row) =>
              `(${columns
                .map((column) => (Object.hasOwn(row, column) ? bind(row[column]!) : "default"))
                .join(", ")})`,
          )
          .join(", ")}`;
  const duplicate = duplicateClauseOf(onDuplicate, columns, rows);
  assertParamCount(params);
  return { text: [head, body, duplicate].filter(Boolean).join(" "), params };
}

// Setting a column to itself skips only rows that already exist. INSERT IGNORE would also hide
// other errors, such as a value that does not fit its column.
function duplicateClauseOf(
  onDuplicate: OnDuplicate,
  columns: string[],
  rows: Record<string, JsonValue>[],
) {
  const [first] = columns;
  if (onDuplicate === "error" || first === undefined) return "";
  if (onDuplicate === "ignore") {
    return `on duplicate key update ${quoteIdentifier(first)} = ${quoteIdentifier(first)}`;
  }
  if (rows.some((row) => Object.keys(row).length !== columns.length)) {
    throw new Error(
      "Every row needs the same columns when updating a duplicate, or a missing one would be reset to its default.",
    );
  }
  const assignments = columns
    .map((column) => `${quoteIdentifier(column)} = values(${quoteIdentifier(column)})`)
    .join(", ");
  return `on duplicate key update ${assignments}`;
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
  const text = `update ${quoteTable(input.table)} set ${assignments} where ${conditionsOf(where, bind)}`;
  assertParamCount(params);
  return { text, params };
}

export function deleteStatement(input: { table: string; where: Assignment[] }): Statement {
  const where = requiredConditionsOf(input.where, "delete");
  const params: JsonValue[] = [];
  const text = `delete from ${quoteTable(input.table)} where ${conditionsOf(where, placeholderFor(params))}`;
  assertParamCount(params);
  return { text, params };
}

export function listTablesStatement(database: string): Statement {
  const filter = database
    ? "table_schema = ?"
    : "table_schema not in ('mysql', 'information_schema', 'performance_schema', 'sys')";
  return {
    text: `select table_schema as \`schema\`, table_name as \`name\`, case table_type when 'BASE TABLE' then 'table' else 'view' end as \`type\` from information_schema.tables where ${filter} order by table_schema, table_name`,
    params: database ? [database] : [],
  };
}

export function describeTableStatement(table: string): Statement {
  const { schema, name } = tableOf(table);
  return {
    text: "select column_name as `name`, column_type as `type`, is_nullable = 'YES' as `nullable`, column_default as `default`, column_key = 'PRI' as `primaryKey`, extra like '%auto_increment%' as `autoIncrement`, table_schema as `schema` from information_schema.columns where table_schema = coalesce(?, database()) and table_name = ? order by ordinal_position",
    params: [schema, name],
  };
}

export function primaryKeyStatement(table: string): Statement {
  const { schema, name } = tableOf(table);
  return {
    text: "select column_name as `name` from information_schema.key_column_usage where constraint_name = 'PRIMARY' and table_schema = coalesce(?, database()) and table_name = ? order by ordinal_position",
    params: [schema, name],
  };
}

const cursorPrefix = "__chainos_cursor_";

export function cursorAliasOf(index: number) {
  return `${cursorPrefix}${index}`;
}

function cursorSelectOf(columns: string[]) {
  return columns
    .map(
      (column, index) =>
        `cast(${quoteIdentifier(column)} as char) as ${quoteIdentifier(cursorAliasOf(index))}`,
    )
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
