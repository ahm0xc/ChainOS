import type { JsonValue } from "../../graph.ts";
import { apiOrigin, isRecord, listOf, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const whatsappPrefix = /^whatsapp:/i;

function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

// Twilio writes times as "Thu, 03 Dec 2026 09:30:00 +0000".
export function timeOf(value: JsonValue | undefined) {
  const text = stringOf(value);
  if (!text) return null;
  const time = Date.parse(text);
  return Number.isNaN(time) ? text : new Date(time).toISOString();
}

export function channelOf(...addresses: (string | null)[]) {
  return addresses.some((address) => address && whatsappPrefix.test(address)) ? "whatsapp" : "sms";
}

export function withoutChannel(address: string | null) {
  return address === null ? null : address.replace(whatsappPrefix, "");
}

export function shapeMessage(value: JsonValue | undefined): JsonRecord {
  const message = recordOf(value);
  const to = stringOf(message.to);
  const from = stringOf(message.from);
  return {
    sid: stringOf(message.sid),
    to: withoutChannel(to),
    from: withoutChannel(from),
    body: stringOf(message.body) ?? "",
    channel: channelOf(to, from),
    status: stringOf(message.status),
    direction: stringOf(message.direction),
    segments: numberOf(message.num_segments) ?? 0,
    mediaCount: numberOf(message.num_media) ?? 0,
    price: numberOf(message.price),
    priceUnit: stringOf(message.price_unit),
    errorCode: numberOf(message.error_code),
    errorMessage: stringOf(message.error_message),
    messagingServiceSid: stringOf(message.messaging_service_sid),
    createdAt: timeOf(message.date_created),
    sentAt: timeOf(message.date_sent),
    updatedAt: timeOf(message.date_updated),
  };
}

export function shapeMedia(value: JsonValue | undefined): JsonRecord {
  const media = recordOf(value);
  const uri = stringOf(media.uri);
  return {
    sid: stringOf(media.sid),
    contentType: stringOf(media.content_type),
    url: uri ? `${apiOrigin}${uri.replace(/\.json$/, "")}` : null,
  };
}

export function shapeCall(value: JsonValue | undefined): JsonRecord {
  const call = recordOf(value);
  return {
    sid: stringOf(call.sid),
    to: stringOf(call.to),
    from: stringOf(call.from),
    status: stringOf(call.status),
    direction: stringOf(call.direction),
    duration: numberOf(call.duration),
    answeredBy: stringOf(call.answered_by),
    callerName: stringOf(call.caller_name),
    price: numberOf(call.price),
    priceUnit: stringOf(call.price_unit),
    parentCallSid: stringOf(call.parent_call_sid),
    phoneNumberSid: stringOf(call.phone_number_sid) || null,
    startedAt: timeOf(call.start_time),
    endedAt: timeOf(call.end_time),
    createdAt: timeOf(call.date_created),
    updatedAt: timeOf(call.date_updated),
  };
}

export function shapePhoneNumber(value: JsonValue | undefined): JsonRecord {
  const number = recordOf(value);
  const capabilities = recordOf(number.capabilities);
  return {
    sid: stringOf(number.sid),
    phoneNumber: stringOf(number.phone_number),
    name: stringOf(number.friendly_name) ?? "",
    canSms: capabilities.sms === true,
    canMms: capabilities.mms === true,
    canCall: capabilities.voice === true,
    smsUrl: stringOf(number.sms_url) || null,
    voiceUrl: stringOf(number.voice_url) || null,
    createdAt: timeOf(number.date_created),
  };
}

export function shapeLookup(value: JsonValue | undefined): JsonRecord {
  const lookup = recordOf(value);
  const line = recordOf(lookup.line_type_intelligence);
  const caller = recordOf(lookup.caller_name);
  return {
    phoneNumber: stringOf(lookup.phone_number),
    isValid: lookup.valid === true,
    validationErrors: listOf(lookup.validation_errors).filter((item) => typeof item === "string"),
    nationalFormat: stringOf(lookup.national_format),
    countryCode: stringOf(lookup.country_code),
    callingCountryCode: stringOf(lookup.calling_country_code),
    lineType: stringOf(line.type),
    carrier: stringOf(line.carrier_name),
    mobileCountryCode: stringOf(line.mobile_country_code),
    mobileNetworkCode: stringOf(line.mobile_network_code),
    callerName: stringOf(caller.caller_name),
    callerType: stringOf(caller.caller_type),
  };
}
