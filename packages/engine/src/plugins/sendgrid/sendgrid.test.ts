import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type {
  HttpFileResponse,
  InstallValues,
  PluginHttpRequest,
  WebhookParseResult,
} from "../contract.ts";
import { bytesOfFile, fileValueOf } from "../files.ts";
import type { FileValue } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { addressesOf, sendAtOf } from "./input.ts";
import { signatureHeader, timestampHeader } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  function next(input: PluginHttpRequest) {
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? {} };
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => next(input),
      downloadFile: async (input: PluginHttpRequest): Promise<HttpFileResponse> => ({
        ...next(input),
        file: null,
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const files = {
  bytes: async (file: FileValue) => {
    if (!("base64" in file)) throw new Error("The test only has inline files.");
    return bytesOfFile(file);
  },
};

const install: InstallValues = { apiKey: "SG.key" };

const base = "https://api.sendgrid.com/v3";

const listId = "ca8c0b3f-2f0f-4f0b-9b0e-6a4f4f1d2c3b";

const contactId = "3f2b1c9e-8a4d-4e5f-9b6a-1c2d3e4f5a6b";

const templateId = "d-0123456789abcdef0123456789abcdef";

const rawContact = {
  id: contactId,
  email: "ada@example.com",
  first_name: "Ada",
  last_name: "Lovelace",
  list_ids: [listId],
  custom_fields: { plan: "pro" },
  created_at: "2026-11-30T16:20:00Z",
  updated_at: "2026-12-01T09:30:00Z",
};

const lists: Reply = {
  body: {
    result: [
      { id: "11111111-2222-4333-8444-555555555555", name: "Customers", contact_count: 4 },
      { id: listId, name: "Newsletter", contact_count: 1280 },
    ],
    _metadata: {},
  },
};

const accepted: Reply = { status: 202, headers: { "x-message-id": "msg-1" }, body: "" };

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    files,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function webhookOf() {
  const definition = nodeOf("sendgrid.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

function base64Of(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes));
}

function derIntegerOf(bytes: Uint8Array) {
  let start = 0;
  while (start < bytes.length - 1 && bytes[start] === 0) start++;
  const trimmed = bytes.subarray(start);
  const padded = trimmed[0]! & 0x80 ? [0, ...trimmed] : [...trimmed];
  return [0x02, padded.length, ...padded];
}

async function keyPairOf() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return { privateKey: pair.privateKey, publicKey: base64Of(spki) };
}

async function signatureOf(privateKey: CryptoKey, timestamp: string, text: string) {
  const raw = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      new TextEncoder().encode(`${timestamp}${text}`),
    ),
  );
  const body = [...derIntegerOf(raw.subarray(0, 32)), ...derIntegerOf(raw.subarray(32))];
  return base64Of(new Uint8Array([0x30, body.length, ...body]));
}

const keys = await keyPairOf();

const timestamp = "1796117400";

async function deliver(
  body: JsonValue,
  config: Record<string, JsonValue> = {},
  options: { state?: JsonValue; privateKey?: CryptoKey; text?: string; unsigned?: boolean } = {},
): Promise<WebhookParseResult> {
  const { definition, webhook } = webhookOf();
  const text = JSON.stringify(body);
  const signature = await signatureOf(options.privateKey ?? keys.privateKey, timestamp, text);
  return webhook.parse({
    request: {
      method: "POST",
      headers: options.unsigned
        ? {}
        : { [signatureHeader]: signature, [timestampHeader]: timestamp },
      query: {},
      body,
      text: options.text ?? text,
    },
    config: definition.config.parse(config),
    installed: install,
    state:
      options.state === undefined
        ? { webhookId: "hook-1", publicKey: keys.publicKey }
        : options.state,
  });
}

function eventOf(event: string, extra: Record<string, JsonValue> = {}): JsonValue {
  return {
    email: "ada@example.com",
    timestamp: 1796117400,
    event,
    sg_event_id: `${event}-1`,
    sg_message_id: "msg-1.filter0001.16648.5515E0B88.0",
    category: ["welcome"],
    ...extra,
  };
}

