import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import type { EngineLimits } from "../../types.ts";
import { definePlugin } from "../contract.ts";
import type {
  FieldSpec,
  InstallValues,
  PluginFiles,
  PluginHttp,
  WebhookParseResult,
} from "../contract.ts";
import { keyOf } from "./api.ts";
import {
  callSendgrid,
  euHost,
  globalHost,
  isRecord,
  listOf,
  maxListResults,
  numberOf,
  regions,
  stringOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  addressOf,
  addressesOf,
  attachmentsOf,
  categoriesOf,
  customArgsOf,
  emailOf,
  groupIdOf,
  idOf,
  isBlank,
  isCustomFieldId,
  isEmail,
  isUuid,
  isoOf,
  limitOf,
  maxCategories,
  maxScheduleHours,
  namesOf,
  objectOf,
  optionalText,
  requiredText,
  sendAtOf,
  templateIdOf,
} from "./input.ts";
import type { Address } from "./input.ts";
import {
  contactJobOutput,
  contactsOutput,
  deletedContactOutput,
  deletedListOutput,
  eventOutput,
  foundContactOutput,
  listMemberOutput,
  listOutput,
  listsOutput,
  removedSuppressionOutput,
  sentOutput,
  suppressionsOutput,
  templatesOutput,
} from "./outputs.ts";
import { sendgridSamples } from "./samples.ts";
import { sendgridSetup } from "./setup.ts";
import { shapeContact, shapeList, shapeSuppressions, shapeTemplate } from "./shape.ts";
import {
  dedupeKeyOf,
  eventPayloadOf,
  eventPresets,
  rejectionOf,
  verificationKeyOf,
  wantedEventsOf,
  wantedOf,
  webhookModes,
  webhookSettingsOf,
} from "./webhook.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

type Request = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: JsonValue;
  query?: Record<string, string>;
  missing?: string;
  allowMissing?: boolean;
};

type MessageConfig = {
  from: JsonValue;
  to: JsonValue;
  cc: JsonValue;
  bcc: JsonValue;
  replyTo: JsonValue;
  attachments: JsonValue;
  categories: JsonValue;
  sendAt: JsonValue;
  sendTo: (typeof sendModes)[number];
  unsubscribeGroup: JsonValue;
  customArgs: { key: string; value: JsonValue }[];
};

const defaultLimit = 100;

const searchLimit = 50;

const listPageSize = 1000;

const templatePageSize = 200;

const webhookName = "ChainOS";

const sendModes = ["together", "separately"] as const;

const choices = ["no", "yes"] as const;

const suppressionLists = [
  "all",
  "bounces",
  "blocks",
  "spam_reports",
  "invalid_emails",
  "global",
] as const;

const suppressionPaths: Record<Exclude<(typeof suppressionLists)[number], "all">, string> = {
  bounces: "/suppression/bounces",
  blocks: "/suppression/blocks",
  spam_reports: "/suppression/spam_reports",
  invalid_emails: "/suppression/invalid_emails",
  global: "/asm/suppressions/global",
};

const limitConfig = z.json().default(String(defaultLimit));

const pairsConfig = z.array(z.object({ key: z.string(), value: z.json() })).default([]);

const messageConfig = {
  from: z.json().default(""),
  to: z.json().default(""),
  cc: z.json().default(""),
  bcc: z.json().default(""),
  replyTo: z.json().default(""),
  attachments: z.json().default(""),
  categories: z.json().default(""),
  sendAt: z.json().default(""),
  sendTo: z.enum(sendModes).default("together"),
  unsubscribeGroup: z.json().default(""),
  customArgs: pairsConfig,
};

const senderFields: FieldSpec[] = [
  {
    kind: "text",
    name: "from",
    label: "From",
    placeholder: "Acme <hello@example.com>",
    help: "An address or a domain you verified in SendGrid under Sender Authentication. Write Name <address> to show a name.",
  },
  {
    kind: "text",
    name: "to",
    label: "To",
    placeholder: "ada@example.com",
    help: "One address or several, separated by commas. Write Name <address> to show a name.",
  },
];

const deliveryFields: FieldSpec[] = [
  {
    kind: "select",
    name: "sendTo",
    label: "Several recipients",
    options: [
      { value: "together", label: "One email that shows everyone in To" },
      { value: "separately", label: "A separate email to each" },
    ],
  },
  { kind: "text", name: "cc", label: "Cc", help: "Optional. Addresses separated by commas." },
  { kind: "text", name: "bcc", label: "Bcc", help: "Optional. Addresses separated by commas." },
  {
    kind: "text",
    name: "replyTo",
    label: "Reply to",
    placeholder: "support@example.com",
    help: "Optional. Where replies go when it is not the From address.",
  },
  {
    kind: "text",
    name: "attachments",
    label: "Attachments",
    placeholder: "{{ download.file }}",
    help: "Optional. A file from another node, or a list of files.",
  },
  {
    kind: "text",
    name: "categories",
    label: "Categories",
    placeholder: "welcome, onboarding",
    help: `Optional. Up to ${maxCategories} labels, separated by commas, that group the email in SendGrid's statistics and events.`,
  },
  {
    kind: "text",
    name: "sendAt",
    label: "Send at",
    placeholder: "2026-12-31T09:00:00Z",
    help: `Optional. When SendGrid should send the email, at most ${maxScheduleHours} hours from now. Empty sends it now.`,
  },
  {
    kind: "text",
    name: "unsubscribeGroup",
    label: "Unsubscribe group",
    placeholder: "12345",
    help: "Optional. The ID of an unsubscribe group. People who opted out of it do not get the email.",
  },
  {
    kind: "pairs",
    name: "customArgs",
    label: "Custom arguments",
    keyPlaceholder: "order_id",
    valuePlaceholder: "{{ trigger.body.id }}",
    help: "Optional. Values that come back on every event of the email, under payload in the SendGrid Event trigger.",
  },
];

