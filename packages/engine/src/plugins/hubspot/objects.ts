import type { FieldSpec } from "../contract.ts";

export type ObjectKey = "contact" | "company" | "deal" | "ticket";

export type EngagementKey = "note" | "task" | "call";

export type ObjectSpec = {
  key: ObjectKey;
  path: string;
  typeId: string;
  thing: string;
  createdProperty: string;
  modifiedProperty: string;
  defaultProperties: string[];
  fields: FieldSpec[];
};

export const objectKeys = ["contact", "company", "deal", "ticket"] as const;

const ownerField: FieldSpec = {
  kind: "text",
  name: "hubspot_owner_id",
  label: "Owner",
  placeholder: "41629779",
  help: "Optional. The ID of the HubSpot user who owns it. List Owners shows the IDs.",
};

export const contacts: ObjectSpec = {
  key: "contact",
  path: "contacts",
  typeId: "0-1",
  thing: "contact",
  createdProperty: "createdate",
  modifiedProperty: "lastmodifieddate",
  defaultProperties: [
    "email",
    "firstname",
    "lastname",
    "phone",
    "company",
    "jobtitle",
    "website",
    "lifecyclestage",
    "hs_lead_status",
    "hubspot_owner_id",
    "createdate",
    "lastmodifieddate",
  ],
  fields: [
    { kind: "text", name: "email", label: "Email", placeholder: "ada@example.com" },
    { kind: "text", name: "firstname", label: "First name", placeholder: "Ada" },
    { kind: "text", name: "lastname", label: "Last name", placeholder: "Lovelace" },
    { kind: "text", name: "phone", label: "Phone", placeholder: "+1 555 0100" },
    { kind: "text", name: "company", label: "Company name", placeholder: "Acme" },
    { kind: "text", name: "jobtitle", label: "Job title", placeholder: "Head of Engineering" },
    {
      kind: "text",
      name: "lifecyclestage",
      label: "Lifecycle stage",
      placeholder: "lead",
      help: "Optional. The internal name of the stage, such as subscriber, lead, marketingqualifiedlead, salesqualifiedlead, opportunity or customer.",
    },
    ownerField,
  ],
};

export const companies: ObjectSpec = {
  key: "company",
  path: "companies",
  typeId: "0-2",
  thing: "company",
  createdProperty: "createdate",
  modifiedProperty: "hs_lastmodifieddate",
  defaultProperties: [
    "name",
    "domain",
    "phone",
    "industry",
    "city",
    "state",
    "country",
    "numberofemployees",
    "annualrevenue",
    "lifecyclestage",
    "hubspot_owner_id",
    "createdate",
    "hs_lastmodifieddate",
  ],
  fields: [
    { kind: "text", name: "name", label: "Name", placeholder: "Acme" },
    {
      kind: "text",
      name: "domain",
      label: "Website domain",
      placeholder: "acme.com",
      help: "HubSpot uses the domain to spot duplicates and to fill in details about the company.",
    },
    { kind: "text", name: "phone", label: "Phone", placeholder: "+1 555 0100" },
    {
      kind: "text",
      name: "industry",
      label: "Industry",
      placeholder: "COMPUTER_SOFTWARE",
      help: "Optional. The internal name of one of HubSpot's industries.",
    },
    { kind: "text", name: "city", label: "City", placeholder: "London" },
    { kind: "text", name: "country", label: "Country", placeholder: "United Kingdom" },
    ownerField,
  ],
};

export const deals: ObjectSpec = {
  key: "deal",
  path: "deals",
  typeId: "0-3",
  thing: "deal",
  createdProperty: "createdate",
  modifiedProperty: "hs_lastmodifieddate",
  defaultProperties: [
    "dealname",
    "amount",
    "pipeline",
    "dealstage",
    "closedate",
    "dealtype",
    "hubspot_owner_id",
    "createdate",
    "hs_lastmodifieddate",
  ],
  fields: [
    { kind: "text", name: "dealname", label: "Deal name", placeholder: "Acme, annual plan" },
    { kind: "text", name: "amount", label: "Amount", placeholder: "12000" },
    {
      kind: "text",
      name: "pipeline",
      label: "Pipeline",
      placeholder: "default",
      help: "Optional. The ID of the pipeline. List Pipelines shows the IDs. Empty uses the account's default pipeline.",
    },
    {
      kind: "text",
      name: "dealstage",
      label: "Stage",
      placeholder: "appointmentscheduled",
      help: "The ID of a stage in that pipeline. List Pipelines shows the IDs.",
    },
    {
      kind: "text",
      name: "closedate",
      label: "Close date",
      placeholder: "2026-12-31",
      help: "Optional. A date such as 2026-12-31, or a time such as 2026-12-31T17:00:00Z.",
    },
    ownerField,
  ],
};

export const tickets: ObjectSpec = {
  key: "ticket",
  path: "tickets",
  typeId: "0-5",
  thing: "ticket",
  createdProperty: "createdate",
  modifiedProperty: "hs_lastmodifieddate",
  defaultProperties: [
    "subject",
    "content",
    "hs_pipeline",
    "hs_pipeline_stage",
    "hs_ticket_priority",
    "hs_ticket_category",
    "hubspot_owner_id",
    "createdate",
    "hs_lastmodifieddate",
  ],
  fields: [
    { kind: "text", name: "subject", label: "Ticket name", placeholder: "Cannot sign in" },
    { kind: "textarea", name: "content", label: "Description", rows: 3 },
    {
      kind: "text",
      name: "hs_pipeline",
      label: "Pipeline",
      placeholder: "0",
      help: "The ID of the pipeline. List Pipelines shows the IDs. The Support Pipeline that every account starts with is 0.",
    },
    {
      kind: "text",
      name: "hs_pipeline_stage",
      label: "Status",
      placeholder: "1",
      help: "The ID of a stage in that pipeline. List Pipelines shows the IDs. In the Support Pipeline, 1 is New and 4 is Closed.",
    },
    {
      kind: "text",
      name: "hs_ticket_priority",
      label: "Priority",
      placeholder: "HIGH",
      help: "Optional. LOW, MEDIUM, HIGH or URGENT.",
    },
    ownerField,
  ],
};

export const objects: Record<ObjectKey, ObjectSpec> = {
  contact: contacts,
  company: companies,
  deal: deals,
  ticket: tickets,
};

export const engagementPaths: Record<EngagementKey, string> = {
  note: "notes",
  task: "tasks",
  call: "calls",
};

export const engagementTypeIds: Record<EngagementKey, string> = {
  note: "0-46",
  task: "0-27",
  call: "0-48",
};

// HubSpot's own association types, from the record on the left to the one on top.
export const associationTypeIds: Record<
  ObjectKey | EngagementKey,
  Partial<Record<ObjectKey, number>>
> = {
  contact: { company: 1 },
  company: {},
  deal: { contact: 3, company: 5 },
  ticket: { contact: 16, company: 26 },
  note: { contact: 202, company: 190, deal: 214, ticket: 228 },
  task: { contact: 204, company: 192, deal: 216, ticket: 230 },
  call: { contact: 194, company: 182, deal: 206, ticket: 220 },
};

export function fieldNamesOf(spec: ObjectSpec) {
  return spec.fields.map((field) => field.name);
}
