import type { JsonRecord } from "./api.ts";
import { shapeContact, shapeList, shapeSuppressions, shapeTemplate } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const contactId = "3f2b1c9e-8a4d-4e5f-9b6a-1c2d3e4f5a6b";

const listId = "ca8c0b3f-2f0f-4f0b-9b0e-6a4f4f1d2c3b";

const templateId = "d-0123456789abcdef0123456789abcdef";

const jobId = "b4c9f2a1-7d3e-4c5b-8a6f-0e1d2c3b4a59";

const email = "ada@example.com";

const rawContact: JsonRecord = {
  id: contactId,
  email,
  first_name: "Ada",
  last_name: "Lovelace",
  alternate_emails: [],
  phone_number: "",
  address_line_1: "",
  address_line_2: "",
  city: "London",
  state_province_region: "",
  postal_code: "",
  country: "GB",
  list_ids: [listId],
  custom_fields: { plan: "pro" },
  created_at: "2026-11-30T16:20:00Z",
  updated_at: "2026-12-01T09:30:00Z",
};

const rawList: JsonRecord = { id: listId, name: "Newsletter", contact_count: 1280 };

const rawTemplate: JsonRecord = {
  id: templateId,
  name: "Welcome",
  generation: "dynamic",
  updated_at: "2026-11-30 16:20:00",
  versions: [
    {
      id: "8aefe0ee-f12b-4575-b5b7-c97e21cb36f3",
      template_id: templateId,
      active: 1,
      name: "Version 1",
      subject: "Welcome, {{name}}",
      updated_at: "2026-11-30 16:20:00",
    },
  ],
};

const rawEvent: JsonRecord = {
  email,
  timestamp: 1796117400,
  event: "delivered",
  sg_event_id: "ZGVsaXZlcmVkLTAtMTIzNDU2Nzg",
  sg_message_id: "14c5d75ce93.dfd.64b469.filter0001.16648.5515E0B88.0",
  "smtp-id": "<14c5d75ce93.dfd.64b469@ismtpd-555>",
  category: ["welcome"],
  response: "250 OK",
  ip: "168.1.1.1",
  tls: 1,
  order_id: "1042",
};

const contact = shapeContact(rawContact);

const list = shapeList(rawList);

const sent = {
  accepted: true,
  messageId: "14c5d75ce93.dfd.64b469",
  from: { email: "hello@example.com", name: "Example" },
  to: [{ email, name: "Ada Lovelace" }],
  emailCount: 1,
  templateId: null,
  scheduledFor: null,
};

export const sendgridSamples = {
  sent,
  sentTemplate: { ...sent, templateId },
  contactJob: { accepted: true, jobId, email, listIds: [listId] },
  foundContact: { found: true, contact },
  contacts: { count: 1, total: 1, hasMore: false, items: [contact] },
  deletedContact: { deleted: true, jobId, id: contactId },
  list,
  lists: { count: 1, hasMore: false, items: [list] },
  deletedList: { deleted: true, id: listId, contactsDeleted: false },
  listMember: { accepted: true, jobId, listId, contactId, email },
  suppressions: shapeSuppressions(email, {
    bounces: [
      {
        created: 1796117400,
        email,
        reason: "550 5.1.1 The email account that you tried to reach does not exist.",
        status: "5.1.1",
      },
    ],
    blocks: [],
    spamReports: [],
    invalidEmails: [],
    globalUnsubscribe: {},
    groups: { suppressions: [] },
  }),
  removedSuppression: { email, removed: ["bounces"] },
  templates: { count: 1, hasMore: false, items: [shapeTemplate(rawTemplate)] },
  event: eventPayloadOf([rawEvent]),
};
