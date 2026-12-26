import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import type { ObjectKey } from "./objects.ts";

const idExample = "512";
const ownerIdExample = "41629779";
const timeExample = "2026-12-01T09:30:00.000Z";

const hasMore = out.boolean("Whether HubSpot has more than were returned.");

function property(description: string, example?: string) {
  return out.optional(out.nullable(out.string(description, example)));
}

const ownerProperty = property("The ID of the owner.", ownerIdExample);

const propertyShapes: Record<ObjectKey | "note" | "task" | "call", Record<string, OutputShape>> = {
  contact: {
    email: property("The email address.", "ada@example.com"),
    firstname: property("The first name.", "Ada"),
    lastname: property("The last name.", "Lovelace"),
    phone: property("The phone number.", "+1 555 0100"),
    company: property("The name of the company, as text on the contact.", "Acme"),
    jobtitle: property("The job title.", "Head of Engineering"),
    lifecyclestage: property("The lifecycle stage.", "lead"),
    hubspot_owner_id: ownerProperty,
  },
  company: {
    name: property("The name of the company.", "Acme"),
    domain: property("The website domain.", "acme.com"),
    phone: property("The phone number.", "+1 555 0100"),
    industry: property("The industry.", "COMPUTER_SOFTWARE"),
    city: property("The city.", "London"),
    country: property("The country.", "United Kingdom"),
    hubspot_owner_id: ownerProperty,
  },
  deal: {
    dealname: property("The name of the deal.", "Acme, annual plan"),
    amount: property("The amount, as text.", "12000"),
    pipeline: property("The ID of the pipeline.", "default"),
    dealstage: property("The ID of the stage.", "appointmentscheduled"),
    closedate: property("When the deal is expected to close.", "2026-12-31T17:00:00.000Z"),
    hubspot_owner_id: ownerProperty,
  },
  ticket: {
    subject: property("The name of the ticket.", "Cannot sign in"),
    content: property("The description of the ticket."),
    hs_pipeline: property("The ID of the pipeline.", "0"),
    hs_pipeline_stage: property("The ID of the status.", "1"),
    hs_ticket_priority: property("LOW, MEDIUM, HIGH or URGENT.", "HIGH"),
    hubspot_owner_id: ownerProperty,
  },
  note: {
    hs_note_body: property("The text of the note, as HTML."),
    hs_timestamp: property("When the note is dated.", timeExample),
    hubspot_owner_id: ownerProperty,
  },
  task: {
    hs_task_subject: property("The title of the task.", "Call Ada back"),
    hs_task_body: property("The notes of the task."),
    hs_task_status: property("NOT_STARTED, IN_PROGRESS, WAITING, DEFERRED or COMPLETED."),
    hs_task_priority: property("NONE, LOW, MEDIUM or HIGH.", "HIGH"),
    hs_task_type: property("TODO, CALL or EMAIL.", "TODO"),
    hs_timestamp: property("When the task is due.", timeExample),
    hubspot_owner_id: ownerProperty,
  },
  call: {
    hs_call_title: property("The title of the call.", "Intro call"),
    hs_call_body: property("The notes of the call."),
    hs_call_direction: property("INBOUND or OUTBOUND.", "OUTBOUND"),
    hs_call_duration: property("How long the call took, in milliseconds.", "420000"),
    hs_call_status: property("The status of the call.", "COMPLETED"),
    hs_timestamp: property("When the call took place.", timeExample),
    hubspot_owner_id: ownerProperty,
  },
};

function recordShape(kind: keyof typeof propertyShapes, thing: string) {
  return out.object({
    id: out.nullable(out.string(`The ID of the ${thing}.`, idExample)),
    url: out.nullable(
      out.string(
        `The link to the ${thing} in HubSpot.`,
        "https://app.hubspot.com/contacts/1234567/record/0-1/512",
      ),
    ),
    properties: out.record(
      `The properties of the ${thing}, under HubSpot's internal names. Every value is text, or empty when the property is not set.`,
      propertyShapes[kind],
    ),
    createdAt: out.nullable(out.string(`When the ${thing} was created.`, timeExample)),
    updatedAt: out.nullable(out.string(`When the ${thing} was last changed.`, timeExample)),
    isArchived: out.boolean(`Whether the ${thing} is in the recycling bin.`),
  });
}

