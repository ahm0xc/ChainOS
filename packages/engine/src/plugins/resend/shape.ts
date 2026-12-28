import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const apiTimePattern =
  /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d{1,9})?(Z|[+-]\d{2}(:?\d{2})?)$/;

function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

function stringsOf(value: JsonValue | undefined) {
  if (typeof value === "string") return [value];
  return listOf(value).filter((item): item is string => typeof item === "string");
}

// The API writes times as 2026-04-03 22:13:42.674981+00 and webhooks as ISO dates. Both come out
// as ISO dates, and anything else is passed on as it is.
export function timeOf(value: JsonValue | undefined) {
  const text = stringOf(value);
  if (!text) return null;
  const match = apiTimePattern.exec(text.trim());
  if (!match) return text;
  const [, day, clock, fraction = "", zone = "Z"] = match;
  const offset = /^[+-]\d{2}$/.test(zone)
    ? `${zone}:00`
    : zone.replace(/^([+-]\d{2})(\d{2})$/, "$1:$2");
  const time = Date.parse(`${day}T${clock}${fraction.slice(0, 4)}${offset}`);
  return Number.isNaN(time) ? text : new Date(time).toISOString();
}

// Emails read from the API list their tags as { name, value } rows, and webhooks as one object.
export function tagsOf(value: JsonValue | undefined): JsonRecord {
  if (isRecord(value)) return value;
  const tags: JsonRecord = {};
  for (const item of listOf(value)) {
    const name = isRecord(item) ? stringOf(item.name) : null;
    if (name && isRecord(item)) tags[name] = stringOf(item.value) ?? "";
  }
  return tags;
}

export function shapeEmail(value: JsonValue | undefined): JsonRecord {
  const email = recordOf(value);
  return {
    id: stringOf(email.id) ?? stringOf(email.email_id),
    messageId: stringOf(email.message_id),
    from: stringOf(email.from),
    to: stringsOf(email.to),
    cc: stringsOf(email.cc),
    bcc: stringsOf(email.bcc),
    replyTo: stringsOf(email.reply_to),
    subject: stringOf(email.subject),
    html: stringOf(email.html),
    text: stringOf(email.text),
    lastEvent: stringOf(email.last_event),
    scheduledAt: timeOf(email.scheduled_at),
    createdAt: timeOf(email.created_at),
    tags: tagsOf(email.tags),
  };
}

function propertiesOf(value: JsonValue | undefined): JsonRecord {
  const properties: JsonRecord = {};
  for (const [key, item] of Object.entries(recordOf(value))) {
    properties[key] = isRecord(item) && "value" in item ? (item.value ?? null) : item;
  }
  return properties;
}

export function shapeContact(value: JsonValue | undefined): JsonRecord {
  const contact = recordOf(value);
  return {
    id: stringOf(contact.id),
    email: stringOf(contact.email),
    firstName: stringOf(contact.first_name),
    lastName: stringOf(contact.last_name),
    unsubscribed: contact.unsubscribed === true,
    createdAt: timeOf(contact.created_at),
    properties: propertiesOf(contact.properties),
  };
}

export function shapeSegment(value: JsonValue | undefined): JsonRecord {
  const segment = recordOf(value);
  return {
    id: stringOf(segment.id),
    name: stringOf(segment.name) ?? "",
    createdAt: timeOf(segment.created_at),
  };
}

function shapeRecord(value: JsonValue): JsonValue {
  const record = recordOf(value);
  return {
    record: stringOf(record.record),
    name: stringOf(record.name),
    type: stringOf(record.type),
    value: stringOf(record.value),
    ttl: stringOf(record.ttl),
    status: stringOf(record.status),
    priority: typeof record.priority === "number" ? record.priority : null,
  };
}

export function shapeDomain(value: JsonValue | undefined): JsonRecord {
  const domain = recordOf(value);
  const capabilities = recordOf(domain.capabilities);
  const status = stringOf(domain.status);
  return {
    id: stringOf(domain.id),
    name: stringOf(domain.name) ?? "",
    status,
    isVerified: status === "verified",
    region: stringOf(domain.region),
    canSend: capabilities.sending === "enabled",
    canReceive: capabilities.receiving === "enabled",
    openTracking: domain.open_tracking === true,
    clickTracking: domain.click_tracking === true,
    createdAt: timeOf(domain.created_at),
    records: listOf(domain.records).map(shapeRecord),
  };
}
