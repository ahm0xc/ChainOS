import type { JsonValue } from "../../graph.ts";
import type { InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { accountUrl, callTwilio, isRecord, listOf, numberOf, stringOf } from "./api.ts";
import type { FormEntry, JsonRecord } from "./api.ts";
import { optionalText, plainNumberOf } from "./input.ts";
import { channelOf, withoutChannel } from "./shape.ts";

export type Fields = Record<string, string>;

type SignedRequest = { url?: string; headers: Record<string, string>; text: string };

type Line = "sms" | "voice";

type Hook = {
  http: PluginHttp;
  installed: InstallValues | null;
  signal?: AbortSignal;
  webhookUrl: string;
};

const lineFields: Record<Line, { url: string; method: string; label: string }> = {
  sms: { url: "sms_url", method: "sms_method", label: "messages" },
  voice: { url: "voice_url", method: "voice_method", label: "calls" },
};

const formFields: Record<Line, { url: string; method: string }> = {
  sms: { url: "SmsUrl", method: "SmsMethod" },
  voice: { url: "VoiceUrl", method: "VoiceMethod" },
};

const xmlHeader = '<?xml version="1.0" encoding="UTF-8"?>';

export const emptyTwiml = `${xmlHeader}<Response></Response>`;

export const rejectTwiml = `${xmlHeader}<Response><Reject/></Response>`;

export function paramsOf(text: string): FormEntry[] {
  return [...new URLSearchParams(text)];
}

export function fieldsOf(text: string): Fields {
  return Object.fromEntries(paramsOf(text));
}

// Twilio signs the address it called followed by every posted field, sorted by name, as
// name then value with nothing in between. A field sent twice counts each different value once.
export async function signatureOf(authToken: string, url: string, params: FormEntry[]) {
  const grouped = new Map<string, Set<string>>();
  for (const [name, value] of params) {
    grouped.set(name, (grouped.get(name) ?? new Set<string>()).add(value));
  }
  const signed = [...grouped.keys()].sort().reduce(
    (text, name) =>
      text +
      [...(grouped.get(name) ?? [])]
        .sort()
        .map((value) => name + value)
        .join(""),
    url,
  );
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(authToken),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(signed)));
  return btoa(String.fromCharCode(...bytes));
}

function isSame(received: string, expected: string) {
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index++) {
    difference |= received.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}

// The signature covers the address exactly as it is saved in Twilio. Behind a proxy that can
// be the address the request was forwarded for and not the one ChainOS knows itself by.
export function signedUrlsOf(request: SignedRequest) {
  if (!request.url || !URL.canParse(request.url)) return [];
  const url = new URL(request.url);
  const host = (request.headers["x-forwarded-host"] ?? request.headers.host ?? "")
    .split(",")[0]
    ?.trim();
  const protocol = (request.headers["x-forwarded-proto"] ?? "").split(",")[0]?.trim() || "https";
  const path = `${url.pathname}${url.search}`;
  const forwarded = host && /^https?$/.test(protocol) ? `${protocol}://${host}${path}` : null;
  return [...new Set([request.url, ...(forwarded ? [forwarded] : [])])];
}

export async function rejectionOf(request: SignedRequest, authToken: string) {
  const received = request.headers["x-twilio-signature"]?.trim();
  if (!received) return "The request has no Twilio signature.";
  const params = paramsOf(request.text);
  for (const url of signedUrlsOf(request)) {
    if (isSame(received, await signatureOf(authToken, url, params))) return null;
  }
  return "The signature does not match. Check that the Auth Token in the plugin is the one of this Twilio account, and that the URL saved in Twilio is exactly the one the trigger shows.";
}

export function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

export function twimlResponseOf(twiml: string) {
  return { status: 200, headers: { "Content-Type": "text/xml; charset=utf-8" }, body: twiml };
}

