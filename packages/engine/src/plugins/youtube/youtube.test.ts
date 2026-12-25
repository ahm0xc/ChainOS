import { describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import { createPluginFiles } from "../context.ts";
import type { InstallValues, PluginHttpRequest } from "../contract.ts";
import { fileValueOf } from "../files.ts";
import { installOf, nodeDefinitions, nodeOf } from "../registry.ts";
import { channelRefOf, commentIdOf, playlistIdOf, videoIdOf } from "./input.ts";
import { durationSecondsOf } from "./shape.ts";

type Reply = Partial<HttpResponseOutput>;

type Route = (request: PluginHttpRequest) => Reply | undefined;

const tokenUrl = "https://oauth2.googleapis.com/token";
const videoId = "dQw4w9WgXcQ";
const channelId = "UCuAXFkgsw1L7xaCfnd5JJOw";

let counter = 0;

function accountValues(): InstallValues {
  counter++;
  return {
    clientId: "client-id",
    clientSecret: "client-secret",
    refreshToken: `youtube-refresh-${counter}`,
    account: "me@example.com",
  };
}

function fakeHttp(route: Route) {
  const requests: PluginHttpRequest[] = [];
  function reply(input: PluginHttpRequest): Reply {
    requests.push(input);
    return input.url === tokenUrl
      ? { body: { access_token: "access-token", expires_in: 3600 } }
      : (route(input) ?? {});
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => {
        const result = reply(input);
        return { status: result.status ?? 200, headers: {}, body: result.body ?? {} };
      },
      downloadFile: async () => ({ status: 200, headers: {}, body: "", file: null }),
      download: async (input: PluginHttpRequest): Promise<HttpBytesResponse> => {
        const result = reply(input);
        return { status: result.status ?? 200, headers: {}, body: result.body ?? "", bytes: null };
      },
    },
  };
}

async function runAction(type: string, config: Record<string, JsonValue>, route: Route) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(route);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed: definition.install?.name === "api_key" ? { apiKey: "AIza-key" } : accountValues(),
    http,
    limits: defaultLimits,
    files: createPluginFiles({ limits: defaultLimits }),
  } as never);
  return { output: result.output, requests: requests.filter((item) => item.url !== tokenUrl) };
}

function urlOf(request: PluginHttpRequest) {
  return new URL(request.url);
}

function pathOf(request: PluginHttpRequest) {
  return urlOf(request).pathname.replace("/youtube/v3", "");
}

function errorReply(status: number, reason: string, message: string): Reply {
  return { status, body: { error: { code: status, message, errors: [{ reason, message }] } } };
}

const videoReply = {
  id: videoId,
  snippet: {
    title: "Old title",
    description: "Old description",
    channelId,
    channelTitle: "Ada",
    publishedAt: "2026-01-01T00:00:00Z",
    tags: ["one", "two"],
    categoryId: "22",
    defaultLanguage: "en",
    liveBroadcastContent: "none",
    thumbnails: {
      default: { url: "https://i.ytimg.com/default.jpg" },
      high: { url: "https://i.ytimg.com/high.jpg" },
    },
  },
  contentDetails: { duration: "PT1H2M3S" },
  statistics: { viewCount: "1200", likeCount: "34", commentCount: "5" },
  status: {
    privacyStatus: "private",
    embeddable: true,
    license: "youtube",
    publishAt: "2027-01-01T00:00:00Z",
    madeForKids: false,
    uploadStatus: "processed",
  },
};

