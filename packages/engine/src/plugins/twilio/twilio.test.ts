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
import { installOf, nodeOf, plugins } from "../registry.ts";
import { paramsOf, signatureOf } from "./webhook.ts";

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

const accountSid = "AC00000000000000000000000000000000";

const authToken = "auth_token";

const install: InstallValues = { accountSid, authToken };

const keyInstall: InstallValues = {
  accountSid,
  apiKeySid: "SK_test_key",
  apiKeySecret: "key_secret",
};

const base = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}`;

const messageSid = "SM1f0e8ae6ade43cb3c0ce4525424e404f";

const callSid = "CA42ed11f93dc08b952027ffbc406d0868";

const numberSid = "PN2a0747eba6abf96b7e3c3ff0b4530f6e";

const hookUrl = "https://chainos.example.com/api/hooks/token-1";

const rawMessage = {
  sid: messageSid,
  to: "+14155550123",
  from: "+14155550100",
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
  date_created: "Thu, 03 Dec 2026 09:30:00 +0000",
  date_sent: null,
  date_updated: "Thu, 03 Dec 2026 09:30:00 +0000",
};

const rawCall = {
  sid: callSid,
  to: "+14155550123",
  from: "+14155550100",
  status: "completed",
  direction: "outbound-api",
  duration: "42",
  price: "-0.014",
  price_unit: "USD",
  start_time: "Thu, 03 Dec 2026 09:30:00 +0000",
  end_time: "Thu, 03 Dec 2026 09:30:42 +0000",
  date_created: "Thu, 03 Dec 2026 09:29:55 +0000",
  date_updated: "Thu, 03 Dec 2026 09:30:42 +0000",
};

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
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function formOf(request: PluginHttpRequest | undefined) {
  return paramsOf(request?.body ?? "");
}

function webhookOf(type: string) {
  const definition = nodeOf(type);
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error(`${type} is not registered.`);
  return { definition, webhook };
}

async function deliver(
  type: string,
  fields: Record<string, string>,
  config: Record<string, JsonValue> = {},
  options: {
    token?: string;
    installed?: InstallValues | null;
    signedUrl?: string;
    headers?: Record<string, string>;
    url?: string;
  } = {},
): Promise<WebhookParseResult> {
  const { definition, webhook } = webhookOf(type);
  const text = new URLSearchParams(fields).toString();
  const signature = await signatureOf(
    options.token ?? authToken,
    options.signedUrl ?? hookUrl,
    paramsOf(text),
  );
  return webhook.parse({
    request: {
      method: "POST",
      url: options.url ?? hookUrl,
      headers: { "x-twilio-signature": signature, ...options.headers },
      query: {},
      body: fields,
      text,
    },
    config: definition.config.parse(config),
    installed: options.installed === undefined ? install : options.installed,
  });
}

function payloadOf(result: WebhookParseResult) {
  if (!("payload" in result)) throw new Error("The delivery started no run.");
  return result.payload as Record<string, JsonValue>;
}

function hookOf(replies: Reply[]) {
  const { http, requests } = fakeHttp(replies);
  return {
    requests,
    context: { http, installed: install, webhookUrl: hookUrl, net: noNet } as never,
  };
}

const incomingSms = {
  MessageSid: messageSid,
  SmsSid: messageSid,
  AccountSid: accountSid,
  From: "+14155550123",
  To: "+14155550100",
  Body: "Where is my order?",
  NumMedia: "0",
  NumSegments: "1",
  FromCity: "SAN FRANCISCO",
  FromCountry: "US",
};

const incomingCall = {
  CallSid: callSid,
  AccountSid: accountSid,
  From: "+14155550123",
  To: "+14155550100",
  CallStatus: "ringing",
  Direction: "inbound",
};

describe("twilio plugin", () => {
  test("is registered with its nodes and one install", () => {
    const plugin = plugins.find((item) => item.id === "twilio");
    expect(plugin?.name).toBe("Twilio");
    expect(installOf("twilio", "account")?.fields.map((field) => field.name)).toEqual([
      "accountSid",
      "authToken",
      "apiKeySid",
      "apiKeySecret",
    ]);
    for (const name of [
      "send_sms",
      "send_mms",
      "send_whatsapp",
      "make_call",
      "get_message",
      "list_messages",
      "get_call",
      "list_calls",
      "lookup_number",
      "list_phone_numbers",
    ]) {
      expect(nodeOf(`twilio.${name}`)?.run).toBeDefined();
    }
    for (const name of ["incoming_message", "incoming_call", "message_status", "call_status"]) {
      expect(nodeOf(`twilio.${name}`)?.trigger?.webhook).toBeDefined();
    }
  });
});

describe("twilio credentials", () => {
  test("the Auth Token signs requests with the Account SID", async () => {
    const { requests } = await runAction(
      "twilio.send_sms",
      { to: "+14155550123", from: "+14155550100", body: "Hi" },
      [{ body: rawMessage }],
    );
    expect(requests[0]?.headers?.Authorization).toBe(`Basic ${btoa(`${accountSid}:auth_token`)}`);
  });

  test("an API key signs requests when it is filled in", async () => {
    const { requests } = await runAction(
      "twilio.send_sms",
      { to: "+14155550123", from: "+14155550100", body: "Hi" },
      [{ body: rawMessage }],
      { ...keyInstall, authToken },
    );
    expect(requests[0]?.headers?.Authorization).toBe(
      `Basic ${btoa(`${keyInstall.apiKeySid}:key_secret`)}`,
    );
  });

  test("half an API key and a malformed Account SID are refused", async () => {
    const config = { to: "+14155550123", from: "+14155550100", body: "Hi" };
    await expect(
      runAction("twilio.send_sms", config, [], { accountSid, apiKeySid: "SK1" }),
    ).rejects.toThrow("Enter both the API key SID and its secret");
    await expect(
      runAction("twilio.send_sms", config, [], { accountSid: "nope", authToken }),
    ).rejects.toThrow("starts with AC");
    await expect(runAction("twilio.send_sms", config, [], { accountSid })).rejects.toThrow(
      "no Auth Token or API key",
    );
  });

  test("the install test names the account", async () => {
    const { http, requests } = fakeHttp([{ body: { friendly_name: "Acme" } }]);
    const message = await installOf("twilio", "account")?.test?.({
      values: install,
      http,
      net: noNet,
    });
    expect(message).toBe("Connected to Twilio as Acme.");
    expect(requests[0]?.url).toBe(`${base}.json`);
  });

  test("the install test of an API key reads messages and asks for the Auth Token", async () => {
    const { http, requests } = fakeHttp([{ body: { messages: [] } }]);
    const message = await installOf("twilio", "account")?.test?.({
      values: keyInstall,
      http,
      net: noNet,
    });
    expect(message).toContain("Add the Auth Token");
    expect(requests[0]?.url).toBe(`${base}/Messages.json`);
  });

  test("rejected credentials are explained", async () => {
    await expect(
      runAction("twilio.get_call", { call: callSid }, [
        { status: 401, body: { code: 20003, message: "Authenticate" } },
      ]),
    ).rejects.toThrow("Twilio did not accept the credentials");
  });
});

describe("twilio messages", () => {
  test("Send SMS posts a form and shapes the message", async () => {
    const { output, requests } = await runAction(
      "twilio.send_sms",
      {
        to: "+1 (415) 555-0123",
        from: "+14155550100",
        body: "Your order has shipped.",
        statusCallback: "https://chainos.example.com/api/hooks/status",
      },
      [{ status: 201, body: rawMessage }],
    );
    expect(requests[0]?.method).toBe("POST");
    expect(requests[0]?.url).toBe(`${base}/Messages.json`);
    expect(requests[0]?.headers?.["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(formOf(requests[0])).toEqual([
      ["To", "+14155550123"],
      ["From", "+14155550100"],
      ["Body", "Your order has shipped."],
      ["StatusCallback", "https://chainos.example.com/api/hooks/status"],
    ]);
    expect(output).toMatchObject({
      sid: messageSid,
      to: "+14155550123",
      channel: "sms",
      status: "queued",
      segments: 1,
      mediaCount: 0,
      price: null,
      createdAt: "2026-12-03T09:30:00.000Z",
      sentAt: null,
    });
  });

  test("a Messaging Service SID in From is sent as the service", async () => {
    const service = "MG9752274e9e519418a7406176694466fa";
    const { requests } = await runAction(
      "twilio.send_sms",
      { to: "+14155550123", from: service, body: "Hi" },
      [{ body: rawMessage }],
    );
    expect(formOf(requests[0])).toContainEqual(["MessagingServiceSid", service]);
    expect(formOf(requests[0]).some(([name]) => name === "From")).toBe(false);
  });

  test("Send MMS repeats MediaUrl and needs at least one", async () => {
    const { requests } = await runAction(
      "twilio.send_mms",
      {
        to: "+14155550123",
        from: "+14155550100",
        mediaUrls: "https://example.com/w_300,h_200/a.jpg\nhttps://example.com/b.jpg",
      },
      [{ body: { ...rawMessage, num_media: "2" } }],
    );
    expect(formOf(requests[0]).filter(([name]) => name === "MediaUrl")).toEqual([
      ["MediaUrl", "https://example.com/w_300,h_200/a.jpg"],
      ["MediaUrl", "https://example.com/b.jpg"],
    ]);
    expect(formOf(requests[0]).some(([name]) => name === "Body")).toBe(false);
    await expect(
      runAction("twilio.send_mms", {
        to: "+14155550123",
        from: "+14155550100",
        mediaUrls: "not a url",
      }),
    ).rejects.toThrow("Each media URL must be a full address");
  });

  test("Send WhatsApp Message adds the prefix and sends text", async () => {
    const { output, requests } = await runAction(
      "twilio.send_whatsapp",
      { to: "+14155550123", from: "whatsapp:+14155238886", body: "Hello" },
      [{ body: { ...rawMessage, to: "whatsapp:+14155550123", from: "whatsapp:+14155238886" } }],
    );
    expect(formOf(requests[0])).toEqual([
      ["To", "whatsapp:+14155550123"],
      ["From", "whatsapp:+14155238886"],
      ["Body", "Hello"],
    ]);
    expect(output).toMatchObject({ channel: "whatsapp", to: "+14155550123" });
  });

  test("Send WhatsApp Message sends a template with its variables", async () => {
    const template = "HX2a0747eba6abf96b7e3c3ff0b4530f6e";
    const { requests } = await runAction(
      "twilio.send_whatsapp",
      {
        to: "+14155550123",
        from: "+14155238886",
        mode: "template",
        template,
        variables: '{ "1": "Ada", "2": 3 }',
      },
      [{ body: rawMessage }],
    );
    expect(formOf(requests[0])).toEqual([
      ["To", "whatsapp:+14155550123"],
      ["From", "whatsapp:+14155238886"],
      ["ContentSid", template],
      ["ContentVariables", '{"1":"Ada","2":"3"}'],
    ]);
    await expect(
      runAction("twilio.send_whatsapp", { to: "415 555", from: "+14155238886", body: "Hi" }),
    ).rejects.toThrow("is not a WhatsApp number");
  });

  test("Get Message reads the media of a picture message", async () => {
    const { output, requests } = await runAction("twilio.get_message", { message: messageSid }, [
      { body: { ...rawMessage, status: "delivered", num_media: "1", price: "-0.0200" } },
      {
        body: {
          media_list: [
            {
              sid: "ME557ce644e5ab84fa21cc21112e22c485",
              content_type: "image/jpeg",
              uri: `/2010-04-01/Accounts/${accountSid}/Messages/${messageSid}/Media/ME557ce644e5ab84fa21cc21112e22c485.json`,
            },
          ],
          next_page_uri: null,
        },
      },
    ]);
    expect(requests.map((request) => request.url)).toEqual([
      `${base}/Messages/${messageSid}.json`,
      `${base}/Messages/${messageSid}/Media.json`,
    ]);
    expect(output.price).toBe(-0.02);
    expect(output.media).toEqual([
      {
        sid: "ME557ce644e5ab84fa21cc21112e22c485",
        contentType: "image/jpeg",
        url: `${base}/Messages/${messageSid}/Media/ME557ce644e5ab84fa21cc21112e22c485`,
      },
    ]);
  });

  test("Get Message refuses a SID of the wrong kind and explains a missing one", async () => {
    await expect(runAction("twilio.get_message", { message: callSid })).rejects.toThrow(
      "is not a Twilio message SID",
    );
    await expect(
      runAction("twilio.get_message", { message: messageSid }, [
        { status: 404, body: { code: 20404, message: "Not found" } },
      ]),
    ).rejects.toThrow("Twilio could not find that message");
  });

  test("List Messages filters, follows pages and reports more", async () => {
    const next = `/2010-04-01/Accounts/${accountSid}/Messages.json?PageSize=3&Page=1&PageToken=PASM1`;
    const { output, requests } = await runAction(
      "twilio.list_messages",
      { to: "+14155550123", sentAfter: "2026-12-01", sentBefore: "2026-12-31", limit: "2" },
      [
        { body: { messages: [rawMessage], next_page_uri: next } },
        { body: { messages: [rawMessage, rawMessage], next_page_uri: null } },
      ],
    );
    expect(requests[0]?.url).toBe(`${base}/Messages.json`);
    expect(requests[0]?.query).toEqual({
      To: "+14155550123",
      "DateSent>": "2026-12-01",
      "DateSent<": "2026-12-31",
      PageSize: "3",
    });
    expect(requests[1]?.url).toBe(`https://api.twilio.com${next}`);
    expect(requests[1]?.query).toBeUndefined();
    expect(output.count).toBe(2);
    expect(output.hasMore).toBe(true);
  });
});

