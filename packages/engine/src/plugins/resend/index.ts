import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { apiKeyOf } from "./api.ts";
import {
  apiHost,
  callResend,
  failureOf,
  isRecord,
  isRestrictedKey,
  listAll,
  listOf,
  maxListResults,
  requestResend,
  stringOf,
} from "./api.ts";
import {
  attachmentsOf,
  batchOf,
  emailBodyOf,
  idempotencyKeyOf,
  isBlank,
  limitOf,
  maxBatchEmails,
  maxRecipients,
  objectOf,
  optionalText,
  pathIdOf,
  requiredText,
  withoutEmpty,
} from "./input.ts";
import {
  batchOutput,
  contactOutput,
  contactRefOutput,
  contactsOutput,
  domainOutput,
  domainsOutput,
  emailChangeOutput,
  emailOutput,
  emailsOutput,
  eventOutput,
  membershipOutput,
  segmentDeletedOutput,
  segmentOutput,
  segmentsOutput,
  sentOutput,
} from "./outputs.ts";
import { resendSamples } from "./samples.ts";
import { resendSetup, resendWebhookSetup } from "./setup.ts";
import { shapeContact, shapeDomain, shapeEmail, shapeSegment } from "./shape.ts";
import {
  eventPatternsOf,
  eventPayloadOf,
  eventPresets,
  eventTypeOf,
  isWanted,
  rejectionOf,
  signingKeyOf,
} from "./webhook.ts";

type Call = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

type Request = {
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  json?: JsonValue;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  missing?: string;
};

const defaultLimit = 100;

const choices = ["no", "yes"] as const;

const changes = ["keep", "yes", "no"] as const;

const limitConfig = z.json().default(String(defaultLimit));

const emailConfig = {
  from: z.json().default(""),
  to: z.json().default(""),
  subject: z.json().default(""),
  html: z.json().default(""),
  text: z.json().default(""),
  cc: z.json().default(""),
  bcc: z.json().default(""),
  replyTo: z.json().default(""),
  scheduledAt: z.json().default(""),
  attachments: z.json().default(""),
  tags: z.json().default(""),
  headers: z.json().default(""),
  templateId: z.json().default(""),
  templateVariables: z.json().default(""),
  idempotencyKey: z.json().default(""),
};

const fromField: FieldSpec = {
  kind: "text",
  name: "from",
  label: "From",
  placeholder: "Acme <hello@example.com>",
  help: "An address on a domain that is verified in Resend, with a name in front if you like.",
};

const scheduledAtField: FieldSpec = {
  kind: "text",
  name: "scheduledAt",
  label: "Send at",
  placeholder: "in 1 hour",
  help: "Optional. When to send it, in plain words such as in 1 hour or tomorrow at 9am, or as a time like 2026-08-05T11:52:01Z. Empty sends it now.",
};

const idempotencyField: FieldSpec = {
  kind: "text",
  name: "idempotencyKey",
  label: "Idempotency key",
  placeholder: "welcome-{{ trigger.body.userId }}",
  help: "Optional. Resend sends only once for the same key within 24 hours, so a run that is repeated does not send twice.",
};

const emailIdField: FieldSpec = {
  kind: "text",
  name: "emailId",
  label: "Email ID",
  placeholder: "{{ nodes.resend_email_1.id }}",
  help: "The ID of the email, as returned by Send Email or the trigger.",
};

const contactField: FieldSpec = {
  kind: "text",
  name: "contact",
  label: "Contact",
  placeholder: "ada@example.com",
  help: "The email address of the contact, or its ID.",
};

const segmentField: FieldSpec = {
  kind: "text",
  name: "segmentId",
  label: "Segment ID",
  placeholder: "78261eea-8f8b-4381-83c6-79fa7120f1cf",
  help: "The ID of the segment. List Segments shows the IDs.",
};