function listShape(item: OutputShape, things: string) {
  return out.object({
    count: out.number(`How many ${things} were returned.`, 1),
    hasMore,
    items: out.list(item, `The ${things}.`),
  });
}

function searchShape(item: OutputShape, things: string) {
  return out.object({
    count: out.number(`How many ${things} were returned.`, 1),
    total: out.nullable(out.number(`How many ${things} match in HubSpot.`, 1)),
    hasMore,
    items: out.list(item, `The ${things}.`),
  });
}

export const recordOutputs: Record<ObjectKey, OutputShape> = {
  contact: recordShape("contact", "contact"),
  company: recordShape("company", "company"),
  deal: recordShape("deal", "deal"),
  ticket: recordShape("ticket", "ticket"),
};

export const searchOutputs: Record<ObjectKey, OutputShape> = {
  contact: searchShape(recordOutputs.contact, "contacts"),
  company: searchShape(recordOutputs.company, "companies"),
  deal: searchShape(recordOutputs.deal, "deals"),
  ticket: searchShape(recordOutputs.ticket, "tickets"),
};

export const upsertOutput = out.object({
  ...recordOutputs.contact.fields,
  isNew: out.boolean(
    "Whether the contact was created. False when one with that email was updated.",
  ),
});

export const noteOutput = recordShape("note", "note");

export const taskOutput = recordShape("task", "task");

export const callOutput = recordShape("call", "call");

export const deletedOutput = out.object({
  id: out.string("The ID of the record that was deleted.", idExample),
  deleted: out.boolean("Always true."),
});

export const associationOutput = out.object({
  from: out.object({
    object: out.string("The kind of the first record.", "contact"),
    id: out.string("The ID of the first record.", idExample),
  }),
  to: out.object({
    object: out.string("The kind of the second record.", "company"),
    id: out.string("The ID of the second record.", "9001"),
  }),
  associated: out.boolean("True after Associate Records, false after Remove Association."),
});

const ownerShape = out.object({
  id: out.nullable(out.string("The ID of the owner, which Owner fields take.", ownerIdExample)),
  email: out.nullable(out.string("The email address of the user.", "grace@example.com")),
  name: out.string("The full name of the user.", "Grace Hopper"),
  firstName: out.string("The first name.", "Grace"),
  lastName: out.string("The last name.", "Hopper"),
  userId: out.nullable(out.string("The ID of the HubSpot user.", "2620022")),
  teams: out.list(
    out.object({
      id: out.nullable(out.string("The ID of the team.", "178588")),
      name: out.string("The name of the team.", "Sales"),
      isPrimary: out.boolean("Whether this is the user's main team."),
    }),
    "The teams the user is in.",
  ),
  isArchived: out.boolean("Whether the owner has been removed."),
});

export const ownersOutput = listShape(ownerShape, "owners");

const pipelineShape = out.object({
  id: out.nullable(out.string("The ID of the pipeline.", "default")),
  label: out.string("The name of the pipeline.", "Sales Pipeline"),
  order: out.nullable(out.number("Where the pipeline sits among the others.", 0)),
  stages: out.list(
    out.object({
      id: out.nullable(out.string("The ID of the stage.", "appointmentscheduled")),
      label: out.string("The name of the stage.", "Appointment scheduled"),
      order: out.nullable(out.number("Where the stage sits in the pipeline.", 0)),
      probability: out.nullable(
        out.number("The win probability of a deal stage, from 0 to 1.", 0.2),
      ),
      isClosed: out.nullable(out.boolean("Whether the stage closes the deal or ticket.")),
    }),
    "The stages of the pipeline, in order.",
  ),
});

export const pipelinesOutput = out.object({
  count: out.number("How many pipelines were returned.", 1),
  items: out.list(pipelineShape, "The pipelines."),
});