describe("twilio calls", () => {
  test("Make Call says a text with escaped TwiML", async () => {
    const { output, requests } = await runAction(
      "twilio.make_call",
      {
        to: "+14155550123",
        from: "+14155550100",
        text: "Tom & Jerry <3",
        voice: "alice",
        language: "en-GB",
        timeout: "20",
        detectMachine: "yes",
      },
      [{ status: 201, body: { ...rawCall, status: "queued", duration: null } }],
    );
    expect(requests[0]?.url).toBe(`${base}/Calls.json`);
    expect(formOf(requests[0])).toEqual([
      ["To", "+14155550123"],
      ["From", "+14155550100"],
      [
        "Twiml",
        '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice" language="en-GB">Tom &amp; Jerry &lt;3</Say></Response>',
      ],
      ["Timeout", "20"],
      ["MachineDetection", "Enable"],
    ]);
    expect(output).toMatchObject({ sid: callSid, status: "queued", duration: null });
  });

  test("Make Call takes TwiML or a URL, and checks them", async () => {
    const call = { to: "+14155550123", from: "+14155550100" };
    const twiml = "<Response><Play>https://example.com/a.mp3</Play></Response>";
    const withTwiml = await runAction("twilio.make_call", { ...call, mode: "twiml", twiml }, [
      { body: rawCall },
    ]);
    expect(formOf(withTwiml.requests[0])).toContainEqual(["Twiml", twiml]);
    const withUrl = await runAction(
      "twilio.make_call",
      { ...call, mode: "url", url: "https://example.com/voice.xml" },
      [{ body: rawCall }],
    );
    expect(formOf(withUrl.requests[0])).toContainEqual(["Url", "https://example.com/voice.xml"]);
    await expect(
      runAction("twilio.make_call", { ...call, mode: "twiml", twiml: "<Say>Hi</Say>" }),
    ).rejects.toThrow("TwiML must have a <Response> element");
    await expect(
      runAction("twilio.make_call", { ...call, text: "Hi", timeout: "2" }),
    ).rejects.toThrow("Ring for must be a whole number from 5 to 600");
  });

  test("Get Call and List Calls shape calls", async () => {
    const got = await runAction("twilio.get_call", { call: callSid }, [{ body: rawCall }]);
    expect(got.requests[0]?.url).toBe(`${base}/Calls/${callSid}.json`);
    expect(got.output).toMatchObject({
      status: "completed",
      duration: 42,
      price: -0.014,
      endedAt: "2026-12-03T09:30:42.000Z",
    });
    const listed = await runAction(
      "twilio.list_calls",
      { status: "no-answer", startedAfter: "2026-12-01T10:00:00Z" },
      [{ body: { calls: [rawCall], next_page_uri: null } }],
    );
    expect(listed.requests[0]?.query).toEqual({
      Status: "no-answer",
      "StartTime>": "2026-12-01",
      PageSize: "51",
    });
    expect(listed.output).toMatchObject({ count: 1, hasMore: false });
  });
});

