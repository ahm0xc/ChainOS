import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, NodeResult, PluginHttp } from "../contract.ts";
import { accessTokenOf } from "./api.ts";
import {
  accountOf,
  apiHost,
  authorizeUrl,
  callHubspot,
  hubIdOf,
  listAll,
  listOf,
  maxSearchResults,
  recordOf,
  searchAll,
  statusOf,
  stringOf,
  tokenUrl,
} from "./api.ts";
import type { HubspotCall, JsonRecord } from "./api.ts";
import {
  contactReferenceOf,
  filterGroupsOf,
  idOf,
  idsOf,
  isBlank,
  isEmail,
  limitOf,
  maxListResults,
  optionalText,
  propertiesOf,
  propertyNamesOf,
  requiredText,
  searchLimitOf,
  sortDirections,
  sortsOf,
  timeOf,
} from "./input.ts";
import type { Pair, Reference } from "./input.ts";
import {
  associationTypeIds,
  companies,
  contacts,
  deals,
  engagementPaths,
  engagementTypeIds,
  fieldNamesOf,
  objectKeys,
  objects,
  tickets,
} from "./objects.ts";
import type { EngagementKey, ObjectKey, ObjectSpec } from "./objects.ts";
import {
  associationOutput,
  callOutput,
  deletedOutput,
  noteOutput,
  ownersOutput,
  pipelinesOutput,
  recordOutputs,
  searchOutputs,
  taskOutput,
  upsertOutput,
} from "./outputs.ts";
import { hubspotSamples } from "./samples.ts";
import { hubspotScopes, hubspotSetup } from "./setup.ts";
import { shapeOwner, shapePipeline, shapeRecord } from "./shape.ts";
import { pollRecords } from "./triggers.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

type Config = Record<string, JsonValue>;

const defaultLimit = 100;

const intervals = ["1", "5", "15", "30", "60"] as const;

const taskStatuses = ["NOT_STARTED", "IN_PROGRESS", "WAITING", "DEFERRED", "COMPLETED"] as const;

const taskPriorities = ["none", "LOW", "MEDIUM", "HIGH"] as const;

const taskTypes = ["TODO", "CALL", "EMAIL"] as const;

const callDirections = ["none", "OUTBOUND", "INBOUND"] as const;

const pipelineObjects = ["deal", "ticket"] as const;

const text = z.json().default("");

const pairs = z.array(z.object({ key: z.json(), value: z.json() })).default([]);

const contactConfig = {
  email: text,
  firstname: text,
  lastname: text,
  phone: text,
  company: text,
  jobtitle: text,
  lifecyclestage: text,
  hubspot_owner_id: text,
};

const companyConfig = {
  name: text,
  domain: text,
  phone: text,
  industry: text,
  city: text,
  country: text,
  hubspot_owner_id: text,
};

const dealConfig = {
  dealname: text,
  amount: text,
  pipeline: text,
  dealstage: text,
  closedate: text,
  hubspot_owner_id: text,
};

const ticketConfig = {
  subject: text,
  content: text,
  hs_pipeline: text,
  hs_pipeline_stage: text,
  hs_ticket_priority: text,
  hubspot_owner_id: text,
};

const associationConfig = { toContacts: text, toCompanies: text, toDeals: text, toTickets: text };

const getConfig = z.object({ record: text, returnProperties: text });

const deleteConfig = z.object({ record: text });

const searchConfig = z.object({
  query: text,
  where: pairs,
  filterGroups: text,
  sortBy: text,
  sortDirection: z.enum(sortDirections).default("ascending"),
  returnProperties: text,
  limit: z.json().default(String(defaultLimit)),
});

const associationFieldNames: Record<ObjectKey, string> = {
  contact: "toContacts",
  company: "toCompanies",
  deal: "toDeals",
  ticket: "toTickets",
};

const associationFields: Record<ObjectKey, FieldSpec> = {
  contact: {
    kind: "text",
    name: "toContacts",
    label: "Contacts",
    placeholder: "512",
    help: "Optional. The IDs of the contacts to link it to, separated by commas.",
  },
  company: {
    kind: "text",
    name: "toCompanies",
    label: "Companies",
    placeholder: "9001",
    help: "Optional. The IDs of the companies to link it to, separated by commas.",
  },
  deal: {
    kind: "text",
    name: "toDeals",
    label: "Deals",
    placeholder: "7302",
    help: "Optional. The IDs of the deals to link it to, separated by commas.",
  },
  ticket: {
    kind: "text",
    name: "toTickets",
    label: "Tickets",
    placeholder: "4410",
    help: "Optional. The IDs of the tickets to link it to, separated by commas.",
  },
};

const everyAssociationField = objectKeys.map((key) => associationFields[key]);

const propertiesField: FieldSpec = {
  kind: "pairs",
  name: "properties",
  label: "Other properties",
  keyPlaceholder: "hs_lead_status",
  valuePlaceholder: "NEW",
  help: "Any other property, under its internal name from HubSpot's property settings. Several options of a multiple-choice property are separated by semicolons.",
};

