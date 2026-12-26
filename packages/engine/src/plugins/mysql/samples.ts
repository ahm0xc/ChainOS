import type { JsonValue } from "../../graph.ts";

const user = {
  id: 42,
  email: "jane.doe@example.com",
  name: "Jane Doe",
  plan: "pro",
  created_at: "2026-01-15 09:30:00",
  updated_at: "2026-01-15 09:30:00",
};

const userFields = [
  { name: "id", type: "int" },
  { name: "email", type: "varchar" },
  { name: "name", type: "varchar" },
  { name: "plan", type: "varchar" },
  { name: "created_at", type: "datetime" },
  { name: "updated_at", type: "timestamp" },
];

const rows = { rows: [user], rowCount: 1, fields: userFields, truncated: false, insertId: null };

export const mysqlSamples = {
  query: rows,
  select: rows,
  insert: { rowCount: 1, insertId: 42 },
  update: { rowCount: 1 },
  delete: { rowCount: 1 },
  tables: {
    tables: [
      { schema: "app", name: "orders", type: "table" },
      { schema: "app", name: "users", type: "table" },
    ],
    count: 2,
  },
  table: {
    schema: "app",
    table: "users",
    columns: [
      {
        name: "id",
        type: "int unsigned",
        nullable: false,
        default: null,
        primaryKey: true,
        autoIncrement: true,
      },
      {
        name: "email",
        type: "varchar(255)",
        nullable: false,
        default: null,
        primaryKey: false,
        autoIncrement: false,
      },
    ],
  },
  newRow: user,
  updatedRow: { ...user, updated_at: "2026-01-16 14:05:12" },
} satisfies Record<string, JsonValue>;
