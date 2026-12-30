import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";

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
        const reply: Reply = input.url.includes("login.microsoftonline.com")
          ? { body: { access_token: "access-token", expires_in: 3600 } }
          : (route(input) ?? {});
        return {
          status: reply.status ?? 200,
          headers: reply.headers ?? {},
          body: reply.body ?? {},
        };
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
    requests: requests.filter((item) => !item.url.includes("login.microsoftonline.com")),
  };
}

const graph = "https://graph.microsoft.com/v1.0/me";

describe("outlook plugin", () => {
  test("is registered with a Microsoft OAuth install", () => {
    const install = installOf("outlook", "account");
    expect(install?.oauth?.provider).toBe("Microsoft");
    expect(install?.oauth?.tokenUrl).toBe(
      "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    );
    expect(install?.oauth?.requiredScopes).toContain("offline_access");
    expect(nodeOf("outlook.send_email")?.plugin.hosts).toContain("graph.microsoft.com");
  });

  test("send email posts a Graph message with the bearer token", async () => {
    const { output, requests } = await runAction(
      "outlook.send_email",
      {
        to: "Ada Lovelace <ada@example.com>, grace@example.com",
        cc: "cc@example.com",
        bcc: "bcc@example.com",
        subject: "Hello",
        body: "Hi there",
        replyTo: "replies@example.com",
      },
      () => ({ status: 202, body: null }),
    );
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe(`${graph}/sendMail`);
    expect(request?.headers).toEqual({ Authorization: "Bearer access-token" });
    expect(request?.json).toEqual({
      saveToSentItems: true,
      message: {
        subject: "Hello",
        body: { contentType: "Text", content: "Hi there" },
        toRecipients: [
          { emailAddress: { address: "ada@example.com", name: "Ada Lovelace" } },
          { emailAddress: { address: "grace@example.com" } },
        ],
        ccRecipients: [{ emailAddress: { address: "cc@example.com" } }],
        bccRecipients: [{ emailAddress: { address: "bcc@example.com" } }],
        replyTo: [{ emailAddress: { address: "replies@example.com" } }],
      },
    });
    expect(output).toEqual({
      sent: true,
      subject: "Hello",
      to: ["Ada Lovelace <ada@example.com>", "grace@example.com"],
      cc: ["cc@example.com"],
    });
  });

  test("send email sends html bodies as HTML", async () => {
    const { requests } = await runAction(
      "outlook.send_email",
      { to: "a@example.com", subject: "Hi", body: "<p>Hallo</p>", format: "html" },
      () => ({ status: 202 }),
    );
    const sent = requests[0]?.json as { message: { body: unknown } } | undefined;
    expect(sent?.message.body).toEqual({ contentType: "HTML", content: "<p>Hallo</p>" });
  });

  test("send email refuses bad addresses and missing recipients", async () => {
    await expect(
      runAction(
        "outlook.send_email",
        { to: "not-an-address", subject: "Hi", body: "x" },
        () => ({}),
      ),
    ).rejects.toThrow("not an email address");
    await expect(
      runAction("outlook.send_email", { subject: "Hi", body: "x" }, () => ({})),
    ).rejects.toThrow("at least one recipient");
  });

  test("reply writes above the quoted html and sends the draft", async () => {
    const { output, requests } = await runAction(
      "outlook.reply_to_email",
      { messageId: "AAMk/id=", body: "Thanks!\nSee you <soon>" },
      (request) => {
        if (request.url.endsWith("/createReply")) {
          return {
            status: 201,
            body: {
              id: "draft-1",
              conversationId: "conv-1",
              subject: "RE: Plans",
              toRecipients: [{ emailAddress: { name: "Ada", address: "ada@example.com" } }],
              ccRecipients: [],
              body: { contentType: "html", content: "<html><body><p>Original</p></body></html>" },
            },
          };
        }
        return { status: 202 };
      },
    );
    expect(requests.map((item) => `${item.method} ${item.url.replace(graph, "")}`)).toEqual([
      "POST /messages/AAMk%2Fid%3D/createReply",
      "PATCH /messages/draft-1",
      "POST /messages/draft-1/send",
    ]);
    expect(requests[1]?.json).toEqual({
      body: {
        contentType: "HTML",
        content:
          "<html><body><div>Thanks!<br>See you &lt;soon&gt;</div><br><p>Original</p></body></html>",
      },
    });
    expect(output).toEqual({
      sent: true,
      messageId: "AAMk/id=",
      conversationId: "conv-1",
      subject: "RE: Plans",
      to: ["Ada <ada@example.com>"],
      cc: [],
    });
  });

  test("reply to everyone uses createReplyAll and plain text stays plain", async () => {
    const { requests } = await runAction(
      "outlook.reply_to_email",
      { messageId: "m1", body: "Got it", recipients: "all" },
      (request) =>
        request.url.endsWith("/createReplyAll")
          ? { body: { id: "d1", body: { contentType: "text", content: "Original" } } }
          : { status: 202 },
    );
    expect(requests[0]?.url).toBe(`${graph}/messages/m1/createReplyAll`);
    expect(requests[1]?.json).toEqual({
      body: { contentType: "Text", content: "Got it\r\n\r\nOriginal" },
    });
  });

  test("reply deletes the draft when sending fails", async () => {
    await expect(
      runAction("outlook.reply_to_email", { messageId: "m1", body: "Hi" }, (request): Reply => {
        if (request.url.endsWith("/createReply")) return { body: { id: "d1", body: {} } };
        if (request.url.endsWith("/send")) {
          return { status: 400, body: { error: { code: "ErrorSendFailed", message: "Nope" } } };
        }
        return { status: 200 };
      }),
    ).rejects.toThrow("Nope");
  });

  test("create draft returns the draft id", async () => {
    const { output, requests } = await runAction(
      "outlook.create_draft",
      { to: "a@example.com", subject: "Draft", body: "Later" },
      () => ({ status: 201, body: { id: "d1", conversationId: "c1", webLink: "https://x" } }),
    );
    expect(requests[0]?.url).toBe(`${graph}/messages`);
    expect(output).toEqual({ id: "d1", conversationId: "c1", webLink: "https://x" });
  });

  test("get email reads the body in the chosen format with attachments", async () => {
    const { output, requests } = await runAction(
      "outlook.get_email",
      { messageId: "m1", format: "html" },
      () => ({
        body: {
          id: "m1",
          conversationId: "c1",
          subject: "Plans",
          from: { emailAddress: { name: "Ada", address: "ada@example.com" } },
          toRecipients: [{ emailAddress: { address: "me@example.com", name: "me@example.com" } }],
          receivedDateTime: "2026-01-15T14:30:00Z",
          isRead: false,
          hasAttachments: true,
          flag: { flagStatus: "flagged" },
          categories: ["Red"],
          internetMessageId: "<abc@mail>",
          body: { contentType: "html", content: "<p>Hi</p>" },
          attachments: [{ id: "a1", name: "x.pdf", contentType: "application/pdf", size: 10 }],
        },
      }),
    );
    expect(requests[0]?.headers?.Prefer).toBe('outlook.body-content-type="html"');
    expect(requests[0]?.url).toContain("$select=");
    expect(requests[0]?.url).toContain("$expand=attachments(");
    expect(output).toMatchObject({
      id: "m1",
      from: "Ada <ada@example.com>",
      to: ["me@example.com"],
      isRead: false,
      flagged: true,
      categories: ["Red"],
      messageId: "<abc@mail>",
      body: "<p>Hi</p>",
      bodyFormat: "html",
      attachments: [
        { id: "a1", name: "x.pdf", contentType: "application/pdf", size: 10, isInline: false },
      ],
    });
  });

  test("search uses an unencoded $ and a quoted $search", async () => {
    const { output, requests } = await runAction(
      "outlook.search_emails",
      { query: 'from:ada "big deal"', maxResults: "5" },
      () => ({
        body: { value: [{ id: "m1", subject: "One" }], "@odata.nextLink": "https://next" },
      }),
    );
    const url = requests[0]?.url ?? "";
    expect(url.startsWith(`${graph}/messages?`)).toBe(true);
    expect(url).toContain("$top=5");
    expect(url).toContain(`$search=${encodeURIComponent('"from:ada \\"big deal\\""')}`);
    expect(url).not.toContain("$orderby");
    expect(output).toMatchObject({ count: 1, hasMore: true });
  });

  test("search without a query orders by date and can filter unread in a folder", async () => {
    const { requests } = await runAction(
      "outlook.search_emails",
      { folder: "Sent Items", status: "unread" },
      () => ({ body: { value: [] } }),
    );
    const url = requests[0]?.url ?? "";
    expect(url.startsWith(`${graph}/mailFolders/sentitems/messages?`)).toBe(true);
    expect(url).toContain("$orderby=receivedDateTime%20desc");
    expect(url).toContain(
      `$filter=${encodeURIComponent("receivedDateTime ge 1900-01-01T00:00:00Z and isRead eq false")}`,
    );
  });

  test("search refuses unread together with a query and a bad limit", async () => {
    await expect(
      runAction("outlook.search_emails", { query: "x", status: "unread" }, () => ({})),
    ).rejects.toThrow("cannot be combined");
    await expect(
      runAction("outlook.search_emails", { maxResults: "500" }, () => ({})),
    ).rejects.toThrow("1 to 50");
  });

  test("update marks an email read with a PATCH", async () => {
    const { output, requests } = await runAction(
      "outlook.update_email",
      { messageId: "m1", action: "mark_read" },
      () => ({ body: { id: "m1", isRead: true } }),
    );
    expect(requests[0]?.method).toBe("PATCH");
    expect(requests[0]?.json).toEqual({ isRead: true });
    expect(output).toMatchObject({ id: "m1", isRead: true });
  });

  test("update flags, sets categories and moves", async () => {
    const flagged = await runAction(
      "outlook.update_email",
      { messageId: "m1", action: "flag" },
      () => ({ body: { id: "m1" } }),
    );
    expect(flagged.requests[0]?.json).toEqual({ flag: { flagStatus: "flagged" } });

    const categories = await runAction(
      "outlook.update_email",
      { messageId: "m1", action: "set_categories", categories: "Receipts, Clients" },
      () => ({ body: { id: "m1" } }),
    );
    expect(categories.requests[0]?.json).toEqual({ categories: ["Receipts", "Clients"] });

    const archived = await runAction(
      "outlook.update_email",
      { messageId: "m1", action: "archive" },
      () => ({ body: { id: "m2" } }),
    );
    expect(archived.requests[0]?.url).toBe(`${graph}/messages/m1/move`);
    expect(archived.requests[0]?.json).toEqual({ destinationId: "archive" });
    expect(archived.output).toMatchObject({ id: "m2" });
  });

  test("update moves to a nested folder by path", async () => {
    const { requests } = await runAction(
      "outlook.update_email",
      { messageId: "m1", action: "move_to_folder", folder: "inbox/clients" },
      (request): Reply => {
        if (request.url.includes("/childFolders")) {
          return { body: { value: [{ id: "client-id", displayName: "Clients" }] } };
        }
        if (request.url.includes("/mailFolders")) {
          return {
            body: { value: [{ id: "inbox-id", displayName: "Inbox", childFolderCount: 1 }] },
          };
        }
        return { body: { id: "m3" } };
      },
    );
    const move = requests.at(-1);
    expect(move?.url).toBe(`${graph}/messages/m1/move`);
    expect(move?.json).toEqual({ destinationId: "client-id" });
  });

  test("update says when a folder does not exist", async () => {
    await expect(
      runAction(
        "outlook.update_email",
        { messageId: "m1", action: "move_to_folder", folder: "Nope" },
        () => ({ body: { value: [] } }),
      ),
    ).rejects.toThrow("no folder called Nope");
  });

  test("a folder named like an object property is looked up by name", async () => {
    await expect(
      runAction(
        "outlook.update_email",
        { messageId: "m1", action: "move_to_folder", folder: "constructor" },
        () => ({ body: { value: [] } }),
      ),
    ).rejects.toThrow("no folder called constructor");
  });

  test("list folders walks child folders and builds paths", async () => {
    const { output } = await runAction("outlook.list_folders", {}, (request) =>
      request.url.includes("/mailFolders/inbox-id/childFolders")
        ? { body: { value: [{ id: "c1", displayName: "Clients", unreadItemCount: 2 }] } }
        : {
            body: {
              value: [
                {
                  id: "inbox-id",
                  displayName: "Inbox",
                  childFolderCount: 1,
                  unreadItemCount: 5,
                  totalItemCount: 40,
                },
              ],
            },
          },
    );
    expect(output).toEqual({
      folders: [
        { id: "inbox-id", name: "Inbox", path: "Inbox", unreadCount: 5, totalCount: 40 },
        { id: "c1", name: "Clients", path: "Inbox/Clients", unreadCount: 2, totalCount: 0 },
      ],
      count: 2,
    });
  });

  test("a 401 refreshes the token once and retries", async () => {
    let attempts = 0;
    const { output } = await runAction("outlook.list_folders", {}, (): Reply => {
      attempts++;
      return attempts === 1 ? { status: 401, body: {} } : { body: { value: [] } };
    });
    expect(attempts).toBe(2);
    expect(output).toEqual({ folders: [], count: 0 });
  });

  test("a send is not repeated after a 503 but is after a 429", async () => {
    const config = { to: "a@example.com", subject: "x" };
    const unavailable = fakeHttp(() => ({ status: 503, body: {} }));
    const definition = nodeOf("outlook.send_email");
    await expect(
      definition?.run?.({
        config: definition.config.parse(config),
        installed: installedValues(),
        http: unavailable.http,
      } as never),
    ).rejects.toThrow("Try again in a moment");
    expect(unavailable.requests.filter((item) => item.url.endsWith("/sendMail"))).toHaveLength(1);
    let attempts = 0;
    const { requests } = await runAction("outlook.send_email", config, (): Reply => {
      attempts++;
      return attempts === 1
        ? { status: 429, headers: { "retry-after": "0.01" }, body: {} }
        : { status: 202, body: null };
    });
    expect(requests).toHaveLength(2);
  });

  test("a rotated refresh token is saved and used from then on", async () => {
    const installed = installedValues();
    const saved: InstallValues[] = [];
    const tokenRequests: PluginHttpRequest[] = [];
    const definition = nodeOf("outlook.list_folders");
    const context = {
      config: {},
      installed,
      saveInstalled: async (values: InstallValues) => {
        saved.push(values);
        Object.assign(installed, values);
      },
      http: {
        request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
          if (!input.url.includes("login.microsoftonline.com")) {
            return { status: 200, headers: {}, body: { value: [] } };
          }
          tokenRequests.push(input);
          return {
            status: 200,
            headers: {},
            body: { access_token: "access-token", expires_in: 3600, refresh_token: "rotated" },
          };
        },
      },
    } as never;
    await definition?.run?.(context);
    await definition?.run?.(context);
    expect(saved).toEqual([{ refreshToken: "rotated" }]);
    expect(installed.refreshToken).toBe("rotated");
    expect(tokenRequests).toHaveLength(1);
  });

  test("list folders follows the next page of a long folder list", async () => {
    const next = `${graph}/mailFolders?$top=100&$skip=100`;
    const { output, requests } = await runAction("outlook.list_folders", {}, (request): Reply =>
      request.url === next
        ? { body: { value: [{ id: "f2", displayName: "Second" }] } }
        : { body: { value: [{ id: "f1", displayName: "First" }], "@odata.nextLink": next } },
    );
    expect(requests.map((item) => item.url)).toEqual([expect.stringContaining("$top=100"), next]);
    expect(output).toMatchObject({ count: 2 });
  });

  test("errors name the missing scope, a missing item and a missing mailbox", async () => {
    await expect(
      runAction("outlook.send_email", { to: "a@example.com", subject: "x" }, () => ({
        status: 403,
        body: { error: { code: "ErrorAccessDenied", message: "Access is denied." } },
      })),
    ).rejects.toThrow("include the Mail.Send scope");
    await expect(
      runAction("outlook.get_email", { messageId: "m1" }, () => ({
        status: 404,
        body: { error: { code: "ErrorItemNotFound", message: "gone" } },
      })),
    ).rejects.toThrow("could not find that message or folder");
    await expect(
      runAction("outlook.get_email", { messageId: "m1" }, () => ({
        status: 404,
        body: { error: { code: "MailboxNotEnabledForRESTAPI", message: "no mailbox" } },
      })),
    ).rejects.toThrow("no mailbox");
  });

  test("a revoked refresh token asks the user to reconnect", async () => {
    const definition = nodeOf("outlook.list_folders");
    const http = {
      request: async (): Promise<HttpResponseOutput> => ({
        status: 400,
        headers: {},
        body: { error: "invalid_grant", error_description: "AADSTS70008: expired" },
      }),
    };
    await expect(
      definition?.run?.({
        config: {},
        installed: installedValues(),
        http,
      } as never),
    ).rejects.toThrow("no longer accepts this connection");
  });

  test("a plugin that is not connected says so", async () => {
    await expect(
      runAction("outlook.list_folders", {}, () => ({}), { clientId: "x" }),
    ).rejects.toThrow("not connected to Microsoft");
  });
});

