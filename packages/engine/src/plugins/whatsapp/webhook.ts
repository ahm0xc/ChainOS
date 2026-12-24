import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginHttp, WebhookRequest } from "../contract.ts";
import { isSameSecret } from "../telegram/webhook.ts";
import {
  appSecretOf,
  businessAccountIdOf,
  callGraph,
  errorMessageOf,
  isRecord,
  numberOf,
  phoneNumberIdOf,
  recordOf,
  recordsOf,
  stringOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";

export const eventChoices = ["messages", "replies", "statuses", "all"] as const;

export type EventChoice = (typeof eventChoices)[number];

const maxCallbackUrlLength = 200;
const mediaTypes = ["image", "video", "audio", "document", "sticker"];
const webhookObject = "whatsapp_business_account";

async function hmacHexOf(key: string, content: string) {
  const encoder = new TextEncoder();
  const imported = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", imported, encoder.encode(content));
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export async function signatureOf(appSecret: string, text: string) {
  return `sha256=${await hmacHexOf(appSecret, text)}`;
}

export function verifyTokenOf(values: InstallValues | null) {
  return hmacHexOf(appSecretOf(values), `chainos:whatsapp:${phoneNumberIdOf(values)}`);
}

export async function isSigned(request: WebhookRequest, values: InstallValues | null) {
  const secret = values?.appSecret?.trim();
  const received = request.headers["x-hub-signature-256"];
  if (!secret || !received) return false;
  return isSameSecret(received, await signatureOf(secret, request.text));
}

export async function challengeOf(query: Record<string, string>, values: InstallValues | null) {
  const token = query["hub.verify_token"];
  const challenge = query["hub.challenge"];
  if (query["hub.mode"] !== "subscribe" || !token || !challenge) return null;
  if (!values?.appSecret || !values.phoneNumberId) return null;
  return isSameSecret(token, await verifyTokenOf(values)) ? challenge : null;
}

function dateOf(value: JsonValue | undefined) {
  const seconds = Number(textOf(value ?? ""));
  return Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000).toISOString() : null;
}

function emptyEvent() {
  return {
    eventType: "message",
    messageId: null as string | null,
    from: null as string | null,
    fromUserId: null as string | null,
    name: null as string | null,
    type: null as string | null,
    text: null as string | null,
    buttonId: null as string | null,
    buttonTitle: null as string | null,
    file: null as JsonRecord | null,
    location: null as JsonRecord | null,
    replyToMessageId: null as string | null,
    timestamp: null as string | null,
    status: null as string | null,
    recipient: null as string | null,
    errorCode: null as number | null,
    errorMessage: null as string | null,
    conversation: null as JsonRecord | null,
    pricing: null as JsonRecord | null,
  };
}

export type WhatsAppEvent = ReturnType<typeof emptyEvent>;

function fileOf(type: string, content: JsonRecord): JsonRecord | null {
  const mediaId = stringOf(content.id);
  if (!mediaTypes.includes(type) || !mediaId) return null;
  return {
    mediaId,
    type,
    name: stringOf(content.filename),
    mimeType: stringOf(content.mime_type),
    sha256: stringOf(content.sha256),
  };
}

function locationOf(type: string, content: JsonRecord): JsonRecord | null {
  if (type !== "location") return null;
  return {
    latitude: numberOf(content.latitude),
    longitude: numberOf(content.longitude),
    name: stringOf(content.name),
    address: stringOf(content.address),
  };
}

function pressedOf(type: string, content: JsonRecord) {
  if (type === "button") {
    return { id: stringOf(content.payload), title: stringOf(content.text) };
  }
  if (type !== "interactive") return null;
  const chosen = content.button_reply ?? content.list_reply;
  return isRecord(chosen) ? { id: stringOf(chosen.id), title: stringOf(chosen.title) } : null;
}

function messageEventOf(message: JsonRecord, contacts: JsonRecord[]): WhatsAppEvent {
  const type = stringOf(message.type) ?? "unknown";
  const content = recordOf(message[type]);
  const from = stringOf(message.from);
  const fromUserId = stringOf(message.from_user_id);
  const contact = contacts.find(
    (item) =>
      (from !== null && item.wa_id === from) ||
      (fromUserId !== null && item.user_id === fromUserId),
  );
  const pressed = pressedOf(type, content);
  return {
    ...emptyEvent(),
    messageId: stringOf(message.id),
    from,
    fromUserId,
    name: stringOf(recordOf(contact?.profile).name),
    type,
    text:
      pressed?.title ??
      stringOf(content.body) ??
      stringOf(content.caption) ??
      stringOf(content.emoji),
    buttonId: pressed?.id ?? null,
    buttonTitle: pressed?.title ?? null,
    file: fileOf(type, content),
    location: locationOf(type, content),
    replyToMessageId:
      stringOf(recordOf(message.context).id) ??
      (type === "reaction" ? stringOf(content.message_id) : null),
    timestamp: dateOf(message.timestamp),
  };
}

function statusEventOf(status: JsonRecord): WhatsAppEvent {
  const [error] = recordsOf(status.errors);
  const code = numberOf(error?.code);
  return {
    ...emptyEvent(),
    eventType: "status",
    messageId: stringOf(status.id),
    timestamp: dateOf(status.timestamp),
    status: stringOf(status.status),
    recipient: stringOf(status.recipient_id) ?? stringOf(status.recipient_user_id),
    errorCode: code,
    errorMessage: error
      ? (errorMessageOf(code) ??
        stringOf(recordOf(error.error_data).details) ??
        stringOf(error.message) ??
        stringOf(error.title))
      : null,
    conversation: isRecord(status.conversation) ? status.conversation : null,
    pricing: isRecord(status.pricing) ? status.pricing : null,
  };
}

export function eventsOf(body: JsonValue, phoneNumberId: string | undefined) {
  if (!isRecord(body) || body.object !== webhookObject) return [];
  return recordsOf(body.entry)
    .flatMap((entry) => recordsOf(entry.changes))
    .filter((change) => change.field === "messages")
    .flatMap((change) => {
      const value = recordOf(change.value);
      const target = stringOf(recordOf(value.metadata).phone_number_id);
      if (target && phoneNumberId && target !== phoneNumberId.trim()) return [];
      const contacts = recordsOf(value.contacts);
      return [
        ...recordsOf(value.messages).map((message) => messageEventOf(message, contacts)),
        ...recordsOf(value.statuses).map(statusEventOf),
      ];
    });
}

export function isWanted(event: WhatsAppEvent, filter: { events: EventChoice; senders: string[] }) {
  const isMessage = event.eventType === "message";
  if (filter.events === "statuses" && isMessage) return false;
  if (filter.events === "messages" && !isMessage) return false;
  if (filter.events === "replies" && (!isMessage || event.buttonTitle === null)) return false;
  if (filter.senders.length === 0) return true;
  const people = isMessage ? [event.from, event.fromUserId] : [event.recipient];
  return people.some((person) => person !== null && filter.senders.includes(person));
}

type Hook = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
  webhookUrl: string;
};

