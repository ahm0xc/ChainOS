import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import {
  buttonVariableSourceOf,
  choiceSourceOf,
  textParametersOf,
  variableSourceOf,
} from "./input.ts";
import { signatureOf, verifyTokenOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

const account = {
  accessToken: "EAAtest-token",
  phoneNumberId: "106540352242922",
  businessAccountId: "102290129340398",
  appSecret: "0123456789abcdef",
};
const base = "https://graph.facebook.com/v27.0";
const hookUrl = "https://app.test/api/hooks/abc";
const phoneUrl = `${base}/${account.phoneNumberId}`;
const messagesUrl = `${phoneUrl}/messages`;

function ok(body: JsonValue): Reply {
  return { body };
}

function failed(code: number, message = "Meta said no", status = 400): Reply {
  return { status, body: { error: { code, message } } };
}

const sent = () => ok({ contacts: [{ wa_id: "15550100000" }], messages: [{ id: "wamid.OUT" }] });

function fakeHttp(replies: Reply[], download?: Partial<HttpFileResponse>) {
  const requests: PluginHttpRequest[] = [];
  const downloads: { input: PluginHttpRequest; file: { name: string; mimeType?: string } }[] = [];
  const queue = [...replies];
  return {
    requests,
    downloads,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply = queue.shift() ?? sent();
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
      },
      downloadFile: async (
        input: PluginHttpRequest,
        file: { name: string; mimeType?: string },
      ): Promise<HttpFileResponse> => {
        downloads.push({ input, file });
        return {
          status: 200,
          headers: {},
          body: "",
          file: fileValueOf({
            name: file.name,
            mimeType: file.mimeType ?? "application/octet-stream",
            bytes: new Uint8Array([1, 2]),
          }),
          ...download,
        };
      },
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  options: { installed?: InstallValues; download?: Partial<HttpFileResponse> } = {},
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const fake = fakeHttp(replies, options.download);
  const result = await definition.run({
    node: { config },
    config: definition.config.parse(config),
    installed: options.installed ?? account,
    http: fake.http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, ...fake };
}

function trigger() {
  const definition = nodeOf("whatsapp.event")!;
  return { definition, webhook: definition.trigger!.webhook! };
}

function hook(replies: Reply[], config: Record<string, JsonValue> = {}, url = hookUrl) {
  const { definition, webhook } = trigger();
  const fake = fakeHttp(replies);
  const context = {
    config: definition.config.parse(config),
    installed: account,
    http: fake.http,
    webhookUrl: url,
  } as never;
  return {
    ...fake,
    enable: () => webhook.enable!(context),
    disable: () => webhook.disable!(context),
  };
}

function parse(
  request: { method: string; headers?: Record<string, string>; query?: Record<string, string> },
  body: JsonValue = null,
  config: Record<string, JsonValue> = {},
) {
  const { definition, webhook } = trigger();
  return webhook.parse({
    request: {
      method: request.method,
      headers: request.headers ?? {},
      query: request.query ?? {},
      body,
      text: body === null ? "" : JSON.stringify(body),
    },
    config: definition.config.parse(config) as never,
    installed: account,
    state: null,
  });
}

async function receive(body: JsonValue, config: Record<string, JsonValue> = {}) {
  const signature = await signatureOf(account.appSecret, JSON.stringify(body));
  return parse({ method: "POST", headers: { "x-hub-signature-256": signature } }, body, config);
}

async function payloadOf(body: JsonValue, config: Record<string, JsonValue> = {}) {
  const result = await receive(body, config);
  if (!("payload" in result)) throw new Error("The delivery was skipped.");
  return result.payload as Record<string, JsonValue> & { events: Record<string, JsonValue>[] };
}

async function isStarted(body: JsonValue, config: Record<string, JsonValue> = {}) {
  return "payload" in (await receive(body, config));
}

function delivery(value: Record<string, JsonValue>, phoneNumberId = account.phoneNumberId) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: account.businessAccountId,
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { phone_number_id: phoneNumberId },
              ...value,
            },
          },
        ],
      },
    ],
  };
}