const returnPropertiesField: FieldSpec = {
  kind: "text",
  name: "returnProperties",
  label: "More properties",
  placeholder: "hs_lead_status, favourite_colour",
  help: "Optional. The internal names of more properties to return, separated by commas. The common ones are always returned.",
};

const ownerField: FieldSpec = {
  kind: "text",
  name: "owner",
  label: "Owner",
  placeholder: "41629779",
  help: "Optional. The ID of the HubSpot user it belongs to. List Owners shows the IDs.",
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

const objectOptions = [
  { value: "contact", label: "Contact" },
  { value: "company", label: "Company" },
  { value: "deal", label: "Deal" },
  { value: "ticket", label: "Ticket" },
];

const searchFields: FieldSpec[] = [
  {
    kind: "text",
    name: "query",
    label: "Search for",
    placeholder: "acme",
    help: "Optional. Words to look for in the main fields, such as the name, email, phone and domain.",
  },
  {
    kind: "pairs",
    name: "where",
    label: "Where",
    keyPlaceholder: "lifecyclestage",
    valuePlaceholder: "customer",
    help: "Optional. Properties, under their internal names, and the value each must equal. Every row has to match.",
  },
  {
    kind: "code",
    language: "json",
    name: "filterGroups",
    label: "Advanced filters",
    placeholder: '[{ "propertyName": "amount", "operator": "GT", "value": "1000" }]',
    help: "Optional. A list of HubSpot filters, for operators such as GT, LT, BETWEEN, IN, HAS_PROPERTY and CONTAINS_TOKEN. A list of filter groups works too, and matches when any group does.",
  },
  {
    kind: "text",
    name: "sortBy",
    label: "Sort by",
    placeholder: "createdate",
    help: "Optional. The internal name of the property to sort on.",
  },
  {
    kind: "select",
    name: "sortDirection",
    label: "Order",
    options: [
      { value: "ascending", label: "Lowest or oldest first" },
      { value: "descending", label: "Highest or newest first" },
    ],
  },
  returnPropertiesField,
  {
    kind: "text",
    name: "limit",
    label: "Most results",
    help: `From 1 to ${maxSearchResults}. Default ${defaultLimit}.`,
  },
];

const recordDocs =
  "{ id, url, properties, createdAt, updatedAt, isArchived }. properties holds the values under HubSpot's internal names, such as properties.email or properties.dealstage. Every value is text, and a property that is not set is null. url is the link to the record in HubSpot.";

const searchDocs = `{ count, total, hasMore, items }. total is how many records match in HubSpot, and hasMore is true when that is more than were returned. Each item is ${recordDocs}`;

const engagementDocs =
  "{ id, url, properties, createdAt, updatedAt, isArchived }. properties holds the values under HubSpot's internal names.";

function recordField(spec: ObjectSpec): FieldSpec {
  return {
    kind: "text",
    name: "record",
    label: `${spec.thing[0]!.toUpperCase()}${spec.thing.slice(1)}`,
    placeholder: spec.key === "contact" ? "ada@example.com" : "512",
    help:
      spec.key === "contact"
        ? "The ID of the contact, its email address or its link."
        : `The ID of the ${spec.thing} or its link.`,
  };
}

function requireField(field: string, label: string) {
  return (config: Config) => (isBlank(config[field]) ? `Enter ${label}.` : null);
}

function referenceOf(spec: ObjectSpec, value: JsonValue | undefined): Reference {
  if (spec.key === "contact") return contactReferenceOf(value);
  return { id: idOf(value, spec.thing), query: {} };
}

function pathOf(spec: ObjectSpec, id?: string) {
  const base = `/crm/v3/objects/${spec.path}`;
  return id === undefined ? base : `${base}/${encodeURIComponent(id)}`;
}

function outputOf(call: Call, spec: ObjectSpec, record: JsonValue) {
  return shapeRecord(record, spec.typeId, hubIdOf(call.installed));
}

function returnedPropertiesOf(spec: ObjectSpec, more: JsonValue | undefined) {
  return [...new Set([...spec.defaultProperties, ...propertyNamesOf(more)])];
}

function associationsOf(from: ObjectKey | EngagementKey, config: Config): JsonValue[] {
  return objectKeys.flatMap((key) => {
    const associationTypeId = associationTypeIds[from][key];
    if (associationTypeId === undefined) return [];
    return idsOf(config[associationFieldNames[key]], objects[key].thing).map((id) => ({
      to: { id },
      types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId }],
    }));
  });
}

function changesOf(spec: ObjectSpec, config: Config, rows: Pair[]) {
  const properties = propertiesOf(config, fieldNamesOf(spec), rows);
  if (Object.keys(properties).length === 0) {
    throw new Error(`Fill in at least one property of the ${spec.thing}.`);
  }
  return properties;
}

async function createRecord(
  call: Call,
  spec: ObjectSpec,
  config: Config,
  rows: Pair[],
  defaults: JsonRecord = {},
): Promise<NodeResult> {
  const properties = { ...defaults, ...changesOf(spec, config, rows) };
  const associations = associationsOf(spec.key, config);
  const record = await callHubspot(call, {
    method: "POST",
    path: pathOf(spec),
    json: { properties, ...(associations.length > 0 ? { associations } : {}) },
    missing: "a record it is linked to",
  });
  return { output: outputOf(call, spec, record) };
}

