import { out } from "../output.ts";

const row = out.record("One row, keyed by column name.");

const fields = out.list(
  out.object(
    {
      name: out.string("The column name.", "id"),
      type: out.string("The MySQL type.", "int"),
    },
    "One column.",
  ),
  "The columns of the result, in order.",
);

export const rowsOutput = out.object(
  {
    rows: out.list(row, "The rows."),
    rowCount: out.number("How many rows were returned or changed.", 1),
    fields,
    truncated: out.boolean("Whether there were more rows than were returned."),
    insertId: out.nullable(
      out.number("The AUTO_INCREMENT id of the first row an INSERT added.", 42),
    ),
  },
  "The result of the query.",
);

export const insertedOutput = out.object(
  {
    rowCount: out.number("How many rows MySQL counted as added or changed.", 1),
    insertId: out.nullable(out.number("The AUTO_INCREMENT id of the first row added.", 42)),
  },
  "What the insert did.",
);

export const changedOutput = out.object(
  { rowCount: out.number("How many rows matched and were changed or deleted.", 1) },
  "What the statement did.",
);

export const rowOutput = out.record("The row, keyed by column name.");

export const tablesOutput = out.object(
  {
    tables: out.list(
      out.object(
        {
          schema: out.string("The database the table is in.", "app"),
          name: out.string("The table name.", "users"),
          type: out.string("table or view.", "table"),
        },
        "One table.",
      ),
      "The tables and views.",
    ),
    count: out.number("How many were found.", 1),
  },
  "The tables in the database.",
);

export const tableOutput = out.object(
  {
    schema: out.string("The database the table is in.", "app"),
    table: out.string("The table name.", "users"),
    columns: out.list(
      out.object(
        {
          name: out.string("The column name.", "id"),
          type: out.string("The column type.", "int unsigned"),
          nullable: out.boolean("Whether it can be NULL."),
          default: out.nullable(out.string("The default expression.")),
          primaryKey: out.boolean("Whether it is part of the primary key."),
          autoIncrement: out.boolean("Whether MySQL fills it in with the next number."),
        },
        "One column.",
      ),
      "The columns, in order.",
    ),
  },
  "The columns of the table.",
);