function message(type: string, content: JsonValue, extra: Record<string, JsonValue> = {}) {
  return {
    id: "wamid.IN",
    from: "15550100000",
    from_user_id: "US.123",
    timestamp: "1768469400",
    type,
    [type]: content,
    ...extra,
  };
}

const contacts = [{ profile: { name: "Jane" }, wa_id: "15550100000", user_id: "US.123" }];
const textDelivery = delivery({ contacts, messages: [message("text", { body: "Hi" })] });
const pressDelivery = delivery({
  contacts,
  messages: [
    message(
      "interactive",
      { type: "button_reply", button_reply: { id: "yes", title: "Yes please" } },
      { context: { id: "wamid.ASKED" } },
    ),
  ],
});
const statusDelivery = delivery({
  statuses: [
    {
      id: "wamid.OUT",
      status: "failed",
      timestamp: "1768469400",
      recipient_id: "15550100000",
      errors: [{ code: 131047, title: "Re-engagement message" }],
    },
  ],
});

async function thrownBy(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Nothing was thrown.");
}

describe("whatsapp plugin", () => {
  test("is registered and tests the phone number", async () => {
    expect(plugins.find((item) => item.id === "whatsapp")?.hosts).toEqual([
      "graph.facebook.com",
      "lookaside.fbsbx.com",
    ]);
    const fake = fakeHttp([ok({ display_phone_number: "+1 555 010 0000", verified_name: "Shop" })]);
    const result = await installOf("whatsapp", "account")?.test?.({
      values: account,
      http: fake.http,
      net: noNet,
    });
    expect(result).toBe("+1 555 010 0000, Shop");
    expect(fake.requests[0]).toMatchObject({
      url: phoneUrl,
      headers: { Authorization: `Bearer ${account.accessToken}` },
      query: { fields: "display_phone_number,verified_name" },
      sameOrigin: true,
    });
  });
});

