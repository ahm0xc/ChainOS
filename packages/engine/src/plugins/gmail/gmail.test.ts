import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";
import { emailOf } from "./message.ts";
import { decodeHeader, mailboxesOf, mailboxesOfHeader, parseMailbox } from "./mime.ts";

type Reply = Partial<HttpResponseOutput>;

type Route = (request: PluginHttpRequest) => Reply | undefined;

let counter = 0;

function installedValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `refresh-${counter}`,
    account: "me@example.com",
  };
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        requests.push(input);
        const reply: Reply =
          input.url === "https://oauth2.googleapis.com/token"
            ? { body: { access_token: "access-token", expires_in: 3600 } }
            : (route(input) ?? {});
        return { status: reply.status ?? 200, headers: {}, body: reply.body ?? {} };
      },
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route,
  installed: InstallValues = installedValues(),
  source: Record<string, JsonValue> = config,
  values: Record<string, JsonValue> = {},
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    node: { config: source },
    evaluate: async (expression: string) => values[expression] ?? null,
    config: definition.config.parse(config),
    installed,
    http,
  } as never);
  return {
    output: result.output,
    requests: requests.filter((item) => !item.url.includes("oauth2")),
  };
}

function body(value: JsonValue): Reply {
  return { body: value };
}

function rawOf(request: PluginHttpRequest) {
  const json = request.json as { raw: string };
  return Buffer.from(json.raw, "base64url").toString("utf8");
}

function encode(text: string) {
  return Buffer.from(text, "utf8").toString("base64url");
}

