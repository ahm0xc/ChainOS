import type { JsonRecord } from "./api.ts";
import { shapeContact, shapeDomain, shapeEmail, shapeSegment } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";

const emailId = "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794";

const secondEmailId = "faccb7a5-8a28-4e9a-ac64-8da1cc3bc1cb";

const contactId = "e169aa45-1ecf-4183-9955-b1499d5701d3";

const segmentId = "78261eea-8f8b-4381-83c6-79fa7120f1cf";

const messageId = "<111-222-333@email.example.com>";

const rawEmail: JsonRecord = {
  object: "email",
  id: emailId,
  message_id: messageId,
  to: ["ada@example.com"],
  from: "Acme <hello@example.com>",
  created_at: "2026-04-03 22:13:42.674981+00",
  subject: "Welcome to Acme",
  html: "<p>Thanks for signing up, Ada.</p>",
  text: "Thanks for signing up, Ada.",
  bcc: [],
  cc: [],
  reply_to: ["support@example.com"],
  last_event: "delivered",
  scheduled_at: null,
  tags: [{ name: "category", value: "welcome" }],
};

const rawContact: JsonRecord = {
  object: "contact",
  id: contactId,
  email: "ada@example.com",
  first_name: "Ada",
  last_name: "Lovelace",
  created_at: "2026-10-06 23:47:56.678+00",
  unsubscribed: false,
  properties: { company_name: { value: "Acme Corp", type: "string" } },
};

const rawSegment: JsonRecord = {
  object: "segment",
  id: segmentId,
  name: "Registered Users",
  created_at: "2026-10-06 22:59:55.977+00",
};

const rawDomain: JsonRecord = {
  object: "domain",
  id: "d91cd9bd-1176-453e-8fc1-35364d380206",
  name: "example.com",
  status: "verified",
  created_at: "2026-04-26 20:21:26.347412+00",
  region: "us-east-1",
  open_tracking: true,
  click_tracking: false,
  capabilities: { sending: "enabled", receiving: "disabled" },
  records: [
    {
      record: "SPF",
      name: "send",
      type: "MX",
      ttl: "Auto",
      status: "verified",
      value: "feedback-smtp.us-east-1.amazonses.com",
      priority: 10,
    },
    {
      record: "DKIM",
      name: "resend._domainkey",
      value: "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDsc4Lh8xilsngyKEgN2S84",
      type: "TXT",
      status: "verified",
      ttl: "Auto",
    },
  ],
};

const email = shapeEmail(rawEmail);

const contact = shapeContact(rawContact);

const segment = shapeSegment(rawSegment);

const event = eventPayloadOf(
  {
    type: "email.delivered",
    created_at: "2026-04-03T22:13:45.126Z",
    data: {
      created_at: "2026-04-03T22:13:42.674Z",
      email_id: emailId,
      message_id: messageId,
      from: "Acme <hello@example.com>",
      to: ["ada@example.com"],
      subject: "Welcome to Acme",
      tags: { category: "welcome" },
    },
  },
  "msg_2yS0tU4vW7xY1zA3bC5dE9fH2jL",
);

export const resendSamples = {
  event,
  sent: { id: emailId },
  batch: { count: 2, ids: [emailId, secondEmailId] },
  email,
  emails: {
    count: 1,
    hasMore: false,
    items: [shapeEmail({ ...rawEmail, html: null, text: null, tags: [] })],
  },
  rescheduled: { id: emailId, scheduledAt: "2026-08-05T11:52:01.858Z" },
  canceled: { id: emailId, canceled: true },
  contact,
  contacts: { count: 1, hasMore: false, items: [shapeContact({ ...rawContact, properties: {} })] },
  contactRef: { id: contactId },
  contactDeleted: { id: contactId, deleted: true },
  added: { contact: "ada@example.com", segmentId, added: true },
  removed: { contact: "ada@example.com", segmentId, removed: true },
  segment,
  segments: { count: 1, hasMore: false, items: [segment] },
  segmentDeleted: { id: segmentId, deleted: true },
  domain: shapeDomain(rawDomain),
  domains: { count: 1, hasMore: false, items: [shapeDomain({ ...rawDomain, records: [] })] },
};
