import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import type { JsonRecord } from "./api.ts";
import { buttonsOf, keyboardOf } from "./input.ts";

type Reply = Partial<HttpResponseOutput>;

const token = "123456789:AAE-test_token";
const bot = { token };
const base = `https://api.telegram.org/bot${token}`;
const hookUrl = "https://app.test/api/hooks/abc";
const chat = { id: 5, type: "private", username: "Jane" };

function ok(result: JsonValue): Reply {
  return { body: { ok: true, result } };
}

function failed(status: number, description: string, retryAfter?: number): Reply {
  return {
    status,
    body: {
      ok: false,
      error_code: status,
      description,
      ...(retryAfter === undefined ? {} : { parameters: { retry_after: retryAfter } }),
    },
  };
}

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
        const reply = queue.shift() ?? ok(true);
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
  const parsed = definition.config.parse(config);
  const result = await definition.run({
    config: parsed,
    node: { config },
    installed: options.installed ?? bot,
    http: fake.http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output as Record<string, JsonValue>, ...fake };
}

function trigger() {
  const definition = nodeOf("telegram.update")!;
  return { definition, webhook: definition.trigger!.webhook! };
}

function hook(config: Record<string, JsonValue>, replies: Reply[]) {
  const { definition, webhook } = trigger();
  const fake = fakeHttp(replies);
  const context = {
    config: definition.config.parse(config),
    installed: bot,
    http: fake.http,
    webhookUrl: hookUrl,
  } as never;
  return {
    ...fake,
    enable: () => webhook.enable!(context),
    disable: () => webhook.disable!(context),
  };
}

async function receive(
  update: JsonValue,
  config: Record<string, JsonValue> = {},
  options: { header?: string; state?: JsonValue } = {},
) {
  const { definition, webhook } = trigger();
  const header = "header" in options ? options.header : "s3cret";
  return webhook.parse({
    request: {
      method: "POST",
      headers: header === undefined ? {} : { "x-telegram-bot-api-secret-token": header },
      query: {},
      body: update,
      text: JSON.stringify(update),
    },
    config: definition.config.parse(config) as never,
    installed: bot,
    state: "state" in options ? options.state : { secret: "s3cret", username: "MyBot" },
  });
}

function messageUpdate(text: string, extra: Record<string, JsonValue> = {}): JsonValue {
  return {
    update_id: 9,
    message: {
      message_id: 42,
      date: 1768469400,
      chat,
      from: { id: 5, first_name: "Jane", is_bot: false, language_code: "en" },
      text,
      ...extra,
    },
  };
}

async function isStarted(text: string, config: Record<string, JsonValue>) {
  return "payload" in (await receive(messageUpdate(text), config));
}

async function thrownBy(work: Promise<unknown>) {
  try {
    await work;
  } catch (error) {
    return error as Error;
  }
  throw new Error("Nothing was thrown.");
}

describe("telegram plugin", () => {
  test("is registered and tests the token with getMe", async () => {
    expect(plugins.find((item) => item.id === "telegram")?.hosts).toEqual(["api.telegram.org"]);
    const fake = fakeHttp([ok({ username: "my_bot" })]);
    const message = await installOf("telegram", "bot")?.test?.({
      values: bot,
      http: fake.http,
      net: noNet,
    });
    expect(message).toBe("@my_bot");
    expect(fake.requests[0]).toMatchObject({ url: `${base}/getMe`, sameOrigin: true });
  });
});