describe("gmail plugin", () => {
  test("send email posts a base64url message with the bearer token", async () => {
    const { output, requests } = await runAction(
      "gmail.send_email",
      {
        to: "Ada Lovelace <ada@example.com>, grace@example.com",
        cc: "cc@example.com",
        subject: "Hello",
        body: "Hi there",
      },
      () => ({ body: { id: "m1", threadId: "t1", labelIds: ["SENT"] } }),
    );
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(request?.headers).toEqual({ Authorization: "Bearer access-token" });
    const raw = rawOf(request as PluginHttpRequest);
    expect(raw).toContain("To: Ada Lovelace <ada@example.com>, grace@example.com");
    expect(raw).toContain("Cc: cc@example.com");
    expect(raw).toContain("Subject: Hello");
    expect(raw).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(raw).toContain(Buffer.from("Hi there").toString("base64"));
    expect(output).toEqual({ id: "m1", threadId: "t1", labelIds: ["SENT"] });
  });

  test("send email encodes non-ascii subjects and html bodies", async () => {
    const { requests } = await runAction(
      "gmail.send_email",
      { to: "a@example.com", subject: "Grüße aus Köln", body: "<p>Hallo</p>", format: "html" },
      () => ({ body: { id: "m1" } }),
    );
    const raw = rawOf(requests[0] as PluginHttpRequest);
    expect(raw).toContain("Subject: =?UTF-8?B?");
    expect(decodeHeader(raw.split("Subject: ")[1]?.split("\r\nMIME")[0] ?? "")).toBe(
      "Grüße aus Köln",
    );
    expect(raw).toContain('Content-Type: text/html; charset="UTF-8"');
  });

  test("send email refuses line breaks in the subject and bad addresses", async () => {
    await expect(
      runAction(
        "gmail.send_email",
        { to: "a@example.com", subject: "Hi\r\nBcc: x@y.com", body: "x" },
        () => ({}),
      ),
    ).rejects.toThrow("line breaks");
    await expect(
      runAction("gmail.send_email", { to: "not-an-address", subject: "Hi", body: "x" }, () => ({})),
    ).rejects.toThrow("not an email address");
    await expect(
      runAction("gmail.send_email", { subject: "Hi", body: "x" }, () => ({})),
    ).rejects.toThrow("at least one recipient");
  });

  test("reply keeps the thread and answers the sender", async () => {
    const original = {
      id: "m1",
      threadId: "t1",
      payload: {
        headers: [
          { name: "From", value: "Ada <ada@example.com>" },
          { name: "To", value: "me@example.com, bob@example.com" },
          { name: "Subject", value: "Plans" },
          { name: "Message-Id", value: "<abc@mail>" },
          { name: "References", value: "<first@mail>" },
        ],
      },
    };
    const { requests, output } = await runAction(
      "gmail.reply_to_email",
      { messageId: "m1", body: "Sounds good", recipients: "all" },
      (request) =>
        request.method === "POST" ? body({ id: "m2", threadId: "t1" }) : body(original),
    );
    const send = requests[1] as PluginHttpRequest;
    expect((send.json as { threadId: string }).threadId).toBe("t1");
    const raw = rawOf(send);
    expect(raw).toContain("To: Ada <ada@example.com>");
    expect(raw).toContain("Cc: bob@example.com");
    expect(raw).not.toContain("me@example.com");
    expect(raw).toContain("Subject: Re: Plans");
    expect(raw).toContain("In-Reply-To: <abc@mail>");
    expect(raw).toContain("References: <first@mail> <abc@mail>");
    expect(output).toMatchObject({ id: "m2", threadId: "t1" });
  });

  test("get email decodes the text body and lists attachments", async () => {
    const parts: JsonValue[] = [
      { mimeType: "text/plain", body: { data: encode("Plain body") } },
      { mimeType: "text/html", body: { data: encode("<b>Html body</b>") } },
      {
        mimeType: "application/pdf",
        filename: "report.pdf",
        body: { attachmentId: "att1", size: 1234 },
      },
    ];
    const { output } = await runAction("gmail.get_email", { messageId: "m1" }, () => ({
      body: {
        id: "m1",
        threadId: "t1",
        snippet: "Hello",
        labelIds: ["INBOX"],
        internalDate: "1700000000000",
        payload: {
          mimeType: "multipart/mixed",
          headers: [
            { name: "From", value: "=?UTF-8?B?QWRhIEzDtnZlbGFjZQ==?= <ada@example.com>" },
            { name: "Subject", value: "Report" },
          ],
          parts,
        },
      },
    }));
    expect(output).toMatchObject({
      id: "m1",
      from: "Ada Lövelace <ada@example.com>",
      subject: "Report",
      text: "Plain body",
      html: "<b>Html body</b>",
      attachments: [
        { filename: "report.pdf", mimeType: "application/pdf", size: 1234, attachmentId: "att1" },
      ],
      labelIds: ["INBOX"],
    });
  });

  test("search lists ids then reads each email", async () => {
    const { output, requests } = await runAction(
      "gmail.search_emails",
      { query: "is:unread", maxResults: "2" },
      (request): Reply => {
        if (request.url.includes("/messages?")) {
          return { body: { messages: [{ id: "a" }, { id: "b" }], nextPageToken: "next" } };
        }
        const id = request.url.includes("/messages/a") ? "a" : "b";
        return {
          body: {
            id,
            threadId: `t-${id}`,
            snippet: `snippet ${id}`,
            payload: { headers: [{ name: "Subject", value: `Subject ${id}` }] },
          },
        };
      },
    );
    expect(requests[0]?.url).toContain("q=is%3Aunread");
    expect(requests[0]?.url).toContain("maxResults=2");
    expect(requests[1]?.url).toContain("metadataHeaders=From&metadataHeaders=To");
    expect(output).toMatchObject({
      count: 2,
      hasMore: true,
      emails: [
        { id: "a", subject: "Subject a", snippet: "snippet a" },
        { id: "b", subject: "Subject b" },
      ],
    });
    await expect(
      runAction("gmail.search_emails", { maxResults: "500" }, () => ({})),
    ).rejects.toThrow("whole number from 1 to 50");
  });

  test("update email resolves label names to ids", async () => {
    const { requests, output } = await runAction(
      "gmail.update_email",
      { messageId: "m1", action: "add_labels", labels: "receipts" },
      (request) =>
        request.url.endsWith("/labels")
          ? body({ labels: [{ id: "Label_7", name: "Receipts", type: "user" }] })
          : body({ id: "m1", threadId: "t1", labelIds: ["Label_7"] }),
    );
    expect(requests[1]?.url).toContain("/messages/m1/modify");
    expect(requests[1]?.json).toEqual({ addLabelIds: ["Label_7"], removeLabelIds: [] });
    expect(output).toEqual({ id: "m1", threadId: "t1", labelIds: ["Label_7"] });
    await expect(
      runAction(
        "gmail.update_email",
        { messageId: "m1", action: "add_labels", labels: "Nope" },
        () => ({ body: { labels: [] } }),
      ),
    ).rejects.toThrow("no label called Nope");
  });

  test("update email applies fixed actions and trash", async () => {
    const read = await runAction(
      "gmail.update_email",
      { messageId: "m1", action: "mark_read" },
      () => ({
        body: { id: "m1" },
      }),
    );
    expect(read.requests[0]?.json).toEqual({ addLabelIds: [], removeLabelIds: ["UNREAD"] });
    const trashed = await runAction(
      "gmail.update_email",
      { messageId: "m1", action: "trash" },
      () => ({
        body: { id: "m1" },
      }),
    );
    expect(trashed.requests[0]?.url).toEndWith("/messages/m1/trash");
  });

  test("create draft saves without sending", async () => {
    const { output, requests } = await runAction(
      "gmail.create_draft",
      { to: "a@example.com", subject: "Draft", body: "Later" },
      () => ({ body: { id: "d1", message: { id: "m1", threadId: "t1" } } }),
    );
    expect(requests[0]?.url).toEndWith("/drafts");
    expect(output).toEqual({ id: "d1", messageId: "m1", threadId: "t1" });
  });

  test("list labels returns id, name and type", async () => {
    const { output } = await runAction("gmail.list_labels", {}, () => ({
      body: { labels: [{ id: "INBOX", name: "INBOX", type: "system" }] },
    }));
    expect(output).toEqual({ labels: [{ id: "INBOX", name: "INBOX", type: "system" }], count: 1 });
  });

  test("explains a missing scope and a disabled api", async () => {
    await expect(
      runAction("gmail.list_labels", {}, () => ({
        status: 403,
        body: {
          error: {
            message: "Request had insufficient authentication scopes.",
            status: "PERMISSION_DENIED",
          },
        },
      })),
    ).rejects.toThrow("include the gmail.labels scope");
    await expect(
      runAction("gmail.list_labels", {}, () => ({
        status: 403,
        body: {
          error: {
            message: "Gmail API has not been used",
            errors: [{ reason: "accessNotConfigured" }],
          },
        },
      })),
    ).rejects.toThrow("not turned on");
  });

  test("tells the user to reconnect when Google revokes the grant", async () => {
    const definition = nodeOf("gmail.list_labels");
    const http = {
      request: async (): Promise<HttpResponseOutput> => ({
        status: 400,
        headers: {},
        body: { error: "invalid_grant" },
      }),
    };
    await expect(
      definition?.run?.({ config: {}, installed: installedValues(), http } as never),
    ).rejects.toThrow("Reconnect");
    await expect(
      definition?.run?.({ config: {}, installed: { clientId: "x" }, http } as never),
    ).rejects.toThrow("not connected to Google");
  });

  test("refreshes the access token once and reuses it", async () => {
    const installed = installedValues();
    const tokenRequests: PluginHttpRequest[] = [];
    const http = {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        if (input.url.includes("oauth2")) {
          tokenRequests.push(input);
          return { status: 200, headers: {}, body: { access_token: "fresh", expires_in: 3600 } };
        }
        return { status: 200, headers: {}, body: { labels: [] } };
      },
    };
    const definition = nodeOf("gmail.list_labels");
    await definition?.run?.({ config: {}, installed, http } as never);
    await definition?.run?.({ config: {}, installed, http } as never);
    expect(tokenRequests).toHaveLength(1);
    expect(tokenRequests[0]?.body).toContain("grant_type=refresh_token");
    expect(tokenRequests[0]?.body).toContain("refresh_token=refresh-");
  });

  test("parses addresses with names and commas in quotes", () => {
    expect(parseMailbox('"Doe, John" <john@example.com>')).toEqual({
      name: "Doe, John",
      email: "john@example.com",
    });
    expect(mailboxesOf('"Doe, John" <j@example.com>, k@example.com', "To")).toHaveLength(2);
    expect(mailboxesOf(["a@example.com", "b@example.com"], "To")).toHaveLength(2);
  });

  test("test checks the connected account", async () => {
    const install = installOf("gmail", "account");
    const http = {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> =>
        input.url.includes("oauth2")
          ? { status: 200, headers: {}, body: { access_token: "tok", expires_in: 3600 } }
          : { status: 200, headers: {}, body: { email: "me@example.com" } },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => {
        throw new Error("Gmail does not download files.");
      },
    };
    expect(await install?.test?.({ values: installedValues(), http, net: noNet })).toBe(
      "Connected as me@example.com.",
    );
  });
});