const contactField: FieldSpec = {
  kind: "text",
  name: "contact",
  label: "Contact",
  placeholder: "ada@example.com",
  help: "The email address of the contact, or its ID.",
};

const listField: FieldSpec = {
  kind: "text",
  name: "list",
  label: "List",
  placeholder: "Newsletter",
  help: "The name of the list, or its ID.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const emailField: FieldSpec = {
  kind: "text",
  name: "email",
  label: "Email",
  placeholder: "ada@example.com",
};

const sentDocs =
  "{ accepted, messageId, from, to, emailCount, templateId, scheduledFor }. accepted means SendGrid took the email for sending, not that it arrived. Use the SendGrid Event trigger to learn whether it was delivered, bounced or opened. messageId is the ID SendGrid gave the request, and the message ID of the events starts with it. from is { email, name } and to is a list of them. emailCount is how many emails this made, which is one for each recipient when they are sent separately. scheduledFor is the time SendGrid sends it, or null when it is sent now.";

const contactDocs =
  "{ id, email, firstName, lastName, alternateEmails, phoneNumber, addressLine1, addressLine2, city, state, postalCode, country, listIds, customFields, createdAt, updatedAt }. customFields holds the custom fields by name.";

const jobDocs =
  "SendGrid makes the change in the background, usually within a few minutes, so a node that reads right after may still see the old state. jobId is the ID of that background job.";

const listDocs = "{ id, name, contactCount }.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireField(field: string, label: string) {
  return (config: Record<string, JsonValue>) => (isBlank(config[field]) ? `Enter ${label}.` : null);
}

function requireFields(...fields: [string, string][]) {
  return (config: Record<string, JsonValue>) => {
    const missing = fields.find(([field]) => isBlank(config[field]));
    return missing ? `Enter ${missing[1]}.` : null;
  };
}

function send(call: Call, path: string, request: Request = {}) {
  return callSendgrid({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    missing: request.missing,
    allowMissing: request.allowMissing,
    request: { method: request.method, json: request.json, query: request.query },
  });
}

function pageTokenOf(body: JsonValue) {
  const next = isRecord(body) && isRecord(body._metadata) ? stringOf(body._metadata.next) : null;
  if (!next) return null;
  try {
    return new URL(next).searchParams.get("page_token");
  } catch {
    return null;
  }
}

async function listAll(
  call: Call,
  path: string,
  max: number,
  pageSize: number,
  query: Record<string, string> = {},
) {
  const items: JsonValue[] = [];
  let token: string | null = null;
  for (;;) {
    const { body } = await send(call, path, {
      query: { ...query, page_size: String(pageSize), ...(token ? { page_token: token } : {}) },
    });
    const rows = isRecord(body) ? listOf(body.result) : [];
    items.push(...rows);
    token = pageTokenOf(body);
    if (items.length >= max) {
      return { items: items.slice(0, max), hasMore: Boolean(token) || items.length > max };
    }
    if (!token || rows.length === 0) return { items, hasMore: false };
  }
}