describe("youtube input", () => {
  test("reads a video ID from every common link form", () => {
    const links = [
      videoId,
      `https://www.youtube.com/watch?v=${videoId}&t=42s`,
      `https://youtu.be/${videoId}?si=abc`,
      `youtube.com/shorts/${videoId}`,
      `https://www.youtube.com/embed/${videoId}`,
      `https://m.youtube.com/live/${videoId}`,
    ];
    for (const link of links) expect(videoIdOf(link)).toBe(videoId);
    expect(() => videoIdOf("not a video")).toThrow("not a YouTube video");
    expect(() => videoIdOf("https://www.youtube.com/@ada")).toThrow("not a YouTube video");
  });

  test("reads channels, playlists and comments from IDs and links", () => {
    expect(channelRefOf(channelId)).toEqual({ id: channelId });
    expect(channelRefOf("@ada.lovelace")).toEqual({ forHandle: "@ada.lovelace" });
    expect(channelRefOf(`https://www.youtube.com/channel/${channelId}/videos`)).toEqual({
      id: channelId,
    });
    expect(channelRefOf("https://www.youtube.com/@ada")).toEqual({ forHandle: "@ada" });
    expect(channelRefOf("https://www.youtube.com/user/ada")).toEqual({ forUsername: "ada" });
    expect(() => channelRefOf("ada")).toThrow("not a YouTube channel");
    expect(() => channelRefOf("https://www.youtube.com/c/ada")).toThrow("not a YouTube channel");
    expect(playlistIdOf("https://www.youtube.com/playlist?list=PL123_abc")).toBe("PL123_abc");
    expect(() => playlistIdOf(`https://youtu.be/${videoId}`)).toThrow("not a YouTube playlist");
    expect(commentIdOf(`https://www.youtube.com/watch?v=${videoId}&lc=Ugx1.9abc`)).toBe(
      "Ugx1.9abc",
    );
    expect(() => commentIdOf("no spaces allowed")).toThrow("not a YouTube comment ID");
  });

  test("turns an ISO duration into seconds", () => {
    expect(durationSecondsOf("PT1H2M3S")).toBe(3723);
    expect(durationSecondsOf("PT45S")).toBe(45);
    expect(durationSecondsOf("P1DT1M")).toBe(86_460);
    expect(durationSecondsOf("P0D")).toBe(0);
    expect(durationSecondsOf(undefined)).toBeNull();
  });
});