describe("gmail hardening", () => {
  const sent = () => ({ body: { id: "m1" } });

  test("a value beside an address cannot add recipients", async () => {
    const name = "x <evil@evil.com>, other@evil.com; more@evil.com\nlast@evil.com";
    const { requests } = await runAction(
      "gmail.send_email",
      { to: `${name.replace(/\n/g, " ")} <support@acme.com>`, subject: "Hi" },
      sent,
      installedValues(),
      { to: "{{ name }} <support@acme.com>" },
      { name: name.replace(/\n/g, " ") },
    );
    const header = rawOf(requests[0] as PluginHttpRequest)
      .split("\r\n")
      .find((line) => line.startsWith("To: "));
    expect(header?.endsWith('" <support@acme.com>')).toBe(true);
    expect(mailboxesOfHeader(header?.slice(4)).map((item) => item.email)).toEqual([
      "support@acme.com",
    ]);
  });

  test("a value that is a whole entry is still a list", async () => {
    const { requests } = await runAction(
      "gmail.send_email",
      { to: "a@x.com,b@x.com, Ada <c@x.com>", subject: "Hi" },
      sent,
      installedValues(),
      { to: "{{ emails }}, Ada <{{ ada }}>" },
      { emails: ["a@x.com", "b@x.com"], ada: "c@x.com" },
    );
    expect(rawOf(requests[0] as PluginHttpRequest)).toContain(
      "To: a@x.com, b@x.com, Ada <c@x.com>",
    );
  });

  test("an encoded comma in a header does not become a separator", () => {
    const encoded = Buffer.from("evil@evil.com, Bob").toString("base64");
    expect(mailboxesOfHeader(`=?UTF-8?B?${encoded}?= <a@x.com>`)).toEqual([
      { name: "evil@evil.com, Bob", email: "a@x.com" },
    ]);
    expect(mailboxesOfHeader('"a\\", evil@evil.com, \\"" <a@x.com>')).toHaveLength(1);
  });

  test("control characters in an address are refused", () => {
    expect(() => parseMailbox("a\u0000b@x.com")).toThrow("not an email address");
    expect(() => parseMailbox("Ad\u0000a <a@x.com>")).toThrow("not an email address");
  });

  function replyRoute(headers: { name: string; value: string }[]) {
    return (request: PluginHttpRequest): Reply =>
      request.method === "POST"
        ? { body: { id: "m2" } }
        : { body: { threadId: "t1", payload: { headers } } };
  }

  test("reply unfolds References and falls back to From for an empty Reply-To", async () => {
    const { requests } = await runAction(
      "gmail.reply_to_email",
      { messageId: "m1", body: "ok" },
      replyRoute([
        { name: "From", value: "ada@x.com" },
        { name: "Reply-To", value: "" },
        { name: "Message-Id", value: "<c@mail>" },
        { name: "References", value: "<a@mail>\r\n <b@mail>" },
      ]),
    );
    const raw = rawOf(requests.at(-1) as PluginHttpRequest);
    expect(raw).toContain("To: ada@x.com\r\n");
    expect(raw).toContain("References: <a@mail> <b@mail> <c@mail>\r\n");
  });

  test("reply to everyone is capped", async () => {
    const many = Array.from({ length: 101 }, (_, index) => `p${index}@x.com`).join(", ");
    await expect(
      runAction(
        "gmail.reply_to_email",
        { messageId: "m1", body: "ok", recipients: "all" },
        replyRoute([
          { name: "From", value: "ada@x.com" },
          { name: "To", value: many },
        ]),
      ),
    ).rejects.toThrow("at most 100");
  });

  test("bodies are read in the charset their part declares", () => {
    const part = (bytes: Buffer) => ({
      payload: {
        mimeType: "text/plain",
        headers: [{ name: "Content-Type", value: 'text/plain; charset="ISO-8859-1"' }],
        body: { data: bytes.toString("base64url") },
      },
    });
    expect(emailOf(part(Buffer.from("café", "latin1"))).text).toBe("café");
    expect(emailOf(part(Buffer.from("café", "utf8"))).text).toBe("café");
  });

  test("a send that fails with 503 is not repeated", async () => {
    let posts = 0;
    await expect(
      runAction("gmail.send_email", { to: "a@x.com", subject: "Hi" }, () => {
        posts++;
        return { status: 503 };
      }),
    ).rejects.toThrow("rate limiting");
    expect(posts).toBe(1);
  });
});

