import type { JsonRecord } from "./api.ts";
import { shapeCall, shapeLookup, shapeMedia, shapeMessage, shapePhoneNumber } from "./shape.ts";
import {
  callPayloadOf,
  callStatusPayloadOf,
  messagePayloadOf,
  messageStatusPayloadOf,
} from "./webhook.ts";

const accountSid = "AC00000000000000000000000000000000";

const messageSid = "SM1f0e8ae6ade43cb3c0ce4525424e404f";

const callSid = "CA42ed11f93dc08b952027ffbc406d0868";

const customer = "+14155550123";

const sender = "+14155550100";

const createdAt = "Thu, 03 Dec 2026 09:30:00 +0000";

const rawMessage: JsonRecord = {
  sid: messageSid,
  account_sid: accountSid,
  to: customer,
  from: sender,
  body: "Your order has shipped.",
  status: "queued",
  direction: "outbound-api",
  num_segments: "1",
  num_media: "0",
  price: null,
  price_unit: "USD",
  error_code: null,
  error_message: null,
  messaging_service_sid: null,
  date_created: createdAt,
  date_sent: null,
  date_updated: createdAt,
};

const rawCall: JsonRecord = {
  sid: callSid,
  account_sid: accountSid,
  to: customer,
  from: sender,
  status: "queued",
  direction: "outbound-api",
  duration: null,
  answered_by: null,
  caller_name: null,
  price: null,
  price_unit: "USD",
  parent_call_sid: null,
  phone_number_sid: "PN2a0747eba6abf96b7e3c3ff0b4530f6e",
  start_time: null,
  end_time: null,
  date_created: createdAt,
  date_updated: createdAt,
};

const place = {
  FromCity: "SAN FRANCISCO",
  FromState: "CA",
  FromZip: "94105",
  FromCountry: "US",
};

const message = shapeMessage(rawMessage);

const pictureMessage = shapeMessage({
  ...rawMessage,
  sid: "MM1f0e8ae6ade43cb3c0ce4525424e404f",
  body: "Here is the photo of your order.",
  num_media: "1",
});

const whatsappMessage = shapeMessage({
  ...rawMessage,
  to: `whatsapp:${customer}`,
  from: `whatsapp:${sender}`,
});

const call = shapeCall(rawCall);

const completedCall = shapeCall({
  ...rawCall,
  status: "completed",
  duration: "42",
  price: "-0.014",
  start_time: createdAt,
  end_time: "Thu, 03 Dec 2026 09:30:42 +0000",
});

export const twilioSamples = {
  message,
  pictureMessage,
  whatsappMessage,
  messageDetail: {
    ...shapeMessage({ ...rawMessage, status: "delivered", date_sent: createdAt, price: "-0.0079" }),
    media: [
      shapeMedia({
        sid: "ME557ce644e5ab84fa21cc21112e22c485",
        content_type: "image/jpeg",
        uri: `/2010-04-01/Accounts/${accountSid}/Messages/${messageSid}/Media/ME557ce644e5ab84fa21cc21112e22c485.json`,
      }),
    ],
  },
  messages: { count: 1, hasMore: false, items: [message] },
  call,
  completedCall,
  calls: { count: 1, hasMore: false, items: [completedCall] },
  phoneNumbers: {
    count: 1,
    hasMore: false,
    items: [
      shapePhoneNumber({
        sid: "PN2a0747eba6abf96b7e3c3ff0b4530f6e",
        phone_number: sender,
        friendly_name: "Support line",
        capabilities: { sms: true, mms: true, voice: true },
        sms_url: "https://example.com/sms",
        voice_url: "",
        date_created: createdAt,
      }),
    ],
  },
  lookup: shapeLookup({
    phone_number: customer,
    valid: true,
    validation_errors: [],
    national_format: "(415) 555-0123",
    country_code: "US",
    calling_country_code: "1",
    line_type_intelligence: {
      type: "mobile",
      carrier_name: "T-Mobile USA, Inc.",
      mobile_country_code: "310",
      mobile_network_code: "260",
    },
    caller_name: null,
  }),
  incomingMessage: messagePayloadOf({
    MessageSid: messageSid,
    SmsSid: messageSid,
    AccountSid: accountSid,
    From: customer,
    To: sender,
    Body: "Where is my order?",
    NumMedia: "0",
    NumSegments: "1",
    ...place,
  }),
  incomingCall: callPayloadOf({
    CallSid: callSid,
    AccountSid: accountSid,
    From: customer,
    To: sender,
    CallStatus: "ringing",
    Direction: "inbound",
    ApiVersion: "2010-04-01",
    ...place,
  }),
  messageStatus: messageStatusPayloadOf({
    MessageSid: messageSid,
    SmsSid: messageSid,
    AccountSid: accountSid,
    From: sender,
    To: customer,
    MessageStatus: "delivered",
    SmsStatus: "delivered",
  }),
  callStatus: callStatusPayloadOf({
    CallSid: callSid,
    AccountSid: accountSid,
    From: sender,
    To: customer,
    CallStatus: "completed",
    Direction: "outbound-api",
    CallDuration: "42",
    Timestamp: "Thu, 03 Dec 2026 09:30:42 +0000",
  }),
};
