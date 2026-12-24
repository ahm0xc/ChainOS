import type { JsonValue } from "../../graph.ts";

const user = {
  id: 42,
  email: "jane.doe@example.com",
  name: "Jane Doe",
  plan: "pro",
  created_at: "2026-01-15 09:30:00.123456+00",
  updated_at: "2026-01-15 09:30:00.123456+00",
};

const userFields = [
  { name: "id", type: "int4" },
  { name: "email", type: "text" },
  { name: "name", type: "text" },
  { name: "plan", type: "text" },
  { name: "created_at", type: "timestamptz" },
  { name: "updated_at", type: "timestamptz" },
];

const rows = { rows: [user], rowCount: 1, fields: userFields, truncated: false };

export const postgresSamples = {
  query: rows,
  select: rows,
  insert: rows,
  update: {
    ...rows,
    rows: [{ ...user, plan: "team", updated_at: "2026-01-16 14:05:12.000481+00" }],
  },
  delete: rows,
  tables: {
    tables: [
      { schema: "public", name: "orders", type: "table" },
      { schema: "public", name: "users", type: "table" },
    ],
    count: 2,
  },
  table: {
    schema: "public",
    table: "users",
    columns: [
      {
        name: "id",
        type: "integer",
        nullable: false,
        default: "nextval('users_id_seq'::regclass)",
        primaryKey: true,
      },
      { name: "email", type: "text", nullable: false, default: null, primaryKey: false },
    ],
  },
  newRow: user,
  updatedRow: { ...user, updated_at: "2026-01-16 14:05:12.000481+00" },
} satisfies Record<string, JsonValue>;
