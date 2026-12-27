import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const contactIdExample = "3f2b1c9e-8a4d-4e5f-9b6a-1c2d3e4f5a6b";
const listIdExample = "ca8c0b3f-2f0f-4f0b-9b0e-6a4f4f1d2c3b";
const templateIdExample = "d-0123456789abcdef0123456789abcdef";
const messageIdExample = "14c5d75ce93.dfd.64b469.filter0001.16648.5515E0B88.0";
const jobIdExample = "b4c9f2a1-7d3e-4c5b-8a6f-0e1d2c3b4a59";
const timeExample = "2026-12-01T09:30:00Z";

const hasMore = out.boolean("Whether SendGrid has more than were returned.");

const jobId = out.nullable(
  out.string("The ID of the background job SendGrid runs the change in.", jobIdExample),
);

const addressFields = {
  email: out.string("The email address.", "ada@example.com"),
  name: out.optional(out.string("The name shown with the address.", "Ada Lovelace")),
};

const contactFields = {
  id: out.nullable(out.string("The ID of the contact.", contactIdExample)),
  email: out.string("The email address of the contact.", "ada@example.com"),
  firstName: out.string("The first name.", "Ada"),
  lastName: out.string("The last name.", "Lovelace"),
  alternateEmails: out.list(out.string(), "Other email addresses of the contact."),
  phoneNumber: out.string("The phone number."),
  addressLine1: out.string("The first line of the address."),
  addressLine2: out.string("The second line of the address."),
  city: out.string("The city.", "London"),
  state: out.string("The state, province or region."),
  postalCode: out.string("The postal code."),
  country: out.string("The country.", "GB"),
  listIds: out.list(out.string(), "The IDs of the lists the contact is on."),
  customFields: out.record("The custom fields of the contact, by field name."),
  createdAt: out.nullable(out.string("When the contact was added.", timeExample)),
  updatedAt: out.nullable(out.string("When the contact was last changed.", timeExample)),
};

const listFields = {
  id: out.nullable(out.string("The ID of the list.", listIdExample)),
  name: out.string("The name of the list.", "Newsletter"),
  contactCount: out.number("How many contacts are on the list.", 1280),
};

const templateFields = {
  id: out.nullable(out.string("The ID of the template.", templateIdExample)),
  name: out.string("The name of the template.", "Welcome"),
  subject: out.nullable(out.string("The subject of the active version.", "Welcome, {{name}}")),
  activeVersionId: out.nullable(out.string("The ID of the active version.")),
  versionCount: out.number("How many versions the template has.", 1),
  updatedAt: out.nullable(out.string("When the template was last changed.", timeExample)),
};

const eventFields = {
  event: out.nullable(
    out.string(
      "The SendGrid event: processed, dropped, delivered, deferred, bounce, open, click, spamreport, unsubscribe, group_unsubscribe or group_resubscribe.",
      "delivered",
    ),
  ),
  email: out.nullable(out.string("The recipient the event is about.", "ada@example.com")),
  timestamp: out.nullable(out.string("When the event happened.", timeExample)),
  id: out.nullable(out.string("The ID of the event.", "ZGVsaXZlcmVkLTAtMTIzNDU2Nzg")),
  messageId: out.nullable(out.string("The ID of the email in SendGrid.", messageIdExample)),
  categories: out.list(out.string(), "The categories the email was sent with."),
  reason: out.nullable(out.string("Why the email bounced, was dropped or was deferred.")),
  status: out.nullable(out.string("The status code of a bounce.", "5.1.1")),
  response: out.nullable(out.string("What the receiving server answered.", "250 OK")),
  bounceType: out.nullable(out.string("bounce or blocked, for a bounce event.", "bounce")),
  bounceClassification: out.nullable(
    out.string("How SendGrid classifies the bounce.", "Invalid Address"),
  ),
  url: out.nullable(out.string("The link that was clicked.", "https://example.com/pricing")),
  userAgent: out.nullable(out.string("The mail client or browser of an open or click.")),
  ip: out.nullable(out.string("The IP address of the open or click, or the sending IP.")),
  isMachineOpen: out.boolean(
    "Whether an open came from a mail privacy feature and not from a person.",
  ),
  unsubscribeGroupId: out.nullable(out.number("The unsubscribe group of the event.", 12345)),
  templateId: out.nullable(out.string("The dynamic template of the email.", templateIdExample)),
  payload: out.record("The event as SendGrid sent it, which is where custom arguments are."),
};

