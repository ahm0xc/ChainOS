import type { JsonValue } from "../../graph.ts";
import type { InstallValues } from "../contract.ts";
import { isAuthorized } from "../revenuecat/webhook.ts";
import { secretHeader } from "../supabase/webhook.ts";
import { etagOf, isoOf } from "./objects.ts";

const minSecretLength = 16;

export type ObjectEvent = {
  type: "created" | "deleted" | "other";
  eventName: string;
  bucket: string;
  key: string;
  size: number | null;
  etag: string | null;
  eventTime: string | null;
};

export function webhookSecretOf(values: InstallValues | null | undefined) {
  const secret = (values?.webhookSecret ?? "").trim();
  if (secret.length < minSecretLength) {
    throw new Error(`The webhook secret must be at least ${minSecretLength} characters.`);
  }
  return secret;
}

// MinIO cannot send a custom header. Its auth_token arrives as a bearer token instead.
export function isSignedWith(
  headers: Record<string, string>,
  values: InstallValues | null | undefined,
) {
  const received = headers[secretHeader] ?? headers.authorization?.replace(/^Bearer +/i, "");
  return isAuthorized(received, webhookSecretOf(values));
}

function isRecord(value: JsonValue | undefined): value is { [key: string]: JsonValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordOf(value: JsonValue | undefined) {
  return isRecord(value) ? value : {};
}

function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

function decodedKeyOf(key: string) {
  try {
    return decodeURIComponent(key.replace(/\+/g, "%20"));
  } catch {
    return key;
  }
}

function eventOf(
  eventName: string,
  type: ObjectEvent["type"],
  bucket: string | null,
  key: string | null,
  object: { [key: string]: JsonValue },
  time: JsonValue | undefined,
): ObjectEvent {
  if (!bucket || !key) throw new Error("The event does not name a bucket and a file.");
  return {
    type,
    eventName,
    bucket,
    key,
    size: typeof object.size === "number" ? object.size : null,
    etag: etagOf(stringOf(object.eTag) ?? stringOf(object.etag)),
    eventTime: isoOf(stringOf(time)),
  };
}

function notificationOf(value: JsonValue) {
  const record = recordOf(value);
  const s3 = recordOf(record.s3);
  const object = recordOf(s3.object);
  const name = (stringOf(record.eventName) ?? "").replace(/^s3:/, "");
  const key = stringOf(object.key);
  const type = name.startsWith("ObjectCreated")
    ? "created"
    : name.startsWith("ObjectRemoved") || name.startsWith("LifecycleExpiration:")
      ? "deleted"
      : "other";
  return eventOf(
    name,
    type,
    stringOf(recordOf(s3.bucket).name),
    key && decodedKeyOf(key),
    object,
    record.eventTime,
  );
}

export function eventsOf(body: JsonValue): ObjectEvent[] {
  const event = recordOf(body);
  if (event.Event === "s3:TestEvent") return [];
  if (Array.isArray(event.Records)) return event.Records.map(notificationOf);
  const name = stringOf(event["detail-type"]);
  if (name && event.source === "aws.s3") {
    const detail = recordOf(event.detail);
    const object = recordOf(detail.object);
    const type =
      name === "Object Created" ? "created" : name === "Object Deleted" ? "deleted" : "other";
    return [
      eventOf(
        name,
        type,
        stringOf(recordOf(detail.bucket).name),
        stringOf(object.key),
        object,
        event.time,
      ),
    ];
  }
  throw new Error("The request is not an S3 event notification or an EventBridge S3 event.");
}