function escapeXml(text: string) {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function sayTwimlOf(text: string, voice: JsonValue | undefined, language: JsonValue) {
  const chosenVoice = optionalText(voice);
  const chosenLanguage = optionalText(language);
  const attributes = [
    chosenVoice ? ` voice="${escapeXml(chosenVoice)}"` : "",
    chosenLanguage ? ` language="${escapeXml(chosenLanguage)}"` : "",
  ].join("");
  return `${xmlHeader}<Response><Say${attributes}>${escapeXml(text)}</Say></Response>`;
}

export function messageTwimlOf(text: string) {
  return `${xmlHeader}<Response><Message>${escapeXml(text)}</Message></Response>`;
}

export function customTwimlOf(value: JsonValue | undefined) {
  const twiml = optionalText(value);
  if (!twiml) throw new Error("Enter the TwiML.");
  if (!/<Response[\s>/]/.test(twiml)) {
    throw new Error("TwiML must have a <Response> element around its instructions.");
  }
  return twiml;
}

export function isForNumber(fields: Fields, wanted: JsonValue | undefined) {
  const number = optionalText(wanted);
  if (!number) return true;
  return plainNumberOf(fields.To ?? "") === plainNumberOf(number);
}

function textOrNull(value: string | undefined) {
  return value === undefined || value === "" ? null : value;
}

function placeOf(fields: Fields, side: "From" | "To"): JsonRecord {
  return {
    city: textOrNull(fields[`${side}City`]),
    state: textOrNull(fields[`${side}State`]),
    zip: textOrNull(fields[`${side}Zip`]),
    country: textOrNull(fields[`${side}Country`]),
  };
}

function mediaOf(fields: Fields) {
  const count = numberOf(fields.NumMedia) ?? 0;
  const media: JsonRecord[] = [];
  for (let index = 0; index < count; index++) {
    const url = fields[`MediaUrl${index}`];
    if (url) media.push({ url, contentType: textOrNull(fields[`MediaContentType${index}`]) });
  }
  return media;
}

function locationOf(fields: Fields): JsonValue {
  const latitude = numberOf(fields.Latitude);
  const longitude = numberOf(fields.Longitude);
  if (latitude === null || longitude === null) return null;
  return {
    latitude,
    longitude,
    label: textOrNull(fields.Label),
    address: textOrNull(fields.Address),
  };
}

export function messageSidOf(fields: Fields) {
  return textOrNull(fields.MessageSid) ?? textOrNull(fields.SmsSid);
}

export function messagePayloadOf(fields: Fields): JsonRecord {
  const from = textOrNull(fields.From);
  const to = textOrNull(fields.To);
  return {
    sid: messageSidOf(fields),
    from: withoutChannel(from),
    to: withoutChannel(to),
    body: fields.Body ?? "",
    channel: channelOf(from, to),
    segments: numberOf(fields.NumSegments) ?? 1,
    media: mediaOf(fields),
    profileName: textOrNull(fields.ProfileName),
    whatsappId: textOrNull(fields.WaId),
    buttonText: textOrNull(fields.ButtonText),
    buttonPayload: textOrNull(fields.ButtonPayload),
    location: locationOf(fields),
    fromPlace: placeOf(fields, "From"),
    messagingServiceSid: textOrNull(fields.MessagingServiceSid),
    accountSid: textOrNull(fields.AccountSid),
    payload: fields,
  };
}

export function callPayloadOf(fields: Fields): JsonRecord {
  return {
    sid: textOrNull(fields.CallSid),
    from: textOrNull(fields.From) ?? textOrNull(fields.Caller),
    to: textOrNull(fields.To) ?? textOrNull(fields.Called),
    status: textOrNull(fields.CallStatus),
    direction: textOrNull(fields.Direction),
    callerName: textOrNull(fields.CallerName),
    forwardedFrom: textOrNull(fields.ForwardedFrom),
    parentCallSid: textOrNull(fields.ParentCallSid),
    fromPlace: placeOf(fields, "From"),
    accountSid: textOrNull(fields.AccountSid),
    payload: fields,
  };
}

export function messageStatusPayloadOf(fields: Fields): JsonRecord {
  const from = textOrNull(fields.From);
  const to = textOrNull(fields.To);
  return {
    sid: messageSidOf(fields),
    status: textOrNull(fields.MessageStatus) ?? textOrNull(fields.SmsStatus),
    from: withoutChannel(from),
    to: withoutChannel(to),
    channel: channelOf(from, to),
    errorCode: numberOf(fields.ErrorCode),
    errorMessage: textOrNull(fields.ErrorMessage),
    messagingServiceSid: textOrNull(fields.MessagingServiceSid),
    accountSid: textOrNull(fields.AccountSid),
    payload: fields,
  };
}

export function callStatusPayloadOf(fields: Fields): JsonRecord {
  return {
    sid: textOrNull(fields.CallSid),
    status: textOrNull(fields.CallStatus),
    from: textOrNull(fields.From),
    to: textOrNull(fields.To),
    direction: textOrNull(fields.Direction),
    duration: numberOf(fields.CallDuration),
    answeredBy: textOrNull(fields.AnsweredBy),
    recordingUrl: textOrNull(fields.RecordingUrl),
    timestamp: textOrNull(fields.Timestamp),
    accountSid: textOrNull(fields.AccountSid),
    payload: fields,
  };
}

async function ownedNumberOf(hook: Hook, number: string) {
  const body = await callTwilio({
    http: hook.http,
    values: hook.installed,
    signal: hook.signal,
    url: accountUrl(hook.installed, "/IncomingPhoneNumbers.json"),
    query: { PhoneNumber: number },
  });
  const found = isRecord(body) ? listOf(body.incoming_phone_numbers)[0] : null;
  if (!isRecord(found) || !stringOf(found.sid)) {
    throw new Error(
      `${number} is not a phone number of this Twilio account. Use the full number, such as +14155550123.`,
    );
  }
  return found;
}

function updateNumber(hook: Hook, sid: string, line: Line, url: string, method: string) {
  return callTwilio({
    http: hook.http,
    values: hook.installed,
    signal: hook.signal,
    method: "POST",
    url: accountUrl(hook.installed, `/IncomingPhoneNumbers/${sid}.json`),
    form: [
      [formFields[line].url, url],
      [formFields[line].method, method],
    ],
    missing: "the phone number",
  });
}

// What the number pointed at before is kept, so turning the workflow off can put it back.
// A number that already points here was set up by an earlier turn-on that is still stored,
// so this one keeps no address and leaves putting it back to that one.
export async function connectNumber(hook: Hook, wanted: JsonValue, line: Line) {
  const number = optionalText(wanted);
  if (!number) {
    throw new Error(`Enter the Twilio number to send its ${lineFields[line].label} here.`);
  }
  const found = await ownedNumberOf(hook, plainNumberOf(number));
  const sid = stringOf(found.sid) ?? "";
  const current = stringOf(found[lineFields[line].url]) ?? "";
  await updateNumber(hook, sid, line, hook.webhookUrl, "POST");
  return {
    numberSid: sid,
    line,
    previousUrl: current === hook.webhookUrl ? null : current,
    previousMethod: stringOf(found[lineFields[line].method]) ?? "POST",
  };
}

// A number that someone pointed elsewhere in the meantime is left as it is.
export async function disconnectNumber(hook: Hook, state: JsonValue) {
  if (!isRecord(state)) return;
  const sid = stringOf(state.numberSid);
  const line = state.line === "voice" ? "voice" : "sms";
  const previousUrl = stringOf(state.previousUrl);
  if (!sid || previousUrl === null) return;
  const found = await callTwilio({
    http: hook.http,
    values: hook.installed,
    signal: hook.signal,
    url: accountUrl(hook.installed, `/IncomingPhoneNumbers/${sid}.json`),
    allowMissing: true,
  });
  if (!isRecord(found) || found[lineFields[line].url] !== hook.webhookUrl) return;
  await updateNumber(hook, sid, line, previousUrl, stringOf(state.previousMethod) ?? "POST");
}
