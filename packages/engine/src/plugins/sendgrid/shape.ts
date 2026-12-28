import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";
import { isoOf } from "./input.ts";

function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

function stringsOf(value: JsonValue | undefined) {
  return listOf(value).filter((item): item is string => typeof item === "string");
}

function timeOf(value: JsonValue | undefined) {
  const seconds = numberOf(value);
  return seconds === null ? stringOf(value) : isoOf(seconds);
}

export function shapeContact(value: JsonValue | undefined): JsonRecord {
  const contact = recordOf(value);
  return {
    id: stringOf(contact.id),
    email: stringOf(contact.email) ?? "",
    firstName: stringOf(contact.first_name) ?? "",
    lastName: stringOf(contact.last_name) ?? "",
    alternateEmails: stringsOf(contact.alternate_emails),
    phoneNumber: stringOf(contact.phone_number) ?? "",
    addressLine1: stringOf(contact.address_line_1) ?? "",
    addressLine2: stringOf(contact.address_line_2) ?? "",
    city: stringOf(contact.city) ?? "",
    state: stringOf(contact.state_province_region) ?? "",
    postalCode: stringOf(contact.postal_code) ?? "",
    country: stringOf(contact.country) ?? "",
    listIds: stringsOf(contact.list_ids),
    customFields: recordOf(contact.custom_fields),
    createdAt: stringOf(contact.created_at),
    updatedAt: stringOf(contact.updated_at),
  };
}

export function shapeList(value: JsonValue | undefined): JsonRecord {
  const list = recordOf(value);
  return {
    id: stringOf(list.id),
    name: stringOf(list.name) ?? "",
    contactCount: numberOf(list.contact_count) ?? 0,
  };
}

export function shapeTemplate(value: JsonValue | undefined): JsonRecord {
  const template = recordOf(value);
  const versions = listOf(template.versions).filter(isRecord);
  const active = versions.find((version) => version.active === 1 || version.active === true);
  return {
    id: stringOf(template.id),
    name: stringOf(template.name) ?? "",
    subject: active ? stringOf(active.subject) : null,
    activeVersionId: active ? stringOf(active.id) : null,
    versionCount: versions.length,
    updatedAt: stringOf(template.updated_at),
  };
}

function categoriesOf(value: JsonValue | undefined) {
  return typeof value === "string" ? [value] : stringsOf(value);
}

export function shapeEvent(value: JsonValue | undefined): JsonRecord {
  const event = recordOf(value);
  return {
    event: stringOf(event.event),
    email: stringOf(event.email),
    timestamp: timeOf(event.timestamp),
    id: stringOf(event.sg_event_id),
    messageId: stringOf(event.sg_message_id),
    categories: categoriesOf(event.category),
    reason: stringOf(event.reason),
    status: stringOf(event.status),
    response: stringOf(event.response),
    bounceType: stringOf(event.type),
    bounceClassification: stringOf(event.bounce_classification),
    url: stringOf(event.url),
    userAgent: stringOf(event.useragent),
    ip: stringOf(event.ip),
    isMachineOpen: event.sg_machine_open === true,
    unsubscribeGroupId: numberOf(event.asm_group_id),
    templateId: stringOf(event.sg_template_id),
    payload: event,
  };
}

function entryOf(value: JsonValue | undefined): JsonRecord | null {
  const [first] = listOf(value);
  if (!isRecord(first)) return null;
  return {
    reason: stringOf(first.reason),
    status: stringOf(first.status),
    ip: stringOf(first.ip),
    createdAt: timeOf(first.created),
  };
}

export function shapeSuppressions(
  email: string,
  found: {
    bounces: JsonValue;
    blocks: JsonValue;
    spamReports: JsonValue;
    invalidEmails: JsonValue;
    globalUnsubscribe: JsonValue;
    groups: JsonValue;
  },
): JsonRecord {
  const groups = listOf(recordOf(found.groups).suppressions)
    .filter(isRecord)
    .filter((group) => group.suppressed === true)
    .map((group) => ({ id: numberOf(group.id), name: stringOf(group.name) ?? "" }));
  const entries = {
    bounce: entryOf(found.bounces),
    block: entryOf(found.blocks),
    spamReport: entryOf(found.spamReports),
    invalidEmail: entryOf(found.invalidEmails),
  };
  const globallyUnsubscribed = Boolean(stringOf(recordOf(found.globalUnsubscribe).recipient_email));
  const reasons = [
    entries.bounce ? "bounce" : null,
    entries.spamReport ? "spam_report" : null,
    entries.invalidEmail ? "invalid_email" : null,
    globallyUnsubscribed ? "global_unsubscribe" : null,
    groups.length > 0 ? "group_unsubscribe" : null,
  ].filter((reason): reason is string => reason !== null);
  return {
    email,
    suppressed: reasons.length > 0,
    reasons,
    ...entries,
    globallyUnsubscribed,
    unsubscribedGroups: groups,
  };
}
