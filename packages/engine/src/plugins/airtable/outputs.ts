import { out } from "../output.ts";

const recordFields = {
  id: out.string("The record ID.", "recA1b2C3d4E5f6G7"),
  createdTime: out.string("When the record was created, as an ISO date."),
  fields: out.record("The record's values, keyed by field name. Empty fields are left out."),
};

export const recordOutput = out.object(recordFields, "The record.");

export const updatedRecordOutput = out.object(
  { ...recordFields, modifiedAt: out.string("When the record was last modified.") },
  "The changed record.",
);

const records = out.list(out.object(recordFields, "One record."), "The records.");

export const listOutput = out.object({
  records,
  count: out.number("How many records came back.", 1),
  hasMore: out.boolean("Whether more records matched than Most results."),
});

export const writeOutput = out.object({
  records,
  count: out.number("How many records were written.", 1),
});

export const upsertOutput = out.object({
  records,
  count: out.number("How many records were written.", 1),
  createdRecords: out.list(out.string("A record ID."), "The IDs of the records that were added."),
  updatedRecords: out.list(out.string("A record ID."), "The IDs of the records that were changed."),
});

export const deleteOutput = out.object({
  deletedIds: out.list(out.string("A record ID."), "The IDs of the deleted records."),
  count: out.number("How many records were deleted.", 1),
});

export const basesOutput = out.object({
  bases: out.list(
    out.object(
      {
        id: out.string("The base ID.", "appA1b2C3d4E5f6G7"),
        name: out.string("The base name."),
        permissionLevel: out.string("What the token's user may do in the base.", "create"),
      },
      "One base.",
    ),
    "The bases the token can access.",
  ),
  count: out.number("How many bases came back.", 1),
});

export const schemaOutput = out.object({
  tables: out.list(
    out.object(
      {
        id: out.string("The table ID."),
        name: out.string("The table name."),
        description: out.nullable(out.string("The table description.")),
        primaryFieldId: out.string("The ID of the primary field."),
        fields: out.list(
          out.object(
            {
              id: out.string("The field ID."),
              name: out.string("The field name."),
              type: out.string("The field type.", "singleLineText"),
              description: out.nullable(out.string("The field description.")),
              options: out.nullable(out.record("Settings of the field type, such as choices.")),
            },
            "One field.",
          ),
          "The fields of the table.",
        ),
        views: out.list(
          out.object(
            {
              id: out.string("The view ID."),
              name: out.string("The view name."),
              type: out.string("The view type.", "grid"),
            },
            "One view.",
          ),
          "The views of the table.",
        ),
      },
      "One table.",
    ),
    "The tables of the base.",
  ),
  count: out.number("How many tables the base has.", 1),
});
