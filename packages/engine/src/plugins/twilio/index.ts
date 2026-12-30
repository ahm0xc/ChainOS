import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type {
  FieldSpec,
  InstallValues,
  PluginHttp,
  WebhookParseResult,
  WebhookRequest,
} from "../contract.ts";
import { authorizationOf } from "./api.ts";
import {
  accountUrl,
  apiHost,
  authTokenOf,
  callTwilio,
  credentialsOf,
  isRecord,
  listAll,
  lookupBase,
  lookupHost,
  maxListResults,
  stringOf,
} from "./api.ts";
import type { FormEntry } from "./api.ts";
import {
  dayOf,
  filterAddressOf,
  isBlank,
  limitOf,
  maxMediaUrls,
  mediaUrlsOf,
  optionalText,
  phoneOf,
  plainNumberOf,
  requiredText,
  senderOf,
  sidOf,
  variablesOf,
  webUrlOf,
  whatsappOf,
  wholeNumberOf,
} from "./input.ts";
import {
  callOutput,
  callStatusOutput,
  callsOutput,
  incomingCallOutput,
  incomingMessageOutput,
  lookupOutput,
  messageDetailOutput,
  messageOutput,
  messageStatusOutput,
  messagesOutput,
  phoneNumbersOutput,
} from "./outputs.ts";
import { twilioSamples } from "./samples.ts";
import { twilioSetup } from "./setup.ts";
import { shapeCall, shapeLookup, shapeMedia, shapeMessage, shapePhoneNumber } from "./shape.ts";
import {
  answerOf,
  callPayloadOf,
  callStatusPayloadOf,
  connectNumber,
  customTwimlOf,
  disconnectNumber,
  emptyTwiml,
  fieldsOf,
  isForNumber,
  messagePayloadOf,
  messageSidOf,
  messageStatusPayloadOf,
  messageTwimlOf,
  rejectTwiml,
  rejectionOf,
  sayTwimlOf,
  twimlResponseOf,
} from "./webhook.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

type Request = {
  method?: "GET" | "POST";
  form?: FormEntry[];
  query?: Record<string, string>;
  missing?: string;
};

const defaultLimit = 50;

const connections = ["manual", "auto"] as const;

const channels = ["any", "sms", "whatsapp"] as const;

const messageReplies = ["none", "text", "twiml"] as const;

const callAnswers = ["say", "twiml", "reject"] as const;

const callModes = ["say", "twiml", "url"] as const;

const whatsappModes = ["text", "template"] as const;

const choices = ["no", "yes"] as const;

const messageStatuses = ["any", "delivered", "failed", "read"] as const;

const callStatuses = ["any", "completed", "missed"] as const;

const callFilters = [
  "any",
  "queued",
  "ringing",
  "in-progress",
  "completed",
  "busy",
  "failed",
  "no-answer",
  "canceled",
] as const;

const lookupDetails = ["basic", "line_type", "caller_name", "both"] as const;

const wantedMessageStatuses: Record<Exclude<(typeof messageStatuses)[number], "any">, string[]> = {
  delivered: ["delivered"],
  failed: ["failed", "undelivered"],
  read: ["read"],
};

const wantedCallStatuses: Record<Exclude<(typeof callStatuses)[number], "any">, string[]> = {
  completed: ["completed"],
  missed: ["busy", "no-answer", "failed", "canceled"],
};

const lookupFields: Record<(typeof lookupDetails)[number], string | null> = {
  basic: null,
  line_type: "line_type_intelligence",
  caller_name: "caller_name",
  both: "line_type_intelligence,caller_name",
};

const limitConfig = z.json().default(String(defaultLimit));

const toField: FieldSpec = {
  kind: "text",
  name: "to",
  label: "To",
  placeholder: "+14155550123",
  help: "The number to reach, with its country code.",
};

const fromField: FieldSpec = {
  kind: "text",
  name: "from",
  label: "From",
  placeholder: "+14155550100",
  help: "One of your Twilio numbers or sender names, or the SID of a Messaging Service, which starts with MG.",
};

const statusCallbackField: FieldSpec = {
  kind: "text",
  name: "statusCallback",
  label: "Status updates URL",
  placeholder: "https://…/api/hooks/…",
  help: "Optional. The Production URL of a Message Status trigger, to run a workflow when the message is delivered or fails.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const sayFields: FieldSpec[] = [
  {
    kind: "text",
    name: "voice",
    label: "Voice",
    placeholder: "Polly.Joanna-Neural",
    help: "Optional. A Twilio voice, such as alice, Polly.Joanna-Neural or Google.en-US-Chirp3-HD-Aoede.",
  },
  {
    kind: "text",
    name: "language",
    label: "Language",
    placeholder: "en-US",
    help: "Optional. The language the text is in, such as en-GB, es-ES or de-DE.",
  },
];

const numberField: FieldSpec = {
  kind: "text",
  name: "number",
  label: "Twilio number",
  placeholder: "+14155550100",
  help: "Optional. Run only for this number of yours. Needed when ChainOS sets up the number.",
};