type Stored = { id: string; at: number; from?: string; labels?: string[] };

const base = Date.parse("2026-01-15T09:00:00.000Z");

function messageOf(stored: Stored): JsonValue {
  return {
    id: stored.id,
    threadId: `t-${stored.id}`,
    internalDate: String(stored.at),
    labelIds: stored.labels ?? ["INBOX"],
    snippet: `Snippet ${stored.id}`,
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: stored.from ?? "ada@example.com" },
        { name: "Subject", value: `Subject ${stored.id}` },
      ],
      body: { data: encode(`Body ${stored.id}`) },
    },
  };
}

function mailboxRoute(mailbox: Stored[]): Route {
  return (request) => {
    const url = new URL(request.url);
    const id = /\/messages\/([\w-]+)$/.exec(url.pathname)?.[1];
    if (id) {
      const stored = mailbox.find((item) => item.id === id);
      return stored ? body(messageOf(stored)) : { status: 404 };
    }
    if (!url.pathname.endsWith("/messages")) return undefined;
    const after = /after:(-?\d+)/.exec(url.searchParams.get("q") ?? "")?.[1];
    const labels = url.searchParams.getAll("labelIds");
    const matching = mailbox
      .filter((item) => after === undefined || item.at > Number(after) * 1000)
      .filter((item) => labels.every((label) => (item.labels ?? ["INBOX"]).includes(label)))
      .sort((a, b) => b.at - a.at);
    const size = Number(url.searchParams.get("maxResults"));
    const start = Number(url.searchParams.get("pageToken") ?? 0);
    const page = matching.slice(start, start + size);
    return body({
      messages: page.map((item) => ({ id: item.id, threadId: `t-${item.id}` })),
      ...(start + size < matching.length ? { nextPageToken: String(start + size) } : {}),
    });
  };
}

