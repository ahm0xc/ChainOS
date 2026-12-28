import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const messageSidExample = "SM1f0e8ae6ade43cb3c0ce4525424e404f";
const callSidExample = "CA42ed11f93dc08b952027ffbc406d0868";
const accountSidExample = "AC00000000000000000000000000000000";
const serviceSidExample = "MG9752274e9e519418a7406176694466fa";
const numberExample = "+14155550123";
const senderExample = "+14155550100";
const timeExample = "2026-12-03T09:30:00.000Z";

const hasMore = out.boolean("Whether Twilio has more than were returned.");

const channel = out.string("sms for text and picture messages, or whatsapp.", "sms");

const accountSid = out.nullable(out.string("The SID of the Twilio account.", accountSidExample));

const messagingServiceSid = out.nullable(
  out.string("The SID of the Messaging Service that carried it.", serviceSidExample),
);

const messageFields = {
  sid: out.nullable(out.string("The SID of the message.", messageSidExample)),
  to: out.nullable(out.string("The number the message went to.", numberExample)),
  from: out.nullable(out.string("The number or sender the message came from.", senderExample)),
  body: out.string("The text of the message.", "Your order has shipped."),
  channel,
  status: out.nullable(
    out.string(
      "Where the message is, such as queued, sent, delivered, undelivered, failed or received.",
      "queued",
    ),
  ),
  direction: out.nullable(
    out.string("inbound, outbound-api, outbound-call or outbound-reply.", "outbound-api"),
  ),
  segments: out.number("How many parts the text was split into for sending.", 1),
  mediaCount: out.number("How many media files the message carries.", 0),
  price: out.nullable(out.number("What the message cost, once Twilio has billed it.", -0.0079)),
  priceUnit: out.nullable(out.string("The currency of the price.", "USD")),
  errorCode: out.nullable(out.number("The Twilio error code when the message failed.", 30007)),
  errorMessage: out.nullable(out.string("What went wrong when the message failed.")),
  messagingServiceSid,
  createdAt: out.nullable(out.string("When the message was created.", timeExample)),
  sentAt: out.nullable(out.string("When the message was sent.", timeExample)),
  updatedAt: out.nullable(out.string("When the message last changed.", timeExample)),
};

const callFields = {
  sid: out.nullable(out.string("The SID of the call.", callSidExample)),
  to: out.nullable(out.string("The number that was called.", numberExample)),
  from: out.nullable(out.string("The number the call came from.", senderExample)),
  status: out.nullable(
    out.string(
      "queued, ringing, in-progress, completed, busy, failed, no-answer or canceled.",
      "queued",
    ),
  ),
  direction: out.nullable(out.string("inbound, outbound-api or outbound-dial.", "outbound-api")),
  duration: out.nullable(out.number("How long the call lasted in seconds, once it ended.", 42)),
  answeredBy: out.nullable(
    out.string("human or machine, when answering machine detection was on.", "human"),
  ),
  callerName: out.nullable(out.string("The caller's name, when Twilio looked it up.")),
  price: out.nullable(out.number("What the call cost, once Twilio has billed it.", -0.014)),
  priceUnit: out.nullable(out.string("The currency of the price.", "USD")),
  parentCallSid: out.nullable(out.string("The SID of the call that started this one.")),
  phoneNumberSid: out.nullable(out.string("The SID of the Twilio number the call used.")),
  startedAt: out.nullable(out.string("When the call started.", timeExample)),
  endedAt: out.nullable(out.string("When the call ended.", timeExample)),
  createdAt: out.nullable(out.string("When the call was created.", timeExample)),
  updatedAt: out.nullable(out.string("When the call last changed.", timeExample)),
};

const placeOutput = out.object(
  {
    city: out.nullable(out.string("The city.", "SAN FRANCISCO")),
    state: out.nullable(out.string("The state or region.", "CA")),
    zip: out.nullable(out.string("The postal code.", "94105")),
    country: out.nullable(out.string("The two-letter country.", "US")),
  },
  "Where the number is registered, when Twilio knows it.",
);

function listOutputOf(item: OutputShape, things: string) {
  return out.object({
    count: out.number(`How many ${things} were returned.`, 1),
    hasMore,
    items: out.list(item, `The ${things}.`),
  });
}

export const messageOutput = out.object(messageFields);

export const messageDetailOutput = out.object({
  ...messageFields,
  media: out.list(
    out.object({
      sid: out.nullable(out.string("The SID of the media file.")),
      contentType: out.nullable(out.string("The media type of the file.", "image/jpeg")),
      url: out.nullable(out.string("The address the file can be downloaded from.")),
    }),
    "The media files of the message.",
  ),
});

export const messagesOutput = listOutputOf(messageOutput, "messages");

export const callOutput = out.object(callFields);

export const callsOutput = listOutputOf(callOutput, "calls");

export const phoneNumbersOutput = listOutputOf(
  out.object({
    sid: out.nullable(out.string("The SID of the phone number.")),
    phoneNumber: out.nullable(out.string("The number.", senderExample)),
    name: out.string("The name of the number in Twilio.", "Support line"),
    canSms: out.boolean("Whether the number can send and receive text messages."),
    canMms: out.boolean("Whether the number can send and receive picture messages."),
    canCall: out.boolean("Whether the number can make and receive calls."),
    smsUrl: out.nullable(out.string("Where Twilio sends the number's incoming messages.")),
    voiceUrl: out.nullable(out.string("Where Twilio sends the number's incoming calls.")),
    createdAt: out.nullable(out.string("When the number was added.", timeExample)),
  }),
  "phone numbers",
);