describe("whatsapp webhook", () => {
  test("the verification request gets the challenge back as plain text", async () => {
    const token = await verifyTokenOf(account);
    const query = {
      "hub.mode": "subscribe",
      "hub.verify_token": token,
      "hub.challenge": "1158201444",
    };
    expect(await parse({ method: "GET", query })).toEqual({
      response: {
        status: 200,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
        body: "1158201444",
      },
    });
    for (const wrong of [{ "hub.verify_token": "nope" }, { "hub.mode": "unsubscribe" }]) {
      expect(await parse({ method: "GET", query: { ...query, ...wrong } })).toMatchObject({
        response: { status: 403 },
      });
    }
    expect(trigger().webhook.method?.({} as never)).toBe("ANY");
    expect(await parse({ method: "PUT" })).toMatchObject({ response: { status: 405 } });
  });

  test("a missing or wrong signature is refused", async () => {
    const other = await signatureOf("another secret", JSON.stringify(textDelivery));
    const refused: Record<string, string>[] = [
      {},
      { "x-hub-signature-256": "sha256=00" },
      { "x-hub-signature-256": other },
    ];
    for (const headers of refused) {
      expect(await parse({ method: "POST", headers }, textDelivery)).toMatchObject({
        response: { status: 401 },
      });
    }
  });

  test("a text message is flattened", async () => {
    const payload = await payloadOf(textDelivery);
    expect(payload).toMatchObject({
      eventType: "message",
      messageId: "wamid.IN",
      from: "15550100000",
      fromUserId: "US.123",
      name: "Jane",
      type: "text",
      text: "Hi",
      buttonId: null,
      file: null,
      timestamp: "2026-01-15T09:30:00.000Z",
      raw: textDelivery,
    });
    expect(payload.events).toHaveLength(1);
  });

  test("replies, template buttons, media, location and reactions", async () => {
    expect(await payloadOf(pressDelivery, { events: "replies" })).toMatchObject({
      text: "Yes please",
      buttonId: "yes",
      buttonTitle: "Yes please",
      replyToMessageId: "wamid.ASKED",
    });
    const list = { type: "list_reply", list_reply: { id: "mon", title: "Monday" } };
    expect(await payloadOf(delivery({ messages: [message("interactive", list)] }))).toMatchObject({
      buttonId: "mon",
      buttonTitle: "Monday",
    });
    expect(
      await payloadOf(delivery({ messages: [message("button", { text: "Stop", payload: "s" })] })),
    ).toMatchObject({ text: "Stop", buttonId: "s" });
    const image = { id: "9", mime_type: "image/jpeg", sha256: "abc", caption: "Look" };
    expect(await payloadOf(delivery({ messages: [message("image", image)] }))).toMatchObject({
      text: "Look",
      file: { mediaId: "9", type: "image", name: null, mimeType: "image/jpeg", sha256: "abc" },
    });
    const place = { latitude: 1.5, longitude: 2, name: "Cafe" };
    expect(await payloadOf(delivery({ messages: [message("location", place)] }))).toMatchObject({
      location: { latitude: 1.5, longitude: 2, name: "Cafe", address: null },
    });
    const reaction = { message_id: "wamid.OUT", emoji: "👍" };
    expect(await payloadOf(delivery({ messages: [message("reaction", reaction)] }))).toMatchObject({
      text: "👍",
      replyToMessageId: "wamid.OUT",
    });
  });

  test("status events carry the recipient and the error", async () => {
    expect(await payloadOf(statusDelivery, { events: "statuses" })).toMatchObject({
      eventType: "status",
      messageId: "wamid.OUT",
      status: "failed",
      recipient: "15550100000",
      errorCode: 131047,
      errorMessage: expect.stringContaining("Send Template"),
    });
  });

  test("each event choice keeps only its kind", async () => {
    const wanted: Record<string, boolean[]> = {
      messages: [true, true, false],
      replies: [false, true, false],
      statuses: [false, false, true],
      all: [true, true, true],
    };
    for (const [events, expected] of Object.entries(wanted)) {
      const actual = [];
      for (const body of [textDelivery, pressDelivery, statusDelivery]) {
        actual.push(await isStarted(body, { events }));
      }
      expect([events, actual]).toEqual([events, expected]);
    }
  });

  test("the sender filter accepts any written form", async () => {
    expect(await isStarted(textDelivery, { senders: "+1 (555) 010-0000" })).toBe(true);
    expect(await isStarted(textDelivery, { senders: "US.123" })).toBe(true);
    expect(await isStarted(textDelivery, { senders: "+44 20 7946 0000" })).toBe(false);
    expect(await isStarted(statusDelivery, { events: "all", senders: "15550100000" })).toBe(true);
  });

  test("a batch starts one run listing every matching event", async () => {
    const body = delivery({
      contacts,
      messages: [
        message("text", { body: "one" }),
        message("text", { body: "two" }, { from: "442079460000", id: "wamid.2" }),
      ],
      statuses: [{ id: "wamid.OUT", status: "read" }],
    });
    const payload = await payloadOf(body);
    expect(payload.text).toBe("one");
    expect(payload.events.map((event) => event.text)).toEqual(["one", "two"]);
    expect((await payloadOf(body, { events: "all" })).events).toHaveLength(3);
  });

  test("other numbers and other payloads are skipped", async () => {
    expect(
      await receive(delivery({ messages: [message("text", { body: "Hi" })] }, "999999")),
    ).toEqual({ response: { status: 200, headers: {}, body: { skipped: true } } });
    expect(await isStarted({ object: "page", entry: [] })).toBe(false);
  });

  test("enable subscribes the app and the account, then overrides the number", async () => {
    const fake = hook([
      ok({ webhook_configuration: { application: "https://other.test" } }),
      ok({ id: "555" }),
      ok({ data: [] }),
      ok({ success: true }),
      ok({ data: [] }),
      ok({ success: true }),
      ok({ success: true }),
    ]);
    await fake.enable();
    const token = await verifyTokenOf(account);
    expect(fake.requests.map((request) => [request.method, request.url])).toEqual([
      ["GET", phoneUrl],
      ["GET", `${base}/app`],
      ["GET", `${base}/555/subscriptions`],
      ["POST", `${base}/555/subscriptions`],
      ["GET", `${base}/${account.businessAccountId}/subscribed_apps`],
      ["POST", `${base}/${account.businessAccountId}/subscribed_apps`],
      ["POST", phoneUrl],
    ]);
    expect(fake.requests[3]?.headers?.Authorization).toBe(`Bearer 555|${account.appSecret}`);
    expect(Object.fromEntries(new URLSearchParams(fake.requests[3]?.body ?? ""))).toEqual({
      object: "whatsapp_business_account",
      callback_url: hookUrl,
      verify_token: token,
      fields: "messages",
    });
    expect(fake.requests[6]?.json).toEqual({
      webhook_configuration: { override_callback_uri: hookUrl, verify_token: token },
    });
  });

  test("enable leaves existing subscriptions alone", async () => {
    const fake = hook([
      ok({ webhook_configuration: { phone_number: hookUrl } }),
      ok({ id: "555" }),
      ok({
        data: [
          { object: "whatsapp_business_account", active: true, fields: [{ name: "messages" }] },
        ],
      }),
      ok({ data: [{ whatsapp_business_api_data: { id: "555" } }] }),
      ok({ success: true }),
    ]);
    await fake.enable();
    expect(fake.requests).toHaveLength(5);
  });

  test("enable refuses a number that sends events elsewhere", async () => {
    const fake = hook([ok({ webhook_configuration: { phone_number: "https://other.test/h" } })]);
    await expect(fake.enable()).rejects.toThrow("already sends its events");
    expect(fake.requests).toHaveLength(1);
  });

  test("enable explains an app that does not send messages and a bad secret", async () => {
    const other = hook([
      ok({}),
      ok({ id: "555" }),
      ok({
        data: [{ object: "whatsapp_business_account", callback_url: "https://x.test", fields: [] }],
      }),
    ]);
    await expect(other.enable()).rejects.toThrow("messages field");
    const secret = hook([ok({}), ok({ id: "555" }), failed(190, "bad signature")]);
    await expect(secret.enable()).rejects.toThrow("app secret");
  });

  test("enable checks the sender list and the address before calling Meta", async () => {
    for (const fake of [hook([], { senders: "bob" }), hook([], {}, "http://localhost/h")]) {
      await expect(fake.enable()).rejects.toThrow();
      expect(fake.requests).toHaveLength(0);
    }
  });

  test("disable only removes its own override", async () => {
    const other = hook([ok({ webhook_configuration: { phone_number: "https://other.test/h" } })]);
    await other.disable();
    expect(other.requests).toHaveLength(1);
    const own = hook([ok({ webhook_configuration: { phone_number: hookUrl } }), ok({})]);
    await own.disable();
    expect(own.requests[1]?.json).toEqual({
      webhook_configuration: { override_callback_uri: "" },
    });
  });
});

