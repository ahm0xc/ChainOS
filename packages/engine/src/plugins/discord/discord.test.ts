import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { validateGraph } from "../../validate.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf } from "../registry.ts";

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
        return { status: reply.status ?? 200, headers: {}, body: reply.body ?? {} };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (): Promise<HttpBytesResponse> => {
        throw new Error("Discord does not download files.");
      },
    },
  };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  installed: InstallValues,
  replies: Reply[] = [],
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    node: { config },
    installed,
    http,
  } as never);
  return { output: result.output, requests };
}

const bot = { token: "bot-token-abc" };
const webhook = { url: "https://discord.com/api/webhooks/123456789012345678/secret-part" };
const created = {
  id: "111111111111111111",
  channel_id: "222222222222222222",
  content: "hello",
  timestamp: "2026-12-11T10:00:00.000Z",
};

describe("discord plugin", () => {
  test("send message posts to the channel as the bot", async () => {
    const { output, requests } = await runAction(
      "discord.send_message",
      { channelId: " 222222222222222222 ", content: "hello" },
      bot,
      [{ body: created }],
    );
    expect(requests).toEqual([
      {
        method: "POST",
        url: "https://discord.com/api/v10/channels/222222222222222222/messages",
        headers: { Authorization: "Bot bot-token-abc" },
        json: { content: "hello", embeds: [], allowed_mentions: { parse: ["users"] } },
        failOnErrorStatus: false,
      },
    ]);
    expect(output).toEqual({
      id: "111111111111111111",
      channelId: "222222222222222222",
      content: "hello",
      timestamp: "2026-12-11T10:00:00.000Z",
    });
  });

  test("only roles typed into the message are pinged unless any role is allowed", async () => {
    const definition = nodeOf("discord.send_message")!;
    const content = "<@&111111111111111111> {{ body.note }}";
    const resolved = "<@&111111111111111111> <@&999999999999999999> @everyone";
    for (const [mentions, expected] of [
      ["users", { parse: ["users"], roles: ["111111111111111111"] }],
      ["roles", { parse: ["users", "roles"] }],
    ] as const) {
      const fake = fakeHttp([{ body: created }]);
      await definition.run!({
        config: definition.config.parse({
          channelId: "222222222222222222",
          content: resolved,
          mentions,
        }),
        node: { config: { content } },
        installed: bot,
        http: fake.http,
      } as never);
      expect(fake.requests[0]?.json).toMatchObject({ allowed_mentions: expected });
    }
  });

  test("a webhook saved for a thread posts into that thread", async () => {
    const { requests } = await runAction(
      "discord.send_webhook_message",
      { content: "hello" },
      { url: `${webhook.url}?thread_id=555555555555555555` },
      [{ body: created }],
    );
    expect(requests[0]).toMatchObject({
      url: webhook.url,
      query: { wait: "true", thread_id: "555555555555555555" },
    });
  });

  test("embeds are read from JSON text and mentions can be turned off", async () => {
    const { requests } = await runAction(
      "discord.send_message",
      {
        channelId: "222222222222222222",
        embeds: '{ "title": "Paid" }',
        mentions: "none",
      },
      bot,
      [{ body: created }],
    );
    expect(requests[0]?.json).toEqual({
      content: "",
      embeds: [{ title: "Paid" }],
      allowed_mentions: { parse: [] },
    });
  });

  test("bad input is rejected before anything is sent", async () => {
    const send = (config: Record<string, JsonValue>) =>
      runAction("discord.send_message", config, bot);
    await expect(send({ channelId: "general", content: "hi" })).rejects.toThrow(
      "general is not a Discord ID",
    );
    // oxlint-disable-next-line no-loss-of-precision
    await expect(send({ channelId: 222222222222222222, content: "hi" })).rejects.toThrow(
      "Pass it as text",
    );
    await expect(send({ channelId: "222222222222222222" })).rejects.toThrow(
      "Enter a message or an embed.",
    );
    await expect(
      send({ channelId: "222222222222222222", content: "x".repeat(2001) }),
    ).rejects.toThrow("Discord allows at most 2000");
    await expect(send({ channelId: "222222222222222222", embeds: "[{" })).rejects.toThrow(
      "Embeds is not valid JSON",
    );
  });

  test("a webhook message goes to the webhook URL and waits for the message", async () => {
    const { output, requests } = await runAction(
      "discord.send_webhook_message",
      { content: "hello", username: "Orders" },
      webhook,
      [{ body: created }],
    );
    expect(requests[0]).toMatchObject({
      method: "POST",
      url: webhook.url,
      query: { wait: "true" },
      json: { content: "hello", username: "Orders" },
    });
    expect(output).toMatchObject({ id: "111111111111111111" });
  });

  test("a URL that is not a Discord webhook is refused", async () => {
    await expect(
      runAction(
        "discord.send_webhook_message",
        { content: "hi" },
        { url: "https://example.com/hook" },
      ),
    ).rejects.toThrow("is not a Discord webhook");
  });

  test("a direct message opens the channel first", async () => {
    const { requests } = await runAction(
      "discord.send_direct_message",
      { userId: "333333333333333333", content: "hello" },
      bot,
      [{ body: { id: "444444444444444444" } }, { body: created }],
    );
    expect(requests.map((request) => request.url)).toEqual([
      "https://discord.com/api/v10/users/@me/channels",
      "https://discord.com/api/v10/channels/444444444444444444/messages",
    ]);
    expect(requests[0]?.json).toEqual({ recipient_id: "333333333333333333" });
  });

  test("Discord errors are reported in plain words", async () => {
    const config = { channelId: "222222222222222222", content: "hi" };
    await expect(runAction("discord.send_message", config, bot, [{ status: 401 }])).rejects.toThrow(
      "Discord did not accept the bot token.",
    );
    await expect(
      runAction("discord.send_message", config, bot, [
        { status: 403, body: { message: "Missing Permissions", code: 50013 } },
      ]),
    ).rejects.toThrow("Discord rejected the request: Missing Permissions (status 403).");
  });

  test("a short rate limit is waited out once", async () => {
    const { output, requests } = await runAction(
      "discord.send_message",
      { channelId: "222222222222222222", content: "hi" },
      bot,
      [{ status: 429, body: { retry_after: 0.01 } }, { body: created }],
    );
    expect(requests).toHaveLength(2);
    expect(output).toMatchObject({ id: "111111111111111111" });
    await expect(
      runAction("discord.send_message", { channelId: "222222222222222222", content: "hi" }, bot, [
        { status: 429, body: { retry_after: 60 } },
      ]),
    ).rejects.toThrow("rate limiting");
  });

  test("plugin tests name what they connected to", async () => {
    const botTest = fakeHttp([{ body: { username: "chainos-bot" } }]);
    expect(
      await installOf("discord", "bot")?.test?.({ values: bot, http: botTest.http, net: noNet }),
    ).toBe("Connected as chainos-bot.");
    const hookTest = fakeHttp([{ status: 404, body: { message: "Unknown Webhook" } }]);
    await expect(
      installOf("discord", "webhook")?.test?.({ values: webhook, http: hookTest.http, net: noNet }),
    ).rejects.toThrow("This webhook no longer exists in Discord.");
  });

  test("publishing needs a channel and something to send", () => {
    const issues = validateGraph({
      nodes: [
        {
          id: "a",
          type: "manual_trigger",
          key: "start",
          position: { x: 0, y: 0 },
          config: {},
          onError: "stop",
        },
        {
          id: "b",
          type: "discord.send_message",
          key: "discord_1",
          position: { x: 0, y: 0 },
          config: { plugin: "conn_1", channelId: "", content: "" },
          onError: "stop",
        },
      ],
      edges: [{ id: "a:out:b", source: "a", sourceHandle: "out", target: "b" }],
    });
    expect(issues).toContainEqual({ nodeId: "b", message: "discord_1: Enter a channel ID." });
  });
});