describe("twilio numbers", () => {
  test("Look Up Number asks for the chosen details", async () => {
    const { output, requests } = await runAction(
      "twilio.lookup_number",
      { number: "(415) 555-0123", country: "us", details: "line_type" },
      [
        {
          body: {
            phone_number: "+14155550123",
            valid: true,
            validation_errors: [],
            national_format: "(415) 555-0123",
            country_code: "US",
            calling_country_code: "1",
            line_type_intelligence: { type: "mobile", carrier_name: "T-Mobile USA, Inc." },
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe("https://lookups.twilio.com/v2/PhoneNumbers/4155550123");
    expect(requests[0]?.query).toEqual({ Fields: "line_type_intelligence", CountryCode: "US" });
    expect(output).toMatchObject({
      phoneNumber: "+14155550123",
      isValid: true,
      lineType: "mobile",
      carrier: "T-Mobile USA, Inc.",
      callerName: null,
    });
  });

  test("Look Up Number reports an invalid number without failing", async () => {
    const invalid = await runAction("twilio.lookup_number", { number: "+1415" }, [
      { body: { phone_number: "+1415", valid: false, validation_errors: ["TOO_SHORT"] } },
    ]);
    expect(invalid.requests[0]?.url).toBe("https://lookups.twilio.com/v2/PhoneNumbers/%2B1415");
    expect(invalid.output).toMatchObject({ isValid: false, validationErrors: ["TOO_SHORT"] });
    const missing = await runAction("twilio.lookup_number", { number: "abc" }, [{ status: 404 }]);
    expect(missing.output).toMatchObject({ phoneNumber: "abc", isValid: false });
  });

  test("List Phone Numbers shows what each number can do", async () => {
    const { output } = await runAction("twilio.list_phone_numbers", {}, [
      {
        body: {
          incoming_phone_numbers: [
            {
              sid: numberSid,
              phone_number: "+14155550100",
              friendly_name: "Support line",
              capabilities: { sms: true, mms: false, voice: true },
              sms_url: "",
              voice_url: "https://example.com/voice",
            },
          ],
          next_page_uri: null,
        },
      },
    ]);
    expect(output.items).toEqual([
      {
        sid: numberSid,
        phoneNumber: "+14155550100",
        name: "Support line",
        canSms: true,
        canMms: false,
        canCall: true,
        smsUrl: null,
        voiceUrl: "https://example.com/voice",
        createdAt: null,
      },
    ]);
  });

  test("a rate limit is retried and other failures carry Twilio's message", async () => {
    const retried = await runAction("twilio.get_call", { call: callSid }, [
      { status: 429, headers: { "retry-after": "0.01" } },
      { body: rawCall },
    ]);
    expect(retried.requests).toHaveLength(2);
    await expect(
      runAction("twilio.send_sms", { to: "+1415", from: "+14155550100", body: "Hi" }, [
        { status: 400, body: { code: 21211, message: "Invalid 'To' Phone Number." } },
      ]),
    ).rejects.toThrow("Twilio rejected the request: Invalid 'To' Phone Number (error 21211).");
  });
});

describe("twilio signatures", () => {
  test("match the examples Twilio publishes", async () => {
    const url = "https://mycompany.com/myapp.php?foo=1&bar=2";
    expect(
      await signatureOf("12345", url, [
        ["Digits", "1234"],
        ["To", "+18005551212"],
        ["From", "+12349013030"],
        ["Caller", "+12349013030"],
        ["CallSid", "CA1234567890ABCDE"],
      ]),
    ).toBe("0/KCTR6DLpKmkAf8muzZqo1nDgQ=");
    expect(
      await signatureOf("12345", url, [
        ["CallSid", "CA1234567890ABCDE"],
        ["Caller", "+14158675309"],
        ["Digits", "1234"],
        ["From", "+14158675309"],
        ["To", "+18005551212"],
      ]),
    ).toBe("RSOYDt4T1cUTdK1PDd93/VVr8B8=");
  });

  test("requests that are unsigned, signed with another token or for another URL are refused", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_message");
    const text = new URLSearchParams(incomingSms).toString();
    const unsigned = await webhook.parse({
      request: { method: "POST", url: hookUrl, headers: {}, query: {}, body: incomingSms, text },
      config: definition.config.parse({}),
      installed: install,
    });
    expect(unsigned).toMatchObject({ response: { status: 401 } });
    expect(
      await deliver("twilio.incoming_message", incomingSms, {}, { token: "other" }),
    ).toMatchObject({ response: { status: 401 } });
    expect(
      await deliver(
        "twilio.incoming_message",
        incomingSms,
        {},
        { signedUrl: "https://evil.example.com/api/hooks/token-1" },
      ),
    ).toMatchObject({ response: { status: 401 } });
    expect(await deliver("twilio.incoming_message", incomingSms, {}, { url: "" })).toMatchObject({
      response: { status: 401 },
    });
  });

  test("an install without the Auth Token cannot receive", async () => {
    const result = await deliver(
      "twilio.incoming_message",
      incomingSms,
      {},
      { installed: keyInstall },
    );
    expect(result).toMatchObject({ response: { status: 401 } });
    expect(JSON.stringify(result)).toContain("Add the Auth Token");
  });

  test("a request signed for the forwarded address is accepted", async () => {
    const result = await deliver(
      "twilio.incoming_message",
      incomingSms,
      {},
      {
        url: "http://localhost:3000/api/hooks/token-1",
        headers: { "x-forwarded-proto": "https", "x-forwarded-host": "chainos.example.com" },
      },
    );
    expect(payloadOf(result).sid).toBe(messageSid);
  });
});

describe("twilio incoming message trigger", () => {
  test("a signed SMS starts the workflow and is answered with empty TwiML", async () => {
    const result = await deliver("twilio.incoming_message", incomingSms);
    expect(payloadOf(result)).toMatchObject({
      sid: messageSid,
      from: "+14155550123",
      to: "+14155550100",
      body: "Where is my order?",
      channel: "sms",
      media: [],
      location: null,
      fromPlace: { city: "SAN FRANCISCO", state: null, zip: null, country: "US" },
    });
    expect(result).toMatchObject({
      dedupeKey: messageSid,
      response: {
        status: 200,
        headers: { "Content-Type": "text/xml; charset=utf-8" },
        body: '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
      },
    });
  });

  test("a WhatsApp message carries its media, profile and location", async () => {
    const result = await deliver("twilio.incoming_message", {
      ...incomingSms,
      From: "whatsapp:+14155550123",
      To: "whatsapp:+14155238886",
      ProfileName: "Ada",
      WaId: "14155550123",
      NumMedia: "1",
      MediaUrl0: "https://api.twilio.com/media/ME1",
      MediaContentType0: "image/jpeg",
      Latitude: "37.7879",
      Longitude: "-122.3961",
    });
    expect(payloadOf(result)).toMatchObject({
      from: "+14155550123",
      to: "+14155238886",
      channel: "whatsapp",
      profileName: "Ada",
      whatsappId: "14155550123",
      media: [{ url: "https://api.twilio.com/media/ME1", contentType: "image/jpeg" }],
      location: { latitude: 37.7879, longitude: -122.3961, label: null, address: null },
    });
  });

  test("messages for another channel or number are answered without a run", async () => {
    const otherChannel = await deliver("twilio.incoming_message", incomingSms, {
      channel: "whatsapp",
    });
    expect("payload" in otherChannel).toBe(false);
    expect(otherChannel).toMatchObject({ response: { status: 200 } });
    const otherNumber = await deliver("twilio.incoming_message", incomingSms, {
      number: "+1 415 555 0199",
    });
    expect("payload" in otherNumber).toBe(false);
    const sameNumber = await deliver("twilio.incoming_message", incomingSms, {
      number: "+1 (415) 555-0100",
    });
    expect("payload" in sameNumber).toBe(true);
  });

  test("a fixed reply is escaped into TwiML", async () => {
    const result = await deliver("twilio.incoming_message", incomingSms, {
      reply: "text",
      replyText: "Thanks & bye",
    });
    expect(result).toMatchObject({
      response: {
        body: '<?xml version="1.0" encoding="UTF-8"?><Response><Message>Thanks &amp; bye</Message></Response>',
      },
    });
  });

  test("a status callback sent to the message trigger is refused", async () => {
    const result = await deliver("twilio.incoming_message", {
      MessageSid: messageSid,
      MessageStatus: "delivered",
    });
    expect(result).toMatchObject({ response: { status: 400 } });
  });

  test("the trigger checks its settings", () => {
    const { definition } = webhookOf("twilio.incoming_message");
    expect(definition.validate?.({ reply: "text", replyText: "" })).toBe("Enter the reply.");
    expect(definition.validate?.({ connect: "auto", number: "" })).toBe(
      "Enter the Twilio number to set up.",
    );
    expect(definition.validate?.({ connect: "auto", number: "+14155550100" })).toBeNull();
  });
});

describe("twilio number setup", () => {
  test("turning the workflow on points the number at it and keeps the old address", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_message");
    const { context, requests } = hookOf([
      {
        body: {
          incoming_phone_numbers: [
            { sid: numberSid, sms_url: "https://old.example.com/sms", sms_method: "GET" },
          ],
        },
      },
      { body: { sid: numberSid } },
    ]);
    const state = await webhook.enable?.({
      ...(context as object),
      config: definition.config.parse({ connect: "auto", number: "+1 415 555 0100" }),
    } as never);
    expect(requests[0]?.url).toBe(`${base}/IncomingPhoneNumbers.json`);
    expect(requests[0]?.query).toEqual({ PhoneNumber: "+14155550100" });
    expect(requests[1]?.url).toBe(`${base}/IncomingPhoneNumbers/${numberSid}.json`);
    expect(formOf(requests[1])).toEqual([
      ["SmsUrl", hookUrl],
      ["SmsMethod", "POST"],
    ]);
    expect(state).toEqual({
      numberSid,
      line: "sms",
      previousUrl: "https://old.example.com/sms",
      previousMethod: "GET",
    });
  });

  test("turning on again keeps the first old address", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_message");
    const config = definition.config.parse({ connect: "auto", number: "+14155550100" });
    const again = hookOf([
      { body: { incoming_phone_numbers: [{ sid: numberSid, sms_url: hookUrl }] } },
      { body: { sid: numberSid } },
    ]);
    const state = await webhook.enable?.({ ...(again.context as object), config } as never);
    expect(state).toEqual({ numberSid, line: "sms", previousUrl: null, previousMethod: "POST" });
    const off = hookOf([]);
    await webhook.disable?.({ ...(off.context as object), config, state } as never);
    expect(off.requests).toHaveLength(0);
    const first = hookOf([
      { body: { sid: numberSid, sms_url: hookUrl } },
      { body: { sid: numberSid } },
    ]);
    await webhook.disable?.({
      ...(first.context as object),
      config,
      state: {
        numberSid,
        line: "sms",
        previousUrl: "https://old.example.com/sms",
        previousMethod: "GET",
      },
    } as never);
    expect(formOf(first.requests[1])).toEqual([
      ["SmsUrl", "https://old.example.com/sms"],
      ["SmsMethod", "GET"],
    ]);
  });

  test("a manual trigger changes nothing in Twilio", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_call");
    const { context, requests } = hookOf([]);
    const state = await webhook.enable?.({
      ...(context as object),
      config: definition.config.parse({ text: "Hello" }),
    } as never);
    expect(state).toBeUndefined();
    expect(requests).toHaveLength(0);
  });

  test("a number the account does not own is explained", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_call");
    const { context } = hookOf([{ body: { incoming_phone_numbers: [] } }]);
    await expect(
      webhook.enable?.({
        ...(context as object),
        config: definition.config.parse({ connect: "auto", number: "+14155550100", text: "Hi" }),
      } as never),
    ).rejects.toThrow("is not a phone number of this Twilio account");
  });

  test("turning the workflow off puts the old address back", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_call");
    const { context, requests } = hookOf([
      { body: { sid: numberSid, voice_url: hookUrl } },
      { body: { sid: numberSid } },
    ]);
    await webhook.disable?.({
      ...(context as object),
      config: definition.config.parse({ connect: "auto", number: "+14155550100", text: "Hi" }),
      state: {
        numberSid,
        line: "voice",
        previousUrl: "https://old.example.com/voice",
        previousMethod: "POST",
      },
    } as never);
    expect(formOf(requests[1])).toEqual([
      ["VoiceUrl", "https://old.example.com/voice"],
      ["VoiceMethod", "POST"],
    ]);
  });

  test("a number that was pointed elsewhere or deleted is left alone", async () => {
    const { definition, webhook } = webhookOf("twilio.incoming_message");
    const state = { numberSid, line: "sms", previousUrl: "", previousMethod: "POST" };
    const config = definition.config.parse({ connect: "auto", number: "+14155550100" });
    const moved = hookOf([{ body: { sid: numberSid, sms_url: "https://new.example.com" } }]);
    await webhook.disable?.({ ...(moved.context as object), config, state } as never);
    expect(moved.requests).toHaveLength(1);
    const deleted = hookOf([{ status: 404 }]);
    await webhook.disable?.({ ...(deleted.context as object), config, state } as never);
    expect(deleted.requests).toHaveLength(1);
    const manual = hookOf([]);
    await webhook.disable?.({ ...(manual.context as object), config, state: null } as never);
    expect(manual.requests).toHaveLength(0);
  });
});

