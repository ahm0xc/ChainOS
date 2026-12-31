import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { bytesOfText } from "../files.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { unixSecondsOf } from "./input.ts";
import { slackSignatureOf } from "./webhook.ts";

type Reply = {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  fileBytes?: Uint8Array;
};
type Route = (request: PluginHttpRequest, url: URL) => Reply | undefined;

const channelId = "C0123456789";
const userId = "U0123456789";
const ts = "1700000000.123456";
const permalink = `https://acme.slack.com/archives/${channelId}/p1700000000123456`;

const botValues: InstallValues = {
  token: "xoxb-test-token",
  signingSecret: "test-signing-secret-0123456789abcdef",
};

const webhookValues: InstallValues = {
  url: "https://hooks.slack.com/services/TEST/BTEST/fake-webhook-key",
};

function urlOf(input: PluginHttpRequest) {
  const url = new URL(input.url);
  for (const [key, value] of Object.entries(input.query ?? {})) {
    url.searchParams.append(key, value);
  }
  return url;
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  const files = createPluginFiles({ limits: defaultLimits });
  const http = {
    request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
      requests.push(input);
      const reply: Reply = route(input, urlOf(input)) ?? { body: { ok: true } };
      return {
        status: reply.status ?? 200,
        headers: reply.headers ?? {},
        body: (reply.body ?? { ok: true }) as JsonValue,
      };
    },
    download: async (input: PluginHttpRequest) => {
      requests.push(input);
      const reply = route(input, urlOf(input)) ?? {};
      return {
        status: reply.status ?? 200,
        headers: reply.headers ?? {},
        body: (reply.body ?? "") as JsonValue,
        bytes: reply.fileBytes ?? new Uint8Array(),
      };
    },
    downloadFile: async (
      input: PluginHttpRequest,
      described: { name: string; mimeType?: string },
    ) => {
      requests.push(input);
      const reply = route(input, urlOf(input)) ?? {};
      const status = reply.status ?? 200;
      const bytes = reply.fileBytes ?? bytesOfText("downloaded");
      const file =
        status < 400
          ? await files.create({
              name: described.name,
              mimeType: described.mimeType ?? "application/octet-stream",
              bytes,
            })
          : null;
      return { status, headers: reply.headers ?? {}, body: (reply.body ?? "") as JsonValue, file };
    },
  };
  return { http, requests, files };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  route: Route,
  installed: InstallValues = botValues,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests, files } = fakeHttp(route);
  const result = await definition.run({
    node: { id: "n1", type, key: "n1", position: { x: 0, y: 0 }, config, onError: "stop" },
    config: definition.config.parse(config),
    installed,
    saveInstalled: async () => {},
    httpAuth: async () => ({ name: "", headers: {}, query: {} }),
    net: noNet,
    postgres: { query: () => Promise.reject(new Error("Slack does not use a database.")) },
    mysql: { query: () => Promise.reject(new Error("Slack does not use a database.")) },
    resumed: null,
    suspend: () => {
      throw new Error("Slack actions do not suspend.");
    },
    tools: [],
    inputs: [],
    timezone: "UTC",
    triggerPayload: null,
    evaluate: async () => null,
    runCode: async () => null,
    host: {
      storage: {
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        increment: async () => 1,
      },
      runWorkflow: async () => ({ output: null }),
      respond: () => {},
    },
    http,
    files,
    storage: {
      get: async () => null,
      set: async () => {},
      delete: async () => {},
      increment: async () => 1,
    },
    limits: defaultLimits,
    setInput: () => {},
  });
  return { output: result.output, requests };
}