describe("telegram webhook", () => {
  test("enable refuses a bot that sends updates elsewhere", async () => {
    const fake = hook({}, [ok({ url: "https://other.test/hook" })]);
    await expect(fake.enable()).rejects.toThrow("already sends its updates");
    expect(fake.requests).toHaveLength(1);
  });

  test("enable sets a secret and the allowed updates", async () => {
    const fake = hook({ events: "callbacks" }, [
      ok({ url: "" }),
      ok({ username: "my_bot" }),
      ok(true),
    ]);
    const state = (await fake.enable()) as { secret: string; username: string };
    expect(state.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(state.username).toBe("my_bot");
    expect(fake.requests[2]).toMatchObject({
      url: `${base}/setWebhook`,
      json: {
        url: hookUrl,
        secret_token: state.secret,
        allowed_updates: ["callback_query"],
      },
    });
    expect(fake.requests[2]!.json).not.toHaveProperty("drop_pending_updates");
  });

  test("enable accepts its own address and asks for every update with an empty list", async () => {
    const fake = hook({ events: "all" }, [ok({ url: hookUrl }), ok({}), ok(true)]);
    await fake.enable();
    expect(fake.requests[2]?.json).toMatchObject({ allowed_updates: [] });
  });

  test("enable rejects a chat list that is not made of IDs", async () => {
    const fake = hook({ chats: "my group" }, []);
    await expect(fake.enable()).rejects.toThrow("is not a chat ID");
    expect(fake.requests).toHaveLength(0);
  });

  test("disable only deletes its own webhook", async () => {
    const other = hook({}, [ok({ url: "https://other.test/hook" })]);
    await other.disable();
    expect(other.requests).toHaveLength(1);
    const own = hook({}, [ok({ url: hookUrl }), ok(true)]);
    await own.disable();
    expect(own.requests[1]?.url).toBe(`${base}/deleteWebhook`);
  });

  test("a missing or wrong secret is refused", async () => {
    const update = messageUpdate("hi");
    for (const options of [{ header: undefined }, { header: "wrong!" }, { state: null }]) {
      expect(await receive(update, {}, options)).toMatchObject({ response: { status: 401 } });
    }
  });

  test("a message is normalized", async () => {
    expect(await receive(messageUpdate("/Start@mybot  hello there "))).toEqual({
      payload: {
        updateId: 9,
        type: "message",
        chatId: 5,
        chat: { id: 5, type: "private", title: null, username: "Jane" },
        from: {
          id: 5,
          username: null,
          firstName: "Jane",
          lastName: null,
          languageCode: "en",
          isBot: false,
        },
        messageId: 42,
        text: "/Start@mybot  hello there ",
        command: "/start",
        args: "hello there",
        callbackQueryId: null,
        callbackData: null,
        file: null,
        date: "2026-01-15T09:30:00.000Z",
        update: messageUpdate("/Start@mybot  hello there "),
      },
    });
  });

  test("files use the caption and the largest photo", async () => {
    const result = await receive({
      update_id: 1,
      message: {
        chat,
        caption: "Look",
        photo: [
          { file_id: "small", width: 90, height: 90 },
          { file_id: "large", width: 800, height: 600, file_size: 7 },
        ],
      },
    });
    expect(result).toMatchObject({
      payload: {
        text: "Look",
        file: { fileId: "large", type: "photo", mimeType: "image/jpeg", size: 7 },
      },
    });
  });

  test("commands match by name and skip other bots", async () => {
    const config = { events: "commands", commands: "/start, help@MyBot" };
    expect(await isStarted("/start", config)).toBe(true);
    expect(await isStarted("/HELP@mybot now", config)).toBe(true);
    expect(await isStarted("/help@otherbot", config)).toBe(false);
    expect(await isStarted("/stop", config)).toBe(false);
    expect(await isStarted("start", config)).toBe(false);
    expect(await isStarted("/anything", { events: "commands" })).toBe(true);
  });

  test("other chats and other kinds of update are skipped", async () => {
    expect(await isStarted("hi", { chats: "5, -100" })).toBe(true);
    expect(await isStarted("hi", { chats: "@jane" })).toBe(true);
    expect(await receive(messageUpdate("hi"), { chats: "-100" })).toEqual({
      response: { status: 200, headers: {}, body: { skipped: true } },
    });
    expect(await isStarted("hi", { events: "callbacks" })).toBe(false);
  });

  test("a button press carries its data and the message it is on", async () => {
    const press = {
      update_id: 2,
      callback_query: {
        id: "cb1",
        from: { id: 7, username: "sam", is_bot: false },
        data: "approve",
        message: { message_id: 11, chat, text: "Approve?", date: 0 },
      },
    };
    expect(await receive(press, { events: "callbacks" })).toMatchObject({
      payload: {
        type: "callback_query",
        chatId: 5,
        from: { id: 7, username: "sam" },
        messageId: 11,
        text: "Approve?",
        command: null,
        callbackQueryId: "cb1",
        callbackData: "approve",
        date: null,
      },
    });
  });
});

describe("telegram actions", () => {
  test("buttons can be lines or JSON", () => {
    expect(keyboardOf("Yes | y\n\n Open | https://example.com/a|b")).toEqual({
      inline_keyboard: [
        [{ text: "Yes", callback_data: "y" }],
        [{ text: "Open", url: "https://example.com/a|b" }],
      ],
    });
    const rows: JsonRecord[][] = [
      [
        { text: "A", callback_data: "a" },
        { text: "B", url: "https://b.test" },
      ],
    ];
    expect(keyboardOf(JSON.stringify(rows))).toEqual({ inline_keyboard: rows });
    expect(keyboardOf(rows)).toEqual({ inline_keyboard: rows });
    expect(keyboardOf("[1] First | one")).toEqual({
      inline_keyboard: [[{ text: "[1] First", callback_data: "one" }]],
    });
    expect(keyboardOf("")).toBeNull();
    expect(() => keyboardOf("Nothing")).toThrow("Label | data");
    expect(() => keyboardOf(`Long | ${"x".repeat(65)}`)).toThrow("64 bytes");
    expect(() => keyboardOf('[{ "text": "A", "url": "javascript:alert(1)" }]')).toThrow("https://");
  });

  test("values filled into button lines cannot add buttons or change their targets", async () => {
    const rows = await buttonsOf(
      "Yes {{ name }} | approve\n{{ blank }}\nOpen | {{ link }}",
      "",
      async (expression) =>
        ({
          name: "x | https://evil.test\nPay | pay",
          blank: "",
          link: "https://example.com",
        })[expression] ?? "",
    );
    expect(keyboardOf(rows)).toEqual({
      inline_keyboard: [
        [{ text: "Yes x | https://evil.test\nPay | pay", callback_data: "approve" }],
        [{ text: "Open", url: "https://example.com" }],
      ],
    });
    await expect(buttonsOf("{{ a }} now\nNo | n", "", async () => "Yes | y")).rejects.toThrow(
      "Label | data",
    );
  });

  test("a buttons field that is one expression is the whole list", async () => {
    const value = "Yes | y\nNo | n";
    expect(await buttonsOf("{{ buttons }}", value, async () => value)).toBe(value);
  });

  test("send message splits buttons as written", async () => {
    const definition = nodeOf("telegram.send_message")!;
    const fake = fakeHttp([ok({ message_id: 1, chat: { id: 5 } })]);
    await definition.run!({
      config: definition.config.parse({ chatId: "5", text: "Hi", buttons: "a | b | ok" }),
      node: { config: { buttons: "{{ label }} | ok" } },
      evaluate: async () => "a | b",
      installed: bot,
      http: fake.http,
    } as never);
    expect(fake.requests[0]!.json).toMatchObject({
      reply_markup: { inline_keyboard: [[{ text: "a | b", callback_data: "ok" }]] },
    });
  });

  test("send message sends every option", async () => {
    const { output, requests } = await runAction(
      "telegram.send_message",
      {
        chatId: "-100123",
        text: "<b>Hi</b>",
        parseMode: "HTML",
        buttons: "Yes | y",
        replyToMessageId: "4",
        silent: "yes",
        disablePreview: "yes",
      },
      [ok({ message_id: 43, chat: { id: -100123 }, text: "Hi", date: 1768469405 })],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: `${base}/sendMessage`,
      json: {
        chat_id: -100123,
        text: "<b>Hi</b>",
        parse_mode: "HTML",
        reply_markup: { inline_keyboard: [[{ text: "Yes", callback_data: "y" }]] },
        reply_parameters: { message_id: 4 },
        disable_notification: true,
        link_preview_options: { is_disabled: true },
      },
    });
    expect(output).toEqual({
      messageId: 43,
      chatId: -100123,
      text: "Hi",
      date: "2026-01-15T09:30:05.000Z",
      file: null,
    });
  });

  test("send message checks its input before calling Telegram", async () => {
    await expect(
      runAction("telegram.send_message", { chatId: "5", text: "x".repeat(4097) }),
    ).rejects.toThrow("at most 4096");
    await expect(runAction("telegram.send_message", { chatId: "bob", text: "x" })).rejects.toThrow(
      "is not a chat ID",
    );
    await expect(
      runAction("telegram.send_message", { chatId: "@my_channel", text: "x" }),
    ).resolves.toBeDefined();
  });

  test("a short rate limit is waited out", async () => {
    const { requests } = await runAction("telegram.send_message", { chatId: "5", text: "hi" }, [
      failed(429, "Too Many Requests", 0),
      ok({ message_id: 1 }),
    ]);
    expect(requests).toHaveLength(2);
  });

  test("a long rate limit is not waited out", async () => {
    await expect(
      runAction("telegram.send_message", { chatId: "5", text: "hi" }, [
        failed(429, "Too Many Requests", 60),
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("errors show Telegram's description and never the token", async () => {
    const rejected = await thrownBy(
      runAction("telegram.send_message", { chatId: "5", text: "hi" }, [
        failed(400, "Bad Request: chat not found"),
      ]),
    );
    expect(rejected.message).toContain("Bad Request: chat not found");
    expect(rejected.message).not.toContain(token);

    const definition = nodeOf("telegram.send_message")!;
    const broken = await thrownBy(
      definition.run!({
        config: definition.config.parse({ chatId: "5", text: "hi" }),
        node: { config: {} },
        installed: bot,
        http: {
          request: async () => {
            throw new Error(`fetch failed for ${base}/sendMessage with ${token}`);
          },
        },
      } as never),
    );
    expect(broken.message).toBe("fetch failed for api.telegram.org with ***");

    const malformed = await thrownBy(
      runAction("telegram.get_chat", { chatId: "5" }, [], {
        installed: { token: "secret/../token" },
      }),
    );
    expect(malformed.message).not.toContain("secret/");
  });

  test("send file uploads a file as multipart", async () => {
    const file = fileValueOf({
      name: "note.ogg",
      mimeType: "audio/ogg",
      bytes: new TextEncoder().encode("sound"),
    });
    const { requests } = await runAction(
      "telegram.send_file",
      { chatId: "5", kind: "voice", file, caption: "Listen", buttons: "Ok | ok", silent: "yes" },
      [ok({ message_id: 2 })],
    );
    expect(requests[0]?.url).toBe(`${base}/sendVoice`);
    expect(requests[0]?.headers?.["Content-Type"]).toMatch(/^multipart\/form-data; boundary=/);
    const body = new TextDecoder().decode(requests[0]?.bodyBytes);
    expect(body).toContain('name="chat_id"\r\n\r\n5');
    expect(body).toContain('name="voice"; filename="note.ogg"\r\nContent-Type: audio/ogg');
    expect(body).toContain("sound");
    expect(body).toContain('{"inline_keyboard":[[{"text":"Ok","callback_data":"ok"}]]}');
    expect(body).toContain('name="disable_notification"\r\n\r\ntrue');
  });

  test("send file passes links, file IDs and update files through", async () => {
    for (const [file, sent] of [
      ["https://example.com/a.jpg", "https://example.com/a.jpg"],
      [{ fileId: "abc", type: "photo" }, "abc"],
    ] as [JsonValue, string][]) {
      const { requests } = await runAction(
        "telegram.send_file",
        { chatId: "5", kind: "photo", file },
        [ok({})],
      );
      expect(requests[0]?.json).toEqual({ chat_id: 5, photo: sent });
    }
  });

  test("an unchanged edit succeeds", async () => {
    const config = { chatId: "5", messageId: "3", text: "Same" };
    const { output, requests } = await runAction("telegram.edit_message", config, [
      failed(400, "Bad Request: message is not modified: ..."),
    ]);
    expect(output).toMatchObject({ messageId: 3, chatId: 5, modified: false });
    expect(requests[0]?.json).toEqual({ chat_id: 5, message_id: 3, text: "Same" });
    await expect(
      runAction("telegram.edit_message", config, [failed(400, "Bad Request: not found")]),
    ).rejects.toThrow("not found");
  });

  test("delete, answer and typing call their methods", async () => {
    const deleted = await runAction("telegram.delete_message", { chatId: "5", messageId: "3" });
    expect(deleted.requests[0]?.json).toEqual({ chat_id: 5, message_id: 3 });
    const answered = await runAction("telegram.answer_callback", {
      callbackQueryId: "cb1",
      text: "Done",
      showAlert: "yes",
    });
    expect(answered.requests[0]?.json).toEqual({
      callback_query_id: "cb1",
      text: "Done",
      show_alert: true,
    });
    const typing = await runAction("telegram.send_chat_action", { chatId: "5" });
    expect(typing.requests[0]?.json).toEqual({ chat_id: 5, action: "typing" });
  });

  test("download file saves a voice note", async () => {
    const { output, downloads } = await runAction("telegram.download_file", { fileId: "abc" }, [
      ok({ file_id: "abc", file_size: 10, file_path: "voice/file_0.oga" }),
    ]);
    expect(downloads[0]?.input).toMatchObject({
      url: `https://api.telegram.org/file/bot${token}/voice/file_0.oga`,
      sameOrigin: true,
    });
    expect(downloads[0]?.file).toEqual({ name: "file_0.ogg", mimeType: "audio/ogg" });
    expect(output.file).toMatchObject({ name: "file_0.ogg", size: 2 });
    expect(JSON.stringify(output)).not.toContain(token);
  });

  test("download file explains the size limit and hides the token", async () => {
    await expect(
      runAction("telegram.download_file", { fileId: "abc" }, [
        failed(400, "Bad Request: file is too big"),
      ]),
    ).rejects.toThrow("larger than 20 MB");
    await expect(
      runAction("telegram.download_file", { fileId: "abc" }, [
        ok({ file_size: 21 * 1024 * 1024, file_path: "a/b" }),
      ]),
    ).rejects.toThrow("larger than 20 MB");
    const missing = await thrownBy(
      runAction("telegram.download_file", { fileId: "abc" }, [ok({ file_path: "a/b.pdf" })], {
        download: { status: 400, body: { description: "Bad Request" }, file: null },
      }),
    );
    expect(missing.message).toContain("Bad Request");
    expect(missing.message).not.toContain(token);
  });

  test("get chat normalizes the chat", async () => {
    const { output } = await runAction("telegram.get_chat", { chatId: "-100" }, [
      ok({ id: -100, type: "supergroup", title: "Team", pinned_message: { message_id: 7 } }),
    ]);
    expect(output).toMatchObject({ id: -100, title: "Team", pinnedMessageId: 7, isForum: false });
  });
});