function listOutputOf(
  result: { items: JsonValue[]; hasMore: boolean },
  shape: (item: JsonValue) => JsonValue,
) {
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

async function listIdOf(call: Call, value: JsonValue) {
  const text = requiredText(value, "a list");
  if (isUuid(text)) return text.toLowerCase();
  const { items } = await listAll(call, "/marketing/lists", maxListResults, listPageSize);
  const wanted = text.toLowerCase();
  const named = items.filter(
    (item) => isRecord(item) && stringOf(item.name)?.trim().toLowerCase() === wanted,
  );
  if (named.length === 0) {
    throw new Error(`No list is called ${text}. Use the list's name or its ID.`);
  }
  if (named.length > 1) {
    throw new Error(
      `More than one list is called ${text}. Use the ID of the one you mean, which List Lists shows.`,
    );
  }
  const id = stringOf((named[0] as JsonRecord).id);
  if (!id) throw new Error("SendGrid did not return the ID of that list.");
  return id;
}

async function listIdsOf(call: Call, value: JsonValue) {
  const ids: string[] = [];
  for (const name of namesOf(value)) ids.push(await listIdOf(call, name));
  return [...new Set(ids)];
}

async function contactByEmail(call: Call, email: string) {
  const { status, body } = await send(call, "/marketing/contacts/search/emails", {
    method: "POST",
    json: { emails: [email] },
    allowMissing: true,
  });
  if (status === 404 || !isRecord(body) || !isRecord(body.result)) return null;
  const found = Object.values(body.result).find(
    (entry) => isRecord(entry) && isRecord(entry.contact),
  );
  return isRecord(found) && isRecord(found.contact) ? found.contact : null;
}

async function contactOf(call: Call, value: JsonValue) {
  const text = requiredText(value, "a contact");
  if (isEmail(text)) return contactByEmail(call, text.toLowerCase());
  const { status, body } = await send(call, `/marketing/contacts/${idOf(text, "contact")}`, {
    allowMissing: true,
  });
  return status === 404 || !isRecord(body) ? null : body;
}

async function knownContactOf(call: Call, value: JsonValue) {
  const contact = await contactOf(call, value);
  const id = contact ? stringOf(contact.id) : null;
  if (!contact || !id) {
    throw new Error(
      `SendGrid has no contact ${optionalText(value)}. A contact that was just added can take a few minutes to appear.`,
    );
  }
  return { id, email: stringOf(contact.email) };
}

async function customFieldsOf(call: Call, value: JsonValue): Promise<JsonRecord | null> {
  const fields = objectOf(value, "Custom fields");
  if (!fields || Object.keys(fields).length === 0) return null;
  if (Object.keys(fields).every(isCustomFieldId)) return fields;
  const { body } = await send(call, "/marketing/field_definitions");
  const definitions = isRecord(body) ? listOf(body.custom_fields).filter(isRecord) : [];
  const resolved: JsonRecord = {};
  for (const [key, fieldValue] of Object.entries(fields)) {
    const wanted = key.trim().toLowerCase();
    const definition = definitions.find(
      (item) => item.id === key || stringOf(item.name)?.toLowerCase() === wanted,
    );
    const id = definition ? stringOf(definition.id) : null;
    if (!id) {
      throw new Error(
        `SendGrid has no custom field called ${key}. Create it in SendGrid under Marketing, Custom Fields.`,
      );
    }
    resolved[id] = fieldValue;
  }
  return resolved;
}

function withoutBlank(record: Record<string, string | null>) {
  const filled: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    if (value) filled[key] = value;
  }
  return filled;
}

function jobIdOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.job_id) : null;
}

function assertDistinct(groups: Address[][]) {
  const seen = new Set<string>();
  for (const address of groups.flat()) {
    const key = address.email.toLowerCase();
    if (seen.has(key)) {
      throw new Error(
        `${address.email} is in more than one of To, Cc and Bcc. SendGrid takes each address once.`,
      );
    }
    seen.add(key);
  }
}

async function sendMessage(
  context: Call & { files: PluginFiles; limits: EngineLimits },
  config: MessageConfig,
  content: JsonRecord,
  templateData: JsonRecord | null = null,
) {
  const from = addressOf(config.from, "From");
  if (!from) throw new Error("Enter who the email is from.");
  const to = addressesOf(config.to, "To");
  if (to.length === 0) throw new Error("Enter at least one recipient.");
  const cc = addressesOf(config.cc, "Cc");
  const bcc = addressesOf(config.bcc, "Bcc");
  assertDistinct([to, cc, bcc]);
  const replyTo = addressOf(config.replyTo, "Reply to");
  const sendAt = sendAtOf(config.sendAt, Date.now());
  const categories = categoriesOf(config.categories);
  const groupId = groupIdOf(config.unsubscribeGroup);
  const customArgs = customArgsOf(config.customArgs);
  const attachments = await attachmentsOf(config.attachments, context.files, context.limits);
  const shared = {
    ...(cc.length > 0 ? { cc } : {}),
    ...(bcc.length > 0 ? { bcc } : {}),
    ...(templateData ? { dynamic_template_data: templateData } : {}),
  };
  const personalizations =
    config.sendTo === "separately"
      ? to.map((address) => ({ to: [address], ...shared }))
      : [{ to, ...shared }];
  const response = await send(context, "/mail/send", {
    method: "POST",
    json: {
      personalizations,
      from,
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...content,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(categories.length > 0 ? { categories } : {}),
      ...(sendAt ? { send_at: sendAt } : {}),
      ...(groupId ? { asm: { group_id: groupId } } : {}),
      ...(Object.keys(customArgs).length > 0 ? { custom_args: customArgs } : {}),
    },
  });
  return {
    accepted: true,
    messageId: response.headers["x-message-id"] ?? null,
    from,
    to,
    emailCount: personalizations.length,
    templateId: stringOf(content.template_id),
    scheduledFor: sendAt ? isoOf(sendAt) : null,
  };
}

function savedKeyOf(state: JsonValue | undefined) {
  return isRecord(state) ? stringOf(state.publicKey) : null;
}