async function getRecord(call: Call, spec: ObjectSpec, config: Config): Promise<NodeResult> {
  const { id, query } = referenceOf(spec, config.record);
  const record = await callHubspot(call, {
    path: pathOf(spec, id),
    query: { ...query, properties: returnedPropertiesOf(spec, config.returnProperties).join(",") },
    missing: `that ${spec.thing}`,
  });
  return { output: outputOf(call, spec, record) };
}

async function updateRecord(
  call: Call,
  spec: ObjectSpec,
  config: Config,
  rows: Pair[],
): Promise<NodeResult> {
  const { id, query } = referenceOf(spec, config.record);
  const record = await callHubspot(call, {
    method: "PATCH",
    path: pathOf(spec, id),
    query,
    json: { properties: changesOf(spec, config, rows) },
    missing: `that ${spec.thing}`,
  });
  return { output: outputOf(call, spec, record) };
}

async function recordIdOf(call: Call, spec: ObjectSpec, value: JsonValue | undefined) {
  const { id, query } = referenceOf(spec, value);
  if (Object.keys(query).length === 0) return id;
  const record = await callHubspot(call, {
    path: pathOf(spec, id),
    query,
    missing: `that ${spec.thing}`,
  });
  const found = stringOf(recordOf(record).id);
  if (!found) throw new Error(`HubSpot did not return the ID of that ${spec.thing}.`);
  return found;
}

async function deleteRecord(call: Call, spec: ObjectSpec, config: Config): Promise<NodeResult> {
  const id = await recordIdOf(call, spec, config.record);
  await callHubspot(call, {
    method: "DELETE",
    path: pathOf(spec, id),
    missing: `that ${spec.thing}`,
  });
  return { output: { id, deleted: true } };
}

async function searchRecords(
  call: Call,
  spec: ObjectSpec,
  config: z.output<typeof searchConfig>,
): Promise<NodeResult> {
  const query = optionalText(config.query);
  const filterGroups = filterGroupsOf(config.where, config.filterGroups);
  const sorts = sortsOf(config.sortBy, config.sortDirection);
  const result = await searchAll(
    call,
    {
      path: `${pathOf(spec)}/search`,
      body: {
        ...(query ? { query } : {}),
        ...(filterGroups.length > 0 ? { filterGroups } : {}),
        ...(sorts.length > 0 ? { sorts } : {}),
        properties: returnedPropertiesOf(spec, config.returnProperties),
      },
    },
    searchLimitOf(config.limit, defaultLimit),
  );
  const items = result.items.map((record) => outputOf(call, spec, record));
  return {
    output: { count: items.length, total: result.total, hasMore: result.hasMore, items },
  };
}

async function upsertContact(call: Call, config: Config, rows: Pair[]): Promise<NodeResult> {
  const email = requiredText(config.email, "an email address");
  if (!isEmail(email)) throw new Error(`${email} is not an email address.`);
  const properties = changesOf(contacts, config, rows);
  try {
    const record = await callHubspot(call, {
      method: "PATCH",
      path: pathOf(contacts, email),
      query: { idProperty: "email" },
      json: { properties },
    });
    return { output: { ...outputOf(call, contacts, record), isNew: false } };
  } catch (error) {
    if (statusOf(error) !== 404) throw error;
  }
  const record = await callHubspot(call, {
    method: "POST",
    path: pathOf(contacts),
    json: { properties },
  });
  return { output: { ...outputOf(call, contacts, record), isNew: true } };
}

async function createEngagement(
  call: Call,
  kind: EngagementKey,
  properties: Record<string, JsonValue | null>,
  config: Config,
): Promise<NodeResult> {
  const filled: JsonRecord = {};
  for (const [name, value] of Object.entries(properties)) {
    if (value !== null && value !== "") filled[name] = value;
  }
  const associations = associationsOf(kind, config);
  const record = await callHubspot(call, {
    method: "POST",
    path: `/crm/v3/objects/${engagementPaths[kind]}`,
    json: { properties: filled, ...(associations.length > 0 ? { associations } : {}) },
    missing: "a record it is linked to",
  });
  return {
    output: shapeRecord(record, engagementTypeIds[kind], hubIdOf(call.installed)),
  };
}

function ownerIdOf(value: JsonValue | undefined) {
  return isBlank(value) ? null : idOf(value, "owner");
}

function timestampOf(value: JsonValue | undefined, label: string) {
  return timeOf(value, label) ?? new Date().toISOString();
}

function durationMsOf(value: JsonValue | undefined) {
  if (isBlank(value)) return null;
  const minutes = typeof value === "number" ? value : Number(optionalText(value));
  if (!Number.isFinite(minutes) || minutes < 0) {
    throw new Error("Duration must be a number of minutes, such as 15.");
  }
  return String(Math.round(minutes * 60_000));
}