const nameFields: FieldSpec[] = [
  { kind: "text", name: "firstName", label: "First name", help: "Optional." },
  { kind: "text", name: "lastName", label: "Last name", help: "Optional." },
];

const propertiesField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "properties",
  label: "Properties",
  help: 'Optional. Custom properties as a JSON object, such as { "company_name": "Acme" }. Each property must exist in Resend first.',
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Resend has more than the most results asked for. Times are ISO dates.";

const emailDocs =
  "{ id, messageId, from, to, cc, bcc, replyTo, subject, html, text, lastEvent, scheduledAt, createdAt, tags }. to, cc, bcc and replyTo are lists of addresses. lastEvent is the latest state, such as sent, delivered, bounced, opened, clicked or scheduled. tags is an object of tag names and values.";

const contactDocs =
  "{ id, email, firstName, lastName, unsubscribed, createdAt, properties }. properties is an object of the contact's custom property names and values.";

const segmentDocs = "{ id, name, createdAt }.";

const domainDocs =
  "{ id, name, status, isVerified, region, canSend, canReceive, openTracking, clickTracking, createdAt, records }. status is verified, partially_verified, partially_failed, pending, not_started or failed.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireField(field: string, label: string) {
  return (config: Record<string, JsonValue>) => (isBlank(config[field]) ? `Enter ${label}.` : null);
}

function requireMembership(config: Record<string, JsonValue>) {
  return (
    requireField("contact", "a contact")(config) ??
    requireField("segmentId", "a segment ID")(config)
  );
}

function send(call: Call, path: string, request: Request = {}) {
  return callResend({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    missing: request.missing,
    request: {
      method: request.method,
      json: request.json,
      query: request.query,
      headers: request.headers,
    },
  });
}