describe("youtube plugin", () => {
  test("registers both install types and a read node for each", () => {
    expect(installOf("youtube", "account")?.oauth?.defaultScopes).toEqual([
      "https://www.googleapis.com/auth/youtube.force-ssl",
    ]);
    expect(installOf("youtube", "api_key")?.oauth).toBeUndefined();
    const nodes = nodeDefinitions.filter((node) => node.plugin.id === "youtube");
    const keyNodes = nodes.filter((node) => node.install?.name === "api_key");
    expect(keyNodes.map((node) => node.name).sort()).toEqual([
      "key_get_channel",
      "key_get_video",
      "key_list_channel_videos",
      "key_list_comments",
      "key_list_playlist_videos",
      "key_search",
    ]);
    for (const node of keyNodes) {
      const twin = nodeOf(`youtube.${node.name.replace("key_", "")}`);
      expect(twin?.install?.name).toBe("account");
      expect(node.label).toBe(`${twin?.label} (API key)`);
    }
    expect(nodes.every((node) => !node.isTrigger)).toBe(true);
    expect(nodeOf("youtube.key_list_comments")?.fields.some((f) => f.name === "status")).toBe(
      false,
    );
    expect(nodeOf("youtube.list_comments")?.fields.some((f) => f.name === "status")).toBe(true);
  });

  test("an account search sends a bearer token and resolves a handle to a channel", async () => {
    const { output, requests } = await runAction(
      "youtube.search",
      { query: "cats & dogs", channel: "@ada", order: "date", publishedAfter: "2026-01-31" },
      (request): Reply =>
        pathOf(request) === "/channels"
          ? { body: { items: [{ id: channelId }] } }
          : {
              body: {
                nextPageToken: "next",
                items: [
                  {
                    id: { kind: "youtube#video", videoId },
                    snippet: { title: "Cats &amp; dogs &#39;live&#39;", channelId },
                  },
                  { id: { kind: "youtube#playlist", playlistId: "PL1" }, snippet: {} },
                ],
              },
            },
    );
    expect(requests.map(pathOf)).toEqual(["/channels", "/search"]);
    expect(urlOf(requests[0]!).searchParams.get("forHandle")).toBe("@ada");
    expect(requests[1]!.headers?.Authorization).toBe("Bearer access-token");
    const query = urlOf(requests[1]!).searchParams;
    expect(query.get("q")).toBe("cats & dogs");
    expect(query.get("channelId")).toBe(channelId);
    expect(query.get("order")).toBe("date");
    expect(query.get("publishedAfter")).toBe("2026-01-31T00:00:00.000Z");
    expect(output).toMatchObject({ count: 2, hasMore: true });
    const results = (output as { results: Record<string, JsonValue>[] }).results;
    expect(results[0]).toMatchObject({
      type: "video",
      id: videoId,
      title: "Cats & dogs 'live'",
      url: `https://www.youtube.com/watch?v=${videoId}`,
    });
    expect(results[1]).toMatchObject({
      type: "playlist",
      id: "PL1",
      url: "https://www.youtube.com/playlist?list=PL1",
    });
  });

  test("an API key search sends the key as a header and never asks for a token", async () => {
    const definition = nodeOf("youtube.key_search");
    const { http, requests } = fakeHttp(() => ({ body: { items: [] } }));
    await definition!.run!({
      config: definition!.config.parse({ query: "cats" }),
      installed: { apiKey: " AIza-key " },
      http,
      limits: defaultLimits,
    } as never);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.headers).toEqual({ "X-Goog-Api-Key": "AIza-key" });
    expect(requests[0]!.url).not.toContain("AIza");
  });

  test("search needs a query or a channel and a sane result count", async () => {
    expect(nodeOf("youtube.search")?.validate({ query: "", channel: " " })).toBe(
      "Enter a search or a channel.",
    );
    await expect(
      runAction("youtube.search", { query: "cats", maxResults: "51" }, () => ({})),
    ).rejects.toThrow("whole number from 1 to 50");
    await expect(
      runAction("youtube.search", { query: "cats", publishedAfter: "soon" }, () => ({})),
    ).rejects.toThrow("is not a date");
  });

  test("get video shapes counts, duration and the best thumbnail", async () => {
    const { output, requests } = await runAction(
      "youtube.key_get_video",
      { videoId: `https://youtu.be/${videoId}` },
      () => ({ body: { items: [videoReply] } }),
    );
    expect(urlOf(requests[0]!).searchParams.get("id")).toBe(videoId);
    expect(output).toMatchObject({
      id: videoId,
      title: "Old title",
      durationSeconds: 3723,
      viewCount: 1200,
      likeCount: 34,
      privacyStatus: "private",
      thumbnail: "https://i.ytimg.com/high.jpg",
      tags: ["one", "two"],
    });
    await expect(
      runAction("youtube.get_video", { videoId }, () => ({ body: { items: [] } })),
    ).rejects.toThrow("could not find that video");
  });

  test("get channel uses the connected channel when left empty, but an API key needs one", async () => {
    const { output, requests } = await runAction("youtube.get_channel", {}, () => ({
      body: {
        items: [
          {
            id: channelId,
            snippet: { title: "Ada", customUrl: "@ada" },
            statistics: { subscriberCount: "10", hiddenSubscriberCount: true, videoCount: "3" },
            contentDetails: { relatedPlaylists: { uploads: "UUuAXFkgsw1L7xaCfnd5JJOw" } },
          },
        ],
      },
    }));
    expect(urlOf(requests[0]!).searchParams.get("mine")).toBe("true");
    expect(output).toMatchObject({
      id: channelId,
      handle: "@ada",
      subscriberCount: null,
      videoCount: 3,
      uploadsPlaylistId: "UUuAXFkgsw1L7xaCfnd5JJOw",
    });
    expect(nodeOf("youtube.key_get_channel")?.validate({ channel: "" })).toBe("Enter a channel.");
    expect(nodeOf("youtube.get_channel")?.validate({ channel: "" })).toBeNull();
    await expect(runAction("youtube.key_get_channel", {}, () => ({}))).rejects.toThrow(
      "Enter a channel.",
    );
    await expect(
      runAction("youtube.get_channel", {}, () => ({ body: { items: [] } })),
    ).rejects.toThrow("has no YouTube channel");
  });

  test("list channel videos reads the uploads playlist of the channel", async () => {
    const { output, requests } = await runAction(
      "youtube.key_list_channel_videos",
      { channel: channelId, maxResults: "2" },
      (request) =>
        pathOf(request) === "/channels"
          ? {
              body: {
                items: [
                  { id: channelId, contentDetails: { relatedPlaylists: { uploads: "UU1" } } },
                ],
              },
            }
          : {
              body: {
                items: [
                  {
                    snippet: {
                      title: "Newest",
                      position: 0,
                      channelId,
                      videoOwnerChannelTitle: "Ada",
                    },
                    contentDetails: { videoId, videoPublishedAt: "2026-02-02T00:00:00Z" },
                  },
                ],
              },
            },
    );
    expect(requests.map(pathOf)).toEqual(["/channels", "/playlistItems"]);
    expect(urlOf(requests[0]!).searchParams.get("id")).toBe(channelId);
    const query = urlOf(requests[1]!).searchParams;
    expect(query.get("playlistId")).toBe("UU1");
    expect(query.get("maxResults")).toBe("2");
    expect(output).toMatchObject({
      count: 1,
      hasMore: false,
      channelId,
      videos: [
        {
          id: videoId,
          title: "Newest",
          channelTitle: "Ada",
          publishedAt: "2026-02-02T00:00:00Z",
          position: 0,
        },
      ],
    });
  });

  test("list comments asks for plain text and only filters by status on an account", async () => {
    const thread = {
      id: "Ugx1",
      snippet: {
        videoId,
        totalReplyCount: 1,
        topLevelComment: {
          id: "Ugx1",
          snippet: {
            textDisplay: "Great video",
            authorDisplayName: "Grace",
            authorChannelId: { value: "UCgrace" },
            likeCount: 2,
          },
        },
      },
      replies: {
        comments: [{ id: "Ugx1.9abc", snippet: { textDisplay: "Thanks", parentId: "Ugx1" } }],
      },
    };
    const held = await runAction(
      "youtube.list_comments",
      { videoId, status: "heldForReview", search: "great" },
      () => ({ body: { items: [thread] } }),
    );
    const query = urlOf(held.requests[0]!).searchParams;
    expect(query.get("textFormat")).toBe("plainText");
    expect(query.get("moderationStatus")).toBe("heldForReview");
    expect(query.get("searchTerms")).toBe("great");
    expect(query.get("maxResults")).toBe("20");
    expect(held.output).toMatchObject({
      count: 1,
      comments: [
        {
          id: "Ugx1",
          text: "Great video",
          author: "Grace",
          authorChannelId: "UCgrace",
          likeCount: 2,
          videoId,
          replyCount: 1,
          replies: [{ id: "Ugx1.9abc", text: "Thanks", parentId: "Ugx1" }],
        },
      ],
    });
    const viaKey = await runAction(
      "youtube.key_list_comments",
      { videoId, status: "heldForReview" },
      () => ({ body: { items: [] } }),
    );
    expect(urlOf(viaKey.requests[0]!).searchParams.has("moderationStatus")).toBe(false);
  });

  test("update video keeps what was not changed and only sends the parts it changes", async () => {
    const { output, requests } = await runAction(
      "youtube.update_video",
      { videoId, title: "New title", tags: "alpha, beta" },
      () => ({ body: { items: [videoReply] } }),
    );
    expect(requests.map((item) => item.method)).toEqual(["GET", "PUT", "GET"]);
    expect(urlOf(requests[1]!).searchParams.get("part")).toBe("snippet");
    expect(requests[1]!.json).toEqual({
      id: videoId,
      snippet: {
        defaultLanguage: "en",
        title: "New title",
        description: "Old description",
        tags: ["alpha", "beta"],
        categoryId: "22",
      },
    });
    expect(output).toMatchObject({ id: videoId });
  });

  test("update video drops the scheduled time when a video is made public", async () => {
    const published = await runAction(
      "youtube.update_video",
      { videoId, privacy: "public" },
      () => ({
        body: { items: [videoReply] },
      }),
    );
    expect(urlOf(published.requests[1]!).searchParams.get("part")).toBe("status");
    expect(published.requests[1]!.json).toEqual({
      id: videoId,
      status: { embeddable: true, license: "youtube", privacyStatus: "public" },
    });
    const both = await runAction(
      "youtube.update_video",
      { videoId, description: "Line one\nLine two", privacy: "private" },
      () => ({ body: { items: [videoReply] } }),
    );
    expect(urlOf(both.requests[1]!).searchParams.get("part")).toBe("snippet,status");
    expect(both.requests[1]!.json).toMatchObject({
      snippet: { title: "Old title", description: "Line one\nLine two", tags: ["one", "two"] },
      status: { privacyStatus: "private", publishAt: "2027-01-01T00:00:00Z" },
    });
  });

  test("update video refuses to run without a change or with a bad category", async () => {
    const definition = nodeOf("youtube.update_video");
    expect(definition?.validate({ videoId, privacy: "keep" })).toBe(
      "Choose at least one thing to change.",
    );
    expect(definition?.validate({ videoId, privacy: "unlisted" })).toBeNull();
    await expect(runAction("youtube.update_video", { videoId }, () => ({}))).rejects.toThrow(
      "at least one thing",
    );
    await expect(
      runAction("youtube.update_video", { videoId, categoryId: "Music" }, () => ({})),
    ).rejects.toThrow("not a category number");
  });

  test("set thumbnail uploads the image bytes to the upload endpoint", async () => {
    const image = fileValueOf({
      name: "cover.png",
      mimeType: "image/png",
      bytes: new Uint8Array([137, 80, 78, 71]),
    });
    const { output, requests } = await runAction(
      "youtube.set_thumbnail",
      { videoId, image },
      () => ({
        body: {
          items: [
            {
              default: { url: "https://i.ytimg.com/d.jpg" },
              maxres: { url: "https://i.ytimg.com/m.jpg" },
            },
          ],
        },
      }),
    );
    const url = urlOf(requests[0]!);
    expect(url.pathname).toBe("/upload/youtube/v3/thumbnails/set");
    expect(url.searchParams.get("videoId")).toBe(videoId);
    expect(requests[0]!.headers?.["Content-Type"]).toBe("image/png");
    expect(Array.from(requests[0]!.bodyBytes ?? [])).toEqual([137, 80, 78, 71]);
    expect(output).toEqual({
      videoId,
      thumbnail: "https://i.ytimg.com/m.jpg",
      thumbnails: { maxres: "https://i.ytimg.com/m.jpg", default: "https://i.ytimg.com/d.jpg" },
    });
  });

  test("set thumbnail rejects text, other file types and files over 2 MB", async () => {
    const run = (image: JsonValue) =>
      runAction("youtube.set_thumbnail", { videoId, image }, () => ({}));
    await expect(run("https://example.com/cover.png")).rejects.toThrow("must be a file");
    await expect(
      run(fileValueOf({ name: "a.gif", mimeType: "image/gif", bytes: new Uint8Array(4) })),
    ).rejects.toThrow("Use a JPEG or a PNG");
    await expect(
      run(
        fileValueOf({
          name: "big.jpg",
          mimeType: "image/jpeg",
          bytes: new Uint8Array(2 * 1024 * 1024 + 1),
        }),
      ),
    ).rejects.toThrow("up to 2 MB");
  });

  test("rate, comment, reply and moderate call the right endpoints", async () => {
    const rated = await runAction("youtube.rate_video", { videoId, rating: "none" }, () => ({
      status: 204,
    }));
    expect(pathOf(rated.requests[0]!)).toBe("/videos/rate");
    expect(urlOf(rated.requests[0]!).searchParams.get("rating")).toBe("none");
    expect(rated.output).toEqual({ videoId, rating: "none" });

    const posted = await runAction(
      "youtube.post_comment",
      { videoId, text: "  Nice one  " },
      () => ({
        body: {
          id: "Ugx2",
          snippet: {
            videoId,
            topLevelComment: { id: "Ugx2", snippet: { textOriginal: "Nice one" } },
          },
        },
      }),
    );
    expect(pathOf(posted.requests[0]!)).toBe("/commentThreads");
    expect(posted.requests[0]!.json).toEqual({
      snippet: { videoId, topLevelComment: { snippet: { textOriginal: "Nice one" } } },
    });
    expect(posted.output).toMatchObject({ id: "Ugx2", text: "Nice one", videoId, replyCount: 0 });

    const replied = await runAction(
      "youtube.reply_to_comment",
      { commentId: "Ugx1.9abc", text: "Thanks" },
      () => ({ body: { id: "Ugx1.9def", snippet: { textOriginal: "Thanks", parentId: "Ugx1" } } }),
    );
    expect(pathOf(replied.requests[0]!)).toBe("/comments");
    expect(replied.requests[0]!.json).toEqual({
      snippet: { parentId: "Ugx1", textOriginal: "Thanks" },
    });
    expect(replied.output).toMatchObject({ id: "Ugx1.9def", parentId: "Ugx1" });

    const moderated = await runAction(
      "youtube.moderate_comment",
      { commentId: "Ugx1", status: "rejected" },
      () => ({ status: 204 }),
    );
    expect(pathOf(moderated.requests[0]!)).toBe("/comments/setModerationStatus");
    expect(urlOf(moderated.requests[0]!).searchParams.get("moderationStatus")).toBe("rejected");
    expect(moderated.output).toEqual({ commentId: "Ugx1", status: "rejected" });
  });

  test("explains quota, disabled comments, missing channels and bad API keys", async () => {
    await expect(
      runAction("youtube.search", { query: "cats" }, () =>
        errorReply(403, "quotaExceeded", "The request cannot be completed."),
      ),
    ).rejects.toThrow("used its YouTube API quota for today");
    await expect(
      runAction("youtube.post_comment", { videoId, text: "Hi" }, () =>
        errorReply(403, "commentsDisabled", "The video has disabled comments."),
      ),
    ).rejects.toThrow("Comments are turned off");
    await expect(
      runAction("youtube.rate_video", { videoId }, () =>
        errorReply(401, "youtubeSignupRequired", "Unauthorized"),
      ),
    ).rejects.toThrow("has no YouTube channel");
    await expect(
      runAction("youtube.moderate_comment", { commentId: "Ugx1" }, () =>
        errorReply(403, "forbidden", "The comment cannot be moderated."),
      ),
    ).rejects.toThrow("not allowed to do that: The comment cannot be moderated.");
    await expect(
      runAction("youtube.key_get_video", { videoId }, () => ({
        status: 400,
        body: {
          error: {
            code: 400,
            message: "API key not valid. Please pass a valid API key.",
            details: [{ reason: "API_KEY_INVALID" }],
          },
        },
      })),
    ).rejects.toThrow("did not accept the API key");
    await expect(
      runAction("youtube.key_get_video", { videoId }, () =>
        errorReply(403, "accessNotConfigured", "YouTube Data API v3 has not been used."),
      ),
    ).rejects.toThrow("YouTube Data API v3 is not turned on");
  });

  test("the API key install test checks the key against the API", async () => {
    const install = installOf("youtube", "api_key");
    const working = fakeHttp(() => ({ body: { items: [] } }));
    expect(
      await install?.test?.({ values: { apiKey: "AIza-key" }, http: working.http, net: noNet }),
    ).toBe("The API key works with the YouTube Data API.");
    expect(working.requests[0]!.headers).toEqual({ "X-Goog-Api-Key": "AIza-key" });
    await expect(install?.test?.({ values: {}, http: working.http, net: noNet })).rejects.toThrow(
      "has no API key",
    );
  });
});

describe("youtube hardening", () => {
  const uploadsRoute =
    (videoCount: string): Route =>
    (request) =>
      pathOf(request) === "/channels"
        ? {
            body: {
              items: [
                {
                  id: channelId,
                  contentDetails: { relatedPlaylists: { uploads: "UU1" } },
                  statistics: { videoCount },
                },
              ],
            },
          }
        : errorReply(404, "playlistNotFound", "The playlist cannot be found.");

  test("a channel with no videos gives an empty list", async () => {
    for (const type of ["youtube.list_channel_videos", "youtube.key_list_channel_videos"]) {
      const { output } = await runAction(type, { channel: channelId }, uploadsRoute("0"));
      expect(output).toEqual({ videos: [], count: 0, hasMore: false, channelId });
      await expect(runAction(type, { channel: channelId }, uploadsRoute("3"))).rejects.toThrow(
        "could not find",
      );
    }
  });

  test("a link with a broken escape is refused clearly", () => {
    expect(() => videoIdOf("https://youtu.be/%E0%A4%A")).toThrow("not a valid link");
  });
});