type Stored = { id: string; at: string; from?: string; subject?: string; isRead?: boolean };

function graphMessage(stored: Stored): JsonValue {
  return {
    id: stored.id,
    subject: stored.subject ?? `Subject ${stored.id}`,
    from: { emailAddress: { address: stored.from ?? "ada@example.com" } },
    receivedDateTime: stored.at,
    isRead: stored.isRead ?? false,
    isDraft: false,
    body: { contentType: "text", content: `Body ${stored.id}` },
  };
}

function folderRoute(mailbox: Stored[]): Route {
  return (request) => {
    const url = new URL(request.url);
    const since = /receivedDateTime ge (\S+)/.exec(url.searchParams.get("$filter") ?? "")?.[1];
    const isNewestFirst = url.searchParams.get("$orderby") === "receivedDateTime desc";
    const top = Number(url.searchParams.get("$top"));
    const skip = Number(url.searchParams.get("$skip") ?? 0);
    const matching = mailbox
      .filter((item) => !since || Date.parse(item.at) >= Date.parse(since))
      .sort((a, b) => (Date.parse(a.at) - Date.parse(b.at)) * (isNewestFirst ? -1 : 1));
    url.searchParams.set("$skip", String(skip + top));
    return {
      body: {
        value: matching.slice(skip, skip + top).map(graphMessage),
        ...(skip + top < matching.length ? { "@odata.nextLink": url.toString() } : {}),
      },
    };
  };
}