describe("twilio incoming call trigger", () => {
  test("a call starts the workflow and hears the text", async () => {
    const result = await deliver("twilio.incoming_call", incomingCall, {
      text: "Thanks for calling.",
      voice: "alice",
    });
    expect(payloadOf(result)).toMatchObject({
      sid: callSid,
      from: "+14155550123",
      to: "+14155550100",
      status: "ringing",
      direction: "inbound",
    });
    expect(result).toMatchObject({
      dedupeKey: callSid,
      response: {
        headers: { "Content-Type": "text/xml; charset=utf-8" },
        body: '<?xml version="1.0" encoding="UTF-8"?><Response><Say voice="alice">Thanks for calling.</Say></Response>',
      },
    });
  });

  test("a call can be answered with TwiML or rejected", async () => {
    const twiml = "<Response><Dial>+14155550199</Dial></Response>";
    expect(
      await deliver("twilio.incoming_call", incomingCall, { answer: "twiml", twiml }),
    ).toMatchObject({ response: { body: twiml } });
    const rejected = await deliver("twilio.incoming_call", incomingCall, { answer: "reject" });
    expect(payloadOf(rejected).sid).toBe(callSid);
    expect(rejected).toMatchObject({
      response: {
        body: '<?xml version="1.0" encoding="UTF-8"?><Response><Reject/></Response>',
      },
    });
  });

  test("a call to another number is rejected without a run", async () => {
    const result = await deliver("twilio.incoming_call", incomingCall, {
      text: "Hi",
      number: "+14155550199",
    });
    expect("payload" in result).toBe(false);
  });

  test("the trigger needs something to say", () => {
    const { definition } = webhookOf("twilio.incoming_call");
    expect(definition.validate?.({})).toBe("Enter what to say to the caller.");
    expect(definition.validate?.({ answer: "reject" })).toBeNull();
  });
});