async function overrideOf({ http, installed, signal }: Hook) {
  const phone = await callGraph({
    http,
    values: installed,
    signal,
    path: phoneNumberIdOf(installed),
    request: { query: { fields: "webhook_configuration" } },
  });
  return stringOf(recordOf(phone.webhook_configuration).phone_number);
}

function setOverride(
  { http, installed, signal }: Hook,
  configuration: { override_callback_uri: string; verify_token?: string },
) {
  return callGraph({
    http,
    values: installed,
    signal,
    method: "POST",
    path: phoneNumberIdOf(installed),
    request: { json: { webhook_configuration: configuration } },
  });
}

async function subscribeApp(hook: Hook, appId: string, verifyToken: string) {
  const { http, installed, signal, webhookUrl } = hook;
  const call = { http, values: installed, signal, appId, path: `${appId}/subscriptions` };
  const current = await callGraph(call);
  const found = recordsOf(current.data).find((item) => item.object === webhookObject);
  if (found && found.active !== false) {
    const hasMessages =
      Array.isArray(found.fields) &&
      found.fields.some((field) => (isRecord(field) ? field.name : field) === "messages");
    if (hasMessages) return;
    if (found.callback_url !== webhookUrl) {
      throw new Error(
        "Your Meta app does not send message webhooks. In the app dashboard, open WhatsApp > Configuration, subscribe to the messages field, then turn the workflow on again.",
      );
    }
  }
  await callGraph({
    ...call,
    method: "POST",
    request: {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        object: webhookObject,
        callback_url: webhookUrl,
        verify_token: verifyToken,
        fields: "messages",
      }).toString(),
    },
  });
}

async function subscribeAccount({ http, installed, signal }: Hook, appId: string) {
  const call = {
    http,
    values: installed,
    signal,
    path: `${businessAccountIdOf(installed)}/subscribed_apps`,
  };
  const current = await callGraph(call);
  const isSubscribed = recordsOf(current.data).some(
    (item) => recordOf(item.whatsapp_business_api_data).id === appId,
  );
  if (!isSubscribed) await callGraph({ ...call, method: "POST" });
}

export async function registerWebhook(hook: Hook) {
  const { http, installed, signal, webhookUrl } = hook;
  if (!webhookUrl.startsWith("https://")) {
    throw new Error("WhatsApp can only send events to a public https:// address.");
  }
  if (webhookUrl.length > maxCallbackUrlLength) {
    throw new Error(`WhatsApp only accepts addresses up to ${maxCallbackUrlLength} characters.`);
  }
  const verifyToken = await verifyTokenOf(installed);
  const current = await overrideOf(hook);
  if (current && current !== webhookUrl) {
    throw new Error(
      "This phone number already sends its events to another workflow or service. A number can only send them to one, so turn that one off or use another number.",
    );
  }
  const app = await callGraph({ http, values: installed, signal, path: "app" });
  const appId = stringOf(app.id);
  if (!appId || !/^\d+$/.test(appId)) {
    throw new Error("Meta did not say which app the access token belongs to.");
  }
  await subscribeApp(hook, appId, verifyToken);
  await subscribeAccount(hook, appId);
  await setOverride(hook, { override_callback_uri: webhookUrl, verify_token: verifyToken });
}

export async function unregisterWebhook(hook: Hook) {
  if ((await overrideOf(hook)) !== hook.webhookUrl) return;
  await setOverride(hook, { override_callback_uri: "" });
}
