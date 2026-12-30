import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp } from "../contract.ts";
import { tokenOf } from "./api.ts";
import { apiBase, callAirtable, isRecord, listAll, listIn, stringOf } from "./api.ts";
import type { AirtableCall } from "./api.ts";
import {
  allOf,
  baseIdOf,
  choices,
  isBlank,
  limitOf,
  listOf,
  matchModes,
  mergeFieldsOf,
  optionalText,
  recordIdOf,
  recordIdsOf,
  recordsInput,
  requiredText,
  searchFormulaOf,
  sortOf,
  tablePathOf,
  viewOf,
  writeModes,
} from "./input.ts";
import {
  basesOutput,
  deleteOutput,
  listOutput,
  recordOutput,
  schemaOutput,
  updatedRecordOutput,
  upsertOutput,
  writeOutput,
} from "./outputs.ts";
import { deleteRecords, getRecord, listRecords, writeRecords } from "./records.ts";
import { airtableSamples } from "./samples.ts";
import { airtableSetup } from "./setup.ts";
import { pollNewRecords, pollUpdatedRecords } from "./triggers.ts";

const defaultLimit = 100;

const intervals = ["1", "5", "15", "30", "60"] as const;

const pairSchema = z.object({ key: z.json(), value: z.json() });

const tableConfig = {
  baseId: z.json().default(""),
  table: z.json().default(""),
};

const queryConfig = {
  ...tableConfig,
  view: z.json().default(""),
  filterByFormula: z.json().default(""),
  fields: z.json().default(""),
  maxRecords: z.json().default(String(defaultLimit)),
};

const writeConfig = {
  ...tableConfig,
  mapping: z.enum(writeModes).default("fields"),
  fields: z.array(pairSchema).default([]),
  data: z.json().default(""),
  typecast: z.enum(choices).default("no"),
};

const pollConfig = {
  ...tableConfig,
  view: z.json().default(""),
  filterByFormula: z.json().default(""),
  interval: z.enum(intervals).default("5"),
};

const baseField: FieldSpec = {
  kind: "text",
  name: "baseId",
  label: "Base",
  placeholder: "https://airtable.com/app…/tbl…",
  help: "The link or the ID of the base. List Bases returns the IDs.",
};

const tableField: FieldSpec = {
  kind: "text",
  name: "table",
  label: "Table",
  placeholder: "Contacts",
  help: "The table name or ID. Leave empty when the base link already points to the table.",
};

const viewField: FieldSpec = {
  kind: "text",
  name: "view",
  label: "View",
  placeholder: "Grid view",
  help: "Optional. The view name or ID. Only records in this view are used.",
};

const formulaField: FieldSpec = {
  kind: "textarea",
  name: "filterByFormula",
  label: "Filter formula",
  rows: 2,
  placeholder: "{Status} = 'Todo'",
  help: "Optional. An Airtable formula. Records where it is true are kept. To match a value from earlier in the workflow, use Search Records, which escapes it.",
};

const selectedField: FieldSpec = {
  kind: "text",
  name: "fields",
  label: "Fields",
  placeholder: "Name, Email",
  help: "Optional. The fields to return, separated by commas. All when empty.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "maxRecords",
  label: "Most results",
  help: `From 1 to 10000. Default ${defaultLimit}.`,
};

const sortField: FieldSpec = {
  kind: "pairs",
  name: "sort",
  label: "Sort",
  keyPlaceholder: "Field name",
  valuePlaceholder: "asc or desc",
};

const mappingField: FieldSpec = {
  kind: "select",
  name: "mapping",
  label: "Values",
  options: [
    { value: "fields", label: "Set each field" },
    { value: "json", label: "From JSON" },
  ],
  help: "From JSON takes an object, or a list of objects for several records, whose keys are field names.",
};

