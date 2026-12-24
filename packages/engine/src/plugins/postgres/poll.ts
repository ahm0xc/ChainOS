import type { JsonValue } from "../../graph.ts";
import type { PluginPostgres, PollResult, PostgresConnection } from "../contract.ts";
import {
  cursorAliasOf,
  latestCursorStatement,
  newerRowsStatement,
  primaryKeyStatement,
  tableOf,
} from "./sql.ts";
import type { Statement } from "./sql.ts";

const pollTimeoutMs = 20_000;

type CursorState = { columns: string[]; values: string[] | null };

type PollInput = {
  postgres: PluginPostgres;
  connection: PostgresConnection;
  table: string;
  cursorColumn: string;
  uniqueColumns: string[];
  state: JsonValue;
  limit: number;
};

function stateOf(value: JsonValue): CursorState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return Array.isArray(value.columns) ? (value as CursorState) : null;
}

export async function pollRows(input: PollInput): Promise<PollResult> {
  const { postgres, connection, table, cursorColumn, limit } = input;
  tableOf(table);
  if (!cursorColumn) throw new Error("Enter the column that shows which rows are new.");

  async function query(statement: Statement, maxRows: number) {
    const result = await postgres.query({
      connection,
      ...statement,
      maxRows,
      timeoutMs: pollTimeoutMs,
    });
    return result.rows;
  }

  async function cursorColumns() {
    let unique = input.uniqueColumns;
    if (unique.length === 0) {
      const keys = await query(primaryKeyStatement(table), 100);
      unique = keys.map((row) => String(row.name));
    }
    if (unique.length === 0) {
      throw new Error(
        `${table} has no primary key, or does not exist. Enter a Unique column so rows with the same ${cursorColumn} are not missed.`,
      );
    }
    return [cursorColumn, ...unique.filter((column) => column !== cursorColumn)];
  }

  function cursorOf(row: Record<string, JsonValue>, columns: string[]) {
    return columns.map((_, index) => String(row[cursorAliasOf(index)]));
  }

  const state = stateOf(input.state);
  if (!state) {
    const columns = await cursorColumns();
    const [latest] = await query(latestCursorStatement(table, columns), 1);
    return { items: [], state: { columns, values: latest ? cursorOf(latest, columns) : null } };
  }

  const { columns } = state;
  const rows = await query(
    newerRowsStatement({ table, columns, after: state.values, limit }),
    limit,
  );
  const last = rows.at(-1);
  const aliases = new Set(columns.map((_, index) => cursorAliasOf(index)));
  const items = rows.map((row) =>
    Object.fromEntries(Object.entries(row).filter(([name]) => !aliases.has(name))),
  );
  return { items, state: { columns, values: last ? cursorOf(last, columns) : state.values } };
}