const entry = (description: string) =>
  out.nullable(
    out.object(
      {
        reason: out.nullable(out.string("What the receiving server said.")),
        status: out.nullable(out.string("The status code.", "5.1.1")),
        ip: out.nullable(out.string("The IP address involved.")),
        createdAt: out.nullable(out.string("When it was recorded.", timeExample)),
      },
      description,
    ),
  );

export const sentOutput: OutputShape = out.object({
  accepted: out.boolean("Whether SendGrid accepted the email for sending."),
  messageId: out.nullable(
    out.string(
      "The ID SendGrid gave the request. The message ID of the events starts with it.",
      "14c5d75ce93.dfd.64b469",
    ),
  ),
  from: out.object(addressFields, "Who the email is from."),
  to: out.list(out.object(addressFields), "Who the email was sent to."),
  emailCount: out.number("How many emails this made.", 1),
  templateId: out.nullable(out.string("The dynamic template used.", templateIdExample)),
  scheduledFor: out.nullable(out.string("When SendGrid sends it, when scheduled.", timeExample)),
});

export const contactOutput: OutputShape = out.object(contactFields);

export const foundContactOutput: OutputShape = out.object({
  found: out.boolean("Whether SendGrid has the contact."),
  contact: out.nullable(out.object(contactFields, "The contact. Empty when not found.")),
});

export const contactsOutput: OutputShape = out.object({
  count: out.number("How many contacts were returned.", 1),
  total: out.number("How many contacts match in SendGrid.", 1),
  hasMore,
  items: out.list(out.object(contactFields), "The contacts."),
});

export const contactJobOutput: OutputShape = out.object({
  accepted: out.boolean("Whether SendGrid accepted the change."),
  jobId,
  email: out.string("The email address of the contact.", "ada@example.com"),
  listIds: out.list(out.string(), "The IDs of the lists the contact is added to."),
});

export const deletedContactOutput: OutputShape = out.object({
  deleted: out.boolean("Whether SendGrid accepted the deletion."),
  jobId,
  id: out.nullable(out.string("The ID of the contact.", contactIdExample)),
});

export const listOutput: OutputShape = out.object(listFields);

export const listsOutput: OutputShape = out.object({
  count: out.number("How many lists were returned.", 1),
  hasMore,
  items: out.list(out.object(listFields), "The lists."),
});

export const deletedListOutput: OutputShape = out.object({
  deleted: out.boolean("Whether the list was deleted."),
  id: out.string("The ID of the list.", listIdExample),
  contactsDeleted: out.boolean("Whether the contacts on the list were deleted too."),
});

export const listMemberOutput: OutputShape = out.object({
  accepted: out.boolean("Whether SendGrid accepted the change."),
  jobId,
  listId: out.string("The ID of the list.", listIdExample),
  contactId: out.nullable(out.string("The ID of the contact, when known.", contactIdExample)),
  email: out.nullable(out.string("The email address of the contact, when known.")),
});

export const suppressionsOutput: OutputShape = out.object({
  email: out.string("The address that was looked up.", "ada@example.com"),
  suppressed: out.boolean("Whether SendGrid will hold back email to this address."),
  reasons: out.list(
    out.string(),
    "Why: bounce, spam_report, invalid_email, global_unsubscribe or group_unsubscribe.",
  ),
  bounce: entry("The bounce on record. Empty when there is none."),
  block: entry("The block on record. A block does not stop later emails."),
  spamReport: entry("The spam report on record. Empty when there is none."),
  invalidEmail: entry("The invalid address on record. Empty when there is none."),
  globallyUnsubscribed: out.boolean("Whether the address unsubscribed from everything."),
  unsubscribedGroups: out.list(
    out.object({
      id: out.nullable(out.number("The ID of the unsubscribe group.", 12345)),
      name: out.string("The name of the unsubscribe group.", "Product updates"),
    }),
    "The unsubscribe groups the address opted out of.",
  ),
});

export const removedSuppressionOutput: OutputShape = out.object({
  email: out.string("The address that was cleared.", "ada@example.com"),
  removed: out.list(out.string(), "The suppression lists the address was taken off."),
});

export const templatesOutput: OutputShape = out.object({
  count: out.number("How many templates were returned.", 1),
  hasMore,
  items: out.list(out.object(templateFields), "The dynamic templates."),
});

export const eventOutput: OutputShape = out.object({
  ...eventFields,
  count: out.number("How many events this delivery carries.", 1),
  events: out.list(out.object(eventFields), "Every event of the delivery, the first one included."),
});