export const sendgridPlugin = definePlugin({
  id: "sendgrid",
  name: "SendGrid",
  description:
    "Send email and dynamic templates, manage marketing contacts and lists, and start workflows when email is delivered, opened or bounces.",
  icon: "EnvelopeSimple",
  hosts: [globalHost, euHost],
  installs: {
    key: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${keyOf(values)}` } }),
      label: "SendGrid account",
      description: "Send email and manage the contacts, lists and suppressions of one account.",
      setupGuide: "/plugins/sendgrid/#set-up",
      setup: sendgridSetup,
      fields: [
        { kind: "secret", name: "apiKey", label: "API key", placeholder: "SG.…" },
        {
          kind: "select",
          name: "region",
          label: "Region",
          optional: true,
          options: [
            { value: "global", label: "Global" },
            { value: "eu", label: "EU, for a subuser with EU data residency" },
          ],
        },
      ],
      test: async ({ values, http, signal }) => {
        if (values.region && !regions.includes(values.region as (typeof regions)[number])) {
          throw new Error("Region must be Global or EU.");
        }
        const { body } = await callSendgrid({ http, values, signal, path: "/scopes" });
        const scopes = isRecord(body) ? listOf(body.scopes) : [];
        return scopes.includes("mail.send")
          ? "Connected to SendGrid."
          : "Connected to SendGrid. This key cannot send email. Give it the Mail Send permission to use Send Email.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "SendGrid Event",
      description:
        "Start the workflow when an email is delivered, opened, clicked, bounces, is reported as spam or someone unsubscribes.",
      keyPrefix: "sendgrid_event",
      install: "key",
      docs: {
        result:
          "{ event, email, timestamp, id, messageId, categories, reason, status, response, bounceType, bounceClassification, url, userAgent, ip, isMachineOpen, unsubscribeGroupId, templateId, payload, count, events }. event is the SendGrid event: processed, dropped, delivered, deferred, bounce, open, click, spamreport, unsubscribe, group_unsubscribe or group_resubscribe. email is the recipient. messageId starts with the messageId that Send Email returned. reason, status and response are set for bounces, drops and deferrals, and bounceType is bounce or blocked. url is the link of a click. isMachineOpen is true for an open made by a mail privacy feature and not by a person. payload is the event as SendGrid sent it, which is where the custom arguments of the email are. SendGrid sends events in batches, so one run can carry several: the fields at the top are those of the first event, count is how many there are, and events lists them all in the same form. Loop over events to handle each one. Runs only while the workflow is published and on. Turning the workflow on adds a signed Event Webhook to the SendGrid account and turning it off removes it. Every request is checked against the webhook's verification key. SendGrid sends a batch again when a delivery fails, so use id to skip repeats.",
      },
      output: eventOutput,
      sample: sendgridSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
        category: z.json().default(""),
        webhook: z.enum(webhookModes).default("auto"),
        verificationKey: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "all", label: "Every event" },
            { value: "delivered", label: "Delivered" },
            { value: "bounce", label: "Bounced" },
            { value: "open", label: "Opened" },
            { value: "click", label: "Link clicked" },
            { value: "spamreport", label: "Reported as spam" },
            { value: "unsubscribe", label: "Unsubscribed" },
            { value: "dropped", label: "Dropped" },
            { value: "deferred", label: "Deferred" },
            { value: "processed", label: "Processed" },
            { value: "problems", label: "Bounced, dropped or reported as spam" },
            { value: "engagement", label: "Opened or clicked" },
            { value: "custom", label: "A list of events" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event names",
          rows: 3,
          placeholder: "delivered\nbounce\ngroup_unsubscribe",
          help: "One SendGrid event per line: processed, dropped, delivered, deferred, bounce, open, click, spamreport, unsubscribe, group_unsubscribe or group_resubscribe.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "text",
          name: "category",
          label: "Only this category",
          placeholder: "welcome",
          help: "Optional. Run only for emails sent with this category. Separate several with commas to run for any of them.",
        },
        {
          kind: "select",
          name: "webhook",
          label: "Webhook",
          options: [
            { value: "auto", label: "ChainOS adds it to SendGrid" },
            { value: "manual", label: "I add it in SendGrid myself" },
          ],
          help: "Adding it yourself is for accounts that already use every Event Webhook their plan allows, or for keys without the Event Notification permission.",
        },
        {
          kind: "text",
          name: "verificationKey",
          label: "Verification key",
          placeholder: "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE…",
          help: "In SendGrid, open Settings, Mail Settings, Event Webhooks, edit the webhook, turn on Signature Verification and copy the Verification Key.",
          showWhen: { field: "webhook", equals: ["manual"] },
        },
      ],
      validate: (config) => {
        if (config.events === "custom" && isBlank(config.customEvents)) {
          return "Enter at least one event.";
        }
        return config.webhook === "manual" && isBlank(config.verificationKey)
          ? "Enter the verification key of the webhook."
          : null;
      },
      method: () => "POST",
      parse: async ({ request, config, state }) => {
        const isManual = config.webhook === "manual";
        const key = isManual ? verificationKeyOf(config.verificationKey) : savedKeyOf(state);
        if (!key) {
          return answerOf(401, {
            error: isManual
              ? "The trigger has no verification key."
              : "The webhook is not set up yet. Turn the workflow off and on again.",
          });
        }
        const rejection = await rejectionOf(request, key);
        if (rejection) return answerOf(401, { error: rejection });
        const wanted = wantedOf(
          request.body,
          wantedEventsOf(config.events, config.customEvents),
          config.category,
        );
        if (wanted.length === 0) return answerOf(200, { skipped: true });
        return { payload: eventPayloadOf(wanted), dedupeKey: dedupeKeyOf(wanted) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const events = wantedEventsOf(config.events, config.customEvents);
        if (config.webhook === "manual") return;
        const call = { http, installed, signal };
        const created = await send(call, "/user/webhooks/event/settings", {
          method: "POST",
          json: {
            url: webhookUrl,
            enabled: true,
            friendly_name: webhookName,
            ...webhookSettingsOf(events),
          },
        });
        const webhookId = isRecord(created.body) ? stringOf(created.body.id) : null;
        if (!webhookId) throw new Error("SendGrid did not return the ID of the new webhook.");
        try {
          const signed = await send(call, `/user/webhooks/event/settings/signed/${webhookId}`, {
            method: "PATCH",
            json: { enabled: true },
          });
          const publicKey = isRecord(signed.body) ? stringOf(signed.body.public_key) : null;
          if (!publicKey) throw new Error("SendGrid did not return a verification key.");
          return { webhookId, publicKey };
        } catch (error) {
          await send(call, `/user/webhooks/event/settings/${webhookId}`, {
            method: "DELETE",
            allowMissing: true,
          }).catch(() => null);
          throw error;
        }
      },
      disable: async ({ installed, http, signal, state }) => {
        const webhookId = isRecord(state) ? stringOf(state.webhookId) : null;
        if (!webhookId) return;
        await send({ http, installed, signal }, `/user/webhooks/event/settings/${webhookId}`, {
          method: "DELETE",
          allowMissing: true,
        });
      },
    },
  },
  actions: {
    send_email: {
      label: "Send Email",
      description: "Send an email as HTML, plain text or both, with attachments and a send time.",
      keyPrefix: "sendgrid_email",
      install: "key",
      docs: { result: sentDocs },
      output: sentOutput,
      sample: sendgridSamples.sent,
      config: z.object({
        ...messageConfig,
        subject: z.json().default(""),
        html: z.json().default(""),
        text: z.json().default(""),
      }),
      fields: [
        ...senderFields,
        { kind: "text", name: "subject", label: "Subject", placeholder: "Welcome to Acme" },
        {
          kind: "textarea",
          name: "html",
          label: "HTML",
          rows: 6,
          placeholder: "<p>Hi {{ trigger.body.name }},</p>",
          help: "The email as HTML. Fill in HTML, Plain text or both.",
        },
        {
          kind: "textarea",
          name: "text",
          label: "Plain text",
          rows: 4,
          help: "The email as plain text. Mail clients that do not show HTML use it.",
        },
        ...deliveryFields,
      ],
      validate: (config) => {
        const missing = requireFields(
          ["from", "who the email is from"],
          ["to", "at least one recipient"],
          ["subject", "a subject"],
        )(config);
        if (missing) return missing;
        return isBlank(config.html) && isBlank(config.text) ? "Enter the HTML or the text." : null;
      },
      run: async ({ config, http, installed, signal, files, limits }) => {
        const subject = requiredText(config.subject, "a subject");
        const text = optionalText(config.text);
        const html = optionalText(config.html);
        if (!text && !html) throw new Error("Enter the HTML or the text.");
        const content = [
          ...(text ? [{ type: "text/plain", value: text }] : []),
          ...(html ? [{ type: "text/html", value: html }] : []),
        ];
        const output = await sendMessage({ http, installed, signal, files, limits }, config, {
          subject,
          content,
        });
        return { output };
      },
    },
    send_template: {
      label: "Send Template",
      description: "Send a dynamic template, filled in with your data.",
      keyPrefix: "sendgrid_template_email",
      install: "key",
      docs: {
        result: `${sentDocs} The subject and the content come from the template, so a template without a subject sends an email without one.`,
      },
      output: sentOutput,
      sample: sendgridSamples.sentTemplate,
      config: z.object({
        ...messageConfig,
        template: z.json().default(""),
        data: z.json().default(""),
      }),
      fields: [
        ...senderFields,
        {
          kind: "text",
          name: "template",
          label: "Template",
          placeholder: "d-0123456789abcdef0123456789abcdef",
          help: "The ID of a dynamic template. It starts with d- and List Templates shows it.",
        },
        {
          kind: "code",
          language: "json",
          name: "data",
          label: "Template data",
          placeholder: '{ "name": "Ada", "orderUrl": "https://example.com/orders/1042" }',
          help: "Optional. The values for the template's {{handlebars}}.",
        },
        ...deliveryFields,
      ],
      validate: requireFields(
        ["from", "who the email is from"],
        ["to", "at least one recipient"],
        ["template", "a template ID"],
      ),
      run: async ({ config, http, installed, signal, files, limits }) => {
        const output = await sendMessage(
          { http, installed, signal, files, limits },
          config,
          { template_id: templateIdOf(config.template) },
          objectOf(config.data, "Template data") ?? {},
        );
        return { output };
      },
    },
    upsert_contact: {
      label: "Add or Update Contact",
      description: "Add a marketing contact, or update the one with that email address.",
      keyPrefix: "sendgrid_contact_saved",
      install: "key",
      docs: {
        result: `{ accepted, jobId, email, listIds }. ${jobDocs} listIds are the lists the contact is added to.`,
      },
      output: contactJobOutput,
      sample: sendgridSamples.contactJob,
      config: z.object({
        email: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        lists: z.json().default(""),
        phoneNumber: z.json().default(""),
        addressLine1: z.json().default(""),
        addressLine2: z.json().default(""),
        city: z.json().default(""),
        state: z.json().default(""),
        postalCode: z.json().default(""),
        country: z.json().default(""),
        customFields: z.json().default(""),
      }),
      fields: [
        { ...emailField, help: "The contact with this address is updated, or added when new." },
        { kind: "text", name: "firstName", label: "First name", placeholder: "Ada" },
        { kind: "text", name: "lastName", label: "Last name", placeholder: "Lovelace" },
        {
          kind: "text",
          name: "lists",
          label: "Add to lists",
          placeholder: "Newsletter",
          help: "Optional. The names or IDs of lists, separated by commas.",
        },
        { kind: "text", name: "phoneNumber", label: "Phone number", placeholder: "+442071234567" },
        { kind: "text", name: "addressLine1", label: "Address line 1" },
        { kind: "text", name: "addressLine2", label: "Address line 2" },
        { kind: "text", name: "city", label: "City" },
        { kind: "text", name: "state", label: "State, province or region" },
        { kind: "text", name: "postalCode", label: "Postal code" },
        { kind: "text", name: "country", label: "Country" },
        {
          kind: "code",
          language: "json",
          name: "customFields",
          label: "Custom fields",
          placeholder: '{ "plan": "pro", "signup_date": "2026-12-01" }',
          help: "Optional. Custom fields by name or ID. Create them in SendGrid first. Fields left out keep their value.",
        },
      ],
      validate: requireField("email", "an email address"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const email = emailOf(config.email, "an email address");
        const listIds = await listIdsOf(call, config.lists);
        const customFields = await customFieldsOf(call, config.customFields);
        const contact = {
          email,
          ...withoutBlank({
            first_name: optionalText(config.firstName),
            last_name: optionalText(config.lastName),
            phone_number: optionalText(config.phoneNumber),
            address_line_1: optionalText(config.addressLine1),
            address_line_2: optionalText(config.addressLine2),
            city: optionalText(config.city),
            state_province_region: optionalText(config.state),
            postal_code: optionalText(config.postalCode),
            country: optionalText(config.country),
          }),
          ...(customFields ? { custom_fields: customFields } : {}),
        };
        const { body } = await send(call, "/marketing/contacts", {
          method: "PUT",
          json: { ...(listIds.length > 0 ? { list_ids: listIds } : {}), contacts: [contact] },
        });
        return { output: { accepted: true, jobId: jobIdOf(body), email, listIds } };
      },
    },
    get_contact: {
      label: "Get Contact",
      description: "Read one marketing contact by email address or ID.",
      keyPrefix: "sendgrid_contact",
      install: "key",
      docs: {
        result: `{ found, contact }. found is false and contact is null when SendGrid has no such contact, so a Condition on found can branch. contact is ${contactDocs} A contact that was just added can take a few minutes to appear.`,
      },
      output: foundContactOutput,
      sample: sendgridSamples.foundContact,
      config: z.object({ contact: z.json().default("") }),
      fields: [contactField],
      validate: requireField("contact", "a contact"),
      run: async ({ config, http, installed, signal }) => {
        const contact = await contactOf({ http, installed, signal }, config.contact);
        return {
          output: { found: contact !== null, contact: contact ? shapeContact(contact) : null },
        };
      },
    },
    search_contacts: {
      label: "Search Contacts",
      description: "Find marketing contacts with a SendGrid query.",
      keyPrefix: "sendgrid_contacts",
      install: "key",
      docs: {
        result: `{ count, total, hasMore, items }. Each item is ${contactDocs} total is how many contacts match in SendGrid, and hasMore is true when that is more than were returned. SendGrid returns at most ${searchLimit} contacts for a search.`,
      },
      output: contactsOutput,
      sample: sendgridSamples.contacts,
      config: z.object({
        query: z.json().default(""),
        limit: z.json().default(String(searchLimit)),
      }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "Query",
          rows: 3,
          placeholder: "email LIKE '%@example.com' AND CONTAINS(list_ids, 'LIST_ID')",
          help: "A query in SendGrid's query language, SGQL. Text goes in single quotes, and a custom field is written by its name.",
        },
        {
          kind: "text",
          name: "limit",
          label: "Most results",
          help: `From 1 to ${searchLimit}. Default ${searchLimit}.`,
        },
      ],
      validate: requireField("query", "a query"),
      run: async ({ config, http, installed, signal }) => {
        const limit = limitOf(config.limit, searchLimit);
        if (limit > searchLimit) {
          throw new Error(`Most results must be a whole number from 1 to ${searchLimit}.`);
        }
        const { body } = await send({ http, installed, signal }, "/marketing/contacts/search", {
          method: "POST",
          json: { query: requiredText(config.query, "a query") },
        });
        const found = isRecord(body) ? listOf(body.result) : [];
        const items = found.slice(0, limit).map(shapeContact);
        const total = (isRecord(body) ? numberOf(body.contact_count) : null) ?? found.length;
        return {
          output: { count: items.length, total, hasMore: total > items.length, items },
        };
      },
    },
    delete_contact: {
      label: "Delete Contact",
      description: "Delete a marketing contact for good.",
      keyPrefix: "sendgrid_contact_deleted",
      install: "key",
      docs: { result: `{ deleted, jobId, id }. ${jobDocs}` },
      output: deletedContactOutput,
      sample: sendgridSamples.deletedContact,
      config: z.object({ contact: z.json().default("") }),
      fields: [contactField],
      validate: requireField("contact", "a contact"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const { id } = await knownContactOf(call, config.contact);
        const { body } = await send(call, "/marketing/contacts", {
          method: "DELETE",
          query: { ids: id },
        });
        return { output: { deleted: true, jobId: jobIdOf(body), id } };
      },
    },
    create_list: {
      label: "Create List",
      description: "Create a marketing contact list.",
      keyPrefix: "sendgrid_list_created",
      install: "key",
      docs: { result: listDocs },
      output: listOutput,
      sample: sendgridSamples.list,
      config: z.object({ name: z.json().default("") }),
      fields: [{ kind: "text", name: "name", label: "Name", placeholder: "Newsletter" }],
      validate: requireField("name", "a name"),
      run: async ({ config, http, installed, signal }) => {
        const { body } = await send({ http, installed, signal }, "/marketing/lists", {
          method: "POST",
          json: { name: requiredText(config.name, "a name") },
        });
        return { output: shapeList(body) };
      },
    },
    get_list: {
      label: "Get List",
      description: "Read one contact list and how many contacts are on it.",
      keyPrefix: "sendgrid_list",
      install: "key",
      docs: { result: listDocs },
      output: listOutput,
      sample: sendgridSamples.list,
      config: z.object({ list: z.json().default("") }),
      fields: [listField],
      validate: requireField("list", "a list"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const { body } = await send(call, `/marketing/lists/${await listIdOf(call, config.list)}`, {
          missing: "that list",
        });
        return { output: shapeList(body) };
      },
    },
    list_lists: {
      label: "List Lists",
      description: "List the contact lists of the account.",
      keyPrefix: "sendgrid_lists",
      install: "key",
      docs: {
        result: `{ count, hasMore, items }. Each item is ${listDocs} hasMore is true when SendGrid has more than the most results asked for.`,
      },
      output: listsOutput,
      sample: sendgridSamples.lists,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => {
        const result = await listAll(
          { http, installed, signal },
          "/marketing/lists",
          limitOf(config.limit, defaultLimit),
          listPageSize,
        );
        return { output: listOutputOf(result, shapeList) };
      },
    },
    delete_list: {
      label: "Delete List",
      description: "Delete a contact list, and its contacts too if you choose.",
      keyPrefix: "sendgrid_list_deleted",
      install: "key",
      docs: {
        result:
          "{ deleted, id, contactsDeleted }. contactsDeleted is true when the contacts on the list were deleted with it. Without it they stay in the account.",
      },
      output: deletedListOutput,
      sample: sendgridSamples.deletedList,
      config: z.object({
        list: z.json().default(""),
        deleteContacts: z.enum(choices).default("no"),
      }),
      fields: [
        listField,
        {
          kind: "select",
          name: "deleteContacts",
          label: "Delete its contacts too",
          options: [
            { value: "no", label: "No, keep the contacts" },
            { value: "yes", label: "Yes, delete them for good" },
          ],
        },
      ],
      validate: requireField("list", "a list"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const id = await listIdOf(call, config.list);
        const contactsDeleted = config.deleteContacts === "yes";
        await send(call, `/marketing/lists/${id}`, {
          method: "DELETE",
          query: { delete_contacts: String(contactsDeleted) },
          missing: "that list",
        });
        return { output: { deleted: true, id, contactsDeleted } };
      },
    },
    add_to_list: {
      label: "Add Contact to List",
      description: "Put a contact on a list. A new email address is added as a contact.",
      keyPrefix: "sendgrid_list_added",
      install: "key",
      docs: {
        result: `{ accepted, jobId, listId, contactId, email }. ${jobDocs} contactId is null when the contact was given by email address.`,
      },
      output: listMemberOutput,
      sample: sendgridSamples.listMember,
      config: z.object({ list: z.json().default(""), contact: z.json().default("") }),
      fields: [listField, contactField],
      validate: requireFields(["list", "a list"], ["contact", "a contact"]),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const listId = await listIdOf(call, config.list);
        const text = requiredText(config.contact, "a contact");
        const known = isEmail(text)
          ? { id: null, email: text.toLowerCase() }
          : await knownContactOf(call, text);
        if (!known.email) throw new Error("SendGrid did not return the email of that contact.");
        const { body } = await send(call, "/marketing/contacts", {
          method: "PUT",
          json: { list_ids: [listId], contacts: [{ email: known.email }] },
        });
        return {
          output: {
            accepted: true,
            jobId: jobIdOf(body),
            listId,
            contactId: known.id,
            email: known.email,
          },
        };
      },
    },
    remove_from_list: {
      label: "Remove Contact from List",
      description: "Take a contact off a list without deleting the contact.",
      keyPrefix: "sendgrid_list_removed",
      install: "key",
      docs: { result: `{ accepted, jobId, listId, contactId, email }. ${jobDocs}` },
      output: listMemberOutput,
      sample: sendgridSamples.listMember,
      config: z.object({ list: z.json().default(""), contact: z.json().default("") }),
      fields: [listField, contactField],
      validate: requireFields(["list", "a list"], ["contact", "a contact"]),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const listId = await listIdOf(call, config.list);
        const known = await knownContactOf(call, config.contact);
        const { body } = await send(call, `/marketing/lists/${listId}/contacts`, {
          method: "DELETE",
          query: { contact_ids: known.id },
          missing: "that list",
        });
        return {
          output: {
            accepted: true,
            jobId: jobIdOf(body),
            listId,
            contactId: known.id,
            email: known.email,
          },
        };
      },
    },
    check_suppressions: {
      label: "Check Suppressions",
      description: "Look up whether an address bounced, unsubscribed or reported spam.",
      keyPrefix: "sendgrid_suppressions",
      install: "key",
      docs: {
        result:
          "{ email, suppressed, reasons, bounce, block, spamReport, invalidEmail, globallyUnsubscribed, unsubscribedGroups }. suppressed is true when SendGrid holds back email to the address, and reasons says why: bounce, spam_report, invalid_email, global_unsubscribe or group_unsubscribe. A group unsubscribe only holds back email sent with that unsubscribe group. bounce, block, spamReport and invalidEmail are { reason, status, ip, createdAt }, or null when there is none. A block is reported but does not stop later emails. unsubscribedGroups lists the { id, name } of the unsubscribe groups the address opted out of.",
      },
      output: suppressionsOutput,
      sample: sendgridSamples.suppressions,
      config: z.object({ email: z.json().default("") }),
      fields: [emailField],
      validate: requireField("email", "an email address"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const email = emailOf(config.email, "an email address");
        const address = encodeURIComponent(email);
        const read = async (path: string) => {
          const { status, body } = await send(call, `${path}/${address}`, { allowMissing: true });
          return status === 404 ? null : body;
        };
        const [bounces, blocks, spamReports, invalidEmails, globalUnsubscribe, groups] =
          await Promise.all([
            read(suppressionPaths.bounces),
            read(suppressionPaths.blocks),
            read(suppressionPaths.spam_reports),
            read(suppressionPaths.invalid_emails),
            read(suppressionPaths.global),
            read("/asm/suppressions"),
          ]);
        return {
          output: shapeSuppressions(email, {
            bounces,
            blocks,
            spamReports,
            invalidEmails,
            globalUnsubscribe,
            groups,
          }),
        };
      },
    },
    remove_suppression: {
      label: "Remove Suppression",
      description: "Take an address off the bounce, block, spam report or unsubscribe lists.",
      keyPrefix: "sendgrid_suppression_removed",
      install: "key",
      docs: {
        result:
          "{ email, removed }. removed lists the suppression lists the address was taken off: bounces, blocks, spam_reports, invalid_emails or global. It is empty when the address was on none of them. Only remove a spam report or an unsubscribe when the person asked to get email again.",
      },
      output: removedSuppressionOutput,
      sample: sendgridSamples.removedSuppression,
      config: z.object({
        email: z.json().default(""),
        from: z.enum(suppressionLists).default("bounces"),
      }),
      fields: [
        emailField,
        {
          kind: "select",
          name: "from",
          label: "Remove from",
          options: [
            { value: "bounces", label: "Bounces" },
            { value: "blocks", label: "Blocks" },
            { value: "spam_reports", label: "Spam reports" },
            { value: "invalid_emails", label: "Invalid emails" },
            { value: "global", label: "Global unsubscribes" },
            { value: "all", label: "All of these" },
          ],
        },
      ],
      validate: requireField("email", "an email address"),
      run: async ({ config, http, installed, signal }) => {
        const call = { http, installed, signal };
        const email = emailOf(config.email, "an email address");
        const address = encodeURIComponent(email);
        const names =
          config.from === "all"
            ? (Object.keys(suppressionPaths) as (keyof typeof suppressionPaths)[])
            : [config.from];
        const removed: string[] = [];
        for (const name of names) {
          const { status } = await send(call, `${suppressionPaths[name]}/${address}`, {
            method: "DELETE",
            allowMissing: true,
          });
          if (status !== 404) removed.push(name);
        }
        return { output: { email, removed } };
      },
    },
    list_templates: {
      label: "List Templates",
      description: "List the dynamic templates of the account and their IDs.",
      keyPrefix: "sendgrid_templates",
      install: "key",
      docs: {
        result:
          "{ count, hasMore, items }. Each item is { id, name, subject, activeVersionId, versionCount, updatedAt }. id is what Send Template takes. subject is the subject of the active version, or null when the template has no active version.",
      },
      output: templatesOutput,
      sample: sendgridSamples.templates,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => {
        const result = await listAll(
          { http, installed, signal },
          "/templates",
          limitOf(config.limit, defaultLimit),
          templatePageSize,
          { generations: "dynamic" },
        );
        return { output: listOutputOf(result, shapeTemplate) };
      },
    },
  },
});