export const lookupOutput = out.object({
  phoneNumber: out.nullable(out.string("The number in international format.", numberExample)),
  isValid: out.boolean("Whether the number can exist."),
  validationErrors: out.list(
    out.string(),
    "Why the number is not valid, such as TOO_SHORT or INVALID_COUNTRY_CODE.",
  ),
  nationalFormat: out.nullable(
    out.string("The number as it is written in its own country.", "(415) 555-0123"),
  ),
  countryCode: out.nullable(out.string("The two-letter country of the number.", "US")),
  callingCountryCode: out.nullable(out.string("The dialling code of the country.", "1")),
  lineType: out.nullable(
    out.string("mobile, landline, fixedVoip, nonFixedVoip, tollFree and so on.", "mobile"),
  ),
  carrier: out.nullable(out.string("The carrier of the number.", "T-Mobile USA, Inc.")),
  mobileCountryCode: out.nullable(out.string("The mobile country code of the carrier.", "310")),
  mobileNetworkCode: out.nullable(out.string("The mobile network code of the carrier.", "260")),
  callerName: out.nullable(out.string("The name the number is registered to.")),
  callerType: out.nullable(out.string("BUSINESS or CONSUMER.", "CONSUMER")),
});

export const incomingMessageOutput = out.object({
  sid: out.nullable(out.string("The SID of the message.", messageSidExample)),
  from: out.nullable(out.string("The number that sent the message.", numberExample)),
  to: out.nullable(out.string("Your Twilio number or sender.", senderExample)),
  body: out.string("The text of the message.", "Where is my order?"),
  channel,
  segments: out.number("How many parts the text arrived in.", 1),
  media: out.list(
    out.object({
      url: out.string("The address the file can be downloaded from."),
      contentType: out.nullable(out.string("The media type of the file.", "image/jpeg")),
    }),
    "The pictures and files sent with the message.",
  ),
  profileName: out.nullable(out.string("The sender's WhatsApp name.", "Ada Lovelace")),
  whatsappId: out.nullable(out.string("The sender's WhatsApp ID.", "14155550123")),
  buttonText: out.nullable(out.string("The text of the button the sender tapped.")),
  buttonPayload: out.nullable(out.string("The payload of the button the sender tapped.")),
  location: out.nullable(
    out.object(
      {
        latitude: out.number("The latitude.", 37.7879),
        longitude: out.number("The longitude.", -122.3961),
        label: out.nullable(out.string("The name of the place.")),
        address: out.nullable(out.string("The address of the place.")),
      },
      "The place the sender shared on WhatsApp.",
    ),
  ),
  fromPlace: placeOutput,
  messagingServiceSid,
  accountSid,
  payload: out.record("Every field Twilio sent, under Twilio's own names."),
});

export const incomingCallOutput = out.object({
  sid: out.nullable(out.string("The SID of the call.", callSidExample)),
  from: out.nullable(out.string("The number that is calling.", numberExample)),
  to: out.nullable(out.string("Your Twilio number.", senderExample)),
  status: out.nullable(out.string("The state of the call, ringing for a new one.", "ringing")),
  direction: out.nullable(out.string("inbound for a call to your number.", "inbound")),
  callerName: out.nullable(out.string("The caller's name, when caller lookup is on.")),
  forwardedFrom: out.nullable(out.string("The number the call was forwarded from.")),
  parentCallSid: out.nullable(out.string("The SID of the call that started this one.")),
  fromPlace: placeOutput,
  accountSid,
  payload: out.record("Every field Twilio sent, under Twilio's own names."),
});

export const messageStatusOutput = out.object({
  sid: out.nullable(out.string("The SID of the message.", messageSidExample)),
  status: out.nullable(
    out.string("queued, sent, delivered, read, undelivered or failed.", "delivered"),
  ),
  from: out.nullable(out.string("The number or sender the message came from.", senderExample)),
  to: out.nullable(out.string("The number the message went to.", numberExample)),
  channel,
  errorCode: out.nullable(out.number("The Twilio error code when the message failed.", 30007)),
  errorMessage: out.nullable(out.string("What went wrong, when Twilio says.")),
  messagingServiceSid,
  accountSid,
  payload: out.record("Every field Twilio sent, under Twilio's own names."),
});

export const callStatusOutput = out.object({
  sid: out.nullable(out.string("The SID of the call.", callSidExample)),
  status: out.nullable(
    out.string(
      "initiated, ringing, in-progress, completed, busy, failed, no-answer or canceled.",
      "completed",
    ),
  ),
  from: out.nullable(out.string("The number the call came from.", senderExample)),
  to: out.nullable(out.string("The number that was called.", numberExample)),
  direction: out.nullable(out.string("inbound, outbound-api or outbound-dial.", "outbound-api")),
  duration: out.nullable(out.number("How long the call lasted in seconds, once it ended.", 42)),
  answeredBy: out.nullable(out.string("human or machine, when detection was on.", "human")),
  recordingUrl: out.nullable(out.string("The address of the recording, when there is one.")),
  timestamp: out.nullable(out.string("When Twilio sent the update.")),
  accountSid,
  payload: out.record("Every field Twilio sent, under Twilio's own names."),
});
