import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { InstallValues, PluginFiles, PluginHttpRequest } from "../contract.ts";
import { bytesOfFile } from "../files.ts";
import type { InlineFile } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { addressesOf, isAddress, tagsOf } from "./input.ts";
import { timeOf } from "./shape.ts";
import { eventPatternsOf, isWanted, rejectionOf, signatureOf, signingKeyOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? {};
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const files: PluginFiles = {
  create: async () => {
    throw new Error("Not used.");
  },
  bytes: async (file) => bytesOfFile(file as InlineFile),
  chunks: async function* () {
    yield new Uint8Array();
  },
};

const install: InstallValues = { apiKey: "re_abc" };

const authorization = { Authorization: "Bearer re_abc" };

const base = "https://api.resend.com";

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
    node: { config },
    config: definition.config.parse(config),
    installed,
    http,
    files,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

const message = {
  from: "Acme <hello@example.com>",
  to: "ada@example.com",
  subject: "Welcome",
  html: "<p>Hi</p>",
};

const rawEmail = {
  object: "email",
  id: "email_1",
  message_id: "<1@example.com>",
  to: ["ada@example.com"],
  from: "Acme <hello@example.com>",
  created_at: "2026-04-03 22:13:42.674981+00",
  subject: "Welcome",
  html: "<p>Hi</p>",
  text: null,
  bcc: [],
  cc: null,
  reply_to: ["support@example.com"],
  last_event: "delivered",
  scheduled_at: null,
  tags: [{ name: "category", value: "welcome" }],
};

const shapedEmail = {
  id: "email_1",
  messageId: "<1@example.com>",
  from: "Acme <hello@example.com>",
  to: ["ada@example.com"],
  cc: [],
  bcc: [],
  replyTo: ["support@example.com"],
  subject: "Welcome",
  html: "<p>Hi</p>",
  text: null,
  lastEvent: "delivered",
  scheduledAt: null,
  createdAt: "2026-04-03T22:13:42.674Z",
  tags: { category: "welcome" },
};

const restricted = {
  status: 401,
  body: {
    statusCode: 401,
    name: "restricted_api_key",
    message: "This API key is restricted to only send emails.",
  },
};

describe("resend plugin", () => {
  test("is registered with its host, installs and nodes", () => {
    const plugin = plugins.find((item) => item.id === "resend");
    expect(plugin?.hosts).toEqual(["api.resend.com"]);
    expect(installOf("resend", "api_key")).not.toBeNull();
    expect(installOf("resend", "webhook")).not.toBeNull();
    expect(nodeOf("resend.event")?.isTrigger).toBe(true);
    expect(nodeOf("resend.event")?.install?.name).toBe("webhook");
    expect(nodeOf("resend.send_email")?.install?.name).toBe("api_key");
  });

  test("the install test counts verified domains", async () => {
    const { http, requests } = fakeHttp([
      { body: { data: [{ status: "verified" }, { status: "pending" }] } },
      { body: { data: [] } },
    ]);
    const check = installOf("resend", "api_key")?.test;
    expect(await check?.({ values: install, http, net: noNet })).toBe(
      "Connected to Resend with 1 verified domain of 2.",
    );
    expect(await check?.({ values: { apiKey: "Bearer re_abc" }, http, net: noNet })).toContain(
      "No domain is added yet",
    );
    expect(requests[0]).toEqual({
      url: `${base}/domains`,
      query: { limit: "100" },
      headers: authorization,
      failOnErrorStatus: false,
    });
    expect(requests[1]?.headers).toEqual(authorization);
  });

  test("the install test accepts a sending-only key and rejects a wrong one", async () => {
    const check = installOf("resend", "api_key")?.test;
    const sending = fakeHttp([restricted]);
    expect(await check?.({ values: install, http: sending.http, net: noNet })).toContain(
      "can only send emails",
    );
    const wrong = fakeHttp([
      { status: 400, body: { name: "validation_error", message: "API key is invalid" } },
    ]);
    await expect(check?.({ values: install, http: wrong.http, net: noNet })).rejects.toThrow(
      "did not accept the API key",
    );
    await expect(check?.({ values: {}, http: wrong.http, net: noNet })).rejects.toThrow(
      "no API key",
    );
  });

  test("send email builds the request Resend expects", async () => {
    const { output, requests } = await runAction(
      "resend.send_email",
      {
        ...message,
        to: "ada@example.com, Grace Hopper <grace@example.com>",
        text: "Hi",
        cc: ["cc@example.com"],
        bcc: "bcc@example.com",
        replyTo: "support@example.com",
        scheduledAt: "in 1 hour",
        tags: "category=welcome\nuser_id: 42",
        headers: '{ "X-Entity-Ref-ID": "1" }',
        idempotencyKey: "welcome-42",
      },
      [{ body: { id: "email_1" } }],
    );
    expect(output).toEqual({ id: "email_1" });
    expect(requests[0]).toEqual({
      method: "POST",
      url: `${base}/emails`,
      query: undefined,
      headers: { ...authorization, "Idempotency-Key": "welcome-42" },
      json: {
        from: "Acme <hello@example.com>",
        to: ["ada@example.com", "Grace Hopper <grace@example.com>"],
        subject: "Welcome",
        html: "<p>Hi</p>",
        text: "Hi",
        cc: ["cc@example.com"],
        bcc: ["bcc@example.com"],
        reply_to: ["support@example.com"],
        scheduled_at: "in 1 hour",
        tags: [
          { name: "category", value: "welcome" },
          { name: "user_id", value: "42" },
        ],
        headers: { "X-Entity-Ref-ID": "1" },
      },
      failOnErrorStatus: false,
    });
  });

  test("send email attaches files as Base64 and links as paths", async () => {
    const file = { name: "hi.txt", mimeType: "text/plain", size: 2, base64: btoa("hi") };
    const { requests } = await runAction(
      "resend.send_email",
      { ...message, attachments: [file, "https://example.com/invoice.pdf"] },
      [{ body: { id: "email_1" } }],
    );
    expect(requests[0]?.json).toMatchObject({
      attachments: [
        { filename: "hi.txt", content: btoa("hi"), content_type: "text/plain" },
        { path: "https://example.com/invoice.pdf" },
      ],
    });
    await expect(
      runAction("resend.send_email", { ...message, attachments: "not a file" }),
    ).rejects.toThrow("Attachments must be files");
    await expect(
      runAction("resend.send_email", {
        ...message,
        attachments: { ...file, size: defaultLimits.maxFileBytes + 1 },
      }),
    ).rejects.toThrow("hi.txt is larger than");
  });

  test("send email sends a template without a message", async () => {
    const { requests } = await runAction(
      "resend.send_email",
      {
        from: message.from,
        to: message.to,
        templateId: "welcome",
        templateVariables: { NAME: "Ada" },
      },
      [{ body: { id: "email_1" } }],
    );
    expect(requests[0]?.json).toEqual({
      from: message.from,
      to: [message.to],
      template: { id: "welcome", variables: { NAME: "Ada" } },
    });
    await expect(
      runAction("resend.send_email", { ...message, templateId: "welcome" }),
    ).rejects.toThrow("both a template and a message");
  });

  test("send email explains what is missing or wrong before calling Resend", async () => {
    const run = (config: Record<string, JsonValue>) =>
      runAction("resend.send_email", { ...message, ...config });
    await expect(run({ html: "" })).rejects.toThrow("Enter the HTML or the plain text");
    await expect(run({ subject: " " })).rejects.toThrow("Enter a subject");
    await expect(run({ to: "ada" })).rejects.toThrow("ada in To of the email is not an email");
    await expect(run({ from: "Acme" })).rejects.toThrow("Acme is not a From address");
    await expect(run({ tags: "plan=pro plus" })).rejects.toThrow("is not valid");
    await expect(run({ tags: "plan" })).rejects.toThrow("has no value");
    await expect(run({ headers: "nope" })).rejects.toThrow("not valid JSON");
    await expect(run({ idempotencyKey: "k".repeat(257) })).rejects.toThrow("at most 256");
    await expect(
      run({ to: Array.from({ length: 51 }, (_, index) => `a${index}@example.com`) }),
    ).rejects.toThrow("at most 50 addresses");
  });

  test("reads addresses and tags in the forms people write them", () => {
    expect(isAddress("ada@example.com")).toBe(true);
    expect(isAddress("Ada Lovelace <ada@example.com>")).toBe(true);
    expect(isAddress("ada@example")).toBe(false);
    expect(isAddress("ada@@example.com")).toBe(false);
    expect(isAddress("ada @example.com")).toBe(false);
    expect(addressesOf("a@b.co; a@b.co\nc@d.co", "To")).toEqual(["a@b.co", "c@d.co"]);
    expect(addressesOf("", "Cc")).toEqual([]);
    expect(tagsOf({ plan: "pro" })).toEqual([{ name: "plan", value: "pro" }]);
    expect(tagsOf([{ name: "plan", value: "pro" }])).toEqual([{ name: "plan", value: "pro" }]);
    expect(tagsOf('{ "plan": "pro" }')).toEqual([{ name: "plan", value: "pro" }]);
    expect(tagsOf("")).toEqual([]);
  });

  test("send batch fills in the sender and takes Resend's own field names", async () => {
    const { output, requests } = await runAction(
      "resend.send_batch_emails",
      {
        from: "Acme <hello@example.com>",
        emails: JSON.stringify([
          { to: "ada@example.com", subject: "One", html: "<p>1</p>" },
          {
            from: "other@example.com",
            to: ["grace@example.com"],
            subject: "Two",
            text: "2",
            reply_to: "support@example.com",
            scheduled_at: "tomorrow at 9am",
          },
        ]),
      },
      [{ body: { data: [{ id: "email_1" }, { id: "email_2" }] } }],
    );
    expect(output).toEqual({ count: 2, ids: ["email_1", "email_2"] });
    expect(requests[0]?.url).toBe(`${base}/emails/batch`);
    expect(requests[0]?.json).toEqual([
      {
        from: "Acme <hello@example.com>",
        to: ["ada@example.com"],
        subject: "One",
        html: "<p>1</p>",
      },
      {
        from: "other@example.com",
        to: ["grace@example.com"],
        subject: "Two",
        text: "2",
        reply_to: ["support@example.com"],
        scheduled_at: "tomorrow at 9am",
      },
    ]);
  });

  test("send batch names the email that is wrong", async () => {
    const run = (emails: JsonValue) => runAction("resend.send_batch_emails", { emails });
    await expect(run("[")).rejects.toThrow("not valid JSON");
    await expect(run([])).rejects.toThrow("at least one email");
    await expect(run([{ to: "ada@example.com", subject: "Hi", html: "x" }])).rejects.toThrow(
      "Enter a From address",
    );
    await expect(run([{ ...message }, { ...message, subject: "" }])).rejects.toThrow(
      "Enter a subject for email 2",
    );
    await expect(run([{ ...message, attachments: [{ path: "https://x.co/a" }] }])).rejects.toThrow(
      "email 1 has attachments",
    );
    await expect(run(Array.from({ length: 101 }, () => message))).rejects.toThrow(
      "at most 100 emails",
    );
  });

  test("get email encodes the id and shapes the email", async () => {
    const { output, requests } = await runAction("resend.get_email", { emailId: "email/1" }, [
      { body: rawEmail },
    ]);
    expect(requests[0]?.url).toBe(`${base}/emails/email%2F1`);
    expect(output).toEqual(shapedEmail);
  });

  test("times from the API become ISO dates", () => {
    expect(timeOf("2026-04-03 22:13:42.674981+00")).toBe("2026-04-03T22:13:42.674Z");
    expect(timeOf("2026-10-06 23:47:56.678+00")).toBe("2026-10-06T23:47:56.678Z");
    expect(timeOf("2026-10-06 23:47:56+0200")).toBe("2026-10-06T21:47:56.000Z");
    expect(timeOf("2026-02-22T23:41:12.126Z")).toBe("2026-02-22T23:41:12.126Z");
    expect(timeOf("in 1 hour")).toBe("in 1 hour");
    expect(timeOf(null)).toBeNull();
  });

  test("lists page with the last id until the limit is reached", async () => {
    const page = (from: number, count: number, more: boolean) => ({
      body: {
        object: "list",
        has_more: more,
        data: Array.from({ length: count }, (_, index) => ({ id: `email_${from + index}` })),
      },
    });
    const { output, requests } = await runAction("resend.list_emails", { limit: "150" }, [
      page(1, 100, true),
      page(101, 50, true),
    ]);
    expect(requests.map((request) => request.query)).toEqual([
      { limit: "100" },
      { limit: "50", after: "email_100" },
    ]);
    expect(output.count).toBe(150);
    expect(output.hasMore).toBe(true);
    const short = await runAction("resend.list_segments", {}, [page(1, 2, false)]);
    expect(short.requests[0]?.url).toBe(`${base}/segments`);
    expect(short.output).toMatchObject({ count: 2, hasMore: false });
    await expect(runAction("resend.list_emails", { limit: "0" })).rejects.toThrow("from 1 to 1000");
  });

  test("reschedule and cancel act on a scheduled email", async () => {
    const moved = await runAction(
      "resend.reschedule_email",
      { emailId: "email_1", scheduledAt: "in 2 hours" },
      [{ body: { object: "email", id: "email_1" } }],
    );
    expect(moved.requests[0]).toMatchObject({
      method: "PATCH",
      url: `${base}/emails/email_1`,
      json: { scheduled_at: "in 2 hours" },
    });
    expect(moved.output).toEqual({ id: "email_1", scheduledAt: "in 2 hours" });
    const canceled = await runAction("resend.cancel_email", { emailId: "email_1" }, [
      { body: { object: "email", id: "email_1" } },
    ]);
    expect(canceled.requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/emails/email_1/cancel`,
    });
    expect(canceled.output).toEqual({ id: "email_1", canceled: true });
  });

  test("create contact sends names, segments and properties", async () => {
    const { output, requests } = await runAction(
      "resend.create_contact",
      {
        email: "ada@example.com",
        firstName: "Ada",
        unsubscribed: "yes",
        segments: "seg_1, seg_2",
        properties: '{ "company_name": "Acme" }',
      },
      [{ body: { object: "contact", id: "contact_1" } }],
    );
    expect(output).toEqual({ id: "contact_1" });
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/contacts`,
      json: {
        email: "ada@example.com",
        unsubscribed: true,
        first_name: "Ada",
        properties: { company_name: "Acme" },
        segments: [{ id: "seg_1" }, { id: "seg_2" }],
      },
    });
  });

  test("get contact takes an email address and flattens properties", async () => {
    const { output, requests } = await runAction(
      "resend.get_contact",
      { contact: "ada+x@example.com" },
      [
        {
          body: {
            object: "contact",
            id: "contact_1",
            email: "ada+x@example.com",
            first_name: "Ada",
            last_name: null,
            created_at: "2026-10-06 23:47:56.678+00",
            unsubscribed: false,
            properties: { company_name: { value: "Acme", type: "string" } },
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe(`${base}/contacts/ada%2Bx%40example.com`);
    expect(output).toEqual({
      id: "contact_1",
      email: "ada+x@example.com",
      firstName: "Ada",
      lastName: null,
      unsubscribed: false,
      createdAt: "2026-10-06T23:47:56.678Z",
      properties: { company_name: "Acme" },
    });
  });

  test("update contact changes only what is filled in", async () => {
    const { requests } = await runAction(
      "resend.update_contact",
      { contact: "contact_1", unsubscribed: "no", properties: { plan: null } },
      [{ body: { object: "contact", id: "contact_1" } }],
    );
    expect(requests[0]).toMatchObject({
      method: "PATCH",
      url: `${base}/contacts/contact_1`,
      json: { unsubscribed: false, properties: { plan: null } },
    });
    await expect(runAction("resend.update_contact", { contact: "contact_1" })).rejects.toThrow(
      "at least one field",
    );
  });

  test("delete and list contacts", async () => {
    const deleted = await runAction("resend.delete_contact", { contact: "contact_1" }, [
      { body: { object: "contact", contact: "contact_1", deleted: true } },
    ]);
    expect(deleted.requests[0]?.method).toBe("DELETE");
    expect(deleted.output).toEqual({ id: "contact_1", deleted: true });
    const listed = await runAction("resend.list_contacts", { segmentId: "seg_1", limit: 5 }, [
      { body: { has_more: false, data: [{ id: "contact_1", email: "ada@example.com" }] } },
    ]);
    expect(listed.requests[0]?.query).toEqual({ segment_id: "seg_1", limit: "5" });
    expect(listed.output.items).toEqual([
      {
        id: "contact_1",
        email: "ada@example.com",
        firstName: null,
        lastName: null,
        unsubscribed: false,
        createdAt: null,
        properties: {},
      },
    ]);
  });

  test("segments are created, read, deleted and given contacts", async () => {
    const created = await runAction("resend.create_segment", { name: "Customers" }, [
      { body: { object: "segment", id: "seg_1", name: "Customers" } },
    ]);
    expect(created.requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/segments`,
      json: { name: "Customers" },
    });
    expect(created.output).toEqual({ id: "seg_1", name: "Customers", createdAt: null });
    const deleted = await runAction("resend.delete_segment", { segmentId: "seg_1" }, [
      { body: { object: "segment", id: "seg_1", deleted: true } },
    ]);
    expect(deleted.requests[0]).toMatchObject({ method: "DELETE", url: `${base}/segments/seg_1` });
    expect(deleted.output).toEqual({ id: "seg_1", deleted: true });
    const membership = { contact: "ada@example.com", segmentId: "seg_1" };
    const added = await runAction("resend.add_contact_to_segment", membership, [{}]);
    expect(added.requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/contacts/ada%40example.com/segments/seg_1`,
    });
    expect(added.output).toEqual({ ...membership, added: true });
    const removed = await runAction("resend.remove_contact_from_segment", membership, [{}]);
    expect(removed.requests[0]?.method).toBe("DELETE");
    expect(removed.output).toEqual({ ...membership, removed: true });
  });

  test("domains say whether they can send", async () => {
    const { output, requests } = await runAction("resend.get_domain", { domainId: "dom_1" }, [
      {
        body: {
          object: "domain",
          id: "dom_1",
          name: "example.com",
          status: "verified",
          created_at: "2026-04-26 20:21:26.347412+00",
          region: "us-east-1",
          open_tracking: true,
          click_tracking: false,
          capabilities: { sending: "enabled", receiving: "disabled" },
          records: [{ record: "SPF", name: "send", type: "MX", value: "x", priority: 10 }],
        },
      },
    ]);
    expect(requests[0]?.url).toBe(`${base}/domains/dom_1`);
    expect(output).toEqual({
      id: "dom_1",
      name: "example.com",
      status: "verified",
      isVerified: true,
      region: "us-east-1",
      canSend: true,
      canReceive: false,
      openTracking: true,
      clickTracking: false,
      createdAt: "2026-04-26T20:21:26.347Z",
      records: [
        {
          record: "SPF",
          name: "send",
          type: "MX",
          value: "x",
          ttl: null,
          status: null,
          priority: 10,
        },
      ],
    });
  });

  test("failures explain what to fix", async () => {
    const run = (status: number, body: JsonValue = {}) =>
      runAction("resend.get_email", { emailId: "email_1" }, [{ status, body }]);
    await expect(run(401)).rejects.toThrow("did not accept the API key");
    await expect(run(restricted.status, restricted.body)).rejects.toThrow("can only send emails");
    await expect(run(404)).rejects.toThrow("could not find that email");
    await expect(
      run(403, { name: "validation_error", message: "The example.com domain is not verified." }),
    ).rejects.toThrow("refused the request: The example.com domain is not verified.");
    await expect(
      run(422, { name: "invalid_parameter", message: "Invalid `from` field." }),
    ).rejects.toThrow("rejected the request: Invalid `from` field (status 422).");
    await expect(run(500)).rejects.toThrow("status 500");
  });

  test("waits and tries again when rate limited, but not when the quota is used up", async () => {
    const limited = { status: 429, headers: { "retry-after": "0.01" }, body: {} };
    const retried = await runAction("resend.send_email", message, [
      limited,
      { body: { id: "email_1" } },
    ]);
    expect(retried.requests).toHaveLength(2);
    expect(retried.output).toEqual({ id: "email_1" });
    const { http, requests } = fakeHttp([
      { ...limited, body: { name: "daily_quota_exceeded" } },
      { body: { id: "email_1" } },
    ]);
    const definition = nodeOf("resend.send_email");
    await expect(
      definition?.run?.({
        node: { config: message },
        config: definition.config.parse(message),
        installed: install,
        http,
        files,
        limits: defaultLimits,
      } as never),
    ).rejects.toThrow("daily email quota");
    expect(requests).toHaveLength(1);
    await expect(
      runAction("resend.get_email", { emailId: "email_1" }, [limited, limited, limited]),
    ).rejects.toThrow("rate limiting");
  });
});

describe("resend event trigger", () => {
  const webhookInstall: InstallValues = { signingSecret: "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw" };

  const bounced = {
    type: "email.bounced",
    created_at: "2026-11-22T23:41:12.126Z",
    data: {
      broadcast_id: null,
      created_at: "2026-11-22T23:41:11.894Z",
      email_id: "email_1",
      message_id: "<1@example.com>",
      from: "Acme <hello@example.com>",
      to: ["ada@example.com"],
      subject: "Welcome",
      bounce: { message: "Mailbox unavailable.", subType: "General", type: "Permanent" },
      tags: { category: "welcome" },
    },
  };

  async function signedRequest(body: JsonValue, secret = webhookInstall, ageSeconds = 0) {
    const text = JSON.stringify(body);
    const timestamp = String(Math.floor(Date.now() / 1000) - ageSeconds);
    const signature = await signatureOf(signingKeyOf(secret), `msg_1.${timestamp}.${text}`);
    return {
      method: "POST",
      headers: {
        "svix-id": "msg_1",
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
      query: {},
      body,
      text,
    };
  }

  function parse(
    request: Awaited<ReturnType<typeof signedRequest>>,
    config: Record<string, JsonValue> = {},
  ) {
    const definition = nodeOf("resend.event");
    const webhook = definition?.trigger?.webhook;
    if (!definition || !webhook) throw new Error("The trigger is not registered.");
    return webhook.parse({
      request,
      config: definition.config.parse(config),
      installed: webhookInstall,
      state: null,
    });
  }

  test("the webhook install checks the format of the signing secret", async () => {
    const check = installOf("resend", "webhook")?.test;
    const { http } = fakeHttp([]);
    expect(await check?.({ values: webhookInstall, http, net: noNet })).toContain("right format");
    await expect(
      check?.({ values: { signingSecret: "whsec_%%%" }, http, net: noNet }),
    ).rejects.toThrow("not valid");
  });

  test("verifies the signature of the Svix reference example", async () => {
    const request = {
      headers: {
        "svix-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
        "svix-timestamp": "1614265330",
        "svix-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
      },
      text: '{"test": 2432232314}',
    };
    expect(await rejectionOf(request, webhookInstall, 1_614_265_330_000)).toBeNull();
    expect(
      await rejectionOf({ ...request, text: '{"test": 1}' }, webhookInstall, 1_614_265_330_000),
    ).toBe("The signature does not match the signing secret of this workflow.");
    expect(await rejectionOf(request, webhookInstall)).toBe(
      "The request timestamp is too far from the current time.",
    );
  });

  test("an unusable signing secret is not told apart from a wrong signature", async () => {
    const request = await signedRequest(bounced);
    const wrong = await rejectionOf(
      { ...request, headers: { ...request.headers, "svix-signature": "v1,nope" } },
      webhookInstall,
    );
    expect(wrong).toContain("does not match");
    expect(await rejectionOf(request, {})).toBe(wrong);
    expect(await rejectionOf(request, { signingSecret: "whsec_%%%" })).toBe(wrong);
  });

  test("accepts a signed bounce and shapes it", async () => {
    const result = await parse(await signedRequest(bounced));
    expect(result).toEqual({
      payload: {
        type: "email.bounced",
        id: "msg_1",
        createdAt: "2026-11-22T23:41:12.126Z",
        email: {
          id: "email_1",
          messageId: "<1@example.com>",
          from: "Acme <hello@example.com>",
          to: ["ada@example.com"],
          subject: "Welcome",
          createdAt: "2026-11-22T23:41:11.894Z",
          broadcastId: null,
          templateId: null,
          tags: { category: "welcome" },
        },
        bounce: {
          type: "Permanent",
          subType: "General",
          message: "Mailbox unavailable.",
          diagnosticCode: [],
        },
        click: null,
        reason: null,
        contact: null,
        domain: null,
        event: bounced,
      },
    });
  });

  test("shapes clicks, failures and contact events", async () => {
    const payloadOf = async (body: JsonValue) => {
      const result = await parse(await signedRequest(body));
      return ("payload" in result ? result.payload : null) as Record<string, JsonValue>;
    };
    const clicked = await payloadOf({
      type: "email.clicked",
      data: {
        email_id: "email_1",
        to: ["ada@example.com"],
        click: {
          ipAddress: "122.115.53.11",
          link: "https://example.com",
          timestamp: "2026-11-24T05:00:57.163Z",
          userAgent: "Mozilla/5.0",
        },
      },
    });
    expect(clicked.click).toEqual({
      link: "https://example.com",
      clickedAt: "2026-11-24T05:00:57.163Z",
      ipAddress: "122.115.53.11",
      userAgent: "Mozilla/5.0",
    });
    const failed = await payloadOf({
      type: "email.failed",
      data: { email_id: "email_1", failed: { reason: "reached_daily_quota" } },
    });
    expect(failed.reason).toBe("reached_daily_quota");
    const contact = await payloadOf({
      type: "contact.created",
      created_at: "2026-11-17T19:32:22.980Z",
      data: {
        id: "contact_1",
        segment_ids: ["seg_1"],
        created_at: "2026-11-17T19:32:22.980Z",
        updated_at: "2026-11-17T19:32:22.980Z",
        email: "ada@example.com",
        first_name: null,
        unsubscribed: false,
      },
    });
    expect(contact.email).toBeNull();
    expect(contact.contact).toEqual({
      id: "contact_1",
      email: "ada@example.com",
      firstName: null,
      lastName: null,
      unsubscribed: false,
      createdAt: "2026-11-17T19:32:22.980Z",
      properties: {},
      updatedAt: "2026-11-17T19:32:22.980Z",
      segmentIds: ["seg_1"],
    });
  });

  test("rejects unsigned, stale and tampered requests", async () => {
    const request = await signedRequest(bounced);
    expect(await parse({ ...request, headers: {} as never })).toEqual({
      response: {
        status: 401,
        headers: {},
        body: { error: "The request has no Svix signature headers." },
      },
    });
    expect(await parse({ ...request, text: `${request.text} ` })).toMatchObject({
      response: { status: 401 },
    });
    expect(await parse(await signedRequest(bounced, webhookInstall, 600))).toMatchObject({
      response: { status: 401 },
    });
    const other = { signingSecret: `whsec_${btoa("another secret")}` };
    expect(await parse(await signedRequest(bounced, other))).toMatchObject({
      response: { status: 401 },
    });
  });

  test("answers events outside the choice without starting a run", async () => {
    const request = await signedRequest(bounced);
    const skipped = { response: { status: 200, headers: {}, body: { skipped: true } } };
    expect(await parse(request, { events: "delivered" })).toEqual(skipped);
    expect(await parse(request, { events: "contacts" })).toEqual(skipped);
    expect(await parse(request, { events: "bounced" })).toHaveProperty("payload");
    expect(await parse(request, { events: "emails" })).toHaveProperty("payload");
    expect(
      await parse(request, { events: "custom", customEvents: "email.complained\nEmail.Bounced" }),
    ).toHaveProperty("payload");
  });

  test("reads custom event types", () => {
    expect(eventPatternsOf("all", "")).toBeNull();
    expect(eventPatternsOf("clicked", "")).toEqual(["email.clicked"]);
    expect(eventPatternsOf("custom", "email.sent, contact.*\ncontact.topics.updated")).toEqual([
      "email.sent",
      "contact.*",
      "contact.topics.updated",
    ]);
    expect(() => eventPatternsOf("custom", "bounced")).toThrow("is not an event type");
    expect(() => eventPatternsOf("custom", " ")).toThrow("at least one event type");
    expect(isWanted("contact.updated", ["contact.*"])).toBe(true);
    expect(isWanted("contacts.updated", ["contact.*"])).toBe(false);
    expect(isWanted(null, ["contact.*"])).toBe(false);
  });

  test("the trigger asks for event types when the list is empty", () => {
    const validate = nodeOf("resend.event")?.validate;
    expect(validate?.({ events: "custom", customEvents: "" })).toBe(
      "Enter at least one event type.",
    );
    expect(validate?.({ events: "all" })).toBeNull();
  });
});