async function runPoll(
  config: Record<string, JsonValue>,
  state: JsonValue,
  route: Route,
  limit = 20,
) {
  const definition = nodeOf("outlook.new_email");
  const poll = definition?.trigger?.poll;
  if (!definition || !poll) throw new Error("outlook.new_email is not a poll trigger.");
  const { http, requests } = fakeHttp(route);
  const result = await poll.poll({
    config: definition.config.parse(config) as Record<string, unknown>,
    installed: installedValues(),
    http,
    state,
    limit,
  } as never);
  return {
    ...result,
    requests: requests.filter((item) => !item.url.includes("login.microsoftonline.com")),
  };
}

function idsOf(items: JsonValue[]) {
  return items.map((item) => (item as { id: string }).id);
}

describe("outlook new email trigger", () => {
  const first = "2026-01-15T09:00:00Z";
  const cursor = { since: "2026-01-15T09:00:00.000Z", ids: ["m1"] };

  test("is a poll trigger that checks every 5 minutes by default", () => {
    const definition = nodeOf("outlook.new_email");
    expect(definition?.trigger?.kind).toBe("poll");
    expect(definition?.pollMinutes({})).toBe(5);
    expect(definition?.sampleOutput({ content: "headers" })).not.toHaveProperty("body");
    expect(definition?.sampleOutput({})).toHaveProperty("body");
  });

  test("the first check starts from the newest email in the folder and starts no run", async () => {
    const mailbox = [
      { id: "m0", at: "2026-01-15T08:00:00Z" },
      { id: "m1", at: first },
    ];
    const { items, state, requests } = await runPoll({}, null, folderRoute(mailbox));
    expect(items).toEqual([]);
    expect(state).toEqual(cursor);
    const url = new URL(requests[0]!.url);
    expect(url.pathname).toBe("/v1.0/me/mailFolders/inbox/messages");
    expect(url.searchParams.get("$top")).toBe("1");
    const empty = await runPoll({}, null, folderRoute([]));
    expect(empty.state).toEqual({ since: "1970-01-01T00:00:00.000Z", ids: [] });
  });

  test("new emails start runs oldest first and are not handed out twice", async () => {
    const mailbox = [
      { id: "m1", at: first },
      { id: "m3", at: "2026-01-15T09:02:00Z" },
      { id: "m2", at: "2026-01-15T09:01:00Z" },
    ];
    const second = await runPoll({}, cursor, folderRoute(mailbox));
    const url = new URL(second.requests[0]!.url);
    expect(url.searchParams.get("$filter")).toBe(`receivedDateTime ge ${cursor.since}`);
    expect(url.searchParams.get("$orderby")).toBe("receivedDateTime asc");
    expect(url.searchParams.get("$expand")).toContain("attachments");
    expect(second.requests[0]?.headers?.Prefer).toBe('outlook.body-content-type="text"');
    expect(idsOf(second.items)).toEqual(["m2", "m3"]);
    expect(second.items[0]).toMatchObject({ from: "ada@example.com", body: "Body m2" });
    expect(second.state).toEqual({ since: "2026-01-15T09:02:00.000Z", ids: ["m3"] });
    const third = await runPoll({}, second.state, folderRoute(mailbox));
    expect(third.items).toEqual([]);
    expect(third.state).toEqual(second.state);
  });

  test("emails received in the same second are neither repeated nor skipped", async () => {
    const mailbox = [
      { id: "m1", at: first },
      { id: "m2", at: "2026-01-15T09:01:00Z" },
      { id: "m3", at: "2026-01-15T09:01:00Z" },
    ];
    const second = await runPoll({}, cursor, folderRoute(mailbox), 1);
    expect(idsOf(second.items)).toEqual(["m2"]);
    const third = await runPoll({}, second.state, folderRoute(mailbox), 1);
    expect(idsOf(third.items)).toEqual(["m3"]);
    const fourth = await runPoll({}, third.state, folderRoute(mailbox), 1);
    expect(fourth.items).toEqual([]);
  });

  test("emails the filters leave out move the cursor without starting a run", async () => {
    const mailbox = [
      { id: "m2", at: "2026-01-15T09:01:00Z", from: "noreply@shop.example" },
      { id: "m3", at: "2026-01-15T09:02:00Z", from: "Billing@Example.com", subject: "Invoice 7" },
      { id: "m4", at: "2026-01-15T09:03:00Z", from: "billing@example.com", subject: "Hello" },
      { id: "m5", at: "2026-01-15T09:04:00Z", from: "billing@example.com", isRead: true },
    ];
    const config = { from: "billing@", subject: "invoice", status: "unread", content: "headers" };
    const second = await runPoll(config, cursor, folderRoute(mailbox));
    expect(new URL(second.requests[0]!.url).searchParams.get("$expand")).toBeNull();
    expect(idsOf(second.items)).toEqual(["m3"]);
    expect(second.items[0]).not.toHaveProperty("body");
    expect(second.state).toEqual({ since: "2026-01-15T09:04:00.000Z", ids: ["m5"] });
  });

  test("a named folder is looked up before it is read", async () => {
    const { requests } = await runPoll({ folder: "Clients" }, cursor, (request) =>
      request.url.includes("/messages")
        ? { body: { value: [] } }
        : { body: { value: [{ id: "folder-1", displayName: "Clients" }] } },
    );
    expect(new URL(requests.at(-1)!.url).pathname).toBe("/v1.0/me/mailFolders/folder-1/messages");
  });

  test("emails that share the newest second on the first check never start a run", async () => {
    const mailbox: Stored[] = [
      { id: "m0", at: "2026-01-15T08:00:00Z" },
      ...Array.from({ length: 60 }, (_, index) => ({ id: `same${index}`, at: first })),
    ];
    const armed = await runPoll({}, null, folderRoute(mailbox));
    expect((armed.state as { ids: string[] }).ids).toHaveLength(60);
    mailbox.push({ id: "m9", at: "2026-01-15T09:01:00Z" });
    const second = await runPoll({}, armed.state, folderRoute(mailbox));
    expect(idsOf(second.items)).toEqual(["m9"]);
  });

  test("more emails in one second than a page holds do not stop the cursor", async () => {
    const mailbox: Stored[] = [
      ...Array.from({ length: 60 }, (_, index) => ({
        id: `same${String(index).padStart(2, "0")}`,
        at: first,
      })),
      { id: "m9", at: "2026-01-15T09:01:00Z" },
    ];
    let state: JsonValue = { since: cursor.since, ids: [] };
    const seen: string[] = [];
    for (let check = 0; check < 5; check++) {
      const result = await runPoll({}, state, folderRoute(mailbox));
      seen.push(...idsOf(result.items));
      state = result.state;
    }
    expect(seen).toHaveLength(61);
    expect(new Set(seen).size).toBe(61);
    expect(seen.at(-1)).toBe("m9");
  });
});