function associationPathOf(config: {
  fromObject: ObjectKey;
  from: JsonValue;
  toObject: ObjectKey;
  to: JsonValue;
}) {
  const from = objects[config.fromObject];
  const to = objects[config.toObject];
  const fromId = idOf(config.from, from.thing);
  const toId = idOf(config.to, to.thing);
  return {
    fromId,
    toId,
    base: `/crm/v4/objects/${from.path}/${fromId}/associations`,
    target: `${to.path}/${toId}`,
  };
}

const associationConfigSchema = z.object({
  fromObject: z.enum(objectKeys).default("contact"),
  from: text,
  toObject: z.enum(objectKeys).default("company"),
  to: text,
});

const associationNodeFields: FieldSpec[] = [
  { kind: "select", name: "fromObject", label: "Link", options: objectOptions },
  {
    kind: "text",
    name: "from",
    label: "Record",
    placeholder: "512",
    help: "The ID of the first record, or its link.",
  },
  { kind: "select", name: "toObject", label: "To", options: objectOptions },
  {
    kind: "text",
    name: "to",
    label: "Other record",
    placeholder: "9001",
    help: "The ID of the second record, or its link.",
  },
];

function validateAssociation(config: Config) {
  return (
    requireField("from", "the first record")(config) ??
    requireField("to", "the other record")(config)
  );
}

const triggerConfig = z.object({
  object: z.enum(objectKeys).default("contact"),
  returnProperties: text,
  interval: z.enum(intervals).default("5"),
});

const triggerFields: FieldSpec[] = [
  { kind: "select", name: "object", label: "Watch", options: objectOptions },
  returnPropertiesField,
  intervalField,
];