function payloadOf(result: WebhookParseResult) {
  if (!("payload" in result)) throw new Error("The event was not accepted.");
  return result.payload as Record<string, JsonValue>;
}

function statusOf(result: WebhookParseResult) {
  return result.response?.status ?? null;
}

function jsonOf(request: PluginHttpRequest | undefined) {
  return request?.json as Record<string, JsonValue>;
}

describe("sendgrid plugin", () => {
  test("is registered with its hosts, install and nodes", () => {
    const plugin = plugins.find((item) => item.id === "sendgrid");
    expect(plugin?.hosts).toEqual(["api.sendgrid.com", "api.eu.sendgrid.com"]);
    expect(installOf("sendgrid", "key")).not.toBeNull();
    expect(nodeOf("sendgrid.event")?.isTrigger).toBe(true);
    expect(nodeOf("sendgrid.send_email")?.install?.name).toBe("key");
    const actions = [
      "send_email",
      "send_template",
      "upsert_contact",
      "get_contact",
      "search_contacts",
      "delete_contact",
      "create_list",
      "get_list",
      "list_lists",
      "delete_list",
      "add_to_list",
      "remove_from_list",
      "check_suppressions",
      "remove_suppression",
      "list_templates",
    ];
    for (const action of actions) expect(nodeOf(`sendgrid.${action}`)).not.toBeNull();
  });

  test("the install test reads the key's permissions and warns when it cannot send", async () => {
    const able = fakeHttp([{ body: { scopes: ["mail.send", "marketing.read"] } }]);
    const test = installOf("sendgrid", "key")?.test;
    expect(await test?.({ values: install, http: able.http, net: noNet })).toBe(
      "Connected to SendGrid.",
    );
    expect(able.requests[0]).toMatchObject({
      url: `${base}/scopes`,
      headers: { Authorization: "Bearer SG.key" },
    });
    const unable = fakeHttp([{ body: { scopes: ["marketing.read"] } }]);
    expect(await test?.({ values: install, http: unable.http, net: noNet })).toContain(
      "cannot send email",
    );
    const refused = fakeHttp([{ status: 401, body: { errors: [{ message: "unauthorized" }] } }]);
    await expect(test?.({ values: install, http: refused.http, net: noNet })).rejects.toThrow(
      "SendGrid did not accept the API key",
    );
  });

  test("an EU key calls the EU host", async () => {
    const { requests } = await runAction("sendgrid.list_lists", {}, [lists], {
      ...install,
      region: "eu",
    });
    expect(requests[0]?.url).toBe("https://api.eu.sendgrid.com/v3/marketing/lists");
  });

  test("addresses take names, lists and objects, and drop repeats", () => {
    expect(
      addressesOf('"Lovelace, Ada" <ada@example.com>, bob@example.com; ADA@example.com', "To"),
    ).toEqual([{ email: "ada@example.com", name: "Lovelace, Ada" }, { email: "bob@example.com" }]);
    expect(
      addressesOf([{ email: "ada@example.com", name: "Ada" }, "bob@example.com"], "To"),
    ).toEqual([{ email: "ada@example.com", name: "Ada" }, { email: "bob@example.com" }]);
    expect(() => addressesOf("not an address", "To")).toThrow("is not an email address");
  });

  test("a send time becomes Unix seconds and cannot be more than 72 hours away", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(sendAtOf("2026-12-02T09:00:00Z", now)).toBe(1796202000);
    expect(sendAtOf("1796202000", now)).toBe(1796202000);
    expect(sendAtOf("", now)).toBeNull();
    expect(() => sendAtOf("2026-12-10T09:00:00Z", now)).toThrow("at most 72 hours");
    expect(() => sendAtOf("soon", now)).toThrow("Send at is not a time");
  });

  test("Send Email sends text before HTML with everything that was filled in", async () => {
    const file = fileValueOf({
      name: "invoice.pdf",
      mimeType: "application/pdf",
      bytes: new TextEncoder().encode("pdf"),
    });
    const { output, requests } = await runAction(
      "sendgrid.send_email",
      {
        from: "Acme <hello@example.com>",
        to: "Ada Lovelace <ada@example.com>, bob@example.com",
        cc: "carol@example.com",
        bcc: "audit@example.com",
        replyTo: "support@example.com",
        subject: "Welcome",
        html: "<p>Hi</p>",
        text: "Hi",
        attachments: file as unknown as JsonValue,
        categories: "welcome, onboarding",
        unsubscribeGroup: "12345",
        customArgs: [{ key: "order_id", value: 1042 }],
      },
      [accepted],
    );
    expect(requests[0]).toMatchObject({ method: "POST", url: `${base}/mail/send` });
    expect(jsonOf(requests[0])).toEqual({
      personalizations: [
        {
          to: [{ email: "ada@example.com", name: "Ada Lovelace" }, { email: "bob@example.com" }],
          cc: [{ email: "carol@example.com" }],
          bcc: [{ email: "audit@example.com" }],
        },
      ],
      from: { email: "hello@example.com", name: "Acme" },
      reply_to: { email: "support@example.com" },
      subject: "Welcome",
      content: [
        { type: "text/plain", value: "Hi" },
        { type: "text/html", value: "<p>Hi</p>" },
      ],
      attachments: [
        {
          content: btoa("pdf"),
          filename: "invoice.pdf",
          type: "application/pdf",
          disposition: "attachment",
        },
      ],
      categories: ["welcome", "onboarding"],
      asm: { group_id: 12345 },
      custom_args: { order_id: "1042" },
    });
    expect(output).toEqual({
      accepted: true,
      messageId: "msg-1",
      from: { email: "hello@example.com", name: "Acme" },
      to: [{ email: "ada@example.com", name: "Ada Lovelace" }, { email: "bob@example.com" }],
      emailCount: 1,
      templateId: null,
      scheduledFor: null,
    });
  });

  test("Send Email can send to each recipient separately and at a later time", async () => {
    const sendAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const { output, requests } = await runAction(
      "sendgrid.send_email",
      {
        from: "hello@example.com",
        to: ["ada@example.com", "bob@example.com"],
        subject: "Hi",
        text: "Hi",
        sendTo: "separately",
        sendAt,
      },
      [accepted],
    );
    const sent = jsonOf(requests[0]);
    expect(sent.personalizations).toEqual([
      { to: [{ email: "ada@example.com" }] },
      { to: [{ email: "bob@example.com" }] },
    ]);
    expect(sent.content).toEqual([{ type: "text/plain", value: "Hi" }]);
    expect(sent.send_at).toBe(Math.floor(Date.parse(sendAt) / 1000));
    expect(output.emailCount).toBe(2);
    expect(output.scheduledFor).toBe(sendAt.replace(/\.\d{3}Z$/, "Z"));
  });

  test("Send Email refuses what SendGrid would refuse", async () => {
    const message = { from: "hello@example.com", to: "ada@example.com", subject: "Hi" };
    await expect(runAction("sendgrid.send_email", message)).rejects.toThrow(
      "Enter the HTML or the text.",
    );
    await expect(
      runAction("sendgrid.send_email", { ...message, text: "Hi", cc: "ada@example.com" }),
    ).rejects.toThrow("is in more than one of To, Cc and Bcc");
    await expect(
      runAction("sendgrid.send_email", { ...message, text: "Hi", attachments: "invoice.pdf" }),
    ).rejects.toThrow("Attachments must be files");
    await expect(
      runAction("sendgrid.send_email", {
        ...message,
        text: "Hi",
        categories: "a,b,c,d,e,f,g,h,i,j,k",
      }),
    ).rejects.toThrow("at most 10 categories");
    const definition = nodeOf("sendgrid.send_email");
    expect(definition?.validate?.({ ...message, html: "", text: "" })).toBe(
      "Enter the HTML or the text.",
    );
    expect(definition?.validate?.({ ...message, text: "Hi" })).toBeNull();
  });

  test("an attachment that is too large is refused before anything is sent", async () => {
    const file = { name: "big.zip", mimeType: "application/zip", size: 9 * 1024 * 1024, id: "f1" };
    await expect(
      runAction("sendgrid.send_email", {
        from: "hello@example.com",
        to: "ada@example.com",
        subject: "Hi",
        text: "Hi",
        attachments: file,
      }),
    ).rejects.toThrow("The attachments are larger than 5 MB");
  });

  test("errors from SendGrid are shown with the field they are about", async () => {
    await expect(
      runAction(
        "sendgrid.send_email",
        { from: "hello@example.com", to: "ada@example.com", subject: "Hi", text: "Hi" },
        [
          {
            status: 400,
            body: {
              errors: [
                {
                  message: "The from address does not match a verified Sender Identity.",
                  field: "from",
                },
              ],
            },
          },
        ],
      ),
    ).rejects.toThrow(
      "SendGrid rejected the request: The from address does not match a verified Sender Identity (from) (status 400).",
    );
  });

  test("a rate limited request is tried again", async () => {
    const { output, requests } = await runAction("sendgrid.create_list", { name: "Newsletter" }, [
      { status: 429, headers: { "retry-after": "0.001" } },
      { status: 201, body: { id: listId, name: "Newsletter", contact_count: 0 } },
    ]);
    expect(requests).toHaveLength(2);
    expect(output).toEqual({ id: listId, name: "Newsletter", contactCount: 0 });
  });

  test("Send Template sends the template with its data to each personalization", async () => {
    const { output, requests } = await runAction(
      "sendgrid.send_template",
      {
        from: "hello@example.com",
        to: "ada@example.com",
        template: templateId,
        data: '{ "name": "Ada" }',
      },
      [accepted],
    );
    expect(jsonOf(requests[0])).toEqual({
      personalizations: [
        { to: [{ email: "ada@example.com" }], dynamic_template_data: { name: "Ada" } },
      ],
      from: { email: "hello@example.com" },
      template_id: templateId,
    });
    expect(output.templateId).toBe(templateId);
    await expect(
      runAction("sendgrid.send_template", {
        from: "hello@example.com",
        to: "ada@example.com",
        template: "welcome",
      }),
    ).rejects.toThrow("is not a dynamic template ID");
    await expect(
      runAction("sendgrid.send_template", {
        from: "hello@example.com",
        to: "ada@example.com",
        template: templateId,
        data: "{ name }",
      }),
    ).rejects.toThrow("Template data is not valid JSON");
  });

  test("Add or Update Contact finds lists and custom fields by name", async () => {
    const { output, requests } = await runAction(
      "sendgrid.upsert_contact",
      {
        email: "Ada@Example.com",
        firstName: "Ada",
        lists: "newsletter",
        customFields: { Plan: "pro" },
      },
      [
        lists,
        { body: { custom_fields: [{ id: "e1_T", name: "plan", field_type: "Text" }] } },
        { status: 202, body: { job_id: "job-1" } },
      ],
    );
    expect(requests.map((request) => request.url)).toEqual([
      `${base}/marketing/lists`,
      `${base}/marketing/field_definitions`,
      `${base}/marketing/contacts`,
    ]);
    expect(requests[2]?.method).toBe("PUT");
    expect(jsonOf(requests[2])).toEqual({
      list_ids: [listId],
      contacts: [{ email: "ada@example.com", first_name: "Ada", custom_fields: { e1_T: "pro" } }],
    });
    expect(output).toEqual({
      accepted: true,
      jobId: "job-1",
      email: "ada@example.com",
      listIds: [listId],
    });
  });

  test("custom fields given by ID need no lookup, and an unknown name is refused", async () => {
    const { requests } = await runAction(
      "sendgrid.upsert_contact",
      { email: "ada@example.com", customFields: '{ "e1_T": "pro" }' },
      [{ status: 202, body: { job_id: "job-1" } }],
    );
    expect(requests).toHaveLength(1);
    expect(jsonOf(requests[0])).toEqual({
      contacts: [{ email: "ada@example.com", custom_fields: { e1_T: "pro" } }],
    });
    await expect(
      runAction(
        "sendgrid.upsert_contact",
        { email: "ada@example.com", customFields: { tier: 1 } },
        [{ body: { custom_fields: [] } }],
      ),
    ).rejects.toThrow("SendGrid has no custom field called tier");
    await expect(
      runAction("sendgrid.upsert_contact", { email: "ada@example.com", lists: "Missing" }, [lists]),
    ).rejects.toThrow("No list is called Missing");
  });

  test("Get Contact reads by email or ID and says when there is none", async () => {
    const byEmail = await runAction("sendgrid.get_contact", { contact: "Ada@example.com" }, [
      { body: { result: { "ada@example.com": { contact: rawContact } } } },
    ]);
    expect(byEmail.requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/marketing/contacts/search/emails`,
      json: { emails: ["ada@example.com"] },
    });
    expect(byEmail.output.found).toBe(true);
    expect(byEmail.output.contact).toMatchObject({
      id: contactId,
      email: "ada@example.com",
      firstName: "Ada",
      listIds: [listId],
      customFields: { plan: "pro" },
      phoneNumber: "",
    });
    const byId = await runAction("sendgrid.get_contact", { contact: contactId }, [
      { body: rawContact },
    ]);
    expect(byId.requests[0]?.url).toBe(`${base}/marketing/contacts/${contactId}`);
    expect(byId.output.found).toBe(true);
    const missing = await runAction("sendgrid.get_contact", { contact: "nobody@example.com" }, [
      { status: 404, body: { errors: [{ message: "not found" }] } },
    ]);
    expect(missing.output).toEqual({ found: false, contact: null });
    await expect(runAction("sendgrid.get_contact", { contact: "ada" })).rejects.toThrow(
      "ada is not a contact ID",
    );
  });

  test("Search Contacts sends the query and reports how many match", async () => {
    const { output, requests } = await runAction(
      "sendgrid.search_contacts",
      { query: "email LIKE '%@example.com'", limit: "1" },
      [{ body: { result: [rawContact, { ...rawContact, id: "other" }], contact_count: 7 } }],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/marketing/contacts/search`,
      json: { query: "email LIKE '%@example.com'" },
    });
    expect(output).toMatchObject({ count: 1, total: 7, hasMore: true });
    await expect(
      runAction("sendgrid.search_contacts", { query: "email = 'a'", limit: "51" }),
    ).rejects.toThrow("from 1 to 50");
  });

  test("Delete Contact looks the contact up by email first", async () => {
    const { output, requests } = await runAction(
      "sendgrid.delete_contact",
      { contact: "ada@example.com" },
      [
        { body: { result: { "ada@example.com": { contact: rawContact } } } },
        { status: 202, body: { job_id: "job-2" } },
      ],
    );
    expect(requests[1]).toMatchObject({
      method: "DELETE",
      url: `${base}/marketing/contacts`,
      query: { ids: contactId },
    });
    expect(output).toEqual({ deleted: true, jobId: "job-2", id: contactId });
    await expect(
      runAction("sendgrid.delete_contact", { contact: "nobody@example.com" }, [{ status: 404 }]),
    ).rejects.toThrow("SendGrid has no contact nobody@example.com");
  });

  test("lists are read, paged and deleted", async () => {
    const got = await runAction("sendgrid.get_list", { list: "Newsletter" }, [
      lists,
      { body: { id: listId, name: "Newsletter", contact_count: 1280 } },
    ]);
    expect(got.requests[1]?.url).toBe(`${base}/marketing/lists/${listId}`);
    expect(got.output).toEqual({ id: listId, name: "Newsletter", contactCount: 1280 });
    const paged = await runAction("sendgrid.list_lists", { limit: "3" }, [
      {
        body: {
          result: [{ id: "a", name: "A", contact_count: 1 }],
          _metadata: { next: `${base}/marketing/lists?page_size=1000&page_token=next-1` },
        },
      },
      lists,
    ]);
    expect(paged.requests[1]?.query).toEqual({ page_size: "1000", page_token: "next-1" });
    expect(paged.output).toMatchObject({ count: 3, hasMore: false });
    const deleted = await runAction(
      "sendgrid.delete_list",
      { list: listId, deleteContacts: "yes" },
      [{ status: 204, body: "" }],
    );
    expect(deleted.requests[0]).toMatchObject({
      method: "DELETE",
      url: `${base}/marketing/lists/${listId}`,
      query: { delete_contacts: "true" },
    });
    expect(deleted.output).toEqual({ deleted: true, id: listId, contactsDeleted: true });
    await expect(
      runAction("sendgrid.get_list", { list: listId }, [{ status: 404, body: {} }]),
    ).rejects.toThrow("SendGrid could not find that list");
  });

  test("contacts are added to and removed from a list", async () => {
    const added = await runAction(
      "sendgrid.add_to_list",
      { list: listId, contact: "Ada@example.com" },
      [{ status: 202, body: { job_id: "job-3" } }],
    );
    expect(added.requests[0]).toMatchObject({
      method: "PUT",
      url: `${base}/marketing/contacts`,
      json: { list_ids: [listId], contacts: [{ email: "ada@example.com" }] },
    });
    expect(added.output).toEqual({
      accepted: true,
      jobId: "job-3",
      listId,
      contactId: null,
      email: "ada@example.com",
    });
    const removed = await runAction(
      "sendgrid.remove_from_list",
      { list: listId, contact: "ada@example.com" },
      [
        { body: { result: { "ada@example.com": { contact: rawContact } } } },
        { status: 202, body: { job_id: "job-4" } },
      ],
    );
    expect(removed.requests[1]).toMatchObject({
      method: "DELETE",
      url: `${base}/marketing/lists/${listId}/contacts`,
      query: { contact_ids: contactId },
    });
    expect(removed.output).toMatchObject({ jobId: "job-4", contactId, email: "ada@example.com" });
  });

  test("Check Suppressions gathers every list and treats a block as not suppressed", async () => {
    const { output, requests } = await runAction(
      "sendgrid.check_suppressions",
      { email: "Ada+test@example.com" },
      [
        {
          body: [
            { created: 1796117400, email: "ada+test@example.com", reason: "550", status: "5.1.1" },
          ],
        },
        { body: [] },
        { body: [] },
        { status: 404, body: {} },
        { body: { recipient_email: "ada+test@example.com" } },
        {
          body: {
            suppressions: [
              { id: 1, name: "Updates", suppressed: true },
              { id: 2, name: "Offers", suppressed: false },
            ],
          },
        },
      ],
    );
    expect(requests.map((request) => request.url)).toEqual([
      `${base}/suppression/bounces/ada%2Btest%40example.com`,
      `${base}/suppression/blocks/ada%2Btest%40example.com`,
      `${base}/suppression/spam_reports/ada%2Btest%40example.com`,
      `${base}/suppression/invalid_emails/ada%2Btest%40example.com`,
      `${base}/asm/suppressions/global/ada%2Btest%40example.com`,
      `${base}/asm/suppressions/ada%2Btest%40example.com`,
    ]);
    expect(output).toEqual({
      email: "ada+test@example.com",
      suppressed: true,
      reasons: ["bounce", "global_unsubscribe", "group_unsubscribe"],
      bounce: { reason: "550", status: "5.1.1", ip: null, createdAt: "2026-12-01T09:30:00Z" },
      block: null,
      spamReport: null,
      invalidEmail: null,
      globallyUnsubscribed: true,
      unsubscribedGroups: [{ id: 1, name: "Updates" }],
    });
    const blocked = await runAction("sendgrid.check_suppressions", { email: "ada@example.com" }, [
      { body: [] },
      { body: [{ created: 1796117400, reason: "blocked", status: "4.0.0" }] },
      { body: [] },
      { body: [] },
      { body: {} },
      { body: { suppressions: [] } },
    ]);
    expect(blocked.output).toMatchObject({ suppressed: false, reasons: [] });
    expect(blocked.output.block).toMatchObject({ reason: "blocked" });
  });

  test("Remove Suppression reports the lists the address was on", async () => {
    const { output, requests } = await runAction(
      "sendgrid.remove_suppression",
      { email: "ada@example.com", from: "all" },
      [{ status: 204 }, { status: 404 }, { status: 404 }, { status: 404 }, { status: 204 }],
    );
    expect(requests.every((request) => request.method === "DELETE")).toBe(true);
    expect(requests[4]?.url).toBe(`${base}/asm/suppressions/global/ada%40example.com`);
    expect(output).toEqual({ email: "ada@example.com", removed: ["bounces", "global"] });
  });

  test("List Templates asks for dynamic templates and reads the active version", async () => {
    const { output, requests } = await runAction("sendgrid.list_templates", {}, [
      {
        body: {
          result: [
            {
              id: templateId,
              name: "Welcome",
              updated_at: "2026-11-30 16:20:00",
              versions: [
                { id: "v1", active: 0, subject: "Old" },
                { id: "v2", active: 1, subject: "Welcome, {{name}}" },
              ],
            },
          ],
          _metadata: {},
        },
      },
    ]);
    expect(requests[0]).toMatchObject({
      url: `${base}/templates`,
      query: { generations: "dynamic", page_size: "200" },
    });
    expect(output.items).toEqual([
      {
        id: templateId,
        name: "Welcome",
        subject: "Welcome, {{name}}",
        activeVersionId: "v2",
        versionCount: 2,
        updatedAt: "2026-11-30 16:20:00",
      },
    ]);
  });

  test("turning the workflow on adds a signed webhook and turning it off removes it", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      { status: 201, body: { id: "hook-1", url: "https://chainos.test/api/hooks/abc" } },
      { body: { id: "hook-1", public_key: "PUBLIC" } },
      { status: 204, body: "" },
    ]);
    const context = {
      config: definition.config.parse({ events: "unsubscribe" }),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    };
    const state = await webhook.enable?.(context as never);
    expect(state).toEqual({ webhookId: "hook-1", publicKey: "PUBLIC" });
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/user/webhooks/event/settings`,
    });
    expect(jsonOf(requests[0])).toEqual({
      url: "https://chainos.test/api/hooks/abc",
      enabled: true,
      friendly_name: "ChainOS",
      processed: false,
      dropped: false,
      delivered: false,
      deferred: false,
      bounce: false,
      open: false,
      click: false,
      spam_report: false,
      unsubscribe: true,
      group_unsubscribe: true,
      group_resubscribe: false,
    });
    expect(requests[1]).toMatchObject({
      method: "PATCH",
      url: `${base}/user/webhooks/event/settings/signed/hook-1`,
      json: { enabled: true },
    });
    await webhook.disable?.({ ...context, state: state ?? null } as never);
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: `${base}/user/webhooks/event/settings/hook-1`,
    });
  });

  test("a webhook that cannot be signed is removed again", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      { status: 201, body: { id: "hook-1" } },
      { status: 403, body: { errors: [{ message: "access forbidden" }] } },
      { status: 204 },
    ]);
    await expect(
      webhook.enable?.({
        config: definition.config.parse({}),
        installed: install,
        http,
        limits: defaultLimits,
        webhookUrl: "https://chainos.test/api/hooks/abc",
      } as never),
    ).rejects.toThrow("SendGrid refused the request: access forbidden");
    expect(requests[2]).toMatchObject({
      method: "DELETE",
      url: `${base}/user/webhooks/event/settings/hook-1`,
    });
  });

  test("a webhook added by hand is left alone and its events are still checked", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([]);
    const config = { webhook: "manual", verificationKey: keys.publicKey };
    const state = await webhook.enable?.({
      config: definition.config.parse(config),
      installed: install,
      http,
      limits: defaultLimits,
      webhookUrl: "https://chainos.test/api/hooks/abc",
    } as never);
    expect(state).toBeUndefined();
    expect(requests).toHaveLength(0);
    expect(definition.validate?.({ webhook: "manual", verificationKey: "" })).toBe(
      "Enter the verification key of the webhook.",
    );
    const pem = `-----BEGIN PUBLIC KEY-----\n${keys.publicKey}\n-----END PUBLIC KEY-----`;
    const result = await deliver(
      [eventOf("delivered")],
      { ...config, verificationKey: pem },
      {
        state: null,
      },
    );
    expect(payloadOf(result).event).toBe("delivered");
    const other = await keyPairOf();
    expect(
      statusOf(
        await deliver(
          [eventOf("delivered")],
          { ...config, verificationKey: other.publicKey },
          {
            state: null,
          },
        ),
      ),
    ).toBe(401);
  });

  test("a signed delivery starts a run with the first event on top and all of them listed", async () => {
    const result = await deliver([
      eventOf("delivered", { response: "250 OK", order_id: "1042" }),
      eventOf("open", { useragent: "Mozilla", sg_machine_open: true, category: "welcome" }),
    ]);
    const payload = payloadOf(result);
    expect(payload).toMatchObject({
      event: "delivered",
      email: "ada@example.com",
      timestamp: "2026-12-01T09:30:00Z",
      id: "delivered-1",
      messageId: "msg-1.filter0001.16648.5515E0B88.0",
      categories: ["welcome"],
      response: "250 OK",
      isMachineOpen: false,
      count: 2,
    });
    expect((payload.payload as Record<string, JsonValue>).order_id).toBe("1042");
    const events = payload.events as Record<string, JsonValue>[];
    expect(events.map((event) => event.event)).toEqual(["delivered", "open"]);
    expect(events[1]).toMatchObject({ userAgent: "Mozilla", isMachineOpen: true });
    expect("dedupeKey" in result ? result.dedupeKey : null).toBe("delivered-1:open-1:2");
  });

  test("deliveries that are unsigned, tampered with or signed by another key are refused", async () => {
    expect(statusOf(await deliver([eventOf("delivered")], {}, { unsigned: true }))).toBe(401);
    expect(
      statusOf(
        await deliver([eventOf("delivered")], {}, { text: JSON.stringify([eventOf("bounce")]) }),
      ),
    ).toBe(401);
    const other = await keyPairOf();
    expect(
      statusOf(await deliver([eventOf("delivered")], {}, { privateKey: other.privateKey })),
    ).toBe(401);
    const unset = await deliver([eventOf("delivered")], {}, { state: null });
    expect(statusOf(unset)).toBe(401);
    expect(unset.response?.body).toEqual({
      error: "The webhook is not set up yet. Turn the workflow off and on again.",
    });
  });

  test("only the chosen events and categories start a run", async () => {
    const batch = [
      eventOf("delivered"),
      eventOf("bounce", { type: "blocked", reason: "550", category: "Receipts" }),
      eventOf("group_unsubscribe", { asm_group_id: 7 }),
    ];
    const bounced = payloadOf(await deliver(batch, { events: "bounce" }));
    expect(bounced).toMatchObject({ event: "bounce", bounceType: "blocked", count: 1 });
    const unsubscribed = payloadOf(await deliver(batch, { events: "unsubscribe" }));
    expect(unsubscribed).toMatchObject({ event: "group_unsubscribe", unsubscribeGroupId: 7 });
    const custom = payloadOf(
      await deliver(batch, { events: "custom", customEvents: "Delivered\nbounced" }),
    );
    expect(custom.count).toBe(2);
    const byCategory = payloadOf(await deliver(batch, { category: "receipts, other" }));
    expect(byCategory).toMatchObject({ event: "bounce", count: 1 });
    const skipped = await deliver(batch, { events: "click" });
    expect(statusOf(skipped)).toBe(200);
    expect(skipped.response?.body).toEqual({ skipped: true });
    await expect(deliver(batch, { events: "custom", customEvents: "sent" })).rejects.toThrow(
      "sent is not a SendGrid event",
    );
  });
});