describe("twilio status triggers", () => {
  const delivered = {
    MessageSid: messageSid,
    MessageStatus: "delivered",
    From: "whatsapp:+14155238886",
    To: "whatsapp:+14155550123",
  };

  test("a message status starts the workflow once per status", async () => {
    const result = await deliver("twilio.message_status", delivered);
    expect(payloadOf(result)).toMatchObject({
      sid: messageSid,
      status: "delivered",
      channel: "whatsapp",
      to: "+14155550123",
      errorCode: null,
    });
    expect(result).toMatchObject({
      dedupeKey: `${messageSid}:delivered`,
      response: { status: 204 },
    });
  });

  test("message statuses outside the chosen ones are skipped", async () => {
    const skipped = await deliver("twilio.message_status", delivered, { statuses: "failed" });
    expect(skipped).toMatchObject({ response: { status: 200, body: { skipped: true } } });
    const failed = await deliver(
      "twilio.message_status",
      { ...delivered, MessageStatus: "undelivered", ErrorCode: "30007" },
      { statuses: "failed" },
    );
    expect(payloadOf(failed)).toMatchObject({ status: "undelivered", errorCode: 30007 });
  });

  test("a call status carries the duration and filters missed calls", async () => {
    const completed = {
      CallSid: callSid,
      CallStatus: "completed",
      CallDuration: "42",
      From: "+14155550100",
      To: "+14155550123",
      AnsweredBy: "human",
    };
    const result = await deliver("twilio.call_status", completed);
    expect(payloadOf(result)).toMatchObject({
      sid: callSid,
      status: "completed",
      duration: 42,
      answeredBy: "human",
    });
    expect(result).toMatchObject({ dedupeKey: `${callSid}:completed` });
    expect(await deliver("twilio.call_status", completed, { statuses: "missed" })).toMatchObject({
      response: { body: { skipped: true } },
    });
    const missed = await deliver(
      "twilio.call_status",
      { ...completed, CallStatus: "no-answer" },
      { statuses: "missed" },
    );
    expect(payloadOf(missed).status).toBe("no-answer");
  });

  test("a request that is not a status is refused", async () => {
    expect(await deliver("twilio.call_status", { Foo: "bar" })).toMatchObject({
      response: { status: 400 },
    });
  });
});