describe("whatsapp actions", () => {
  test("send message", async () => {
    const { output, requests } = await runAction("whatsapp.send_message", {
      to: "+1 (555) 010-0000",
      text: "Hi",
      previewUrl: "yes",
      replyToMessageId: "wamid.IN",
    });
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: messagesUrl,
      json: {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: "15550100000",
        type: "text",
        text: { body: "Hi", preview_url: true },
        context: { message_id: "wamid.IN" },
      },
    });
    expect(output).toEqual({
      messageId: "wamid.OUT",
      to: "15550100000",
      waId: "15550100000",
      messageStatus: null,
    });
  });

  test("a user ID is sent as the recipient", async () => {
    const { requests } = await runAction("whatsapp.send_message", { to: "US.123", text: "Hi" });
    expect(requests[0]?.json).toMatchObject({ recipient: "US.123" });
    expect(requests[0]?.json).not.toHaveProperty("to");
  });

  test("input is checked before calling Meta", async () => {
    await expect(
      runAction("whatsapp.send_message", { to: "15550100000", text: "x".repeat(4097) }),
    ).rejects.toThrow("at most 4096");
    await expect(runAction("whatsapp.send_message", { to: "bob", text: "x" })).rejects.toThrow(
      "not a phone number",
    );
    await expect(
      runAction("whatsapp.send_media", {
        to: "15550100000",
        file: "https://a.test/a.png",
        caption: "x".repeat(1025),
      }),
    ).rejects.toThrow("at most 1024");
    const to = "15550100000";
    const buttons = (value: string) =>
      runAction("whatsapp.send_buttons", { to, body: "Pick", buttons: value });
    await expect(buttons("a\nb\nc\nd")).rejects.toThrow("at most 3");
    await expect(buttons("x".repeat(21))).rejects.toThrow("at most 20");
    await expect(
      runAction("whatsapp.send_buttons", {
        to,
        body: "Pick",
        type: "list",
        buttonText: "Open",
        rows: Array.from({ length: 11 }, (_, index) => `Row ${index}`).join("\n"),
      }),
    ).rejects.toThrow("at most 10");
  });

  test("send template with header, body and buttons", async () => {
    const { requests } = await runAction("whatsapp.send_template", {
      to: "15550100000",
      template: "order_update",
      language: "en_US",
      bodyVariables: "Jane\n1042",
      headerType: "image",
      headerMedia: "https://a.test/a.png",
      buttonVariables: "0 | 1042\n1 | quick_reply | cancel\n2 | copy_code | SAVE",
    });
    expect(requests[0]?.json).toMatchObject({
      type: "template",
      template: {
        name: "order_update",
        language: { code: "en_US" },
        components: [
          {
            type: "header",
            parameters: [{ type: "image", image: { link: "https://a.test/a.png" } }],
          },
          {
            type: "body",
            parameters: [
              { type: "text", text: "Jane" },
              { type: "text", text: "1042" },
            ],
          },
          {
            type: "button",
            sub_type: "url",
            index: "0",
            parameters: [{ type: "text", text: "1042" }],
          },
          {
            type: "button",
            sub_type: "quick_reply",
            index: "1",
            parameters: [{ type: "payload", payload: "cancel" }],
          },
          {
            type: "button",
            sub_type: "copy_code",
            index: "2",
            parameters: [{ type: "coupon_code", coupon_code: "SAVE" }],
          },
        ],
      },
    });
  });

  test("named template variables and no variables", async () => {
    const named = await runAction("whatsapp.send_template", {
      to: "15550100000",
      template: "hello",
      bodyVariables: '{"first_name": "Jane"}',
      headerType: "text",
      headerText: "Sale",
    });
    expect(named.requests[0]?.json).toMatchObject({
      template: {
        components: [
          { type: "header", parameters: [{ type: "text", text: "Sale" }] },
          {
            type: "body",
            parameters: [{ type: "text", parameter_name: "first_name", text: "Jane" }],
          },
        ],
      },
    });
    const plain = await runAction("whatsapp.send_template", {
      to: "15550100000",
      template: "hello",
    });
    expect(plain.requests[0]?.json).toMatchObject({
      template: { name: "hello", language: { code: "en_US" } },
    });
    expect(JSON.stringify(plain.requests[0]?.json)).not.toContain("components");
  });

  test("a workflow file is uploaded and sent by ID", async () => {
    const file = fileValueOf({
      name: "bill.pdf",
      mimeType: "application/pdf",
      bytes: new TextEncoder().encode("pdfdata"),
    });
    const { requests } = await runAction(
      "whatsapp.send_media",
      { to: "15550100000", kind: "document", file, caption: "Bill" },
      [ok({ id: "777" })],
    );
    expect(requests[0]?.url).toBe(`${phoneUrl}/media`);
    const form = new TextDecoder().decode(requests[0]?.bodyBytes);
    expect(form).toContain('name="messaging_product"\r\n\r\nwhatsapp');
    expect(form).toContain('filename="bill.pdf"\r\nContent-Type: application/pdf');
    expect(requests[1]?.json).toMatchObject({
      type: "document",
      document: { id: "777", caption: "Bill", filename: "bill.pdf" },
    });
  });

  test("audio takes no caption", async () => {
    const { requests } = await runAction("whatsapp.send_media", {
      to: "15550100000",
      kind: "audio",
      file: "123",
      caption: "ignored",
    });
    expect(requests[0]?.json).toMatchObject({ audio: { id: "123" } });
    expect(JSON.stringify(requests[0]?.json)).not.toContain("ignored");
  });

  test("buttons, lists and links", async () => {
    const to = "15550100000";
    const reply = await runAction("whatsapp.send_buttons", {
      to,
      body: "Ok?",
      buttons: "Approve | yes\nReject",
    });
    expect(reply.requests[0]?.json).toMatchObject({
      interactive: {
        type: "button",
        body: { text: "Ok?" },
        action: {
          buttons: [
            { type: "reply", reply: { id: "yes", title: "Approve" } },
            { type: "reply", reply: { id: "Reject", title: "Reject" } },
          ],
        },
      },
    });
    const list = await runAction("whatsapp.send_buttons", {
      to,
      body: "When?",
      header: "Booking",
      type: "list",
      buttonText: "Times",
      rows: [{ id: "mon", title: "Monday", description: "Morning" }],
    });
    expect(list.requests[0]?.json).toMatchObject({
      interactive: {
        type: "list",
        header: { type: "text", text: "Booking" },
        action: {
          button: "Times",
          sections: [{ rows: [{ id: "mon", title: "Monday", description: "Morning" }] }],
        },
      },
    });
    const link = await runAction("whatsapp.send_buttons", {
      to,
      body: "Track",
      type: "link",
      linkText: "Open",
      url: "https://a.test/1",
    });
    expect(link.requests[0]?.json).toMatchObject({
      interactive: {
        type: "cta_url",
        action: { name: "cta_url", parameters: { display_text: "Open", url: "https://a.test/1" } },
      },
    });
  });

  test("location, reaction and read receipts", async () => {
    const location = await runAction("whatsapp.send_location", {
      to: "15550100000",
      latitude: "37.4",
      longitude: -122.1,
      name: "Cafe",
    });
    expect(location.requests[0]?.json).toMatchObject({
      type: "location",
      location: { latitude: 37.4, longitude: -122.1, name: "Cafe" },
    });
    const removed = await runAction("whatsapp.react", {
      to: "15550100000",
      messageId: "wamid.IN",
    });
    expect(removed.requests[0]?.json).toMatchObject({
      type: "reaction",
      reaction: { message_id: "wamid.IN", emoji: "" },
    });
    const read = await runAction("whatsapp.mark_read", { messageId: "wamid.IN", typing: "yes" }, [
      ok({ success: true }),
    ]);
    expect(read.requests[0]?.json).toEqual({
      messaging_product: "whatsapp",
      status: "read",
      message_id: "wamid.IN",
      typing_indicator: { type: "text" },
    });
  });

  test("download media takes the trigger's file", async () => {
    const { output, requests, downloads } = await runAction(
      "whatsapp.download_media",
      { mediaId: { mediaId: "9", mimeType: "audio/ogg; codecs=opus", name: null } },
      [ok({ url: "https://lookaside.fbsbx.com/x", mime_type: "audio/ogg; codecs=opus" })],
    );
    expect(requests[0]).toMatchObject({
      url: `${base}/9`,
      query: { phone_number_id: account.phoneNumberId },
    });
    expect(downloads[0]?.input).toMatchObject({
      url: "https://lookaside.fbsbx.com/x",
      headers: { Authorization: `Bearer ${account.accessToken}` },
      sameOrigin: true,
    });
    expect(downloads[0]?.file.name).toBe("9.ogg");
    expect(output.file).toMatchObject({ name: "9.ogg", size: 2 });
    await expect(runAction("whatsapp.download_media", { mediaId: "../me" })).rejects.toThrow(
      "media ID",
    );
  });

  test("list templates follows pages up to the limit", async () => {
    const template = { id: "1", name: "a", language: "en", status: "APPROVED", components: [] };
    const { output, requests } = await runAction(
      "whatsapp.list_templates",
      { status: "APPROVED" },
      [
        ok({ data: [template], paging: { cursors: { after: "c1" }, next: "https://n" } }),
        ok({ data: [template], paging: { cursors: { after: "c2" } } }),
      ],
    );
    expect(requests[1]?.query).toMatchObject({ after: "c1", status: "APPROVED" });
    expect(output).toMatchObject({ count: 2, hasMore: false });
  });

  test("list templates stops on an empty page or a repeated cursor", async () => {
    const template = { id: "1", name: "a", language: "en", status: "APPROVED", components: [] };
    const page = (data: JsonValue[], after: string) =>
      ok({ data, paging: { cursors: { after }, next: "https://n" } });
    const empty = await runAction("whatsapp.list_templates", {}, [page([], "c1")]);
    expect(empty.requests).toHaveLength(1);
    expect(empty.output).toMatchObject({ count: 0, hasMore: false });
    const repeated = await runAction("whatsapp.list_templates", {}, [
      page([template], "c1"),
      page([template], "c1"),
    ]);
    expect(repeated.requests).toHaveLength(2);
    expect(repeated.output).toMatchObject({ count: 2, hasMore: false });
  });

  test("values filled into buttons and rows cannot change the other buttons", async () => {
    const values: Record<string, JsonValue> = { name: "Ann|no\nThird", blank: "" };
    const evaluate = async (expression: string) => values[expression] ?? "";
    expect(
      await choiceSourceOf("Hi {{ name }} | yes\n{{ blank }}\n{{ name }}", "", evaluate),
    ).toEqual([
      { title: "Hi Ann|no\nThird", id: "yes", description: "" },
      { title: "Ann|no\nThird", id: "", description: "" },
    ]);
    expect(await choiceSourceOf('[{"title": "{{ name }}"}]', "", evaluate)).toBe(
      '[{"title": "Ann|no\\nThird"}]',
    );
    expect(await buttonVariableSourceOf("0 | url | {{ name }}", "", evaluate)).toEqual([
      { index: "0", type: "url", value: "Ann|no\nThird" },
    ]);
    await expect(buttonVariableSourceOf("0 {{ name }}\nx", "", evaluate)).rejects.toThrow(
      "position",
    );
  });

  test("a value filled into a template variable stays in its own position", async () => {
    const values: Record<string, JsonValue> = { first: "", code: "A\nB" };
    const evaluate = async (expression: string) => values[expression] ?? "";
    const blank = await variableSourceOf("{{ first }}\n{{ code }}", "", evaluate);
    expect(blank).toEqual(["", "A\nB"]);
    expect(() => textParametersOf(blank, "Body variables")).toThrow("empty");
    expect(await variableSourceOf("{{ code }}", "A\nB", evaluate)).toEqual(["A\nB"]);
    expect(await variableSourceOf("{{ code }}", ["A", "B"], evaluate)).toEqual(["A", "B"]);
    const { requests } = await runAction("whatsapp.send_template", {
      to: "15550100000",
      template: "hello",
      bodyVariables: "one\ntwo",
    });
    expect(requests[0]?.json).toMatchObject({
      template: { components: [{ type: "body", parameters: [{ text: "one" }, { text: "two" }] }] },
    });
  });

  test("errors are plain and never carry secrets", async () => {
    const config = { to: "15550100000", text: "Hi" };
    for (const [code, expected] of [
      [190, "access token"],
      [130429, "rate limiting"],
      [131030, "recipient list"],
      [131026, "could not deliver"],
      [131047, "Send Template"],
      [100, "Meta said no (error 100)"],
    ] as const) {
      await expect(runAction("whatsapp.send_message", config, [failed(code)])).rejects.toThrow(
        expected,
      );
    }
    const echoed = await thrownBy(
      runAction("whatsapp.send_message", config, [
        failed(100, `bad ${account.accessToken} ${account.appSecret}`),
      ]),
    );
    expect(echoed.message).toContain("bad *** ***");
    const definition = nodeOf("whatsapp.send_message")!;
    const broken = await thrownBy(
      definition.run!({
        config: definition.config.parse(config),
        node: { config },
        installed: account,
        http: {
          request: async () => {
            throw new Error(`failed with ${account.accessToken}`);
          },
        },
      } as never),
    );
    expect(broken.message).toBe("failed with ***");
  });
});
