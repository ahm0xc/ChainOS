import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const emailIdExample = "49a3999c-0ce1-4ea6-ab68-afcd6dc2e794";
const contactIdExample = "e169aa45-1ecf-4183-9955-b1499d5701d3";
const segmentIdExample = "78261eea-8f8b-4381-83c6-79fa7120f1cf";
const domainIdExample = "d91cd9bd-1176-453e-8fc1-35364d380206";
const timeExample = "2026-04-03T22:13:42.674Z";
const messageIdExample = "<111-222-333@email.example.com>";

function listOf(item: OutputShape, things: string) {
  return out.object({
    count: out.number(`How many ${things} are in items.`, 2),
    hasMore: out.boolean(`Whether Resend has more ${things} than were asked for.`),
    items: out.list(item, `The ${things} that were found.`),
  });
}

const tags = out.record("The tags of the email, as names and values.", {
  category: out.optional(out.string("An example tag.", "welcome")),
});

export const sentOutput = out.object({
  id: out.nullable(out.string("The ID of the email, to look it up or cancel it.", emailIdExample)),
});

export const batchOutput = out.object({
  count: out.number("How many emails Resend accepted.", 2),
  ids: out.list(out.string(), "The IDs of the emails, in the order they were given."),
});

export const emailOutput = out.object({
  id: out.nullable(out.string("The ID of the email.", emailIdExample)),
  messageId: out.nullable(out.string("The Message-ID header of the email.", messageIdExample)),
  from: out.nullable(out.string("Who the email is from.", "Acme <hello@example.com>")),
  to: out.list(out.string(), "The addresses the email went to."),
  cc: out.list(out.string(), "The addresses in Cc."),
  bcc: out.list(out.string(), "The addresses in Bcc."),
  replyTo: out.list(out.string(), "The addresses replies go to."),
  subject: out.nullable(out.string("The subject line.", "Welcome to Acme")),
  html: out.nullable(out.string("The HTML of the email. Empty in List Emails.")),
  text: out.nullable(out.string("The plain text of the email. Empty in List Emails.")),
  lastEvent: out.nullable(
    out.string("The latest state, such as sent, delivered, bounced or scheduled.", "delivered"),
  ),
  scheduledAt: out.nullable(out.string("When a scheduled email goes out.", timeExample)),
  createdAt: out.nullable(out.string("When the email was created.", timeExample)),
  tags,
});

export const emailsOutput = listOf(emailOutput, "emails");

export const emailChangeOutput = out.object({
  id: out.nullable(out.string("The ID of the email.", emailIdExample)),
  scheduledAt: out.optional(out.string("The new time it goes out.", "2026-08-05T11:52:01.858Z")),
  canceled: out.optional(out.boolean("Whether the email was canceled.")),
});

const contactFields = {
  id: out.nullable(out.string("The ID of the contact.", contactIdExample)),
  email: out.nullable(out.string("The email address.", "ada@example.com")),
  firstName: out.nullable(out.string("The first name.", "Ada")),
  lastName: out.nullable(out.string("The last name.", "Lovelace")),
  unsubscribed: out.boolean("Whether the contact is unsubscribed from every broadcast."),
  createdAt: out.nullable(out.string("When the contact was added.", timeExample)),
  properties: out.record("The custom properties of the contact, as names and values."),
};

export const contactOutput = out.object(contactFields);

export const contactsOutput = listOf(contactOutput, "contacts");

export const contactRefOutput = out.object({
  id: out.nullable(out.string("The ID of the contact.", contactIdExample)),
  deleted: out.optional(out.boolean("Whether the contact was deleted.")),
});

export const membershipOutput = out.object({
  contact: out.string("The contact, as it was given.", "ada@example.com"),
  segmentId: out.string("The ID of the segment.", segmentIdExample),
  added: out.optional(out.boolean("Whether the contact was added to the segment.")),
  removed: out.optional(out.boolean("Whether the contact was removed from the segment.")),
});

export const segmentOutput = out.object({
  id: out.nullable(out.string("The ID of the segment.", segmentIdExample)),
  name: out.string("The name of the segment.", "Registered Users"),
  createdAt: out.nullable(out.string("When the segment was created.", timeExample)),
});

export const segmentsOutput = listOf(segmentOutput, "segments");