function connectionField(what: string): FieldSpec {
  return {
    kind: "select",
    name: "connect",
    label: "Set up in Twilio",
    options: [
      { value: "manual", label: "I paste the Production URL in Twilio" },
      { value: "auto", label: "Point the number here when the workflow is on" },
    ],
    help: `The second choice saves the Production URL as the number's webhook for ${what}, and puts the old one back when the workflow is turned off.`,
  };
}

const messageDocs =
  "{ sid, to, from, body, channel, status, direction, segments, mediaCount, price, priceUnit, errorCode, errorMessage, messagingServiceSid, createdAt, sentAt, updatedAt }. channel is sms or whatsapp, and to and from are plain numbers without the whatsapp: prefix. status starts as queued or accepted and moves to sent, delivered, undelivered or failed. price is null until Twilio has billed the message. Times are ISO 8601.";

const callDocs =
  "{ sid, to, from, status, direction, duration, answeredBy, callerName, price, priceUnit, parentCallSid, phoneNumberSid, startedAt, endedAt, createdAt, updatedAt }. status is queued, ringing, in-progress, completed, busy, failed, no-answer or canceled. duration is in seconds and is null until the call has ended.";

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Twilio has more than the most results asked for.";

const signatureDocs =
  "ChainOS checks Twilio's signature on every request with the Auth Token of the plugin, and refuses requests that do not carry it.";

function requireFields(...fields: [name: string, label: string][]) {
  return (config: Record<string, JsonValue>) => {
    const missing = fields.find(([name]) => isBlank(config[name]));
    return missing ? `Enter ${missing[1]}.` : null;
  };
}

function send(call: Call, path: string, request: Request = {}) {
  return callTwilio({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    url: accountUrl(call.installed, path),
    ...request,
  });
}