export const hubspotPlugin = definePlugin({
  id: "hubspot",
  name: "HubSpot",
  description:
    "Create, update and search contacts, companies, deals and tickets, log notes, tasks and calls, and start workflows from new and changed records.",
  icon: "UserCircle",
  hosts: [apiHost],
  installs: {
    account: {
      httpAuth: async ({ values, http }) => ({
        headers: { Authorization: `Bearer ${await accessTokenOf(http, values)}` },
      }),
      label: "HubSpot account",
      description: "Read and change the CRM records of one HubSpot account.",
      setupGuide: "/plugins/hubspot/#set-up",
      setup: hubspotSetup,
      fields: [
        { kind: "text", name: "clientId", label: "Client ID" },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        provider: "HubSpot",
        apiName: "HubSpot API",
        missingRefreshTokenHelp:
          "HubSpot did not return a refresh token. Start again from Plugins and connect once more.",
        authorizeUrl,
        tokenUrl,
        defaultScopes: hubspotScopes,
        requiredScopes: ["oauth"],
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
  },
  triggers: {
    record_created: {
      kind: "poll",
      label: "New Record",
      description: "Start the workflow when a contact, company, deal or ticket is created.",
      keyPrefix: "hubspot_new",
      install: "account",
      docs: {
        result: `The new record, ${recordDocs} Records created while the workflow is off are skipped. A record shows up about half a minute after it is created, once HubSpot's search has caught up.`,
      },
      output: (config) => recordOutputs[config.object],
      sample: (config) => hubspotSamples.records[config.object],
      config: triggerConfig,
      fields: triggerFields,
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, http, installed, signal, state, limit }) => {
        const spec = objects[config.object];
        return pollRecords(
          { http, installed, signal },
          {
            spec,
            property: spec.createdProperty,
            properties: returnedPropertiesOf(spec, config.returnProperties),
            state,
            limit,
          },
        );
      },
    },
    record_updated: {
      kind: "poll",
      label: "Record Updated",
      description: "Start the workflow when a contact, company, deal or ticket changes.",
      keyPrefix: "hubspot_updated",
      install: "account",
      docs: {
        result: `The record as it is now, ${recordDocs} It also starts for records that were just created, and once for several changes made between two checks. HubSpot changes some properties on its own, such as analytics on a contact, and those count as changes too. Add a Condition after the trigger to act only on the values you care about.`,
      },
      output: (config) => recordOutputs[config.object],
      sample: (config) => hubspotSamples.records[config.object],
      config: triggerConfig,
      fields: triggerFields,
      everyMinutes: (config) => Number(config.interval),
      poll: async ({ config, http, installed, signal, state, limit }) => {
        const spec = objects[config.object];
        return pollRecords(
          { http, installed, signal },
          {
            spec,
            property: spec.modifiedProperty,
            properties: returnedPropertiesOf(spec, config.returnProperties),
            state,
            limit,
          },
        );
      },
    },
  },
  actions: {
    create_contact: {
      label: "Create Contact",
      description: "Add a contact. Fails when a contact with that email already exists.",
      keyPrefix: "hubspot_contact",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.contact,
      sample: hubspotSamples.records.contact,
      config: z.object({ ...contactConfig, toCompanies: text, properties: pairs }),
      fields: [...contacts.fields, associationFields.company, propertiesField],
      run: async ({ config, http, installed, signal }) =>
        createRecord({ http, installed, signal }, contacts, config, config.properties),
    },
    upsert_contact: {
      label: "Create or Update Contact",
      description: "Update the contact with an email address, or add it when there is none.",
      keyPrefix: "hubspot_contact",
      install: "account",
      docs: {
        result: `{ id, url, properties, createdAt, updatedAt, isArchived, isNew }. isNew is true when the contact was created and false when one with that email was updated. Empty fields are left as they are on a contact that exists.`,
      },
      output: upsertOutput,
      sample: hubspotSamples.upsert,
      config: z.object({ ...contactConfig, properties: pairs }),
      fields: [...contacts.fields, propertiesField],
      validate: requireField("email", "an email address"),
      run: async ({ config, http, installed, signal }) =>
        upsertContact({ http, installed, signal }, config, config.properties),
    },
    get_contact: {
      label: "Get Contact",
      description: "Read one contact by its ID or email address.",
      keyPrefix: "hubspot_contact",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.contact,
      sample: hubspotSamples.records.contact,
      config: getConfig,
      fields: [recordField(contacts), returnPropertiesField],
      validate: requireField("record", "a contact"),
      run: async ({ config, http, installed, signal }) =>
        getRecord({ http, installed, signal }, contacts, config),
    },
    update_contact: {
      label: "Update Contact",
      description: "Change the properties of a contact. Empty fields are left as they are.",
      keyPrefix: "hubspot_contact",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.contact,
      sample: hubspotSamples.records.contact,
      config: z.object({ record: text, ...contactConfig, properties: pairs }),
      fields: [recordField(contacts), ...contacts.fields, propertiesField],
      validate: requireField("record", "a contact"),
      run: async ({ config, http, installed, signal }) =>
        updateRecord({ http, installed, signal }, contacts, config, config.properties),
    },
    search_contacts: {
      label: "Search Contacts",
      description: "Find contacts by text or by the values of their properties.",
      keyPrefix: "hubspot_contacts",
      install: "account",
      docs: { result: searchDocs },
      output: searchOutputs.contact,
      sample: hubspotSamples.searches.contact,
      config: searchConfig,
      fields: searchFields,
      run: async ({ config, http, installed, signal }) =>
        searchRecords({ http, installed, signal }, contacts, config),
    },
    delete_contact: {
      label: "Delete Contact",
      description: "Move a contact to HubSpot's recycling bin.",
      keyPrefix: "hubspot_deleted",
      install: "account",
      docs: { result: "{ id, deleted }. HubSpot keeps a deleted record for 90 days." },
      output: deletedOutput,
      sample: hubspotSamples.deleted,
      config: deleteConfig,
      fields: [recordField(contacts)],
      validate: requireField("record", "a contact"),
      run: async ({ config, http, installed, signal }) =>
        deleteRecord({ http, installed, signal }, contacts, config),
    },
    create_company: {
      label: "Create Company",
      description: "Add a company.",
      keyPrefix: "hubspot_company",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.company,
      sample: hubspotSamples.records.company,
      config: z.object({ ...companyConfig, properties: pairs }),
      fields: [...companies.fields, propertiesField],
      validate: (config) =>
        isBlank(config.name) && isBlank(config.domain) ? "Enter a name or a domain." : null,
      run: async ({ config, http, installed, signal }) =>
        createRecord({ http, installed, signal }, companies, config, config.properties),
    },
    get_company: {
      label: "Get Company",
      description: "Read one company by its ID.",
      keyPrefix: "hubspot_company",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.company,
      sample: hubspotSamples.records.company,
      config: getConfig,
      fields: [recordField(companies), returnPropertiesField],
      validate: requireField("record", "a company"),
      run: async ({ config, http, installed, signal }) =>
        getRecord({ http, installed, signal }, companies, config),
    },
    update_company: {
      label: "Update Company",
      description: "Change the properties of a company. Empty fields are left as they are.",
      keyPrefix: "hubspot_company",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.company,
      sample: hubspotSamples.records.company,
      config: z.object({ record: text, ...companyConfig, properties: pairs }),
      fields: [recordField(companies), ...companies.fields, propertiesField],
      validate: requireField("record", "a company"),
      run: async ({ config, http, installed, signal }) =>
        updateRecord({ http, installed, signal }, companies, config, config.properties),
    },
    search_companies: {
      label: "Search Companies",
      description: "Find companies by text or by the values of their properties.",
      keyPrefix: "hubspot_companies",
      install: "account",
      docs: { result: searchDocs },
      output: searchOutputs.company,
      sample: hubspotSamples.searches.company,
      config: searchConfig,
      fields: searchFields,
      run: async ({ config, http, installed, signal }) =>
        searchRecords({ http, installed, signal }, companies, config),
    },
    delete_company: {
      label: "Delete Company",
      description: "Move a company to HubSpot's recycling bin.",
      keyPrefix: "hubspot_deleted",
      install: "account",
      docs: { result: "{ id, deleted }. HubSpot keeps a deleted record for 90 days." },
      output: deletedOutput,
      sample: hubspotSamples.deleted,
      config: deleteConfig,
      fields: [recordField(companies)],
      validate: requireField("record", "a company"),
      run: async ({ config, http, installed, signal }) =>
        deleteRecord({ http, installed, signal }, companies, config),
    },
    create_deal: {
      label: "Create Deal",
      description: "Add a deal to a pipeline, linked to contacts and companies.",
      keyPrefix: "hubspot_deal",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.deal,
      sample: hubspotSamples.records.deal,
      config: z.object({ ...dealConfig, toContacts: text, toCompanies: text, properties: pairs }),
      fields: [
        ...deals.fields,
        associationFields.contact,
        associationFields.company,
        propertiesField,
      ],
      validate: (config) =>
        requireField("dealname", "a deal name")(config) ??
        requireField("dealstage", "a stage")(config),
      run: async ({ config, http, installed, signal }) =>
        createRecord({ http, installed, signal }, deals, config, config.properties, {
          pipeline: "default",
        }),
    },
    get_deal: {
      label: "Get Deal",
      description: "Read one deal by its ID.",
      keyPrefix: "hubspot_deal",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.deal,
      sample: hubspotSamples.records.deal,
      config: getConfig,
      fields: [recordField(deals), returnPropertiesField],
      validate: requireField("record", "a deal"),
      run: async ({ config, http, installed, signal }) =>
        getRecord({ http, installed, signal }, deals, config),
    },
    update_deal: {
      label: "Update Deal",
      description: "Change a deal, such as its stage or amount. Empty fields are left as they are.",
      keyPrefix: "hubspot_deal",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.deal,
      sample: hubspotSamples.records.deal,
      config: z.object({ record: text, ...dealConfig, properties: pairs }),
      fields: [recordField(deals), ...deals.fields, propertiesField],
      validate: requireField("record", "a deal"),
      run: async ({ config, http, installed, signal }) =>
        updateRecord({ http, installed, signal }, deals, config, config.properties),
    },
    search_deals: {
      label: "Search Deals",
      description: "Find deals by text or by the values of their properties.",
      keyPrefix: "hubspot_deals",
      install: "account",
      docs: { result: searchDocs },
      output: searchOutputs.deal,
      sample: hubspotSamples.searches.deal,
      config: searchConfig,
      fields: searchFields,
      run: async ({ config, http, installed, signal }) =>
        searchRecords({ http, installed, signal }, deals, config),
    },
    delete_deal: {
      label: "Delete Deal",
      description: "Move a deal to HubSpot's recycling bin.",
      keyPrefix: "hubspot_deleted",
      install: "account",
      docs: { result: "{ id, deleted }. HubSpot keeps a deleted record for 90 days." },
      output: deletedOutput,
      sample: hubspotSamples.deleted,
      config: deleteConfig,
      fields: [recordField(deals)],
      validate: requireField("record", "a deal"),
      run: async ({ config, http, installed, signal }) =>
        deleteRecord({ http, installed, signal }, deals, config),
    },
    create_ticket: {
      label: "Create Ticket",
      description: "Open a ticket in a pipeline, linked to contacts and companies.",
      keyPrefix: "hubspot_ticket",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.ticket,
      sample: hubspotSamples.records.ticket,
      config: z.object({ ...ticketConfig, toContacts: text, toCompanies: text, properties: pairs }),
      fields: [
        ...tickets.fields,
        associationFields.contact,
        associationFields.company,
        propertiesField,
      ],
      validate: (config) =>
        requireField("subject", "a ticket name")(config) ??
        requireField("hs_pipeline_stage", "a status")(config),
      run: async ({ config, http, installed, signal }) =>
        createRecord({ http, installed, signal }, tickets, config, config.properties, {
          hs_pipeline: "0",
        }),
    },
    get_ticket: {
      label: "Get Ticket",
      description: "Read one ticket by its ID.",
      keyPrefix: "hubspot_ticket",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.ticket,
      sample: hubspotSamples.records.ticket,
      config: getConfig,
      fields: [recordField(tickets), returnPropertiesField],
      validate: requireField("record", "a ticket"),
      run: async ({ config, http, installed, signal }) =>
        getRecord({ http, installed, signal }, tickets, config),
    },
    update_ticket: {
      label: "Update Ticket",
      description: "Change a ticket, such as its status. Empty fields are left as they are.",
      keyPrefix: "hubspot_ticket",
      install: "account",
      docs: { result: recordDocs },
      output: recordOutputs.ticket,
      sample: hubspotSamples.records.ticket,
      config: z.object({ record: text, ...ticketConfig, properties: pairs }),
      fields: [recordField(tickets), ...tickets.fields, propertiesField],
      validate: requireField("record", "a ticket"),
      run: async ({ config, http, installed, signal }) =>
        updateRecord({ http, installed, signal }, tickets, config, config.properties),
    },
    search_tickets: {
      label: "Search Tickets",
      description: "Find tickets by text or by the values of their properties.",
      keyPrefix: "hubspot_tickets",
      install: "account",
      docs: { result: searchDocs },
      output: searchOutputs.ticket,
      sample: hubspotSamples.searches.ticket,
      config: searchConfig,
      fields: searchFields,
      run: async ({ config, http, installed, signal }) =>
        searchRecords({ http, installed, signal }, tickets, config),
    },
    delete_ticket: {
      label: "Delete Ticket",
      description: "Move a ticket to HubSpot's recycling bin.",
      keyPrefix: "hubspot_deleted",
      install: "account",
      docs: { result: "{ id, deleted }. HubSpot keeps a deleted record for 90 days." },
      output: deletedOutput,
      sample: hubspotSamples.deleted,
      config: deleteConfig,
      fields: [recordField(tickets)],
      validate: requireField("record", "a ticket"),
      run: async ({ config, http, installed, signal }) =>
        deleteRecord({ http, installed, signal }, tickets, config),
    },
    create_note: {
      label: "Create Note",
      description: "Add a note to the timeline of contacts, companies, deals or tickets.",
      keyPrefix: "hubspot_note",
      install: "account",
      docs: { result: `${engagementDocs} The text is in properties.hs_note_body.` },
      output: noteOutput,
      sample: hubspotSamples.note,
      config: z.object({ body: text, timestamp: text, owner: text, ...associationConfig }),
      fields: [
        {
          kind: "textarea",
          name: "body",
          label: "Note",
          rows: 4,
          help: "Plain text, or HTML such as <b>bold</b> and <br> for a new line.",
        },
        {
          kind: "text",
          name: "timestamp",
          label: "Dated",
          placeholder: "2026-12-31T09:00:00Z",
          help: "Optional. Where the note sits on the timeline. Empty uses now.",
        },
        ownerField,
        ...everyAssociationField,
      ],
      validate: requireField("body", "the note"),
      run: async ({ config, http, installed, signal }) =>
        createEngagement(
          { http, installed, signal },
          "note",
          {
            hs_note_body: requiredText(config.body, "the note"),
            hs_timestamp: timestampOf(config.timestamp, "Dated"),
            hubspot_owner_id: ownerIdOf(config.owner),
          },
          config,
        ),
    },
    create_task: {
      label: "Create Task",
      description: "Add a task for someone, linked to contacts, companies, deals or tickets.",
      keyPrefix: "hubspot_task",
      install: "account",
      docs: {
        result: `${engagementDocs} The title is in properties.hs_task_subject and the due time in properties.hs_timestamp.`,
      },
      output: taskOutput,
      sample: hubspotSamples.task,
      config: z.object({
        subject: text,
        body: text,
        due: text,
        status: z.enum(taskStatuses).default("NOT_STARTED"),
        priority: z.enum(taskPriorities).default("none"),
        type: z.enum(taskTypes).default("TODO"),
        owner: text,
        ...associationConfig,
      }),
      fields: [
        { kind: "text", name: "subject", label: "Title", placeholder: "Call Ada back" },
        { kind: "textarea", name: "body", label: "Notes", rows: 3 },
        {
          kind: "text",
          name: "due",
          label: "Due",
          placeholder: "2026-12-31T09:00:00Z",
          help: "Optional. A date such as 2026-12-31, or a time such as 2026-12-31T09:00:00Z. Empty uses now.",
        },
        {
          kind: "select",
          name: "type",
          label: "Type",
          options: [
            { value: "TODO", label: "To-do" },
            { value: "CALL", label: "Call" },
            { value: "EMAIL", label: "Email" },
          ],
        },
        {
          kind: "select",
          name: "priority",
          label: "Priority",
          options: [
            { value: "none", label: "None" },
            { value: "LOW", label: "Low" },
            { value: "MEDIUM", label: "Medium" },
            { value: "HIGH", label: "High" },
          ],
        },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "NOT_STARTED", label: "Not started" },
            { value: "IN_PROGRESS", label: "In progress" },
            { value: "WAITING", label: "Waiting" },
            { value: "DEFERRED", label: "Deferred" },
            { value: "COMPLETED", label: "Completed" },
          ],
        },
        ownerField,
        ...everyAssociationField,
      ],
      validate: requireField("subject", "a title"),
      run: async ({ config, http, installed, signal }) =>
        createEngagement(
          { http, installed, signal },
          "task",
          {
            hs_task_subject: requiredText(config.subject, "a title"),
            hs_task_body: optionalText(config.body),
            hs_timestamp: timestampOf(config.due, "Due"),
            hs_task_status: config.status,
            hs_task_priority: config.priority === "none" ? null : config.priority,
            hs_task_type: config.type,
            hubspot_owner_id: ownerIdOf(config.owner),
          },
          config,
        ),
    },
    create_call: {
      label: "Log Call",
      description: "Record a call on the timeline of contacts, companies, deals or tickets.",
      keyPrefix: "hubspot_call",
      install: "account",
      docs: {
        result: `${engagementDocs} properties.hs_call_duration is in milliseconds.`,
      },
      output: callOutput,
      sample: hubspotSamples.call,
      config: z.object({
        title: text,
        body: text,
        direction: z.enum(callDirections).default("none"),
        duration: text,
        timestamp: text,
        owner: text,
        ...associationConfig,
      }),
      fields: [
        { kind: "text", name: "title", label: "Title", placeholder: "Intro call" },
        { kind: "textarea", name: "body", label: "Notes", rows: 3 },
        {
          kind: "select",
          name: "direction",
          label: "Direction",
          options: [
            { value: "none", label: "Not set" },
            { value: "OUTBOUND", label: "Outbound" },
            { value: "INBOUND", label: "Inbound" },
          ],
        },
        {
          kind: "text",
          name: "duration",
          label: "Duration in minutes",
          placeholder: "15",
        },
        {
          kind: "text",
          name: "timestamp",
          label: "Took place",
          placeholder: "2026-12-31T09:00:00Z",
          help: "Optional. When the call happened. Empty uses now.",
        },
        ownerField,
        ...everyAssociationField,
      ],
      validate: (config) =>
        isBlank(config.title) && isBlank(config.body) ? "Enter a title or notes." : null,
      run: async ({ config, http, installed, signal }) =>
        createEngagement(
          { http, installed, signal },
          "call",
          {
            hs_call_title: optionalText(config.title),
            hs_call_body: optionalText(config.body),
            hs_call_direction: config.direction === "none" ? null : config.direction,
            hs_call_duration: durationMsOf(config.duration),
            hs_call_status: "COMPLETED",
            hs_timestamp: timestampOf(config.timestamp, "Took place"),
            hubspot_owner_id: ownerIdOf(config.owner),
          },
          config,
        ),
    },
    associate_records: {
      label: "Associate Records",
      description: "Link two records, such as a contact to its company or a deal to a contact.",
      keyPrefix: "hubspot_association",
      install: "account",
      docs: { result: "{ from, to, associated }. from and to are { object, id }." },
      output: associationOutput,
      sample: hubspotSamples.association,
      config: associationConfigSchema,
      fields: associationNodeFields,
      validate: validateAssociation,
      run: async ({ config, http, installed, signal }) => {
        const { fromId, toId, base, target } = associationPathOf(config);
        await callHubspot(
          { http, installed, signal },
          { method: "PUT", path: `${base}/default/${target}`, missing: "one of those records" },
        );
        return {
          output: {
            from: { object: config.fromObject, id: fromId },
            to: { object: config.toObject, id: toId },
            associated: true,
          },
        };
      },
    },
    remove_association: {
      label: "Remove Association",
      description: "Unlink two records. The records themselves are kept.",
      keyPrefix: "hubspot_association",
      install: "account",
      docs: { result: "{ from, to, associated }. from and to are { object, id }." },
      output: associationOutput,
      sample: { ...hubspotSamples.association, associated: false },
      config: associationConfigSchema,
      fields: associationNodeFields,
      validate: validateAssociation,
      run: async ({ config, http, installed, signal }) => {
        const { fromId, toId, base, target } = associationPathOf(config);
        await callHubspot(
          { http, installed, signal },
          { method: "DELETE", path: `${base}/${target}`, missing: "one of those records" },
        );
        return {
          output: {
            from: { object: config.fromObject, id: fromId },
            to: { object: config.toObject, id: toId },
            associated: false,
          },
        };
      },
    },
    list_owners: {
      label: "List Owners",
      description: "List the users of the account that records can belong to, with their IDs.",
      keyPrefix: "hubspot_owners",
      install: "account",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, email, name, firstName, lastName, userId, teams, isArchived }. id is what the Owner fields take.",
      },
      output: ownersOutput,
      sample: hubspotSamples.owners,
      config: z.object({ email: text, limit: z.json().default(String(defaultLimit)) }),
      fields: [
        {
          kind: "text",
          name: "email",
          label: "Email",
          placeholder: "grace@example.com",
          help: "Optional. Return only the owner with this email address.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
        },
      ],
      run: async ({ config, http, installed, signal }) => {
        const email = optionalText(config.email);
        const result = await listAll(
          { http, installed, signal },
          { path: "/crm/v3/owners", query: email ? { email } : {} },
          limitOf(config.limit, defaultLimit),
        );
        const items = result.items.map(shapeOwner);
        return { output: { count: items.length, hasMore: result.hasMore, items } };
      },
    },
    list_pipelines: {
      label: "List Pipelines",
      description: "List the deal or ticket pipelines and their stages, with their IDs.",
      keyPrefix: "hubspot_pipelines",
      install: "account",
      docs: {
        result:
          "{ count, items }. Each item is { id, label, order, stages }, and each stage is { id, label, order, probability, isClosed }. The IDs are what the Pipeline, Stage and Status fields take.",
      },
      output: pipelinesOutput,
      sample: hubspotSamples.pipelines,
      config: z.object({ object: z.enum(pipelineObjects).default("deal") }),
      fields: [
        {
          kind: "select",
          name: "object",
          label: "Pipelines of",
          options: [
            { value: "deal", label: "Deals" },
            { value: "ticket", label: "Tickets" },
          ],
        },
      ],
      run: async ({ config, http, installed, signal }) => {
        const call: HubspotCall = { http, installed, signal };
        const body = await callHubspot(call, {
          path: `/crm/v3/pipelines/${objects[config.object].path}`,
        });
        const items = listOf(recordOf(body).results).map(shapePipeline);
        return { output: { count: items.length, items } };
      },
    },
  },
});