const valuesField: FieldSpec = {
  kind: "pairs",
  name: "fields",
  label: "Fields",
  keyPlaceholder: "Email",
  valuePlaceholder: "{{ trigger.body.email }}",
  showWhen: { field: "mapping", equals: ["fields"] },
};

const dataField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "data",
  label: "Record data",
  placeholder: '{ "Name": "Ada", "Email": "ada@example.com" }',
  showWhen: { field: "mapping", equals: ["json"] },
};

const typecastField: FieldSpec = {
  kind: "select",
  name: "typecast",
  label: "Convert values",
  options: [
    { value: "no", label: "No" },
    { value: "yes", label: "Yes" },
  ],
  help: "Lets Airtable turn text into the field's type. It can also add new select options.",
};

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Check every",
  options: intervals.map((value) => ({
    value,
    label: value === "1" ? "1 minute" : `${value} minutes`,
  })),
};

type Context = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
};

function callOf({ http, installed, signal }: Context): AirtableCall {
  return { http, values: installed, signal };
}

function tableValidation(config: Record<string, JsonValue>) {
  if (isBlank(config.baseId)) return "Enter a base.";
  if (isBlank(config.table) && !String(config.baseId).includes("/tbl")) return "Enter a table.";
  return null;
}

function writeValidation(config: Record<string, JsonValue>) {
  const invalid = tableValidation(config);
  if (invalid) return invalid;
  if (config.mapping === "json") return isBlank(config.data) ? "Enter the record data." : null;
  const fields = Array.isArray(config.fields) ? config.fields : [];
  return fields.some((pair) => isRecord(pair) && !isBlank(pair.key))
    ? null
    : "Add at least one field.";
}

function watchOf(config: {
  baseId: JsonValue;
  table: JsonValue;
  view: JsonValue;
  filterByFormula: JsonValue;
}) {
  return {
    path: tablePathOf(config.table, config.baseId),
    view: viewOf(config.view),
    formula: optionalText(config.filterByFormula),
  };
}

async function search(
  context: Context,
  config: z.output<z.ZodObject<typeof queryConfig>>,
  formula: string | null,
  sort: { field: string; direction: string }[],
) {
  const { records, hasMore } = await listRecords(
    callOf(context),
    tablePathOf(config.table, config.baseId),
    {
      max: limitOf(config.maxRecords, defaultLimit),
      view: viewOf(config.view),
      formula,
      sort,
      fields: listOf(config.fields),
    },
  );
  return { output: { records, count: records.length, hasMore } };
}

function tableSummaryOf(value: JsonValue) {
  const table = isRecord(value) ? value : {};
  return {
    id: stringOf(table.id) ?? "",
    name: stringOf(table.name) ?? "",
    description: stringOf(table.description),
    primaryFieldId: stringOf(table.primaryFieldId) ?? "",
    fields: listIn(table, "fields").map((item) => {
      const field = isRecord(item) ? item : {};
      return {
        id: stringOf(field.id) ?? "",
        name: stringOf(field.name) ?? "",
        type: stringOf(field.type) ?? "",
        description: stringOf(field.description),
        options: isRecord(field.options) ? field.options : null,
      };
    }),
    views: listIn(table, "views").map((item) => {
      const view = isRecord(item) ? item : {};
      return {
        id: stringOf(view.id) ?? "",
        name: stringOf(view.name) ?? "",
        type: stringOf(view.type) ?? "",
      };
    }),
  };
}

const recordDocs =
  "Each record is { id, createdTime, fields }, where fields is keyed by field name and leaves out empty fields.";

