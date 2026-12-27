import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "./api.ts";
import { engagementTypeIds, objects } from "./objects.ts";
import type { ObjectKey } from "./objects.ts";
import { shapeOwner, shapePipeline, shapeRecord } from "./shape.ts";

const hubId = "1234567";

const ownerId = "41629779";

const createdAt = "2026-11-30T16:20:00.000Z";

const updatedAt = "2026-12-01T09:30:00.000Z";

function rawOf(id: string, properties: JsonRecord): JsonRecord {
  return { id, properties, createdAt, updatedAt, archived: false };
}

const rawRecords: Record<ObjectKey, JsonRecord> = {
  contact: rawOf("512", {
    email: "ada@example.com",
    firstname: "Ada",
    lastname: "Lovelace",
    phone: "+1 555 0100",
    company: "Acme",
    jobtitle: "Head of Engineering",
    lifecyclestage: "lead",
    hubspot_owner_id: ownerId,
    createdate: createdAt,
    lastmodifieddate: updatedAt,
  }),
  company: rawOf("9001", {
    name: "Acme",
    domain: "acme.com",
    phone: "+1 555 0100",
    industry: "COMPUTER_SOFTWARE",
    city: "London",
    country: "United Kingdom",
    hubspot_owner_id: ownerId,
    createdate: createdAt,
    hs_lastmodifieddate: updatedAt,
  }),
  deal: rawOf("7302", {
    dealname: "Acme, annual plan",
    amount: "12000",
    pipeline: "default",
    dealstage: "appointmentscheduled",
    closedate: "2026-12-31T17:00:00.000Z",
    hubspot_owner_id: ownerId,
    createdate: createdAt,
    hs_lastmodifieddate: updatedAt,
  }),
  ticket: rawOf("4410", {
    subject: "Cannot sign in",
    content: "The reset email never arrives.",
    hs_pipeline: "0",
    hs_pipeline_stage: "1",
    hs_ticket_priority: "HIGH",
    hubspot_owner_id: ownerId,
    createdate: createdAt,
    hs_lastmodifieddate: updatedAt,
  }),
};

function recordOf(key: ObjectKey) {
  return shapeRecord(rawRecords[key], objects[key].typeId, hubId);
}

function searchOf(key: ObjectKey): JsonValue {
  return { count: 1, total: 1, hasMore: false, items: [recordOf(key)] };
}

const note = shapeRecord(
  rawOf("88120", {
    hs_note_body: "Asked for a quote for 20 seats.",
    hs_timestamp: updatedAt,
    hubspot_owner_id: ownerId,
  }),
  engagementTypeIds.note,
  hubId,
);

const task = shapeRecord(
  rawOf("88121", {
    hs_task_subject: "Call Ada back",
    hs_task_body: "She wants to talk about the annual plan.",
    hs_task_status: "NOT_STARTED",
    hs_task_priority: "HIGH",
    hs_task_type: "CALL",
    hs_timestamp: "2026-12-02T09:00:00.000Z",
    hubspot_owner_id: ownerId,
  }),
  engagementTypeIds.task,
  hubId,
);

const call = shapeRecord(
  rawOf("88122", {
    hs_call_title: "Intro call",
    hs_call_body: "Walked through the pricing.",
    hs_call_direction: "OUTBOUND",
    hs_call_duration: "420000",
    hs_call_status: "COMPLETED",
    hs_timestamp: updatedAt,
    hubspot_owner_id: ownerId,
  }),
  engagementTypeIds.call,
  hubId,
);

const owner = shapeOwner({
  id: ownerId,
  email: "grace@example.com",
  firstName: "Grace",
  lastName: "Hopper",
  userId: 2620022,
  teams: [{ id: "178588", name: "Sales", primary: true }],
  archived: false,
});

const pipeline = shapePipeline({
  id: "default",
  label: "Sales Pipeline",
  displayOrder: 0,
  stages: [
    {
      id: "appointmentscheduled",
      label: "Appointment scheduled",
      displayOrder: 0,
      metadata: { isClosed: "false", probability: "0.2" },
    },
    {
      id: "closedwon",
      label: "Closed won",
      displayOrder: 1,
      metadata: { isClosed: "true", probability: "1.0" },
    },
  ],
});

export const hubspotSamples = {
  records: {
    contact: recordOf("contact"),
    company: recordOf("company"),
    deal: recordOf("deal"),
    ticket: recordOf("ticket"),
  },
  searches: {
    contact: searchOf("contact"),
    company: searchOf("company"),
    deal: searchOf("deal"),
    ticket: searchOf("ticket"),
  },
  upsert: { ...recordOf("contact"), isNew: true },
  note,
  task,
  call,
  deleted: { id: "512", deleted: true },
  association: {
    from: { object: "contact", id: "512" },
    to: { object: "company", id: "9001" },
    associated: true,
  },
  owners: { count: 1, hasMore: false, items: [owner] },
  pipelines: { count: 1, items: [pipeline] },
} satisfies Record<string, JsonValue>;
