import type { JsonValue } from "../../graph.ts";

const record = {
  id: "recA1b2C3d4E5f6G7",
  createdTime: "2026-01-15T09:30:00.000Z",
  fields: { Name: "Ada Lovelace", Email: "ada@example.com", Status: "Todo" },
} satisfies JsonValue;

const updatedRecord = {
  ...record,
  fields: { ...record.fields, "Last Modified": "2026-01-16T11:05:00.000Z" },
  modifiedAt: "2026-01-16T11:05:00.000Z",
} satisfies JsonValue;

const list = { records: [record], count: 1, hasMore: false } satisfies JsonValue;

const write = { records: [record], count: 1 } satisfies JsonValue;

const upsert = {
  records: [record],
  count: 1,
  createdRecords: [],
  updatedRecords: [record.id],
} satisfies JsonValue;

const deleted = { deletedIds: [record.id], count: 1 } satisfies JsonValue;

const bases = {
  bases: [{ id: "appA1b2C3d4E5f6G7", name: "CRM", permissionLevel: "create" }],
  count: 1,
} satisfies JsonValue;

const schema = {
  tables: [
    {
      id: "tblA1b2C3d4E5f6G7",
      name: "Contacts",
      description: null,
      primaryFieldId: "fldA1b2C3d4E5f6G7",
      fields: [
        {
          id: "fldA1b2C3d4E5f6G7",
          name: "Name",
          type: "singleLineText",
          description: null,
          options: null,
        },
      ],
      views: [{ id: "viwA1b2C3d4E5f6G7", name: "Grid view", type: "grid" }],
    },
  ],
  count: 1,
} satisfies JsonValue;

export const airtableSamples = {
  record,
  updatedRecord,
  list,
  write,
  upsert,
  deleted,
  bases,
  schema,
};