async function list(
  call: Call,
  path: string,
  itemsKey: string,
  max: number,
  query: Record<string, string>,
  shape: (item: JsonValue) => JsonValue,
) {
  const result = await listAll({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    url: accountUrl(call.installed, path),
    query,
    itemsKey,
    max,
  });
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

function optionalEntries(entries: [name: string, value: string | null][]): FormEntry[] {
  return entries.filter((entry): entry is FormEntry => entry[1] !== null);
}

function filterOf(entries: [name: string, value: string | null][]) {
  return Object.fromEntries(optionalEntries(entries));
}

async function sendMessage(call: Call, form: FormEntry[]) {
  const message = await send(call, "/Messages.json", { method: "POST", form });
  return { output: shapeMessage(message) };
}

async function refusalOf(
  request: WebhookRequest,
  installed: InstallValues | null,
): Promise<WebhookParseResult | null> {
  const authToken = authTokenOf(installed);
  if (!authToken) {
    return answerOf(401, {
      error:
        "Add the Auth Token to the Twilio plugin. Twilio signs its requests with it, also when actions use an API key.",
    });
  }
  const rejection = await rejectionOf(request, authToken);
  return rejection ? answerOf(401, { error: rejection }) : null;
}

function validateConnection(config: Record<string, JsonValue>) {
  return config.connect === "auto" && isBlank(config.number)
    ? "Enter the Twilio number to set up."
    : null;
}

export const twilioPlugin = definePlugin({
  id: "twilio",
  name: "Twilio",
  description:
    "Send SMS, MMS and WhatsApp messages, make calls, look up numbers, and start workflows from incoming messages and calls.",
  icon: "PaperPlaneTilt",
  hosts: [apiHost, lookupHost],
  installs: {
    account: {
      httpAuth: ({ values }) => ({ headers: authorizationOf(values) }),
      label: "Twilio account",
      description: "Send messages, make calls and receive them with one Twilio account.",
      setupGuide: "/plugins/twilio/#set-up",
      setup: twilioSetup,
      fields: [
        { kind: "text", name: "accountSid", label: "Account SID", placeholder: "AC…" },
        {
          kind: "secret",
          name: "authToken",
          label: "Auth Token",
          optional: true,
          help: "Needed by triggers, and by actions when no API key is filled in.",
        },
        {
          kind: "text",
          name: "apiKeySid",
          label: "API key SID",
          placeholder: "SK…",
          optional: true,
          help: "Optional. Actions use the API key when it is filled in.",
        },
        { kind: "secret", name: "apiKeySecret", label: "API key secret", optional: true },
      ],
      test: async ({ values, http, signal }) => {
        const { accountSid, usesApiKey } = credentialsOf(values);
        if (usesApiKey) {
          await callTwilio({
            http,
            values,
            signal,
            url: accountUrl(values, "/Messages.json"),
            query: { PageSize: "1" },
          });
          return authTokenOf(values)
            ? "Connected to Twilio with the API key."
            : "Connected to Twilio with the API key. Add the Auth Token as well to use triggers.";
        }
        const account = await callTwilio({
          http,
          values,
          signal,
          url: `https://${apiHost}/2010-04-01/Accounts/${accountSid}.json`,
          missing: "the account",
        });
        const name = isRecord(account) ? stringOf(account.friendly_name) : null;
        return name ? `Connected to Twilio as ${name}.` : "Connected to Twilio.";
      },
    },
  },
  triggers: {
    incoming_message: {
      kind: "webhook",
      label: "Incoming Message",
      description: "Start the workflow when an SMS, MMS or WhatsApp message arrives.",
      keyPrefix: "twilio_message",
      install: "account",
      docs: {
        result: `{ sid, from, to, body, channel, segments, media, profileName, whatsappId, buttonText, buttonPayload, location, fromPlace, messagingServiceSid, accountSid, payload }. channel is sms or whatsapp, and from and to are plain numbers without the whatsapp: prefix. media is a list of { url, contentType } for the pictures and files of the message. profileName, whatsappId, buttonText, buttonPayload and location are only set for WhatsApp. fromPlace is { city, state, zip, country }. payload has every field Twilio sent under Twilio's own names. ${signatureDocs}`,
      },
      output: incomingMessageOutput,
      sample: twilioSamples.incomingMessage,
      config: z.object({
        channel: z.enum(channels).default("any"),
        number: z.json().default(""),
        connect: z.enum(connections).default("manual"),
        reply: z.enum(messageReplies).default("none"),
        replyText: z.json().default(""),
        replyTwiml: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "channel",
          label: "Messages",
          options: [
            { value: "any", label: "SMS, MMS and WhatsApp" },
            { value: "sms", label: "Only SMS and MMS" },
            { value: "whatsapp", label: "Only WhatsApp" },
          ],
        },
        numberField,
        connectionField("incoming messages"),
        {
          kind: "select",
          name: "reply",
          label: "Reply right away",
          options: [
            { value: "none", label: "No reply" },
            { value: "text", label: "With a fixed text" },
            { value: "twiml", label: "With TwiML" },
          ],
          help: "A fixed reply is sent before the workflow runs. To write the reply in the workflow, choose No reply and add a Send SMS node.",
        },
        {
          kind: "textarea",
          name: "replyText",
          label: "Reply",
          rows: 2,
          placeholder: "Thanks, we got your message.",
          showWhen: { field: "reply", equals: ["text"] },
        },
        {
          kind: "textarea",
          name: "replyTwiml",
          label: "TwiML",
          rows: 4,
          placeholder: "<Response><Message>Thanks!</Message></Response>",
          showWhen: { field: "reply", equals: ["twiml"] },
        },
      ],
      validate: (config) => {
        if (config.reply === "text" && isBlank(config.replyText)) return "Enter the reply.";
        if (config.reply === "twiml" && isBlank(config.replyTwiml)) return "Enter the TwiML.";
        return validateConnection(config);
      },
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const refusal = await refusalOf(request, installed);
        if (refusal) return refusal;
        const fields = fieldsOf(request.text);
        const sid = messageSidOf(fields);
        if (!sid || fields.MessageStatus) {
          return answerOf(400, { error: "The request is not an incoming Twilio message." });
        }
        const payload = messagePayloadOf(fields);
        const isWanted =
          (config.channel === "any" || config.channel === payload.channel) &&
          isForNumber(fields, config.number);
        if (!isWanted) return { response: twimlResponseOf(emptyTwiml) };
        const twiml =
          config.reply === "text"
            ? messageTwimlOf(requiredText(config.replyText, "the reply"))
            : config.reply === "twiml"
              ? customTwimlOf(config.replyTwiml)
              : emptyTwiml;
        return { payload, response: twimlResponseOf(twiml), dedupeKey: sid };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        if (config.connect !== "auto") return;
        return connectNumber({ http, installed, signal, webhookUrl }, config.number, "sms");
      },
      disable: ({ installed, http, signal, webhookUrl, state }) =>
        disconnectNumber({ http, installed, signal, webhookUrl }, state),
    },
    incoming_call: {
      kind: "webhook",
      label: "Incoming Call",
      description: "Start the workflow when someone calls a Twilio number, and answer the call.",
      keyPrefix: "twilio_call",
      install: "account",
      docs: {
        result: `{ sid, from, to, status, direction, callerName, forwardedFrom, parentCallSid, fromPlace, accountSid, payload }. status is ringing for a new call. fromPlace is { city, state, zip, country }. payload has every field Twilio sent under Twilio's own names. The caller hears what the trigger is set to answer with, and the workflow runs at the same time. ${signatureDocs}`,
      },
      output: incomingCallOutput,
      sample: twilioSamples.incomingCall,
      config: z.object({
        number: z.json().default(""),
        connect: z.enum(connections).default("manual"),
        answer: z.enum(callAnswers).default("say"),
        text: z.json().default(""),
        voice: z.json().default(""),
        language: z.json().default(""),
        twiml: z.json().default(""),
      }),
      fields: [
        numberField,
        connectionField("incoming calls"),
        {
          kind: "select",
          name: "answer",
          label: "Answer the call",
          options: [
            { value: "say", label: "Say a text, then hang up" },
            { value: "twiml", label: "With TwiML" },
            { value: "reject", label: "Do not answer" },
          ],
        },
        {
          kind: "textarea",
          name: "text",
          label: "Say",
          rows: 2,
          placeholder: "Thanks for calling. We will call you back shortly.",
          showWhen: { field: "answer", equals: ["say"] },
        },
        ...sayFields.map((field) => ({
          ...field,
          showWhen: { field: "answer", equals: ["say"] },
        })),
        {
          kind: "textarea",
          name: "twiml",
          label: "TwiML",
          rows: 4,
          placeholder: "<Response><Dial>+14155550123</Dial></Response>",
          help: "Use TwiML to forward the call, play a file, record a voicemail or gather key presses.",
          showWhen: { field: "answer", equals: ["twiml"] },
        },
      ],
      validate: (config) => {
        if ((config.answer ?? "say") === "say" && isBlank(config.text)) {
          return "Enter what to say to the caller.";
        }
        if (config.answer === "twiml" && isBlank(config.twiml)) return "Enter the TwiML.";
        return validateConnection(config);
      },
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const refusal = await refusalOf(request, installed);
        if (refusal) return refusal;
        const fields = fieldsOf(request.text);
        if (!fields.CallSid) {
          return answerOf(400, { error: "The request is not an incoming Twilio call." });
        }
        if (!isForNumber(fields, config.number)) return { response: twimlResponseOf(rejectTwiml) };
        const twiml =
          config.answer === "reject"
            ? rejectTwiml
            : config.answer === "twiml"
              ? customTwimlOf(config.twiml)
              : sayTwimlOf(
                  requiredText(config.text, "what to say to the caller"),
                  config.voice,
                  config.language,
                );
        return {
          payload: callPayloadOf(fields),
          response: twimlResponseOf(twiml),
          dedupeKey: fields.CallSid,
        };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        if (config.connect !== "auto") return;
        return connectNumber({ http, installed, signal, webhookUrl }, config.number, "voice");
      },
      disable: ({ installed, http, signal, webhookUrl, state }) =>
        disconnectNumber({ http, installed, signal, webhookUrl }, state),
    },
    message_status: {
      kind: "webhook",
      label: "Message Status",
      description: "Start the workflow when a message you sent is delivered, read or fails.",
      keyPrefix: "twilio_message_status",
      install: "account",
      docs: {
        result: `{ sid, status, from, to, channel, errorCode, errorMessage, messagingServiceSid, accountSid, payload }. status is queued, sent, delivered, read, undelivered or failed. errorCode is the Twilio error code of a failed message, such as 30007, and null otherwise. Paste this trigger's Production URL into Status updates URL of a send node, or into the status callback of a Messaging Service. ${signatureDocs}`,
      },
      output: messageStatusOutput,
      sample: twilioSamples.messageStatus,
      config: z.object({ statuses: z.enum(messageStatuses).default("any") }),
      fields: [
        {
          kind: "select",
          name: "statuses",
          label: "Run when",
          options: [
            { value: "any", label: "The status changes at all" },
            { value: "delivered", label: "The message is delivered" },
            { value: "failed", label: "The message fails or is not delivered" },
            { value: "read", label: "The message is read (WhatsApp)" },
          ],
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const refusal = await refusalOf(request, installed);
        if (refusal) return refusal;
        const payload = messageStatusPayloadOf(fieldsOf(request.text));
        const { sid, status } = payload;
        if (typeof sid !== "string" || typeof status !== "string") {
          return answerOf(400, { error: "The request is not a Twilio message status." });
        }
        const isWanted =
          config.statuses === "any" || wantedMessageStatuses[config.statuses].includes(status);
        if (!isWanted) return answerOf(200, { skipped: true });
        return {
          payload,
          response: { status: 204, headers: {}, body: null },
          dedupeKey: `${sid}:${status}`,
        };
      },
    },
    call_status: {
      kind: "webhook",
      label: "Call Status",
      description: "Start the workflow when a call you made ends, or is not answered.",
      keyPrefix: "twilio_call_status",
      install: "account",
      docs: {
        result: `{ sid, status, from, to, direction, duration, answeredBy, recordingUrl, timestamp, accountSid, payload }. status is completed for a call that was answered and ended, and busy, no-answer, failed or canceled for one that was not. duration is in seconds. Paste this trigger's Production URL into Status updates URL of Make Call. ${signatureDocs}`,
      },
      output: callStatusOutput,
      sample: twilioSamples.callStatus,
      config: z.object({ statuses: z.enum(callStatuses).default("any") }),
      fields: [
        {
          kind: "select",
          name: "statuses",
          label: "Run when",
          options: [
            { value: "any", label: "The status changes at all" },
            { value: "completed", label: "An answered call ends" },
            { value: "missed", label: "The call is busy, fails or is not answered" },
          ],
        },
      ],
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const refusal = await refusalOf(request, installed);
        if (refusal) return refusal;
        const payload = callStatusPayloadOf(fieldsOf(request.text));
        const { sid, status } = payload;
        if (typeof sid !== "string" || typeof status !== "string") {
          return answerOf(400, { error: "The request is not a Twilio call status." });
        }
        const isWanted =
          config.statuses === "any" || wantedCallStatuses[config.statuses].includes(status);
        if (!isWanted) return answerOf(200, { skipped: true });
        return {
          payload,
          response: { status: 204, headers: {}, body: null },
          dedupeKey: `${sid}:${status}`,
        };
      },
    },
  },
  actions: {
    send_sms: {
      label: "Send SMS",
      description: "Send a text message to a phone number.",
      keyPrefix: "twilio_sms",
      install: "account",
      docs: { result: messageDocs },
      output: messageOutput,
      sample: twilioSamples.message,
      config: z.object({
        to: z.json().default(""),
        from: z.json().default(""),
        body: z.json().default(""),
        statusCallback: z.json().default(""),
      }),
      fields: [
        toField,
        fromField,
        {
          kind: "textarea",
          name: "body",
          label: "Message",
          rows: 3,
          placeholder: "Your order has shipped.",
          help: "Up to 1600 characters. A long text is sent, and billed, as several parts.",
        },
        statusCallbackField,
      ],
      validate: requireFields(
        ["to", "who the message is for"],
        ["from", "who the message is from"],
        ["body", "the message"],
      ),
      run: async ({ config, http, installed, signal }) =>
        sendMessage({ http, installed, signal }, [
          ["To", phoneOf(config.to, "who the message is for")],
          senderOf(config.from),
          ["Body", requiredText(config.body, "the message")],
          ...optionalEntries([
            ["StatusCallback", webUrlOf(config.statusCallback, "Status updates URL")],
          ]),
        ]),
    },
    send_mms: {
      label: "Send MMS",
      description: "Send a message with pictures or other media to a phone number.",
      keyPrefix: "twilio_mms",
      install: "account",
      docs: {
        result: `${messageDocs} MMS works to numbers in the United States and Canada. Elsewhere Twilio sends the text with a link to the media.`,
      },
      output: messageOutput,
      sample: twilioSamples.pictureMessage,
      config: z.object({
        to: z.json().default(""),
        from: z.json().default(""),
        mediaUrls: z.json().default(""),
        body: z.json().default(""),
        statusCallback: z.json().default(""),
      }),
      fields: [
        toField,
        fromField,
        {
          kind: "textarea",
          name: "mediaUrls",
          label: "Media URLs",
          rows: 2,
          placeholder: "https://example.com/photo.jpg",
          help: `One public address per line, up to ${maxMediaUrls}. Twilio downloads each file, so it must be reachable without signing in.`,
        },
        {
          kind: "textarea",
          name: "body",
          label: "Message",
          rows: 3,
          help: "Optional. Text to send with the media.",
        },
        statusCallbackField,
      ],
      validate: requireFields(
        ["to", "who the message is for"],
        ["from", "who the message is from"],
        ["mediaUrls", "at least one media URL"],
      ),
      run: async ({ config, http, installed, signal }) => {
        const mediaUrls = mediaUrlsOf(config.mediaUrls);
        if (mediaUrls.length === 0) throw new Error("Enter at least one media URL.");
        return sendMessage({ http, installed, signal }, [
          ["To", phoneOf(config.to, "who the message is for")],
          senderOf(config.from),
          ...mediaUrls.map((url): FormEntry => ["MediaUrl", url]),
          ...optionalEntries([
            ["Body", optionalText(config.body)],
            ["StatusCallback", webUrlOf(config.statusCallback, "Status updates URL")],
          ]),
        ]);
      },
    },
    send_whatsapp: {
      label: "Send WhatsApp Message",
      description: "Send a WhatsApp text, media file or approved template through Twilio.",
      keyPrefix: "twilio_whatsapp",
      install: "account",
      docs: {
        result: `${messageDocs} WhatsApp only delivers free text within 24 hours of the person's last message to you. Outside that window, send an approved template.`,
      },
      output: messageOutput,
      sample: twilioSamples.whatsappMessage,
      config: z.object({
        to: z.json().default(""),
        from: z.json().default(""),
        mode: z.enum(whatsappModes).default("text"),
        body: z.json().default(""),
        mediaUrl: z.json().default(""),
        template: z.json().default(""),
        variables: z.json().default(""),
        statusCallback: z.json().default(""),
      }),
      fields: [
        { ...toField, help: "The person's WhatsApp number, with its country code." },
        {
          ...fromField,
          placeholder: "+14155238886",
          help: "Your WhatsApp sender number in Twilio, or the SID of a Messaging Service, which starts with MG. The Twilio sandbox number works for testing.",
        },
        {
          kind: "select",
          name: "mode",
          label: "Send",
          options: [
            { value: "text", label: "A text or media message" },
            { value: "template", label: "An approved template" },
          ],
        },
        {
          kind: "textarea",
          name: "body",
          label: "Message",
          rows: 3,
          showWhen: { field: "mode", equals: ["text"] },
        },
        {
          kind: "text",
          name: "mediaUrl",
          label: "Media URL",
          placeholder: "https://example.com/invoice.pdf",
          help: "Optional. The public address of one picture, video, audio file or document.",
          showWhen: { field: "mode", equals: ["text"] },
        },
        {
          kind: "text",
          name: "template",
          label: "Template SID",
          placeholder: "HX…",
          help: "The Content SID of the template, from Content Template Builder in the Twilio Console.",
          showWhen: { field: "mode", equals: ["template"] },
        },
        {
          kind: "code",
          name: "variables",
          label: "Template variables",
          language: "json",
          placeholder: '{ "1": "Ada", "2": "12 December" }',
          help: "Optional. A JSON object with a value for each placeholder of the template.",
          showWhen: { field: "mode", equals: ["template"] },
        },
        statusCallbackField,
      ],
      validate: (config) => {
        const missing = requireFields(
          ["to", "who the message is for"],
          ["from", "who the message is from"],
        )(config);
        if (missing) return missing;
        if (config.mode === "template") {
          return isBlank(config.template) ? "Enter the template SID." : null;
        }
        return isBlank(config.body) && isBlank(config.mediaUrl)
          ? "Enter a message or a media URL."
          : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const content: [name: string, value: string | null][] =
          config.mode === "template"
            ? [
                ["ContentSid", sidOf(config.template, "template")],
                ["ContentVariables", variablesOf(config.variables)],
              ]
            : [
                ["Body", optionalText(config.body)],
                ["MediaUrl", webUrlOf(config.mediaUrl, "Media URL")],
              ];
        const entries = optionalEntries(content);
        if (entries.length === 0) throw new Error("Enter a message or a media URL.");
        return sendMessage({ http, installed, signal }, [
          ["To", whatsappOf(config.to, "who the message is for")],
          senderOf(config.from, true),
          ...entries,
          ...optionalEntries([
            ["StatusCallback", webUrlOf(config.statusCallback, "Status updates URL")],
          ]),
        ]);
      },
    },
    make_call: {
      label: "Make Call",
      description: "Call a phone number and say a text, or run your own TwiML.",
      keyPrefix: "twilio_call",
      install: "account",
      docs: {
        result: `${callDocs} The node returns as soon as Twilio has queued the call, so status is queued. Use a Call Status trigger, or Get Call later, to learn how the call went.`,
      },
      output: callOutput,
      sample: twilioSamples.call,
      config: z.object({
        to: z.json().default(""),
        from: z.json().default(""),
        mode: z.enum(callModes).default("say"),
        text: z.json().default(""),
        voice: z.json().default(""),
        language: z.json().default(""),
        twiml: z.json().default(""),
        url: z.json().default(""),
        sendDigits: z.json().default(""),
        timeout: z.json().default(""),
        record: z.enum(choices).default("no"),
        detectMachine: z.enum(choices).default("no"),
        statusCallback: z.json().default(""),
      }),
      fields: [
        toField,
        {
          ...fromField,
          help: "One of your Twilio numbers, or a number you verified as a caller ID.",
        },
        {
          kind: "select",
          name: "mode",
          label: "When answered",
          options: [
            { value: "say", label: "Say a text, then hang up" },
            { value: "twiml", label: "Run TwiML" },
            { value: "url", label: "Fetch TwiML from a URL" },
          ],
        },
        {
          kind: "textarea",
          name: "text",
          label: "Say",
          rows: 3,
          placeholder: "Hello. Your appointment is tomorrow at ten.",
          showWhen: { field: "mode", equals: ["say"] },
        },
        ...sayFields.map((field) => ({ ...field, showWhen: { field: "mode", equals: ["say"] } })),
        {
          kind: "textarea",
          name: "twiml",
          label: "TwiML",
          rows: 4,
          placeholder:
            "<Response><Say>Hello</Say><Play>https://example.com/tune.mp3</Play></Response>",
          showWhen: { field: "mode", equals: ["twiml"] },
        },
        {
          kind: "text",
          name: "url",
          label: "TwiML URL",
          placeholder: "https://example.com/voice.xml",
          help: "An address that answers with TwiML. Twilio fetches it when the call is answered.",
          showWhen: { field: "mode", equals: ["url"] },
        },
        {
          kind: "text",
          name: "sendDigits",
          label: "Dial after connecting",
          placeholder: "ww1234#",
          help: "Optional. Keys to press once the call connects, such as an extension. Each w waits half a second.",
        },
        {
          kind: "text",
          name: "timeout",
          label: "Ring for",
          placeholder: "60",
          help: "Optional. How many seconds to let it ring, from 5 to 600. Default 60.",
        },
        {
          kind: "select",
          name: "record",
          label: "Record the call",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
        {
          kind: "select",
          name: "detectMachine",
          label: "Detect answering machines",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes, and report it as answeredBy" },
          ],
        },
        {
          ...statusCallbackField,
          help: "Optional. The Production URL of a Call Status trigger, to run a workflow when the call ends.",
        },
      ],
      validate: (config) => {
        const missing = requireFields(
          ["to", "the number to call"],
          ["from", "the number to call from"],
        )(config);
        if (missing) return missing;
        if (config.mode === "twiml") return isBlank(config.twiml) ? "Enter the TwiML." : null;
        if (config.mode === "url") return isBlank(config.url) ? "Enter the TwiML URL." : null;
        return isBlank(config.text) ? "Enter what to say." : null;
      },
      run: async ({ config, http, installed, signal }) => {
        const instructions: FormEntry =
          config.mode === "url"
            ? ["Url", webUrlOf(requiredText(config.url, "the TwiML URL"), "TwiML URL") ?? ""]
            : [
                "Twiml",
                config.mode === "twiml"
                  ? customTwimlOf(config.twiml)
                  : sayTwimlOf(
                      requiredText(config.text, "what to say"),
                      config.voice,
                      config.language,
                    ),
              ];
        const timeout = wholeNumberOf(config.timeout, "Ring for", { min: 5, max: 600 });
        const call = await send({ http, installed, signal }, "/Calls.json", {
          method: "POST",
          form: [
            ["To", phoneOf(config.to, "the number to call")],
            ["From", phoneOf(config.from, "the number to call from")],
            instructions,
            ...optionalEntries([
              ["SendDigits", optionalText(config.sendDigits)],
              ["Timeout", timeout === null ? null : String(timeout)],
              ["Record", config.record === "yes" ? "true" : null],
              ["MachineDetection", config.detectMachine === "yes" ? "Enable" : null],
              ["StatusCallback", webUrlOf(config.statusCallback, "Status updates URL")],
            ]),
          ],
        });
        return { output: shapeCall(call) };
      },
    },
    get_message: {
      label: "Get Message",
      description: "Read one message, with its delivery status and media.",
      keyPrefix: "twilio_message",
      install: "account",
      docs: {
        result: `${messageDocs} media is a list of { sid, contentType, url } for the files of the message.`,
      },
      output: messageDetailOutput,
      sample: twilioSamples.messageDetail,
      config: z.object({ message: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "message",
          label: "Message SID",
          placeholder: "SM…",
          help: "The sid a send node or a trigger returned.",
        },
      ],
      validate: requireFields(["message", "a message SID"]),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const sid = sidOf(config.message, "message");
        const message = shapeMessage(
          await send(call, `/Messages/${sid}.json`, { missing: "that message" }),
        );
        const media =
          Number(message.mediaCount) > 0
            ? await list(call, `/Messages/${sid}/Media.json`, "media_list", 10, {}, shapeMedia)
            : { items: [] };
        return { output: { ...message, media: media.items } };
      },
    },
    list_messages: {
      label: "List Messages",
      description: "Find the messages sent and received, by number and date.",
      keyPrefix: "twilio_messages",
      install: "account",
      docs: { result: `${listDocs} Each item is ${messageDocs} The newest come first.` },
      output: messagesOutput,
      sample: twilioSamples.messages,
      config: z.object({
        to: z.json().default(""),
        from: z.json().default(""),
        sentAfter: z.json().default(""),
        sentBefore: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        { ...toField, help: "Optional. Only messages to this number." },
        { ...fromField, help: "Optional. Only messages from this number or sender." },
        {
          kind: "text",
          name: "sentAfter",
          label: "Sent on or after",
          placeholder: "2026-12-01",
          help: "Optional. A date, read in UTC.",
        },
        {
          kind: "text",
          name: "sentBefore",
          label: "Sent on or before",
          placeholder: "2026-12-31",
          help: "Optional. A date, read in UTC.",
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const to = optionalText(config.to);
        const from = optionalText(config.from);
        const output = await list(
          { http, installed, signal },
          "/Messages.json",
          "messages",
          limitOf(config.limit, defaultLimit),
          filterOf([
            ["To", to ? filterAddressOf(to) : null],
            ["From", from ? filterAddressOf(from) : null],
            ["DateSent>", dayOf(config.sentAfter, "Sent on or after")],
            ["DateSent<", dayOf(config.sentBefore, "Sent on or before")],
          ]),
          shapeMessage,
        );
        return { output };
      },
    },
    get_call: {
      label: "Get Call",
      description: "Read one call, with its status and duration.",
      keyPrefix: "twilio_call",
      install: "account",
      docs: { result: callDocs },
      output: callOutput,
      sample: twilioSamples.completedCall,
      config: z.object({ call: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "call",
          label: "Call SID",
          placeholder: "CA…",
          help: "The sid Make Call or a trigger returned.",
        },
      ],
      validate: requireFields(["call", "a call SID"]),
      run: async ({ config, http, installed, signal }) => {
        const call = await send(
          { http, installed, signal },
          `/Calls/${sidOf(config.call, "call")}.json`,
          { missing: "that call" },
        );
        return { output: shapeCall(call) };
      },
    },
    list_calls: {
      label: "List Calls",
      description: "Find the calls made and received, by number, status and date.",
      keyPrefix: "twilio_calls",
      install: "account",
      docs: { result: `${listDocs} Each item is ${callDocs} The newest come first.` },
      output: callsOutput,
      sample: twilioSamples.calls,
      config: z.object({
        to: z.json().default(""),
        from: z.json().default(""),
        status: z.enum(callFilters).default("any"),
        startedAfter: z.json().default(""),
        startedBefore: z.json().default(""),
        limit: limitConfig,
      }),
      fields: [
        { ...toField, help: "Optional. Only calls to this number." },
        { ...fromField, help: "Optional. Only calls from this number." },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "queued", label: "Queued" },
            { value: "ringing", label: "Ringing" },
            { value: "in-progress", label: "In progress" },
            { value: "completed", label: "Completed" },
            { value: "busy", label: "Busy" },
            { value: "failed", label: "Failed" },
            { value: "no-answer", label: "Not answered" },
            { value: "canceled", label: "Canceled" },
          ],
        },
        {
          kind: "text",
          name: "startedAfter",
          label: "Started on or after",
          placeholder: "2026-12-01",
          help: "Optional. A date, read in UTC.",
        },
        {
          kind: "text",
          name: "startedBefore",
          label: "Started on or before",
          placeholder: "2026-12-31",
          help: "Optional. A date, read in UTC.",
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const to = optionalText(config.to);
        const from = optionalText(config.from);
        const output = await list(
          { http, installed, signal },
          "/Calls.json",
          "calls",
          limitOf(config.limit, defaultLimit),
          filterOf([
            ["To", to ? plainNumberOf(to) : null],
            ["From", from ? plainNumberOf(from) : null],
            ["Status", config.status === "any" ? null : config.status],
            ["StartTime>", dayOf(config.startedAfter, "Started on or after")],
            ["StartTime<", dayOf(config.startedBefore, "Started on or before")],
          ]),
          shapeCall,
        );
        return { output };
      },
    },
    lookup_number: {
      label: "Look Up Number",
      description:
        "Check that a phone number is valid, and read its format, line type and carrier.",
      keyPrefix: "twilio_lookup",
      install: "account",
      docs: {
        result:
          "{ phoneNumber, isValid, validationErrors, nationalFormat, countryCode, callingCountryCode, lineType, carrier, mobileCountryCode, mobileNetworkCode, callerName, callerType }. isValid is false for a number that cannot exist, and validationErrors then says why, such as TOO_SHORT. phoneNumber is the number in international format, ready for a send node. lineType and carrier are only set when Line type is asked for, and callerName and callerType when Caller name is. lineType is mobile, landline, fixedVoip, nonFixedVoip, tollFree and so on.",
      },
      output: lookupOutput,
      sample: twilioSamples.lookup,
      config: z.object({
        number: z.json().default(""),
        country: z.json().default(""),
        details: z.enum(lookupDetails).default("basic"),
      }),
      fields: [
        {
          kind: "text",
          name: "number",
          label: "Phone number",
          placeholder: "+14155550123",
          help: "With its country code, or the way it is written locally when Country is filled in.",
        },
        {
          kind: "text",
          name: "country",
          label: "Country",
          placeholder: "US",
          help: "Optional. The two-letter country of a number written without a country code.",
        },
        {
          kind: "select",
          name: "details",
          label: "Details",
          options: [
            { value: "basic", label: "Validity and format, free" },
            { value: "line_type", label: "Line type and carrier, paid" },
            { value: "caller_name", label: "Caller name, paid, United States only" },
            { value: "both", label: "Line type, carrier and caller name" },
          ],
        },
      ],
      validate: requireFields(["number", "a phone number"]),
      run: async ({ config, http, installed, signal }) => {
        const number = plainNumberOf(requiredText(config.number, "a phone number"));
        const country = optionalText(config.country)?.toUpperCase() ?? null;
        if (country && !/^[A-Z]{2}$/.test(country)) {
          throw new Error("Country must be a two-letter code, such as US or GB.");
        }
        const lookup = await callTwilio({
          http,
          values: installed,
          signal,
          url: `${lookupBase}/PhoneNumbers/${encodeURIComponent(number)}`,
          query: filterOf([
            ["Fields", lookupFields[config.details]],
            ["CountryCode", country],
          ]),
          allowMissing: true,
        });
        return {
          output: shapeLookup(lookup ?? { phone_number: number, valid: false }),
        };
      },
    },
    list_phone_numbers: {
      label: "List Phone Numbers",
      description: "List the phone numbers of the Twilio account, with what each can do.",
      keyPrefix: "twilio_numbers",
      install: "account",
      docs: {
        result: `${listDocs} Each item is { sid, phoneNumber, name, canSms, canMms, canCall, smsUrl, voiceUrl, createdAt }. smsUrl and voiceUrl are where Twilio sends the number's incoming messages and calls.`,
      },
      output: phoneNumbersOutput,
      sample: twilioSamples.phoneNumbers,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => {
        const output = await list(
          { http, installed, signal },
          "/IncomingPhoneNumbers.json",
          "incoming_phone_numbers",
          limitOf(config.limit, defaultLimit),
          {},
          shapePhoneNumber,
        );
        return { output };
      },
    },
  },
});