async function runPoll(
  config: Record<string, JsonValue>,
  state: JsonValue,
  route: Route,
  limit = 20,
) {
  const definition = nodeOf("gmail.new_email");
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error("gmail.new_email is not a poll trigger.");
  const { http, requests } = fakeHttp(route);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: installedValues(),
    http,
    state,
    limit,
  } as never);
  return { ...result, requests: requests.filter((item) => !item.url.includes("oauth2")) };
}

function idsOf(items: JsonValue[]) {
  return items.map((item) => (item as { id: string }).id);
}

function queryOf(request: PluginHttpRequest | undefined) {
  return new URL(request!.url).searchParams;
}

describe("gmail new email trigger", () => {
  test("is a poll trigger that checks every 5 minutes by default", () => {
    const definition = nodeOf("gmail.new_email");
    expect(definition?.trigger?.kind).toBe("poll");
    expect(definition?.pollMinutes({})).toBe(5);
    expect(definition?.pollMinutes({ interval: "15" })).toBe(15);
    expect(definition?.sampleOutput({ content: "headers" })).not.toHaveProperty("text");
    expect(definition?.sampleOutput({})).toHaveProperty("text");
  });

  test("the first check starts from the newest email and starts no run", async () => {
    const mailbox = [
      { id: "m1", at: base },
      { id: "m2", at: base + 5000 },
    ];
    const first = await runPoll({}, null, mailboxRoute(mailbox));
    expect(first.items).toEqual([]);
    expect(first.state).toEqual({ since: new Date(base + 5000).toISOString(), ids: ["m2"] });
    expect(queryOf(first.requests[0]).get("q")).toBeNull();
    expect(queryOf(first.requests[0]).getAll("labelIds")).toEqual(["INBOX"]);
    expect(queryOf(first.requests[1]).get("format")).toBe("minimal");
  });

  test("emails that share the newest timestamp on the first check never start a run", async () => {
    const mailbox: Stored[] = [
      { id: "m0", at: base - 1000 },
      ...Array.from({ length: 7 }, (_, index) => ({ id: `same${index}`, at: base })),
    ];
    const first = await runPoll({}, null, mailboxRoute(mailbox));
    expect((first.state as { ids: string[] }).ids.toSorted()).toEqual(
      mailbox.slice(1).map((item) => item.id),
    );
    mailbox.push({ id: "m9", at: base + 1000 });
    const second = await runPoll({}, first.state, mailboxRoute(mailbox));
    expect(idsOf(second.items)).toEqual(["m9"]);
  });

  test("a backlog too long to list fails the check instead of skipping the oldest", async () => {
    const mailbox: Stored[] = Array.from({ length: 5001 }, (_, index) => ({
      id: `m${index}`,
      at: base + index,
    }));
    const state = { since: new Date(base - 1000).toISOString(), ids: [] };
    await expect(runPoll({}, state, mailboxRoute(mailbox))).rejects.toThrow(
      "More than 5000 emails are waiting",
    );
    const { items } = await runPoll({}, state, mailboxRoute(mailbox.slice(0, 5000)), 2);
    expect(idsOf(items)).toEqual(["m0", "m1"]);
  });

  test("an empty mailbox on the first check makes every later email new", async () => {
    const first = await runPoll({}, null, mailboxRoute([]));
    expect(first.state).toEqual({ since: new Date(0).toISOString(), ids: [] });
    const second = await runPoll({}, first.state, mailboxRoute([{ id: "m1", at: base }]));
    expect(queryOf(second.requests[0]).get("q")).toBeNull();
    expect(idsOf(second.items)).toEqual(["m1"]);
  });

  test("new emails start runs oldest first and are not handed out twice", async () => {
    const mailbox: Stored[] = [{ id: "m1", at: base }];
    const first = await runPoll({}, null, mailboxRoute(mailbox));
    mailbox.push({ id: "m3", at: base + 2000 }, { id: "m2", at: base + 1000 });
    const second = await runPoll({}, first.state, mailboxRoute(mailbox));
    expect(idsOf(second.items)).toEqual(["m2", "m3"]);
    expect(second.items[0]).toMatchObject({
      from: "ada@example.com",
      subject: "Subject m2",
      text: "Body m2",
      receivedAt: base + 1000,
    });
    expect(second.state).toEqual({ since: new Date(base + 2000).toISOString(), ids: ["m3"] });
    expect(queryOf(second.requests[0]).get("q")).toBe(`after:${base / 1000 - 1}`);
    const third = await runPoll({}, second.state, mailboxRoute(mailbox));
    expect(third.items).toEqual([]);
    expect(third.state).toEqual(second.state);
  });

  test("emails that share a timestamp are neither repeated nor skipped", async () => {
    const mailbox: Stored[] = [{ id: "m1", at: base }];
    const first = await runPoll({}, null, mailboxRoute(mailbox));
    mailbox.push({ id: "m2", at: base + 1000 }, { id: "m3", at: base + 1000 });
    const second = await runPoll({}, first.state, mailboxRoute(mailbox), 1);
    expect(idsOf(second.items)).toEqual(["m2"]);
    const third = await runPoll({}, second.state, mailboxRoute(mailbox), 1);
    expect(idsOf(third.items)).toEqual(["m3"]);
    expect(third.state).toEqual({
      since: new Date(base + 1000).toISOString(),
      ids: ["m2", "m3"],
    });
    const fourth = await runPoll({}, third.state, mailboxRoute(mailbox));
    expect(fourth.items).toEqual([]);
  });

  test("a backlog is handed out in order over several checks", async () => {
    const mailbox: Stored[] = Array.from({ length: 30 }, (_, index) => ({
      id: `m${String(index).padStart(2, "0")}`,
      at: base + index * 1000,
    }));
    let state: JsonValue = { since: new Date(base - 1000).toISOString(), ids: [] };
    const seen: string[] = [];
    for (let check = 0; check < 3; check++) {
      const result = await runPoll({}, state, mailboxRoute(mailbox), 12);
      expect(result.items.length).toBeLessThanOrEqual(12);
      seen.push(...idsOf(result.items));
      state = result.state;
    }
    expect(seen).toEqual(mailbox.map((item) => item.id));
  });

  test("the filters become one Gmail search", async () => {
    const mailbox = [{ id: "m1", at: base }];
    const { requests } = await runPoll(
      {
        labels: "",
        from: "billing@example.com, example.org",
        query: "has:attachment",
        status: "unread",
      },
      { since: new Date(base).toISOString(), ids: ["m1"] },
      mailboxRoute(mailbox),
    );
    const query = queryOf(requests[0]);
    expect(query.get("q")).toBe(
      `(has:attachment) from:(billing@example.com OR example.org) is:unread -in:draft after:${base / 1000 - 1}`,
    );
    expect(query.getAll("labelIds")).toEqual([]);
  });

  test("label names are looked up and system labels are not", async () => {
    const mailbox = [{ id: "m1", at: base, labels: ["INBOX", "Label_12"] }];
    const route: Route = (request) =>
      request.url.endsWith("/labels")
        ? body({
            labels: [
              { id: "INBOX", name: "INBOX", type: "system" },
              { id: "Label_12", name: "Receipts", type: "user" },
            ],
          })
        : mailboxRoute(mailbox)(request);
    const named = await runPoll({ labels: "inbox, Receipts" }, null, route);
    expect(named.requests[0]?.url).toEndWith("/labels");
    expect(queryOf(named.requests[1]).getAll("labelIds")).toEqual(["INBOX", "Label_12"]);
    const system = await runPoll({ labels: "inbox, unread" }, null, route);
    expect(queryOf(system.requests[0]).getAll("labelIds")).toEqual(["INBOX", "UNREAD"]);
    await expect(runPoll({ labels: "Missing" }, null, route)).rejects.toThrow("no label called");
  });

  test("headers only reads the metadata and leaves the body out", async () => {
    const mailbox = [{ id: "m1", at: base }];
    const { items, requests } = await runPoll(
      { content: "headers" },
      { since: new Date(base - 1000).toISOString(), ids: [] },
      mailboxRoute(mailbox),
    );
    expect(queryOf(requests[1]).get("format")).toBe("metadata");
    expect(items[0]).toMatchObject({ id: "m1", subject: "Subject m1", receivedAt: base });
    expect(items[0]).not.toHaveProperty("text");
  });

  test("a search that could cancel the other filters is refused", async () => {
    await expect(runPoll({ query: "subject:(a" }, null, mailboxRoute([]))).rejects.toThrow(
      "without its pair",
    );
    await expect(runPoll({ from: "a@x.com) OR (b" }, null, mailboxRoute([]))).rejects.toThrow(
      "not an email address",
    );
  });

  test("download attachment turns the base64url data into a file", async () => {
    const definition = nodeOf("gmail.download_attachment");
    const { http, requests } = fakeHttp(() => body({ size: 5, data: encode("hello") }));
    const result = await definition!.run!({
      config: definition!.config.parse({
        messageId: "m1",
        attachmentId: "att-1",
        filename: "note.txt",
        mimeType: "text/plain",
      }),
      installed: installedValues(),
      http,
      files: createPluginFiles({ limits: defaultLimits }),
    } as never);
    expect(requests.at(-1)?.url).toEndWith("/messages/m1/attachments/att-1");
    expect(result.output).toEqual({
      filename: "note.txt",
      mimeType: "text/plain",
      size: 5,
      file: { name: "note.txt", mimeType: "text/plain", size: 5, base64: btoa("hello") },
    });
  });
});