export const airtablePlugin = definePlugin({
  id: "airtable",
  name: "Airtable",
  description: "Read, search and change Airtable records, and react to new and changed ones.",
  icon: "Database",
  hosts: ["api.airtable.com"],
  installs: {
    token: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${tokenOf(values)}` } }),
      label: "Airtable account",
      description: "Read and write records in the bases a personal access token can access.",
      setupGuide: "/plugins/airtable/#set-up",
      setup: airtableSetup,
      fields: [
        { kind: "secret", name: "token", label: "Personal access token", placeholder: "pat..." },
      ],
      test: async ({ values, http, signal }) => {
        await callAirtable({ http, values, signal }, { url: `${apiBase}/meta/whoami` });
        return "Connected to Airtable.";
      },
    },
  },
  triggers: {
    new_record: {
      kind: "poll",
      label: "New Record",
      description: "Start the workflow when a record is added to a table.",
      keyPrefix: "airtable_new_record",
      install: "token",
      docs: {
        result: `The new record, { id, createdTime, fields }. Records added while the workflow is off are skipped.`,
      },
      output: recordOutput,
      sample: airtableSamples.record,
      config: z.object(pollConfig),
      fields: [baseField, tableField, viewField, formulaField, intervalField],
      validate: tableValidation,
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) =>
        pollNewRecords(callOf(context), {
          ...watchOf(context.config),
          state: context.state,
          limit: context.limit,
        }),
    },
    updated_record: {
      kind: "poll",
      label: "Record Updated",
      description: "Start the workflow when a record in a table changes.",
      keyPrefix: "airtable_updated_record",
      install: "token",
      docs: {
        result:
          "{ id, createdTime, fields, modifiedAt }. It can also start for records that were just created. The table needs a Last modified time field with Include time turned on.",
      },
      output: updatedRecordOutput,
      sample: airtableSamples.updatedRecord,
      config: z.object({ ...pollConfig, modifiedField: z.json().default("Last Modified") }),
      fields: [
        baseField,
        tableField,
        {
          kind: "text",
          name: "modifiedField",
          label: "Last modified time field",
          placeholder: "Last Modified",
          help: "The name of a Last modified time field in the table, with Include time turned on.",
        },
        viewField,
        formulaField,
        intervalField,
      ],
      validate: (config) =>
        tableValidation(config) ??
        (config.modifiedField !== undefined && isBlank(config.modifiedField)
          ? "Enter the Last modified time field."
          : null),
      everyMinutes: (config) => Number(config.interval),
      poll: async (context) =>
        pollUpdatedRecords(callOf(context), {
          ...watchOf(context.config),
          field: requiredText(context.config.modifiedField, "the Last modified time field"),
          state: context.state,
          limit: context.limit,
        }),
    },
  },
  actions: {
    list_records: {
      label: "List Records",
      description: "Get the records of a table, filtered and sorted.",
      keyPrefix: "airtable_list",
      install: "token",
      docs: { result: `{ records, count, hasMore }. ${recordDocs}` },
      output: listOutput,
      sample: airtableSamples.list,
      config: z.object({ ...queryConfig, sort: z.array(pairSchema).default([]) }),
      fields: [
        baseField,
        tableField,
        viewField,
        formulaField,
        sortField,
        selectedField,
        limitField,
      ],
      validate: tableValidation,
      run: async (context) =>
        search(
          context,
          context.config,
          optionalText(context.config.filterByFormula),
          sortOf(context.config.sort),
        ),
    },
    get_record: {
      label: "Get Record",
      description: "Get one record by its ID.",
      keyPrefix: "airtable_get",
      install: "token",
      docs: { result: "{ id, createdTime, fields }." },
      output: recordOutput,
      sample: airtableSamples.record,
      config: z.object({ ...tableConfig, recordId: z.json().default("") }),
      fields: [
        baseField,
        tableField,
        {
          kind: "text",
          name: "recordId",
          label: "Record ID",
          placeholder: "{{ trigger.id }}",
        },
      ],
      validate: (config) =>
        tableValidation(config) ?? (isBlank(config.recordId) ? "Enter a record ID." : null),
      run: async (context) => {
        const { config } = context;
        return {
          output: await getRecord(
            callOf(context),
            tablePathOf(config.table, config.baseId),
            recordIdOf(config.recordId),
          ),
        };
      },
    },
    search_records: {
      label: "Search Records",
      description: "Find the records where a field matches a value.",
      keyPrefix: "airtable_search",
      install: "token",
      docs: { result: `{ records, count, hasMore }. ${recordDocs}` },
      output: listOutput,
      sample: airtableSamples.list,
      config: z.object({
        ...queryConfig,
        field: z.json().default(""),
        value: z.json().default(""),
        match: z.enum(matchModes).default("exact"),
      }),
      fields: [
        baseField,
        tableField,
        { kind: "text", name: "field", label: "Field", placeholder: "Email" },
        {
          kind: "text",
          name: "value",
          label: "Value",
          placeholder: "{{ trigger.body.email }}",
        },
        {
          kind: "select",
          name: "match",
          label: "Match",
          options: [
            { value: "exact", label: "Is exactly" },
            { value: "ignoreCase", label: "Is, ignoring case" },
            { value: "contains", label: "Contains" },
          ],
        },
        viewField,
        { ...formulaField, help: "Optional. An Airtable formula the records must also match." },
        selectedField,
        limitField,
      ],
      validate: (config) =>
        tableValidation(config) ??
        (isBlank(config.field) ? "Enter the field to search." : null) ??
        (isBlank(config.value) ? "Enter a value to search for." : null),
      run: async (context) => {
        const { config } = context;
        const match = searchFormulaOf(
          requiredText(config.field, "the field to search"),
          requiredText(config.value, "a value to search for"),
          config.match,
        );
        return search(context, config, allOf(match, optionalText(config.filterByFormula)), []);
      },
    },
    create_records: {
      label: "Create Records",
      description: "Add one or more records to a table.",
      keyPrefix: "airtable_create",
      install: "token",
      docs: { result: `{ records, count }. ${recordDocs}` },
      output: writeOutput,
      sample: airtableSamples.write,
      config: z.object(writeConfig),
      fields: [baseField, tableField, mappingField, valuesField, dataField, typecastField],
      validate: writeValidation,
      run: async (context) => {
        const { config } = context;
        const { records } = await writeRecords(
          callOf(context),
          tablePathOf(config.table, config.baseId),
          "POST",
          recordsInput(config).map(({ fields }) => ({ fields })),
          { typecast: config.typecast === "yes" },
        );
        return { output: { records, count: records.length } };
      },
    },
    update_records: {
      label: "Update Records",
      description: "Change fields of records by ID. Other fields are kept.",
      keyPrefix: "airtable_update",
      install: "token",
      docs: { result: `{ records, count }. ${recordDocs}` },
      output: writeOutput,
      sample: airtableSamples.write,
      config: z.object({ ...writeConfig, recordId: z.json().default("") }),
      fields: [
        baseField,
        tableField,
        {
          kind: "text",
          name: "recordId",
          label: "Record ID",
          placeholder: "{{ trigger.id }}",
          help: "The record to change. Leave empty when each object in the JSON has its own id.",
        },
        mappingField,
        valuesField,
        dataField,
        typecastField,
      ],
      validate: (config) =>
        writeValidation(config) ??
        (config.mapping !== "json" && isBlank(config.recordId) ? "Enter a record ID." : null),
      run: async (context) => {
        const { config } = context;
        const inputs = recordsInput(config);
        const given = optionalText(config.recordId);
        if (given && inputs.length > 1) {
          throw new Error("Leave Record ID empty when updating several records.");
        }
        const updates = inputs.map(({ id, fields }) => ({
          id: recordIdOf(given ?? id),
          fields,
        }));
        const { records } = await writeRecords(
          callOf(context),
          tablePathOf(config.table, config.baseId),
          "PATCH",
          updates,
          { typecast: config.typecast === "yes" },
        );
        return { output: { records, count: records.length } };
      },
    },
    upsert_records: {
      label: "Upsert Records",
      description: "Update the records that match on some fields, and create the rest.",
      keyPrefix: "airtable_upsert",
      install: "token",
      docs: { result: `{ records, count, createdRecords, updatedRecords }. ${recordDocs}` },
      output: upsertOutput,
      sample: airtableSamples.upsert,
      config: z.object({ ...writeConfig, mergeOn: z.json().default("") }),
      fields: [
        baseField,
        tableField,
        {
          kind: "text",
          name: "mergeOn",
          label: "Fields to match on",
          placeholder: "Email",
          help: "One to three field names, separated by commas. A record with the same values is updated.",
        },
        mappingField,
        valuesField,
        dataField,
        typecastField,
      ],
      validate: (config) =>
        writeValidation(config) ??
        (isBlank(config.mergeOn) ? "Enter the fields to match on." : null),
      run: async (context) => {
        const { config } = context;
        const fieldsToMergeOn = mergeFieldsOf(config.mergeOn);
        const result = await writeRecords(
          callOf(context),
          tablePathOf(config.table, config.baseId),
          "PATCH",
          recordsInput(config).map(({ fields }) => ({ fields })),
          { performUpsert: { fieldsToMergeOn }, typecast: config.typecast === "yes" },
        );
        return { output: { ...result, count: result.records.length } };
      },
    },
    delete_records: {
      label: "Delete Records",
      description: "Delete one or more records by ID.",
      keyPrefix: "airtable_delete",
      install: "token",
      docs: { result: "{ deletedIds, count }." },
      output: deleteOutput,
      sample: airtableSamples.deleted,
      config: z.object({ ...tableConfig, recordIds: z.json().default("") }),
      fields: [
        baseField,
        tableField,
        {
          kind: "text",
          name: "recordIds",
          label: "Record IDs",
          placeholder: "{{ trigger.id }}",
          help: "One ID, several separated by commas, or a list such as the records of another node.",
        },
      ],
      validate: (config) =>
        tableValidation(config) ?? (isBlank(config.recordIds) ? "Enter a record ID." : null),
      run: async (context) => {
        const { config } = context;
        const deletedIds = await deleteRecords(
          callOf(context),
          tablePathOf(config.table, config.baseId),
          recordIdsOf(config.recordIds),
        );
        return { output: { deletedIds, count: deletedIds.length } };
      },
    },
    list_bases: {
      label: "List Bases",
      description: "Get the bases the token can access.",
      keyPrefix: "airtable_bases",
      install: "token",
      docs: { result: "{ bases, count } where each base is { id, name, permissionLevel }." },
      output: basesOutput,
      sample: airtableSamples.bases,
      config: z.object({}),
      fields: [],
      run: async (context) => {
        const { items } = await listAll(
          callOf(context),
          { url: `${apiBase}/meta/bases` },
          { key: "bases", max: Number.POSITIVE_INFINITY },
        );
        const bases = items.map((item) => {
          const base = isRecord(item) ? item : {};
          return {
            id: stringOf(base.id) ?? "",
            name: stringOf(base.name) ?? "",
            permissionLevel: stringOf(base.permissionLevel) ?? "",
          };
        });
        return { output: { bases, count: bases.length } };
      },
    },
    get_base_schema: {
      label: "Get Base Schema",
      description: "Get the tables, fields and views of a base.",
      keyPrefix: "airtable_schema",
      install: "token",
      docs: {
        result:
          "{ tables, count } where each table is { id, name, description, primaryFieldId, fields, views }.",
      },
      output: schemaOutput,
      sample: airtableSamples.schema,
      config: z.object({ baseId: z.json().default("") }),
      fields: [baseField],
      validate: (config) => (isBlank(config.baseId) ? "Enter a base." : null),
      run: async (context) => {
        const body = await callAirtable(callOf(context), {
          url: `${apiBase}/meta/bases/${baseIdOf(context.config.baseId)}/tables`,
          missing: "that base",
        });
        const tables = listIn(body, "tables").map(tableSummaryOf);
        return { output: { tables, count: tables.length } };
      },
    },
  },
});
