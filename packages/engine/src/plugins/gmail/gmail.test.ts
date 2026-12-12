import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, registry } from "../registry.ts";
import { decodeHeader, mailboxesOf, parseMailbox } from "./mime.ts";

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
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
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
  test("is registered with an oauth install and all its nodes", () => {
    expect(registry.plugins.map((plugin) => plugin.id)).toContain("gmail");
    const install = installOf("gmail", "account");
    expect(install?.oauth?.defaultScopes).toEqual(["https://www.googleapis.com/auth/gmail.modify"]);
    expect(install?.fields.map((field) => field.name)).toEqual(["clientId", "clientSecret"]);
    for (const name of [
      "send_email",
      "reply_to_email",
      "create_draft",
      "get_email",
      "search_emails",
      "update_email",
      "list_labels",
    ]) {
      expect(nodeOf(`gmail.${name}`)?.install?.name).toBe("account");
    }
  });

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
      download: async (): Promise<HttpBytesResponse> => {
        throw new Error("Gmail does not download files.");
      },
    };
    expect(await install?.test?.({ values: installedValues(), http })).toBe(
      "Connected as me@example.com.",
    );
  });
});