describe("slack plugin", () => {
  test("registers plugin, installs, triggers, and actions", () => {
    const plugin = plugins.find((item) => item.id === "slack");
    expect(plugin?.hosts).toEqual([
      "slack.com",
      "*.slack.com",
      "slack-files.com",
      "*.slack-files.com",
    ]);
    expect(installOf("slack", "bot")).not.toBeNull();
    expect(installOf("slack", "webhook")).not.toBeNull();
    expect(nodeOf("slack.event")?.isTrigger).toBe(true);
    expect(nodeOf("slack.slash_command")?.isTrigger).toBe(true);
    expect(nodeOf("slack.send_message")?.install?.name).toBe("bot");
    expect(nodeOf("slack.send_webhook_message")?.install?.name).toBe("webhook");
  });

  test("install tests verify bot auth.test and webhook URL format", async () => {
    const { http } = fakeHttp((_req, url) =>
      url.pathname === "/api/auth.test"
        ? { body: { ok: true, team: "Acme", user: "chainos-bot" } }
        : undefined,
    );
    expect(await installOf("slack", "bot")?.test?.({ values: botValues, http, net: noNet })).toBe(
      "Connected to Acme as chainos-bot. Signing secret is saved.",
    );

    expect(
      await installOf("slack", "webhook")?.test?.({ values: webhookValues, http, net: noNet }),
    ).toBe("The Slack incoming webhook URL has the right format.");

    await expect(
      installOf("slack", "webhook")?.test?.({
        values: { url: "https://example.com/hook" },
        http,
        net: noNet,
      }),
    ).rejects.toThrow("not a Slack incoming webhook");
  });

  test("send_webhook_message posts blocks and identity fields", async () => {
    const { output, requests } = await runAction(
      "slack.send_webhook_message",
      {
        text: "Build green",
        blocks: '[{"type":"section","text":{"type":"mrkdwn","text":"*Green*"}}]',
        username: "CI",
        iconEmoji: ":white_check_mark:",
        unfurlLinks: "no",
      },
      () => ({ status: 200, body: "ok" }),
      webhookValues,
    );
    expect(requests[0]?.url).toBe(webhookValues.url);
    expect(requests[0]?.json).toEqual({
      text: "Build green",
      blocks: [{ type: "section", text: { type: "mrkdwn", text: "*Green*" } }],
      username: "CI",
      icon_emoji: ":white_check_mark:",
      unfurl_links: false,
    });
    expect(output).toEqual({ ok: true, text: "Build green" });
  });

  test("send_message resolves #channel name and permalink threadTs", async () => {
    const { output, requests } = await runAction(
      "slack.send_message",
      {
        channel: "#ops",
        text: "Deployed",
        threadTs: permalink,
        replyBroadcast: "yes",
        mrkdwn: "no",
      },
      (_req, url) => {
        if (url.pathname === "/api/conversations.list") {
          return { body: { ok: true, channels: [{ id: channelId, name: "ops" }] } };
        }
        if (url.pathname === "/api/chat.postMessage") {
          return {
            body: {
              ok: true,
              channel: channelId,
              ts: "1700000001.000100",
              message: { text: "Deployed", user: userId, thread_ts: ts },
            },
          };
        }
        return undefined;
      },
    );
    expect(requests[1]?.json).toEqual({
      channel: channelId,
      text: "Deployed",
      thread_ts: ts,
      mrkdwn: false,
      reply_broadcast: true,
    });
    expect(output).toMatchObject({
      ok: true,
      channelId,
      ts: "1700000001.000100",
      threadTs: ts,
    });
  });

  test("send_direct_message looks up user by email, opens DM, and posts", async () => {
    const { output, requests } = await runAction(
      "slack.send_direct_message",
      { users: "ada@example.com", text: "Hi Ada" },
      (_req, url) => {
        if (url.pathname === "/api/users.lookupByEmail") {
          return { body: { ok: true, user: { id: userId } } };
        }
        if (url.pathname === "/api/conversations.open") {
          return { body: { ok: true, channel: { id: "D0123456789" } } };
        }
        if (url.pathname === "/api/chat.postMessage") {
          return { body: { ok: true, channel: "D0123456789", ts } };
        }
        return undefined;
      },
    );
    expect(requests[1]?.json).toEqual({ users: userId });
    expect(requests[2]?.json).toMatchObject({ channel: "D0123456789", text: "Hi Ada" });
    expect(output).toMatchObject({ ok: true, channelId: "D0123456789" });
  });

  test("ephemeral, update, delete, permalink, and scheduled message actions work", async () => {
    const eph = await runAction(
      "slack.send_ephemeral_message",
      { channel: channelId, user: userId, text: "Only you see this" },
      () => ({ body: { ok: true, message_ts: ts } }),
    );
    expect(eph.output).toEqual({ ok: true, messageTs: ts, channelId, userId });

    const upd = await runAction("slack.update_message", { ts: permalink, text: "Edited" }, () => ({
      body: { ok: true, channel: channelId, ts, text: "Edited" },
    }));
    expect(upd.requests[0]?.json).toEqual({ channel: channelId, ts, text: "Edited" });
    expect(upd.output).toMatchObject({ ok: true, text: "Edited" });

    const del = await runAction("slack.delete_message", { channel: channelId, ts }, () => ({
      body: { ok: true },
    }));
    expect(del.output).toEqual({ ok: true, channelId, ts });

    const link = await runAction("slack.get_permalink", { channel: channelId, ts }, () => ({
      body: { ok: true, channel: channelId, permalink },
    }));
    expect(link.output).toEqual({ channelId, ts, permalink });

    const sched = await runAction(
      "slack.schedule_message",
      { channel: channelId, postAt: "2026-01-15T12:00:00Z", text: "Later" },
      () => ({
        body: {
          ok: true,
          scheduled_message_id: "Q123",
          channel: channelId,
          post_at: 1768478400,
          message: { text: "Later" },
        },
      }),
    );
    expect(sched.output).toMatchObject({ id: "Q123", postAt: 1768478400 });

    const listSched = await runAction(
      "slack.list_scheduled_messages",
      { channel: channelId },
      () => ({
        body: {
          ok: true,
          scheduled_messages: [
            { id: "Q123", channel_id: channelId, post_at: 1768478400, text: "Later" },
          ],
        },
      }),
    );
    expect(listSched.output).toMatchObject({ count: 1, hasMore: false });

    const delSched = await runAction(
      "slack.delete_scheduled_message",
      { channel: channelId, scheduledMessageId: "Q123" },
      () => ({ body: { ok: true } }),
    );
    expect(delSched.output).toEqual({ ok: true, channelId, scheduledMessageId: "Q123" });
  });

  test("reactions, pins, and bookmarks actions format inputs and responses", async () => {
    const react = await runAction(
      "slack.add_reaction",
      { channel: channelId, ts, emoji: ":rocket:" },
      () => ({ body: { ok: true } }),
    );
    expect(react.requests[0]?.json).toEqual({ channel: channelId, timestamp: ts, name: "rocket" });
    expect(react.output).toEqual({ ok: true, channelId, ts, emoji: "rocket" });

    const unreact = await runAction(
      "slack.remove_reaction",
      { channel: channelId, ts, emoji: "rocket" },
      () => ({ body: { ok: true } }),
    );
    expect(unreact.output).toEqual({ ok: true, channelId, ts, emoji: "rocket" });

    const gotReact = await runAction("slack.get_reactions", { channel: channelId, ts }, () => ({
      body: {
        ok: true,
        message: { ts, reactions: [{ name: "rocket", count: 2, users: [userId] }] },
      },
    }));
    expect(gotReact.output).toMatchObject({
      reactions: [{ name: "rocket", count: 2, users: [userId] }],
    });

    const pin = await runAction("slack.pin_message", { channel: channelId, ts }, () => ({
      body: { ok: true },
    }));
    expect(pin.output).toEqual({ ok: true, channelId, ts });

    const unpin = await runAction("slack.unpin_message", { channel: channelId, ts }, () => ({
      body: { ok: true },
    }));
    expect(unpin.output).toEqual({ ok: true, channelId, ts });

    const pins = await runAction("slack.list_pins", { channel: channelId }, () => ({
      body: {
        ok: true,
        items: [{ type: "message", channel: channelId, message: { ts, text: "Pinned" } }],
      },
    }));
    expect(pins.output).toMatchObject({ count: 1 });

    const addedBm = await runAction(
      "slack.add_bookmark",
      { channel: channelId, title: "Docs", link: "https://example.com", emoji: ":book:" },
      () => ({
        body: {
          ok: true,
          bookmark: {
            id: "Bk1",
            channel_id: channelId,
            title: "Docs",
            link: "https://example.com",
          },
        },
      }),
    );
    expect(addedBm.output).toMatchObject({ id: "Bk1", title: "Docs" });

    const listBm = await runAction("slack.list_bookmarks", { channel: channelId }, () => ({
      body: { ok: true, bookmarks: [{ id: "Bk1", title: "Docs" }] },
    }));
    expect(listBm.output).toMatchObject({ count: 1 });

    const rmBm = await runAction(
      "slack.remove_bookmark",
      { channel: channelId, bookmarkId: "Bk1" },
      () => ({ body: { ok: true } }),
    );
    expect(rmBm.output).toEqual({ ok: true, channelId, bookmarkId: "Bk1" });
  });

  test("channel lifecycle, history, thread replies, and membership actions work", async () => {
    const listed = await runAction("slack.list_channels", { limit: "1" }, () => ({
      body: {
        ok: true,
        channels: [
          { id: channelId, name: "general" },
          { id: "C9999999999", name: "random" },
        ],
      },
    }));
    expect(listed.output).toMatchObject({ count: 1, hasMore: true });

    const info = await runAction("slack.get_channel", { channel: channelId }, () => ({
      body: { ok: true, channel: { id: channelId, name: "general", num_members: 12 } },
    }));
    expect(info.output).toMatchObject({ id: channelId, numMembers: 12 });

    const history = await runAction(
      "slack.get_channel_history",
      { channel: channelId, oldest: "2026-01-15T00:00:00Z", limit: "10" },
      () => ({ body: { ok: true, messages: [{ ts, text: "hello", user: userId }] } }),
    );
    expect(history.output).toMatchObject({ count: 1, items: [{ ts, text: "hello" }] });

    const replies = await runAction(
      "slack.get_thread_replies",
      { ts: permalink, limit: "10" },
      () => ({
        body: {
          ok: true,
          messages: [
            { ts, text: "parent" },
            { ts: "1700000002.1", text: "reply" },
          ],
        },
      }),
    );
    expect(replies.output).toMatchObject({ count: 2 });

    const created = await runAction(
      "slack.create_channel",
      { name: "#Launch-Team", isPrivate: "yes" },
      () => ({
        body: { ok: true, channel: { id: "C_NEW", name: "launch-team", is_private: true } },
      }),
    );
    expect(created.requests[0]?.json).toEqual({ name: "launch-team", is_private: true });
    expect(created.output).toMatchObject({ id: "C_NEW", isPrivate: true });

    const renamed = await runAction(
      "slack.rename_channel",
      { channel: channelId, name: "new-name" },
      () => ({ body: { ok: true, channel: { id: channelId, name: "new-name" } } }),
    );
    expect(renamed.output).toMatchObject({ name: "new-name" });

    const topic = await runAction(
      "slack.set_channel_topic",
      { channel: channelId, topic: "Releases" },
      () => ({ body: { ok: true, channel: { id: channelId, topic: { value: "Releases" } } } }),
    );
    expect(topic.output).toMatchObject({ topic: "Releases" });

    const purpose = await runAction(
      "slack.set_channel_purpose",
      { channel: channelId, purpose: "Ship safely" },
      () => ({ body: { ok: true, channel: { id: channelId, purpose: { value: "Ship safely" } } } }),
    );
    expect(purpose.output).toMatchObject({ purpose: "Ship safely" });

    const archived = await runAction(
      "slack.archive_channel",
      { channel: channelId, action: "archive" },
      (_req, url) =>
        url.pathname === "/api/conversations.info"
          ? { body: { ok: true, channel: { id: channelId, is_archived: true } } }
          : { body: { ok: true } },
    );
    expect(archived.output).toMatchObject({ isArchived: true });

    const joined = await runAction("slack.join_channel", { channel: channelId }, () => ({
      body: { ok: true, channel: { id: channelId, is_member: true } },
    }));
    expect(joined.output).toMatchObject({ isMember: true });

    const invited = await runAction(
      "slack.invite_to_channel",
      { channel: channelId, users: `${userId}, ada@example.com` },
      (_req, url) =>
        url.pathname === "/api/users.lookupByEmail"
          ? { body: { ok: true, user: { id: "U0987654321" } } }
          : { body: { ok: true, channel: { id: channelId } } },
    );
    expect(invited.requests[1]?.json).toEqual({
      channel: channelId,
      users: `${userId},U0987654321`,
    });

    const kicked = await runAction(
      "slack.kick_from_channel",
      { channel: channelId, user: userId },
      () => ({ body: { ok: true } }),
    );
    expect(kicked.output).toEqual({ ok: true, channelId, userIds: [userId] });

    const members = await runAction("slack.list_channel_members", { channel: channelId }, () => ({
      body: { ok: true, members: [userId] },
    }));
    expect(members.output).toEqual({ channelId, count: 1, hasMore: false, members: [userId] });
  });

  test("users, status, and usergroup actions work", async () => {
    const user = await runAction("slack.get_user", { user: "ada@example.com" }, () => ({
      body: {
        ok: true,
        user: {
          id: userId,
          name: "ada",
          profile: { email: "ada@example.com", display_name: "Ada" },
        },
      },
    }));
    expect(user.output).toMatchObject({ id: userId, email: "ada@example.com" });

    const users = await runAction("slack.list_users", { includeBots: "no", limit: "1" }, () => ({
      body: {
        ok: true,
        members: [
          { id: "B1", is_bot: true, deleted: false },
          { id: userId, is_bot: false, deleted: false, name: "ada" },
          { id: "U2", is_bot: false, deleted: false, name: "grace" },
        ],
      },
    }));
    expect(users.output).toMatchObject({ count: 1, hasMore: true, items: [{ id: userId }] });

    const status = await runAction(
      "slack.set_user_status",
      { statusText: "Deep work", statusEmoji: ":headphones:", expiration: "1700003600" },
      () => ({
        body: {
          ok: true,
          profile: {
            status_text: "Deep work",
            status_emoji: ":headphones:",
            status_expiration: 1700003600,
          },
        },
      }),
    );
    expect(status.output).toEqual({
      ok: true,
      statusText: "Deep work",
      statusEmoji: ":headphones:",
      statusExpiration: 1700003600,
    });

    const groups = await runAction("slack.list_usergroups", {}, () => ({
      body: {
        ok: true,
        usergroups: [{ id: "S1", name: "On-Call", handle: "oncall", users: [userId] }],
      },
    }));
    expect(groups.output).toMatchObject({ count: 1 });

    const updGroup = await runAction(
      "slack.update_usergroup_members",
      { usergroup: "S1", users: userId },
      () => ({ body: { ok: true, usergroup: { id: "S1", users: [userId] } } }),
    );
    expect(updGroup.output).toMatchObject({ id: "S1", users: [userId] });
  });

  test("upload_file 3-step flow, download_file, file info/delete, search, and reminders work", async () => {
    const uploaded = await runAction(
      "slack.upload_file",
      {
        source: "text",
        content: "hello,world",
        filename: "data.csv",
        title: "Data CSV",
        channel: channelId,
        initialComment: "Attached",
      },
      (_req, url) => {
        if (url.pathname === "/api/files.getUploadURLExternal") {
          return {
            body: {
              ok: true,
              upload_url: "https://files.slack.com/upload/v1/abc",
              file_id: "F0123456789",
            },
          };
        }
        if (url.hostname === "files.slack.com") {
          return { status: 200, body: "OK" };
        }
        if (url.pathname === "/api/files.completeUploadExternal") {
          return {
            body: {
              ok: true,
              files: [{ id: "F0123456789", name: "data.csv", title: "Data CSV" }],
            },
          };
        }
        return undefined;
      },
    );
    expect(uploaded.requests[1]?.url).toBe("https://files.slack.com/upload/v1/abc");
    expect(uploaded.requests[1]?.headers?.Authorization).toBeUndefined();
    expect(uploaded.output).toMatchObject({ id: "F0123456789", name: "data.csv" });

    const downloaded = await runAction(
      "slack.download_file",
      { fileId: "F0123456789" },
      (_req, url) => {
        if (url.pathname === "/api/files.info") {
          return {
            body: {
              ok: true,
              file: {
                id: "F0123456789",
                name: "report.txt",
                mimetype: "text/plain",
                url_private_download: "https://files.slack.com/files-pri/T1-F1/download/report.txt",
              },
            },
          };
        }
        return { status: 200, fileBytes: bytesOfText("report body") };
      },
    );
    expect(downloaded.output).toMatchObject({
      file: { name: "report.txt", mimeType: "text/plain", size: 11 },
      info: { id: "F0123456789" },
    });

    await expect(
      runAction("slack.download_file", { fileId: "F0123456789" }, (_req, url) =>
        url.pathname === "/api/files.info"
          ? {
              body: {
                ok: true,
                file: {
                  id: "F0123456789",
                  name: "report.txt",
                  url_private_download:
                    "https://files.slack.com/files-pri/T1-F1/download/report.txt",
                },
              },
            }
          : { status: 403 },
      ),
    ).rejects.toThrow("status 403");

    const fileInfo = await runAction("slack.get_file_info", { fileId: "F0123456789" }, () => ({
      body: { ok: true, file: { id: "F0123456789", name: "report.txt" } },
    }));
    expect(fileInfo.output).toMatchObject({ id: "F0123456789" });

    const delFile = await runAction("slack.delete_file", { fileId: "F0123456789" }, () => ({
      body: { ok: true },
    }));
    expect(delFile.output).toEqual({ ok: true, fileId: "F0123456789" });

    const searched = await runAction("slack.search_messages", { query: "deploy" }, () => ({
      body: {
        ok: true,
        messages: {
          total: 1,
          matches: [
            { ts, text: "deploy ok", channel: { id: channelId, name: "ops" }, user: userId },
          ],
        },
      },
    }));
    expect(searched.output).toMatchObject({ total: 1, count: 1 });

    const rem = await runAction(
      "slack.add_reminder",
      { text: "Check logs", time: "in 10 minutes" },
      () => ({ body: { ok: true, reminder: { id: "Rm1", text: "Check logs", time: 1700000600 } } }),
    );
    expect(rem.output).toMatchObject({ id: "Rm1", text: "Check logs" });

    const rems = await runAction("slack.list_reminders", {}, () => ({
      body: { ok: true, reminders: [{ id: "Rm1", text: "Check logs" }] },
    }));
    expect(rems.output).toMatchObject({ count: 1 });

    const delRem = await runAction("slack.delete_reminder", { reminderId: "Rm1" }, () => ({
      body: { ok: true },
    }));
    expect(delRem.output).toEqual({ ok: true, reminderId: "Rm1" });
  });

  test("explains Slack API errors and retries 429 once", async () => {
    await expect(
      runAction("slack.send_message", { channel: channelId, text: "hi" }, () => ({
        body: { ok: false, error: "missing_scope", needed: "chat:write" },
      })),
    ).rejects.toThrow("missing the chat:write scope");

    let calls = 0;
    const retried = await runAction(
      "slack.send_message",
      { channel: channelId, text: "hi" },
      () => {
        calls++;
        if (calls === 1) return { status: 429, headers: { "retry-after": "0" }, body: {} };
        return { body: { ok: true, channel: channelId, ts } };
      },
    );
    expect(calls).toBe(2);
    expect(retried.output).toMatchObject({ ok: true, ts });
  });

  test("slack.event verifies v0 signatures, answers url_verification, and filters events", async () => {
    const def = nodeOf("slack.event");
    const webhook = def?.trigger?.webhook;
    expect(webhook).toBeDefined();
    const config = def!.config.parse({
      events: "messages",
      channel: channelId,
      ignoreBots: "yes",
      skipRetries: "yes",
    });

    const timestamp = String(Math.floor(Date.now() / 1000));
    const challengeBody = JSON.stringify({ type: "url_verification", challenge: "ch_abc" });
    const challengeSig = await slackSignatureOf(botValues.signingSecret!, timestamp, challengeBody);
    const challengeResult = await webhook!.parse({
      request: {
        method: "POST",
        headers: {
          "x-slack-request-timestamp": timestamp,
          "x-slack-signature": challengeSig,
        },
        query: {},
        body: JSON.parse(challengeBody) as JsonValue,
        text: challengeBody,
      },
      config,
      installed: botValues,
    });
    expect(challengeResult).toEqual({
      response: { status: 200, headers: {}, body: { challenge: "ch_abc" } },
    });

    const forged = await webhook!.parse({
      request: {
        method: "POST",
        headers: {
          "x-slack-request-timestamp": timestamp,
          "x-slack-signature": "v0=bad",
        },
        query: {},
        body: JSON.parse(challengeBody) as JsonValue,
        text: challengeBody,
      },
      config,
      installed: botValues,
    });
    expect(forged).toMatchObject({ response: { status: 401 } });

    const botMsg = JSON.stringify({
      type: "event_callback",
      event_id: "Ev1",
      event: { type: "message", bot_id: "B1", channel: channelId, text: "echo" },
    });
    const botSig = await slackSignatureOf(botValues.signingSecret!, timestamp, botMsg);
    expect(
      await webhook!.parse({
        request: {
          method: "POST",
          headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": botSig },
          query: {},
          body: JSON.parse(botMsg) as JsonValue,
          text: botMsg,
        },
        config,
        installed: botValues,
      }),
    ).toEqual({ response: { status: 200, headers: {}, body: { ok: true, skippedBot: true } } });

    const userMsg = JSON.stringify({
      type: "event_callback",
      event_id: "Ev2",
      event_time: 1700000000,
      team_id: "T1",
      event: { type: "message", user: userId, channel: channelId, text: "hello", ts },
    });
    const userSig = await slackSignatureOf(botValues.signingSecret!, timestamp, userMsg);
    const accepted = await webhook!.parse({
      request: {
        method: "POST",
        headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": userSig },
        query: {},
        body: JSON.parse(userMsg) as JsonValue,
        text: userMsg,
      },
      config,
      installed: botValues,
    });
    expect(accepted).toMatchObject({
      dedupeKey: "Ev2",
      payload: {
        event: "message",
        eventId: "Ev2",
        channelId,
        userId,
        text: "hello",
        isBot: false,
      },
    });
  });

  test("slack.slash_command verifies signatures and returns 200 immediate ack", async () => {
    const def = nodeOf("slack.slash_command");
    const webhook = def?.trigger?.webhook;
    const config = def!.config.parse({
      command: "deploy",
      ackText: "Deploying now...",
      respond: "immediately",
    });

    const timestamp = String(Math.floor(Date.now() / 1000));
    const rawForm = "command=%2Fdeploy&text=prod&user_id=U0123456789&channel_id=C0123456789";
    const sig = await slackSignatureOf(botValues.signingSecret!, timestamp, rawForm);

    const parsed = await webhook!.parse({
      request: {
        method: "POST",
        headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": sig },
        query: {},
        body: { command: "/deploy", text: "prod", user_id: userId, channel_id: channelId },
        text: rawForm,
      },
      config,
      installed: botValues,
    });
    expect(parsed).toMatchObject({
      payload: { command: "/deploy", text: "prod", userId, channelId },
      response: {
        status: 200,
        body: { response_type: "ephemeral", text: "Deploying now..." },
      },
    });
  });

  test("slack.interaction parses block_actions and view_submission payloads", async () => {
    const def = nodeOf("slack.interaction");
    const webhook = def?.trigger?.webhook;
    const config = def!.config.parse({
      interactionType: "block_actions",
      filterId: "approve_btn",
    });

    const timestamp = String(Math.floor(Date.now() / 1000));
    const inner = JSON.stringify({
      type: "block_actions",
      trigger_id: "123.456.abc",
      response_url: "https://hooks.slack.com/actions/T1/123/xyz",
      user: { id: userId, username: "ada" },
      channel: { id: channelId },
      team: { id: "T1" },
      actions: [{ action_id: "approve_btn", block_id: "b1", value: "yes" }],
    });
    const rawForm = `payload=${encodeURIComponent(inner)}`;
    const sig = await slackSignatureOf(botValues.signingSecret!, timestamp, rawForm);

    const parsed = await webhook!.parse({
      request: {
        method: "POST",
        headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": sig },
        query: {},
        body: { payload: inner },
        text: rawForm,
      },
      config,
      installed: botValues,
    });
    expect(parsed).toMatchObject({
      payload: {
        type: "block_actions",
        actionId: "approve_btn",
        value: "yes",
        triggerId: "123.456.abc",
        userId,
        channelId,
      },
      response: { status: 200, body: "" },
    });
  });

  test("slack.event handles nested bot message_changed, subtypes, retry policy, and file_shared channel_id", async () => {
    const def = nodeOf("slack.event");
    const webhook = def?.trigger?.webhook;
    const timestamp = String(Math.floor(Date.now() / 1000));

    const msgConfig = def!.config.parse({
      events: "messages",
      messageSubtypes: "plain",
      ignoreBots: "yes",
      skipRetries: "timeouts",
    });

    const editedBot = JSON.stringify({
      type: "event_callback",
      event_id: "EvEdit",
      event: {
        type: "message",
        subtype: "message_changed",
        channel: channelId,
        message: { bot_id: "B1", text: "unfurled" },
      },
    });
    const editedBotSig = await slackSignatureOf(botValues.signingSecret!, timestamp, editedBot);
    expect(
      await webhook!.parse({
        request: {
          method: "POST",
          headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": editedBotSig },
          query: {},
          body: JSON.parse(editedBot) as JsonValue,
          text: editedBot,
        },
        config: msgConfig,
        installed: botValues,
      }),
    ).toEqual({ response: { status: 200, headers: {}, body: { ok: true, skippedSubtype: true } } });

    const allEventsCfg = def!.config.parse({
      events: "all",
      messageSubtypes: "all",
      channel: channelId,
      ignoreBots: "yes",
      skipRetries: "timeouts",
    });
    expect(
      await webhook!.parse({
        request: {
          method: "POST",
          headers: { "x-slack-request-timestamp": timestamp, "x-slack-signature": editedBotSig },
          query: {},
          body: JSON.parse(editedBot) as JsonValue,
          text: editedBot,
        },
        config: allEventsCfg,
        installed: botValues,
      }),
    ).toEqual({ response: { status: 200, headers: {}, body: { ok: true, skippedBot: true } } });

    const fileShared = JSON.stringify({
      type: "event_callback",
      event_id: "EvFile",
      event: {
        type: "file_shared",
        channel_id: channelId,
        user_id: userId,
        file_id: "F1",
      },
    });
    const fileSig = await slackSignatureOf(botValues.signingSecret!, timestamp, fileShared);
    const retryRes = await webhook!.parse({
      request: {
        method: "POST",
        headers: {
          "x-slack-request-timestamp": timestamp,
          "x-slack-signature": fileSig,
          "x-slack-retry-num": "1",
          "x-slack-retry-reason": "http_error",
        },
        query: {},
        body: JSON.parse(fileShared) as JsonValue,
        text: fileShared,
      },
      config: allEventsCfg,
      installed: botValues,
    });
    expect(retryRes).toMatchObject({
      payload: { event: "file_shared", channelId, retryNum: 1, retryReason: "http_error" },
    });

    const timeoutRes = await webhook!.parse({
      request: {
        method: "POST",
        headers: {
          "x-slack-request-timestamp": timestamp,
          "x-slack-signature": fileSig,
          "x-slack-retry-num": "1",
          "x-slack-retry-reason": "http_timeout",
        },
        query: {},
        body: JSON.parse(fileShared) as JsonValue,
        text: fileShared,
      },
      config: allEventsCfg,
      installed: botValues,
    });
    expect(timeoutRes).toEqual({
      response: { status: 200, headers: {}, body: { ok: true, skippedRetry: true } },
    });
  });

  test("resolves #channel without groups:read, handles thread_ts query links, validates missing channel on update_message, and guards download_file", async () => {
    expect(nodeOf("slack.update_message")?.validate({ channel: "", ts, text: "hi" })).toBe(
      "Enter a channel ID or name, or pass a Slack message link.",
    );

    const { requests: chReqs } = await runAction(
      "slack.send_message",
      {
        channel: "#general",
        text: "hello",
        threadTs: `https://acme.slack.com/archives/${channelId}/p1700000099000001?thread_ts=${ts}`,
      },
      (_req, url) => {
        if (url.pathname === "/api/conversations.list") {
          const types = url.searchParams.get("types");
          if (types?.includes("private_channel")) {
            return { body: { ok: false, error: "missing_scope", needed: "groups:read" } };
          }
          return { body: { ok: true, channels: [{ id: channelId, name: "general" }] } };
        }
        return { body: { ok: true, channel: channelId, ts } };
      },
    );
    expect(chReqs[2]?.json).toMatchObject({ channel: channelId, thread_ts: ts });

    await expect(
      runAction("slack.download_file", { fileId: "F0123456789" }, (_req, url) =>
        url.pathname === "/api/files.info"
          ? {
              body: {
                ok: true,
                file: {
                  id: "F0123456789",
                  name: "doc.pdf",
                  mimetype: "application/pdf",
                  url_private_download: "https://files.slack.com/files-pri/T1-F1/download/doc.pdf",
                },
              },
            }
          : { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
      ),
    ).rejects.toThrow("HTML login page");

    await expect(
      runAction("slack.download_file", { fileId: "F_EXT" }, () => ({
        body: { ok: true, file: { id: "F_EXT", mode: "external", name: "GDoc" } },
      })),
    ).rejects.toThrow("hosted externally");
  });

  test("new Slack actions: respond_to_command, open_modal, edit_bookmark, list_user_conversations, leave_channel, presence, manage_usergroup, list_files, search_files, complete_reminder, get_team_info, list_emoji", async () => {
    const replied = await runAction(
      "slack.respond_to_command",
      {
        responseUrl: "https://hooks.slack.com/app/T1/123/abc",
        responseType: "in_channel",
        text: "Done!",
      },
      () => ({ status: 200, body: "ok" }),
    );
    expect(replied.requests[0]?.json).toMatchObject({ response_type: "in_channel", text: "Done!" });

    await expect(
      runAction(
        "slack.respond_to_command",
        { responseUrl: "https://hooks.slack.com/commands/T1/123/abc", text: "Bad" },
        () => ({ status: 200, body: { ok: false, error: "expired_url" } }),
      ),
    ).rejects.toThrow("expired_url");

    const modal = await runAction(
      "slack.open_modal",
      {
        mode: "open",
        triggerId: "123.456.abc",
        view: '{"type":"modal","title":{"type":"plain_text","text":"Hi"},"blocks":[]}',
      },
      () => ({ body: { ok: true, view: { id: "V1", hash: "h1" } } }),
    );
    expect(modal.output).toMatchObject({ ok: true, viewId: "V1", hash: "h1" });

    const editBm = await runAction(
      "slack.edit_bookmark",
      { channel: channelId, bookmarkId: "Bk1", title: "Updated Docs" },
      () => ({ body: { ok: true, bookmark: { id: "Bk1", title: "Updated Docs" } } }),
    );
    expect(editBm.output).toMatchObject({ id: "Bk1", title: "Updated Docs" });

    const userChs = await runAction("slack.list_user_conversations", { user: userId }, () => ({
      body: { ok: true, channels: [{ id: channelId, name: "general" }] },
    }));
    expect(userChs.output).toMatchObject({ count: 1 });

    const left = await runAction("slack.leave_channel", { channel: channelId }, () => ({
      body: { ok: true },
    }));
    expect(left.output).toEqual({ ok: true, channelId });

    const pres = await runAction("slack.get_user_presence", { user: userId }, () => ({
      body: { ok: true, presence: "active", online: true },
    }));
    expect(pres.output).toMatchObject({ userId, presence: "active", online: true });

    const grp = await runAction(
      "slack.manage_usergroup",
      { action: "create", name: "Security", handle: "@sec" },
      () => ({ body: { ok: true, usergroup: { id: "S9", name: "Security", handle: "sec" } } }),
    );
    expect(grp.requests[0]?.json).toEqual({ name: "Security", handle: "sec" });
    expect(grp.output).toMatchObject({ id: "S9", handle: "sec" });

    const filesList = await runAction("slack.list_files", {}, () => ({
      body: {
        ok: true,
        files: [{ id: "F1", name: "a.txt" }],
        paging: { total: 1, page: 1, pages: 1 },
      },
    }));
    expect(filesList.output).toMatchObject({ count: 1, total: 1, hasMore: false });

    const searchF = await runAction("slack.search_files", { query: "report" }, () => ({
      body: { ok: true, files: { total: 1, matches: [{ id: "F1", name: "report.pdf" }] } },
    }));
    expect(searchF.output).toMatchObject({ count: 1, total: 1 });

    const compRem = await runAction("slack.complete_reminder", { reminderId: "Rm1" }, () => ({
      body: { ok: true },
    }));
    expect(compRem.output).toEqual({ ok: true, reminderId: "Rm1" });

    const team = await runAction("slack.get_team_info", {}, () => ({
      body: { ok: true, team: { id: "T1", name: "Acme", domain: "acme" } },
    }));
    expect(team.output).toMatchObject({ id: "T1", name: "Acme", domain: "acme" });

    const emoji = await runAction("slack.list_emoji", {}, () => ({
      body: { ok: true, emoji: { shipit: "https://example.com/shipit.png" } },
    }));
    expect(emoji.output).toMatchObject({ count: 1 });
  });

  test("a channel found by name is looked up once", async () => {
    const installed = { ...botValues, token: "xoxb-cache-token" };
    const route: Route = (_req, url) =>
      url.pathname === "/api/conversations.list"
        ? { body: { ok: true, channels: [{ id: channelId, name: "cached" }] } }
        : { body: { ok: true, channel: channelId, ts } };
    const send = () =>
      runAction("slack.send_message", { channel: "#cached", text: "hi" }, route, installed);
    expect((await send()).requests).toHaveLength(2);
    expect((await send()).requests).toHaveLength(1);
  });

  test("a file too large to upload fails before a slot is reserved", async () => {
    const content = "x".repeat(defaultLimits.maxHttpRequestBytes + 1);
    const requests: string[] = [];
    await expect(
      runAction("slack.upload_file", { source: "text", content, filename: "big.txt" }, (req) => {
        requests.push(req.url);
        return undefined;
      }),
    ).rejects.toThrow("can be at most 5 MB");
    expect(requests).toHaveLength(0);
  });

  test("a date without a timezone is read as UTC", () => {
    expect(unixSecondsOf("2026-01-15 09:30", "Time")).toBe(Date.UTC(2026, 0, 15, 9, 30) / 1000);
    expect(unixSecondsOf("January 15, 2026 09:30", "Time")).toBe(
      Date.UTC(2026, 0, 15, 9, 30) / 1000,
    );
    expect(unixSecondsOf("2026-01-15T09:30:00+01:00", "Time")).toBe(
      Date.UTC(2026, 0, 15, 8, 30) / 1000,
    );
    expect(unixSecondsOf("2026-01-15", "Time")).toBe(Date.UTC(2026, 0, 15) / 1000);
  });

  test("an error code that names an object property is reported as it is", async () => {
    await expect(
      runAction("slack.send_message", { channel: channelId, text: "hi" }, () => ({
        body: { ok: false, error: "constructor" },
      })),
    ).rejects.toThrow("Slack rejected the request (constructor).");
  });
});