async function list(
  call: Call,
  path: string,
  max: number,
  shape: (item: JsonValue) => JsonValue,
  request: Request = {},
) {
  const result = await listAll({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    path,
    max,
    missing: request.missing,
    request: { query: request.query },
  });
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

function idOf(body: JsonValue) {
  return isRecord(body) ? stringOf(body.id) : null;
}

function idempotencyHeadersOf(value: JsonValue) {
  const key = idempotencyKeyOf(value);
  return key ? { "Idempotency-Key": key } : undefined;
}

function contactPathOf(value: JsonValue) {
  return `/contacts/${pathIdOf(value, "a contact")}`;
}

function segmentPathOf(value: JsonValue) {
  return `/segments/${pathIdOf(value, "a segment ID")}`;
}

function membershipPathOf(config: { contact: JsonValue; segmentId: JsonValue }) {
  return `${contactPathOf(config.contact)}${segmentPathOf(config.segmentId)}`;
}

function segmentIdsOf(value: JsonValue) {
  const parts = Array.isArray(value)
    ? value.map((item) => optionalText(item) ?? "")
    : (optionalText(value) ?? "").split(/[\n,]/);
  return [...new Set(parts.map((part) => part.trim()).filter(Boolean))];
}

export const resendPlugin = definePlugin({
  id: "resend",
  name: "Resend",
  description:
    "Send emails, manage contacts and segments, and react to deliveries, bounces, opens and clicks.",
  icon: "EnvelopeSimple",
  hosts: [apiHost],
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${apiKeyOf(values)}` } }),
      label: "Resend API key",
      description: "Send emails and manage the contacts, segments and domains of one Resend team.",
      setupGuide: "/plugins/resend/#set-up-an-api-key",
      setup: resendSetup,
      fields: [{ kind: "secret", name: "apiKey", label: "API key", placeholder: "re_..." }],
      test: async ({ values, http, signal }) => {
        const response = await requestResend({
          http,
          values,
          signal,
          path: "/domains",
          request: { query: { limit: "100" } },
        });
        if (isRestrictedKey(response)) {
          return "Connected with a key that can only send emails. The other nodes need a key with Full access.";
        }
        if (response.status >= 400) throw new Error(failureOf(response, {}));
        const domains = isRecord(response.body) ? listOf(response.body.data) : [];
        const verified = domains.filter(
          (domain) => isRecord(domain) && domain.status === "verified",
        ).length;
        if (domains.length === 0) {
          return "Connected to Resend. No domain is added yet, so emails can only go from onboarding@resend.dev to your own address.";
        }
        return `Connected to Resend with ${verified} verified ${verified === 1 ? "domain" : "domains"} of ${domains.length}.`;
      },
    },
    webhook: {
      label: "Resend webhook",
      description:
        "Lets the Resend Event trigger receive events from Resend, such as deliveries and bounces.",
      setupGuide: "/plugins/resend/#set-up-a-webhook",
      setup: resendWebhookSetup,
      fields: [
        {
          kind: "secret",
          name: "signingSecret",
          label: "Signing secret",
          placeholder: "whsec_...",
        },
      ],
      test: async ({ values }) => {
        signingKeyOf(values);
        return "The signing secret has the right format. It is checked for real when the first event arrives.";
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Resend Event",
      description:
        "Start the workflow when an email is sent, delivered, bounced, opened or clicked, or marked as spam.",
      keyPrefix: "resend_event",
      install: "webhook",
      docs: {
        result:
          "{ type, id, createdAt, email, bounce, click, reason, contact, domain, event }. type is the event name, such as email.sent, email.delivered, email.bounced, email.complained, email.opened or email.clicked. email is { id, messageId, from, to, subject, createdAt, broadcastId, templateId, tags } and is null for contact and domain events. bounce is { type, subType, message, diagnosticCode } for email.bounced, and click is { link, clickedAt, ipAddress, userAgent } for email.clicked. Both are null otherwise. reason says why an email failed or was suppressed. contact and domain are set for their own events. event is the full Resend payload. Runs only while the workflow is published and on. Resend sends an event again when a delivery fails and can send it out of order, so use id to skip repeats. An email with several recipients gets its own events for each of them. Opens and clicks are only sent when tracking is turned on for the domain.",
      },
      output: eventOutput,
      sample: resendSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          help: "Resend only sends the events ticked on the webhook, so tick them there too. Events the webhook sends but this list leaves out are ignored.",
          options: [
            { value: "all", label: "Every event" },
            { value: "sent", label: "Email sent" },
            { value: "delivered", label: "Email delivered" },
            { value: "delivery_delayed", label: "Email delivery delayed" },
            { value: "bounced", label: "Email bounced" },
            { value: "complained", label: "Email marked as spam" },
            { value: "opened", label: "Email opened" },
            { value: "clicked", label: "Email link clicked" },
            { value: "failed", label: "Email failed to send" },
            { value: "received", label: "Email received" },
            { value: "emails", label: "Any email event" },
            { value: "contacts", label: "Contact events" },
            { value: "domains", label: "Domain events" },
            { value: "custom", label: "A list of event types" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "email.bounced\nemail.complained\ncontact.*",
          help: "One Resend event type per line. End with .* to take every event of one kind.",
          showWhen: { field: "events", equals: ["custom"] },
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event type."
          : null,
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const rejection = await rejectionOf(request, installed);
        if (rejection) return answerOf(401, { error: rejection });
        const patterns = eventPatternsOf(config.events, config.customEvents);
        if (!isWanted(eventTypeOf(request.body), patterns)) {
          return answerOf(200, { skipped: true });
        }
        return { payload: eventPayloadOf(request.body, request.headers["svix-id"]) };
      },
    },
  },
  actions: {
    send_email: {
      label: "Send Email",
      description: "Send an email now or later, with attachments, tags and a reply-to address.",
      keyPrefix: "resend_email",
      install: "api_key",
      docs: {
        result:
          "{ id }. id is the ID of the email in Resend. Pass it to Get Email, Reschedule Email or Cancel Email, and match it against email.id of the Resend Event trigger. Resend accepts the email and delivers it afterwards, so a bounce shows up in the trigger and not here.",
      },
      output: sentOutput,
      sample: resendSamples.sent,
      config: z.object(emailConfig),
      fields: [
        fromField,
        {
          kind: "text",
          name: "to",
          label: "To",
          placeholder: "ada@example.com, Grace Hopper <grace@example.com>",
          help: `One or more addresses, separated by commas. At most ${maxRecipients}.`,
        },
        { kind: "text", name: "subject", label: "Subject" },
        {
          kind: "textarea",
          name: "html",
          label: "HTML",
          rows: 8,
          placeholder: "<p>Hi {{ trigger.body.name }}, thanks for your order.</p>",
          help: "The message as HTML. Fill in this, Plain text or both.",
        },
        {
          kind: "textarea",
          name: "text",
          label: "Plain text",
          rows: 4,
          help: "Optional. The message for mail apps that do not show HTML. When empty, Resend writes it from the HTML.",
        },
        { kind: "text", name: "cc", label: "Cc", help: "Optional." },
        { kind: "text", name: "bcc", label: "Bcc", help: "Optional." },
        {
          kind: "text",
          name: "replyTo",
          label: "Reply-To",
          placeholder: "support@example.com",
          help: "Optional. Where replies go, when not to the From address.",
        },
        scheduledAtField,
        {
          kind: "text",
          name: "attachments",
          label: "Attachments",
          placeholder: "{{ nodes.drive_download_1.file }}",
          help: "Optional. A file from another node, a link to a file, or a list of them. Resend takes up to 40 MB in one email.",
        },
        {
          kind: "textarea",
          name: "tags",
          label: "Tags",
          rows: 2,
          placeholder: "category=welcome\nuser_id=1234",
          help: "Optional. One name=value per line, to tell emails apart in Resend and in the trigger. Only letters, digits, underscores and dashes.",
        },
        {
          kind: "code",
          language: "json",
          name: "headers",
          label: "Headers",
          help: 'Optional. Extra email headers as a JSON object, such as { "List-Unsubscribe": "<https://example.com/unsubscribe>" }.',
        },
        {
          kind: "text",
          name: "templateId",
          label: "Template",
          help: "Optional. The ID or alias of a published Resend template to send in place of HTML and Plain text. Subject is then optional.",
        },
        {
          kind: "code",
          language: "json",
          name: "templateVariables",
          label: "Template variables",
          help: 'Optional. The values for the template as a JSON object, such as { "NAME": "Ada" }.',
        },
        idempotencyField,
      ],
      validate: (config) =>
        requireField("from", "a From address")(config) ??
        requireField("to", "at least one To address")(config),
      run: async ({ config, http, installed, signal, files, limits }) => {
        const attachments = await attachmentsOf(config.attachments, files, limits);
        const body = emailBodyOf(config, "the email");
        const sent = await send({ http, installed, signal }, "/emails", {
          method: "POST",
          json: { ...body, ...(attachments.length > 0 ? { attachments } : {}) },
          headers: idempotencyHeadersOf(config.idempotencyKey),
        });
        return { output: { id: idOf(sent) } };
      },
    },
    send_batch_emails: {
      label: "Send Batch Emails",
      description: `Send up to ${maxBatchEmails} different emails in one request.`,
      keyPrefix: "resend_batch",
      install: "api_key",
      docs: {
        result: `{ count, ids }. ids are the IDs of the emails in the order they were given. Emails takes a JSON list of up to ${maxBatchEmails} emails, each with to, subject and html or text, and optionally from, cc, bcc, replyTo, scheduledAt, tags, headers, templateId and templateVariables. An email without from uses the From field. Attachments are not possible in a batch. Resend checks every email first and sends none of them when one is not valid.`,
      },
      output: batchOutput,
      sample: resendSamples.batch,
      config: z.object({
        from: z.json().default(""),
        emails: z.json().default(""),
        idempotencyKey: z.json().default(""),
      }),
      fields: [
        {
          ...fromField,
          help: "Optional. The From address for every email in the list that has none of its own.",
        },
        {
          kind: "code",
          language: "json",
          name: "emails",
          label: "Emails",
          help: `A JSON list of up to ${maxBatchEmails} emails, such as [{ "to": "ada@example.com", "subject": "Hi", "html": "<p>Hello</p>" }], or a list from another node.`,
        },
        idempotencyField,
      ],
      validate: requireField("emails", "the emails to send"),
      run: async ({ config, http, installed, signal }) => {
        const emails = batchOf(config.emails, config.from);
        const sent = await send({ http, installed, signal }, "/emails/batch", {
          method: "POST",
          json: emails,
          headers: idempotencyHeadersOf(config.idempotencyKey),
        });
        const ids = listOf(isRecord(sent) ? sent.data : null)
          .map(idOf)
          .filter((id): id is string => id !== null);
        return { output: { count: ids.length, ids } };
      },
    },
    get_email: {
      label: "Get Email",
      description: "Read one sent email and see whether it was delivered, opened or bounced.",
      keyPrefix: "resend_email",
      install: "api_key",
      docs: { result: emailDocs },
      output: emailOutput,
      sample: resendSamples.email,
      config: z.object({ emailId: z.json().default("") }),
      fields: [emailIdField],
      validate: requireField("emailId", "an email ID"),
      run: async ({ config, http, installed, signal }) => {
        const email = await send(
          { http, installed, signal },
          `/emails/${pathIdOf(config.emailId, "an email ID")}`,
          { missing: "that email" },
        );
        return { output: shapeEmail(email) };
      },
    },
    list_emails: {
      label: "List Emails",
      description: "List the emails the team sent, newest first.",
      keyPrefix: "resend_emails",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item is ${emailDocs} html and text are null and tags is empty in a list. Use Get Email for them.`,
      },
      output: emailsOutput,
      sample: resendSamples.emails,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => ({
        output: await list(
          { http, installed, signal },
          "/emails",
          limitOf(config.limit, defaultLimit),
          shapeEmail,
        ),
      }),
    },
    reschedule_email: {
      label: "Reschedule Email",
      description: "Change when a scheduled email goes out.",
      keyPrefix: "resend_email",
      install: "api_key",
      docs: {
        result:
          "{ id, scheduledAt }. scheduledAt is the new time as it was entered. Only an email that is still scheduled can be moved.",
      },
      output: emailChangeOutput,
      sample: resendSamples.rescheduled,
      config: z.object({ emailId: z.json().default(""), scheduledAt: z.json().default("") }),
      fields: [
        emailIdField,
        {
          ...scheduledAtField,
          help: "When to send it, in plain words such as in 1 hour or tomorrow at 9am, or as a time like 2026-08-05T11:52:01Z.",
        },
      ],
      validate: (config) =>
        requireField("emailId", "an email ID")(config) ??
        requireField("scheduledAt", "when to send the email")(config),
      run: async ({ config, http, installed, signal }) => {
        const scheduledAt = requiredText(config.scheduledAt, "when to send the email");
        const changed = await send(
          { http, installed, signal },
          `/emails/${pathIdOf(config.emailId, "an email ID")}`,
          { method: "PATCH", json: { scheduled_at: scheduledAt }, missing: "that email" },
        );
        return { output: { id: idOf(changed), scheduledAt } };
      },
    },
    cancel_email: {
      label: "Cancel Email",
      description: "Stop a scheduled email before it goes out.",
      keyPrefix: "resend_email",
      install: "api_key",
      docs: {
        result: "{ id, canceled }. Only an email that is still scheduled can be canceled.",
      },
      output: emailChangeOutput,
      sample: resendSamples.canceled,
      config: z.object({ emailId: z.json().default("") }),
      fields: [emailIdField],
      validate: requireField("emailId", "an email ID"),
      run: async ({ config, http, installed, signal }) => {
        const canceled = await send(
          { http, installed, signal },
          `/emails/${pathIdOf(config.emailId, "an email ID")}/cancel`,
          { method: "POST", missing: "that email" },
        );
        return { output: { id: idOf(canceled), canceled: true } };
      },
    },
    create_contact: {
      label: "Create Contact",
      description: "Add a contact, and put it in segments if you like.",
      keyPrefix: "resend_contact",
      install: "api_key",
      docs: {
        result:
          "{ id }. id is the ID of the new contact. Use Update Contact to change one that already exists.",
      },
      output: contactRefOutput,
      sample: resendSamples.contactRef,
      config: z.object({
        email: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        unsubscribed: z.enum(choices).default("no"),
        segments: z.json().default(""),
        properties: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "email",
          label: "Email address",
          placeholder: "{{ trigger.body.email }}",
        },
        ...nameFields,
        {
          kind: "select",
          name: "unsubscribed",
          label: "Unsubscribed",
          help: "An unsubscribed contact gets no broadcasts.",
          options: [
            { value: "no", label: "No" },
            { value: "yes", label: "Yes" },
          ],
        },
        {
          kind: "text",
          name: "segments",
          label: "Segments",
          placeholder: "78261eea-8f8b-4381-83c6-79fa7120f1cf",
          help: "Optional. The IDs of the segments to add the contact to, separated by commas.",
        },
        propertiesField,
      ],
      validate: requireField("email", "an email address"),
      run: async ({ config, http, installed, signal }) => {
        const segments = segmentIdsOf(config.segments).map((id) => ({ id }));
        const properties = objectOf(config.properties, "Properties");
        const created = await send({ http, installed, signal }, "/contacts", {
          method: "POST",
          json: {
            email: requiredText(config.email, "an email address"),
            unsubscribed: config.unsubscribed === "yes",
            ...withoutEmpty({
              first_name: optionalText(config.firstName),
              last_name: optionalText(config.lastName),
              properties,
            }),
            ...(segments.length > 0 ? { segments } : {}),
          },
        });
        return { output: { id: idOf(created) } };
      },
    },
    get_contact: {
      label: "Get Contact",
      description: "Look up a contact by email address or ID.",
      keyPrefix: "resend_contact",
      install: "api_key",
      docs: { result: contactDocs },
      output: contactOutput,
      sample: resendSamples.contact,
      config: z.object({ contact: z.json().default("") }),
      fields: [contactField],
      validate: requireField("contact", "a contact"),
      run: async ({ config, http, installed, signal }) => {
        const contact = await send({ http, installed, signal }, contactPathOf(config.contact), {
          missing: "that contact",
        });
        return { output: shapeContact(contact) };
      },
    },
    update_contact: {
      label: "Update Contact",
      description: "Change a contact's name or properties, or unsubscribe it.",
      keyPrefix: "resend_contact",
      install: "api_key",
      docs: {
        result:
          "{ id }. Only the fields that are filled in change. In Properties, set a property to null to clear it.",
      },
      output: contactRefOutput,
      sample: resendSamples.contactRef,
      config: z.object({
        contact: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        unsubscribed: z.enum(changes).default("keep"),
        properties: z.json().default(""),
      }),
      fields: [
        contactField,
        ...nameFields,
        {
          kind: "select",
          name: "unsubscribed",
          label: "Unsubscribed",
          options: [
            { value: "keep", label: "Leave as it is" },
            { value: "yes", label: "Unsubscribe" },
            { value: "no", label: "Subscribe again" },
          ],
        },
        propertiesField,
      ],
      validate: requireField("contact", "a contact"),
      run: async ({ config, http, installed, signal }) => {
        const fields = withoutEmpty({
          first_name: optionalText(config.firstName),
          last_name: optionalText(config.lastName),
          unsubscribed: config.unsubscribed === "keep" ? null : config.unsubscribed === "yes",
          properties: objectOf(config.properties, "Properties"),
        });
        if (Object.keys(fields).length === 0) {
          throw new Error("Fill in at least one field to change.");
        }
        const updated = await send({ http, installed, signal }, contactPathOf(config.contact), {
          method: "PATCH",
          json: fields,
          missing: "that contact",
        });
        return { output: { id: idOf(updated) } };
      },
    },
    delete_contact: {
      label: "Delete Contact",
      description: "Remove a contact for good.",
      keyPrefix: "resend_contact",
      install: "api_key",
      docs: { result: "{ id, deleted }." },
      output: contactRefOutput,
      sample: resendSamples.contactDeleted,
      config: z.object({ contact: z.json().default("") }),
      fields: [contactField],
      validate: requireField("contact", "a contact"),
      run: async ({ config, http, installed, signal }) => {
        const deleted = await send({ http, installed, signal }, contactPathOf(config.contact), {
          method: "DELETE",
          missing: "that contact",
        });
        const id = isRecord(deleted) ? (stringOf(deleted.contact) ?? stringOf(deleted.id)) : null;
        return { output: { id, deleted: true } };
      },
    },
    list_contacts: {
      label: "List Contacts",
      description: "List every contact, or the contacts of one segment.",
      keyPrefix: "resend_contacts",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item is ${contactDocs} properties is empty in a list. Use Get Contact for them.`,
      },
      output: contactsOutput,
      sample: resendSamples.contacts,
      config: z.object({ segmentId: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          ...segmentField,
          label: "Only in segment",
          help: "Optional. The ID of a segment, to list only its contacts.",
        },
        limitField,
      ],
      run: async ({ config, http, installed, signal }) => {
        const segmentId = optionalText(config.segmentId);
        return {
          output: await list(
            { http, installed, signal },
            "/contacts",
            limitOf(config.limit, defaultLimit),
            shapeContact,
            { query: segmentId ? { segment_id: segmentId } : {}, missing: "that segment" },
          ),
        };
      },
    },
    add_contact_to_segment: {
      label: "Add Contact to Segment",
      description: "Put an existing contact in a segment.",
      keyPrefix: "resend_segment_contact",
      install: "api_key",
      docs: { result: "{ contact, segmentId, added }. contact is the contact as it was given." },
      output: membershipOutput,
      sample: resendSamples.added,
      config: z.object({ contact: z.json().default(""), segmentId: z.json().default("") }),
      fields: [contactField, segmentField],
      validate: requireMembership,
      run: async ({ config, http, installed, signal }) => {
        await send({ http, installed, signal }, membershipPathOf(config), {
          method: "POST",
          missing: "that contact or segment",
        });
        return {
          output: {
            contact: requiredText(config.contact, "a contact"),
            segmentId: requiredText(config.segmentId, "a segment ID"),
            added: true,
          },
        };
      },
    },
    remove_contact_from_segment: {
      label: "Remove Contact from Segment",
      description: "Take a contact out of a segment without deleting it.",
      keyPrefix: "resend_segment_contact",
      install: "api_key",
      docs: { result: "{ contact, segmentId, removed }. contact is the contact as it was given." },
      output: membershipOutput,
      sample: resendSamples.removed,
      config: z.object({ contact: z.json().default(""), segmentId: z.json().default("") }),
      fields: [contactField, segmentField],
      validate: requireMembership,
      run: async ({ config, http, installed, signal }) => {
        await send({ http, installed, signal }, membershipPathOf(config), {
          method: "DELETE",
          missing: "that contact or segment",
        });
        return {
          output: {
            contact: requiredText(config.contact, "a contact"),
            segmentId: requiredText(config.segmentId, "a segment ID"),
            removed: true,
          },
        };
      },
    },
    create_segment: {
      label: "Create Segment",
      description: "Add a segment, which Resend used to call an audience, to group contacts in.",
      keyPrefix: "resend_segment",
      install: "api_key",
      docs: { result: `${segmentDocs} createdAt is null for a segment that was just created.` },
      output: segmentOutput,
      sample: resendSamples.segment,
      config: z.object({ name: z.json().default("") }),
      fields: [{ kind: "text", name: "name", label: "Name", placeholder: "Registered Users" }],
      validate: requireField("name", "a name"),
      run: async ({ config, http, installed, signal }) => {
        const name = requiredText(config.name, "a name");
        const created = await send({ http, installed, signal }, "/segments", {
          method: "POST",
          json: { name },
        });
        return { output: { ...shapeSegment(created), name } };
      },
    },
    get_segment: {
      label: "Get Segment",
      description: "Look up a segment by its ID.",
      keyPrefix: "resend_segment",
      install: "api_key",
      docs: { result: segmentDocs },
      output: segmentOutput,
      sample: resendSamples.segment,
      config: z.object({ segmentId: z.json().default("") }),
      fields: [segmentField],
      validate: requireField("segmentId", "a segment ID"),
      run: async ({ config, http, installed, signal }) => {
        const segment = await send({ http, installed, signal }, segmentPathOf(config.segmentId), {
          missing: "that segment",
        });
        return { output: shapeSegment(segment) };
      },
    },
    list_segments: {
      label: "List Segments",
      description: "List the segments of the team, with their IDs.",
      keyPrefix: "resend_segments",
      install: "api_key",
      docs: { result: `${listDocs} Each item is ${segmentDocs}` },
      output: segmentsOutput,
      sample: resendSamples.segments,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => ({
        output: await list(
          { http, installed, signal },
          "/segments",
          limitOf(config.limit, defaultLimit),
          shapeSegment,
        ),
      }),
    },
    delete_segment: {
      label: "Delete Segment",
      description: "Remove a segment. Its contacts stay.",
      keyPrefix: "resend_segment",
      install: "api_key",
      docs: { result: "{ id, deleted }." },
      output: segmentDeletedOutput,
      sample: resendSamples.segmentDeleted,
      config: z.object({ segmentId: z.json().default("") }),
      fields: [segmentField],
      validate: requireField("segmentId", "a segment ID"),
      run: async ({ config, http, installed, signal }) => {
        const deleted = await send({ http, installed, signal }, segmentPathOf(config.segmentId), {
          method: "DELETE",
          missing: "that segment",
        });
        return { output: { id: idOf(deleted), deleted: true } };
      },
    },
    list_domains: {
      label: "List Domains",
      description: "List the sending domains of the team and whether each is verified.",
      keyPrefix: "resend_domains",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item is ${domainDocs} records is empty in a list. Use Get Domain for the DNS records.`,
      },
      output: domainsOutput,
      sample: resendSamples.domains,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, http, installed, signal }) => ({
        output: await list(
          { http, installed, signal },
          "/domains",
          limitOf(config.limit, defaultLimit),
          shapeDomain,
        ),
      }),
    },
    get_domain: {
      label: "Get Domain",
      description: "Read one domain with its DNS records and their status.",
      keyPrefix: "resend_domain",
      install: "api_key",
      docs: {
        result: `${domainDocs} records is a list of { record, name, type, value, ttl, status, priority }.`,
      },
      output: domainOutput,
      sample: resendSamples.domain,
      config: z.object({ domainId: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "domainId",
          label: "Domain ID",
          placeholder: "d91cd9bd-1176-453e-8fc1-35364d380206",
          help: "The ID of the domain. List Domains shows the IDs.",
        },
      ],
      validate: requireField("domainId", "a domain ID"),
      run: async ({ config, http, installed, signal }) => {
        const domain = await send(
          { http, installed, signal },
          `/domains/${pathIdOf(config.domainId, "a domain ID")}`,
          { missing: "that domain" },
        );
        return { output: shapeDomain(domain) };
      },
    },
  },
});