export const segmentDeletedOutput = out.object({
  id: out.nullable(out.string("The ID of the segment.", segmentIdExample)),
  deleted: out.boolean("Whether the segment was deleted."),
});

const domainFields = {
  id: out.nullable(out.string("The ID of the domain.", domainIdExample)),
  name: out.string("The domain name.", "example.com"),
  status: out.nullable(out.string("Such as verified, pending, not_started or failed.", "verified")),
  isVerified: out.boolean("Whether the domain is verified."),
  region: out.nullable(out.string("The region emails are sent from.", "us-east-1")),
  canSend: out.boolean("Whether the domain can send emails."),
  canReceive: out.boolean("Whether the domain can receive emails."),
  openTracking: out.boolean("Whether opens are tracked."),
  clickTracking: out.boolean("Whether clicks are tracked."),
  createdAt: out.nullable(out.string("When the domain was added.", timeExample)),
  records: out.list(
    out.object({
      record: out.nullable(out.string("What the record is for, such as SPF or DKIM.", "DKIM")),
      name: out.nullable(out.string("The name of the DNS record.", "resend._domainkey")),
      type: out.nullable(out.string("The type of the DNS record.", "TXT")),
      value: out.nullable(out.string("The value of the DNS record.")),
      ttl: out.nullable(out.string("The time to live.", "Auto")),
      status: out.nullable(out.string("Whether the record was found.", "verified")),
      priority: out.nullable(out.number("The priority of an MX record.", 10)),
    }),
    "The DNS records of the domain. Empty in List Domains.",
  ),
};

export const domainOutput = out.object(domainFields);

export const domainsOutput = listOf(domainOutput, "domains");

export const eventOutput = out.object({
  type: out.string("The name of the event.", "email.delivered"),
  id: out.nullable(out.string("The ID of this delivery, to skip repeats.", "msg_2abcDEF123")),
  createdAt: out.nullable(out.string("When the event happened.", timeExample)),
  email: out.nullable(
    out.object(
      {
        id: out.nullable(out.string("The ID of the email.", emailIdExample)),
        messageId: out.nullable(out.string("The Message-ID header.", messageIdExample)),
        from: out.nullable(out.string("Who the email is from.", "Acme <hello@example.com>")),
        to: out.list(out.string(), "The addresses the event is about."),
        subject: out.nullable(out.string("The subject line.", "Welcome to Acme")),
        createdAt: out.nullable(out.string("When the email was created.", timeExample)),
        broadcastId: out.nullable(out.string("The ID of the broadcast it belongs to.")),
        templateId: out.nullable(out.string("The ID of the template it was made from.")),
        tags,
      },
      "The email the event is about. Empty for contact and domain events.",
    ),
  ),
  bounce: out.nullable(
    out.object(
      {
        type: out.nullable(out.string("Permanent or Temporary.", "Permanent")),
        subType: out.nullable(out.string("The kind of bounce.", "Suppressed")),
        message: out.nullable(out.string("What the receiving server said.")),
        diagnosticCode: out.list(out.string(), "The SMTP replies of the receiving server."),
      },
      "Why the email bounced. Set for email.bounced only.",
    ),
  ),
  click: out.nullable(
    out.object(
      {
        link: out.nullable(out.string("The link that was clicked.", "https://example.com")),
        clickedAt: out.nullable(out.string("When it was clicked.", timeExample)),
        ipAddress: out.nullable(out.string("The IP address of the person.", "122.115.53.11")),
        userAgent: out.nullable(out.string("The browser of the person.")),
      },
      "The click. Set for email.clicked only.",
    ),
  ),
  reason: out.nullable(
    out.string("Why the email failed or was suppressed.", "reached_daily_quota"),
  ),
  contact: out.nullable(
    out.object(
      {
        ...contactFields,
        updatedAt: out.nullable(out.string("When the contact last changed.", timeExample)),
        segmentIds: out.list(out.string(), "The IDs of the segments the contact is in."),
      },
      "The contact the event is about. Set for contact events only.",
    ),
  ),
  domain: out.nullable(
    out.object(domainFields, "The domain the event is about. Set for domain events only."),
  ),
  event: out.record("The full event as Resend sent it.", {
    type: out.string("The name of the event.", "email.delivered"),
    created_at: out.optional(out.string("When the event happened.", timeExample)),
    data: out.optional(out.record("The data of the event as Resend sent it.")),
  }),
});
