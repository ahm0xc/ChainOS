import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { ActionDefinition, ConfigSchema, FieldSpec } from "../contract.ts";
import { googleHttpAuth } from "../google/api.ts";
import { accountOf, googleAuthorizeUrl, googleTokenUrl, statusOf } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";
import { googleSetup } from "../google/setup.ts";
import { callYouTube, youtubeUploadBase } from "./api.ts";
import type { YouTubeAuth, YouTubeCall } from "./api.ts";
import {
  channelRefOf,
  commentIdOf,
  dateOf,
  isBlank,
  limitOf,
  optionalChannelRefOf,
  optionalTextOf,
  parentCommentIdOf,
  playlistIdOf,
  requiredTextOf,
  tagsOf,
  maxThumbnailBytes,
  thumbnailOf,
  videoIdOf,
} from "./input.ts";
import type { ChannelRef } from "./input.ts";
import {
  channelOutput,
  channelVideosOutput,
  commentOutput,
  commentsOutput,
  moderationOutput,
  playlistVideosOutput,
  ratingOutput,
  searchOutput,
  threadOutput,
  thumbnailOutput,
  videoOutput,
} from "./outputs.ts";
import { youtubeSamples } from "./samples.ts";
import { youtubeKeySetup } from "./setup.ts";
import {
  bestThumbnailOf,
  channelOf,
  commentOf,
  hasMoreOf,
  itemsOf,
  playlistVideoOf,
  recordOf,
  searchResultOf,
  stringOf,
  threadOf,
  thumbnailUrlsOf,
  uploadsPlaylistOf,
  videoOf,
} from "./shape.ts";

type Call = Pick<YouTubeCall, "auth" | "http" | "installed" | "signal">;

const defaultScope = "https://www.googleapis.com/auth/youtube.force-ssl";
const readScope = "youtube.readonly";
const writeScope = "youtube.force-ssl";
const maxListResults = 50;
const maxCommentResults = 100;
const videoParts = "snippet,contentDetails,statistics,status";
const keptSnippetKeys = ["defaultLanguage", "defaultAudioLanguage"];
const keptStatusKeys = [
  "embeddable",
  "license",
  "publicStatsViewable",
  "selfDeclaredMadeForKids",
  "containsSyntheticMedia",
];

const searchTypes = ["video", "channel", "playlist"] as const;
const searchOrders = ["relevance", "date", "viewCount", "rating"] as const;
const commentOrders = ["time", "relevance"] as const;
const commentStatuses = ["published", "heldForReview", "likelySpam"] as const;
const moderationStatuses = ["published", "heldForReview", "rejected"] as const;
const privacyChanges = ["keep", "public", "unlisted", "private"] as const;
const ratings = ["like", "dislike", "none"] as const;

const videoDocs =
  "{ id, url, title, description, channelId, channelTitle, publishedAt, tags, categoryId, thumbnail, duration, durationSeconds, liveStatus, privacyStatus, madeForKids, viewCount, likeCount, commentCount } of the video.";

const playlistVideoDocs =
  "Each video is { id, url, title, description, channelId, channelTitle, publishedAt, position, thumbnail }.";

const commentDocs =
  "{ id, text, author, authorChannelId, likeCount, publishedAt, updatedAt, parentId, moderationStatus }";

const videoIdField: FieldSpec = {
  kind: "text",
  name: "videoId",
  label: "Video",
  placeholder: "{{ nodes.youtube_search.output.results[0].id }}",
  help: "The ID or the link of the video.",
};

const commentIdField: FieldSpec = {
  kind: "text",
  name: "commentId",
  label: "Comment ID",
  placeholder: "{{ nodes.youtube_comments.output.comments[0].id }}",
  help: "The id of a comment, as returned by List Comments.",
};

const commentTextField: FieldSpec = {
  kind: "textarea",
  name: "text",
  label: "Comment",
  rows: 4,
  placeholder: "Thanks for watching, {{ trigger.body.name }}!",
};

function maxResultsField(max: number): FieldSpec {
  return {
    kind: "text",
    name: "maxResults",
    label: "Max results",
    placeholder: "10",
    help: `From 1 to ${max}.`,
  };
}

function channelField(auth: YouTubeAuth, purpose: string): FieldSpec {
  const forms = "The channel ID that starts with UC, a handle such as @name, or the channel link.";
  return {
    kind: "text",
    name: "channel",
    label: "Channel",
    placeholder: "@handle",
    help: auth === "account" ? `${forms} Leave empty for ${purpose}.` : forms,
  };
}

function variantOf(auth: YouTubeAuth, label: string, description: string) {
  return auth === "account"
    ? { label, description, install: auth }
    : {
        label: `${label} (API key)`,
        description: `${description} Public data only.`,
        install: auth,
      };
}

function action<TConfig extends ConfigSchema>(
  definition: ActionDefinition<TConfig> & { install: YouTubeAuth },
) {
  return definition;
}

function kept(record: JsonRecord, keys: string[]): JsonRecord {
  return Object.fromEntries(
    keys.flatMap((key) => (record[key] === undefined ? [] : [[key, record[key]]])),
  );
}

function channelInputOf(auth: YouTubeAuth, value: JsonValue) {
  return auth === "account" ? optionalChannelRefOf(value) : channelRefOf(value);
}

async function channelItemOf(call: Call, ref: ChannelRef | null, part: string) {
  const body = await callYouTube({
    ...call,
    scope: readScope,
    request: { path: "/channels", query: { part, ...(ref ?? { mine: "true" }) } },
  });
  const [item] = itemsOf(body);
  if (!item) {
    throw new Error(
      ref ? "YouTube could not find that channel." : "This Google account has no YouTube channel.",
    );
  }
  return item;
}

async function channelIdOf(call: Call, ref: ChannelRef) {
  if ("id" in ref) return ref.id;
  const id = stringOf(recordOf(await channelItemOf(call, ref, "id")).id);
  if (!id) throw new Error("YouTube could not find that channel.");
  return id;
}

async function videoItemOf(call: Call, id: string, part: string) {
  const body = await callYouTube({
    ...call,
    scope: readScope,
    request: { path: "/videos", query: { part, id } },
  });
  const [item] = itemsOf(body);
  if (!item) {
    throw new Error("YouTube could not find that video. It may be private or deleted.");
  }
  return recordOf(item);
}

async function playlistVideosOf(call: Call, playlistId: string, limit: number) {
  const body = await callYouTube({
    ...call,
    scope: readScope,
    request: {
      path: "/playlistItems",
      query: { part: "snippet,contentDetails", playlistId, maxResults: String(limit) },
    },
  });
  const videos = itemsOf(body).map(playlistVideoOf);
  return { videos, count: videos.length, hasMore: hasMoreOf(body) };
}

async function uploadsOf(call: Call, channel: JsonValue, playlistId: string, limit: number) {
  try {
    return await playlistVideosOf(call, playlistId, limit);
  } catch (error) {
    // YouTube answers 404 for the uploads playlist of many channels that have no videos.
    const statistics = recordOf(recordOf(channel).statistics);
    const isEmpty = String(statistics.videoCount) === "0";
    if (isEmpty && statusOf(error) === 404) return { videos: [], count: 0, hasMore: false };
    throw error;
  }
}

function searchAction(auth: YouTubeAuth) {
  return action({
    ...variantOf(auth, "Search", "Find videos, channels or playlists on YouTube."),
    keyPrefix: "youtube_search",
    docs: {
      result:
        "{ results, count, hasMore }. Each result is { type, id, url, title, description, channelId, channelTitle, publishedAt, thumbnail }, where type is video, channel or playlist and id is the ID of that item. Each search uses 100 of the 10,000 quota units a Google Cloud project gets per day, so prefer List Channel Videos for the newest uploads of one channel.",
    },
    output: searchOutput,
    sample: youtubeSamples.search,
    config: z.object({
      query: z.json().default(""),
      type: z.enum(searchTypes).default("video"),
      channel: z.json().default(""),
      order: z.enum(searchOrders).default("relevance"),
      publishedAfter: z.json().default(""),
      maxResults: z.json().default("10"),
    }),
    fields: [
      {
        kind: "text",
        name: "query",
        label: "Search",
        placeholder: "workflow automation tutorial",
      },
      {
        kind: "select",
        name: "type",
        label: "Find",
        options: [
          { value: "video", label: "Videos" },
          { value: "channel", label: "Channels" },
          { value: "playlist", label: "Playlists" },
        ],
      },
      {
        kind: "text",
        name: "channel",
        label: "In channel",
        placeholder: "@handle",
        help: "Optional. Only search inside this channel. A channel ID that starts with UC, a handle such as @name, or the channel link.",
      },
      {
        kind: "select",
        name: "order",
        label: "Sort by",
        options: [
          { value: "relevance", label: "Relevance" },
          { value: "date", label: "Newest first" },
          { value: "viewCount", label: "Most viewed" },
          { value: "rating", label: "Highest rated" },
        ],
      },
      {
        kind: "text",
        name: "publishedAfter",
        label: "Published after",
        placeholder: "2026-01-31",
        help: "Optional. Leave out anything published before this date.",
      },
      maxResultsField(maxListResults),
    ],
    validate: (config) =>
      isBlank(config.query) && isBlank(config.channel) ? "Enter a search or a channel." : null,
    run: async ({ config, installed, http, signal }) => {
      const call = { auth, http, installed, signal };
      const limit = limitOf(config.maxResults, maxListResults, 10);
      const query = optionalTextOf(config.query);
      const channel = optionalChannelRefOf(config.channel);
      if (!query && !channel) throw new Error("Enter a search or a channel.");
      const publishedAfter = dateOf(config.publishedAfter, "Published after");
      const body = await callYouTube({
        ...call,
        scope: readScope,
        request: {
          path: "/search",
          query: {
            part: "snippet",
            type: config.type,
            order: config.order,
            maxResults: String(limit),
            ...(query ? { q: query } : {}),
            ...(channel ? { channelId: await channelIdOf(call, channel) } : {}),
            ...(publishedAfter ? { publishedAfter } : {}),
          },
        },
      });
      const results = itemsOf(body).map(searchResultOf);
      return { output: { results, count: results.length, hasMore: hasMoreOf(body) } };
    },
  });
}

function getVideoAction(auth: YouTubeAuth) {
  return action({
    ...variantOf(auth, "Get Video", "Read the details and statistics of one video."),
    keyPrefix: "youtube_video",
    docs: { result: videoDocs },
    output: videoOutput,
    sample: youtubeSamples.video,
    config: z.object({ videoId: z.json().default("") }),
    fields: [videoIdField],
    validate: (config) => (isBlank(config.videoId) ? "Enter a video." : null),
    run: async ({ config, installed, http, signal }) => {
      const video = await videoItemOf(
        { auth, http, installed, signal },
        videoIdOf(config.videoId),
        videoParts,
      );
      return { output: videoOf(video) };
    },
  });
}

function getChannelAction(auth: YouTubeAuth) {
  return action({
    ...variantOf(auth, "Get Channel", "Read the details and statistics of one channel."),
    keyPrefix: "youtube_channel",
    docs: {
      result:
        "{ id, url, title, description, handle, country, publishedAt, thumbnail, subscriberCount, viewCount, videoCount, uploadsPlaylistId } of the channel. subscriberCount is null when the channel hides it.",
    },
    output: channelOutput,
    sample: youtubeSamples.channel,
    config: z.object({ channel: z.json().default("") }),
    fields: [channelField(auth, "your own channel")],
    validate: (config) =>
      auth === "api_key" && isBlank(config.channel) ? "Enter a channel." : null,
    run: async ({ config, installed, http, signal }) => {
      const channel = await channelItemOf(
        { auth, http, installed, signal },
        channelInputOf(auth, config.channel),
        "snippet,statistics,contentDetails",
      );
      return { output: channelOf(channel) };
    },
  });
}

function listChannelVideosAction(auth: YouTubeAuth) {
  return action({
    ...variantOf(auth, "List Channel Videos", "List the newest uploads of a channel."),
    keyPrefix: "youtube_uploads",
    docs: {
      result: `{ videos, count, hasMore, channelId }, newest first. ${playlistVideoDocs} Uses 2 quota units, against 100 for Search.`,
    },
    output: channelVideosOutput,
    sample: youtubeSamples.channelVideos,
    config: z.object({ channel: z.json().default(""), maxResults: z.json().default("10") }),
    fields: [channelField(auth, "your own channel"), maxResultsField(maxListResults)],
    validate: (config) =>
      auth === "api_key" && isBlank(config.channel) ? "Enter a channel." : null,
    run: async ({ config, installed, http, signal }) => {
      const call = { auth, http, installed, signal };
      const limit = limitOf(config.maxResults, maxListResults, 10);
      const channel = await channelItemOf(
        call,
        channelInputOf(auth, config.channel),
        "contentDetails,statistics",
      );
      const uploads = uploadsPlaylistOf(channel);
      if (!uploads) throw new Error("YouTube did not return the uploads of that channel.");
      return {
        output: {
          ...(await uploadsOf(call, channel, uploads, limit)),
          channelId: stringOf(recordOf(channel).id),
        },
      };
    },
  });
}

function listPlaylistVideosAction(auth: YouTubeAuth) {
  return action({
    ...variantOf(auth, "List Playlist Videos", "List the videos in a playlist."),
    keyPrefix: "youtube_playlist",
    docs: { result: `{ videos, count, hasMore }, in playlist order. ${playlistVideoDocs}` },
    output: playlistVideosOutput,
    sample: youtubeSamples.playlistVideos,
    config: z.object({ playlistId: z.json().default(""), maxResults: z.json().default("10") }),
    fields: [
      {
        kind: "text",
        name: "playlistId",
        label: "Playlist",
        help: "The ID or the link of the playlist.",
      },
      maxResultsField(maxListResults),
    ],
    validate: (config) => (isBlank(config.playlistId) ? "Enter a playlist." : null),
    run: async ({ config, installed, http, signal }) => {
      const limit = limitOf(config.maxResults, maxListResults, 10);
      return {
        output: await playlistVideosOf(
          { auth, http, installed, signal },
          playlistIdOf(config.playlistId),
          limit,
        ),
      };
    },
  });
}

function listCommentsAction(auth: YouTubeAuth) {
  const statusFields: FieldSpec[] =
    auth === "account"
      ? [
          {
            kind: "select",
            name: "status",
            label: "Show",
            options: [
              { value: "published", label: "Published comments" },
              { value: "heldForReview", label: "Held for review" },
              { value: "likelySpam", label: "Likely spam" },
            ],
            help: "Held for review and likely spam only work on videos of your own channel.",
          },
        ]
      : [];
  return action({
    ...variantOf(auth, "List Comments", "Read the comments on a video."),
    keyPrefix: "youtube_comments",
    docs: {
      result: `{ comments, count, hasMore }. Each comment is ${commentDocs} plus videoId, replyCount and replies, a list of up to five replies in the same form.`,
    },
    output: commentsOutput,
    sample: youtubeSamples.comments,
    config: z.object({
      videoId: z.json().default(""),
      order: z.enum(commentOrders).default("time"),
      search: z.json().default(""),
      status: z.enum(commentStatuses).default("published"),
      maxResults: z.json().default("20"),
    }),
    fields: [
      videoIdField,
      {
        kind: "select",
        name: "order",
        label: "Sort by",
        options: [
          { value: "time", label: "Newest first" },
          { value: "relevance", label: "Top comments" },
        ],
      },
      {
        kind: "text",
        name: "search",
        label: "Containing",
        help: "Optional. Only comments that contain these words.",
      },
      ...statusFields,
      { ...maxResultsField(maxCommentResults), placeholder: "20" },
    ],
    validate: (config) => (isBlank(config.videoId) ? "Enter a video." : null),
    run: async ({ config, installed, http, signal }) => {
      const limit = limitOf(config.maxResults, maxCommentResults, 20);
      const search = optionalTextOf(config.search);
      const body = await callYouTube({
        auth,
        http,
        installed,
        signal,
        scope: auth === "account" && config.status !== "published" ? writeScope : readScope,
        request: {
          path: "/commentThreads",
          query: {
            part: "snippet,replies",
            videoId: videoIdOf(config.videoId),
            order: config.order,
            textFormat: "plainText",
            maxResults: String(limit),
            ...(search ? { searchTerms: search } : {}),
            ...(auth === "account" && config.status !== "published"
              ? { moderationStatus: config.status }
              : {}),
          },
        },
      });
      const comments = itemsOf(body).map(threadOf);
      return { output: { comments, count: comments.length, hasMore: hasMoreOf(body) } };
    },
  });
}

export const youtubePlugin = definePlugin({
  id: "youtube",
  name: "YouTube",
  description:
    "Search YouTube, read videos, channels and comments, and manage the videos and comments of your own channel.",
  icon: "YoutubeLogo",
  hosts: ["www.googleapis.com", "oauth2.googleapis.com", "openidconnect.googleapis.com"],
  installs: {
    account: {
      httpAuth: googleHttpAuth,
      label: "YouTube account",
      description: "Search YouTube and manage the videos and comments of your own channel.",
      setupGuide: "/plugins/youtube/#set-up-an-account",
      setup: googleSetup({ name: "YouTube Data API v3", id: "youtube.googleapis.com" }),
      fields: [
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          placeholder: "1234567890-abc.apps.googleusercontent.com",
        },
        { kind: "secret", name: "clientSecret", label: "Client secret" },
      ],
      oauth: {
        apiName: "YouTube Data API v3",
        managedClient: "google",
        authorizeUrl: googleAuthorizeUrl,
        tokenUrl: googleTokenUrl,
        defaultScopes: [defaultScope],
        requiredScopes: ["openid", "email"],
        authorizeParams: { access_type: "offline", prompt: "consent" },
        account: async ({ values, http }) => accountOf(http, values),
      },
      test: async ({ values, http }) => `Connected as ${await accountOf(http, values)}.`,
    },
    api_key: {
      label: "YouTube API key",
      description:
        "Read public videos, channels, playlists and comments without signing in to Google.",
      setupGuide: "/plugins/youtube/#set-up-an-api-key",
      setup: youtubeKeySetup,
      fields: [{ kind: "secret", name: "apiKey", label: "API key", placeholder: "AIza..." }],
      test: async ({ values, http, signal }) => {
        await callYouTube({
          auth: "api_key",
          http,
          installed: values,
          signal,
          scope: readScope,
          request: {
            path: "/videos",
            query: { part: "id", chart: "mostPopular", maxResults: "1" },
          },
        });
        return "The API key works with the YouTube Data API.";
      },
    },
  },
  actions: {
    search: searchAction("account"),
    get_video: getVideoAction("account"),
    get_channel: getChannelAction("account"),
    list_channel_videos: listChannelVideosAction("account"),
    list_playlist_videos: listPlaylistVideosAction("account"),
    list_comments: listCommentsAction("account"),
    update_video: {
      label: "Update Video",
      description: "Change the title, description, tags, category or visibility of your video.",
      keyPrefix: "youtube_update",
      install: "account",
      docs: {
        result: `${videoDocs} Fields you leave empty keep their current value. Uses 52 quota units.`,
      },
      output: videoOutput,
      sample: youtubeSamples.video,
      config: z.object({
        videoId: z.json().default(""),
        title: z.json().default(""),
        description: z.json().default(""),
        tags: z.json().default(""),
        categoryId: z.json().default(""),
        privacy: z.enum(privacyChanges).default("keep"),
      }),
      fields: [
        videoIdField,
        { kind: "text", name: "title", label: "Title", help: "Optional." },
        { kind: "textarea", name: "description", label: "Description", rows: 6, help: "Optional." },
        {
          kind: "text",
          name: "tags",
          label: "Tags",
          placeholder: "automation, tutorial",
          help: "Optional. Separated by commas. These replace the current tags.",
        },
        {
          kind: "text",
          name: "categoryId",
          label: "Category number",
          placeholder: "22",
          help: "Optional. A YouTube category number, such as 22 for People & Blogs, 27 for Education or 28 for Science & Technology.",
        },
        {
          kind: "select",
          name: "privacy",
          label: "Visibility",
          options: [
            { value: "keep", label: "Keep as it is" },
            { value: "public", label: "Public" },
            { value: "unlisted", label: "Unlisted" },
            { value: "private", label: "Private" },
          ],
        },
      ],
      validate: (config) => {
        if (isBlank(config.videoId)) return "Enter a video.";
        const fields = [config.title, config.description, config.tags, config.categoryId];
        return fields.every(isBlank) && config.privacy === "keep"
          ? "Choose at least one thing to change."
          : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { auth: "account" as const, http, installed, signal };
        const id = videoIdOf(config.videoId);
        const title = optionalTextOf(config.title);
        const description = isBlank(config.description) ? null : textOf(config.description);
        const tags = tagsOf(config.tags);
        const categoryId = optionalTextOf(config.categoryId);
        const privacy = config.privacy === "keep" ? null : config.privacy;
        if (categoryId !== null && !/^\d+$/.test(categoryId)) {
          throw new Error(`${categoryId} is not a category number, such as 22.`);
        }
        const changesSnippet =
          title !== null || description !== null || tags !== null || categoryId !== null;
        if (!changesSnippet && privacy === null) {
          throw new Error("Choose at least one thing to change.");
        }
        const current = await videoItemOf(call, id, "snippet,status");
        const snippet = recordOf(current.snippet);
        const status = recordOf(current.status);
        const body: JsonRecord = { id };
        if (changesSnippet) {
          body.snippet = {
            ...kept(snippet, keptSnippetKeys),
            title: title ?? stringOf(snippet.title) ?? "",
            description: description ?? stringOf(snippet.description) ?? "",
            tags: tags ?? (Array.isArray(snippet.tags) ? snippet.tags : []),
            categoryId: categoryId ?? stringOf(snippet.categoryId) ?? "",
          };
        }
        if (privacy) {
          body.status = {
            ...kept(status, keptStatusKeys),
            ...(privacy === "private" ? kept(status, ["publishAt"]) : {}),
            privacyStatus: privacy,
          };
        }
        await callYouTube({
          ...call,
          scope: writeScope,
          request: {
            method: "PUT",
            path: "/videos",
            query: {
              part: [...(changesSnippet ? ["snippet"] : []), ...(privacy ? ["status"] : [])].join(
                ",",
              ),
            },
            json: body,
          },
        });
        return { output: videoOf(await videoItemOf(call, id, videoParts)) };
      },
    },
    set_thumbnail: {
      label: "Set Thumbnail",
      description: "Upload a custom thumbnail image for your video.",
      keyPrefix: "youtube_thumbnail",
      install: "account",
      docs: {
        result:
          "{ videoId, thumbnail, thumbnails }, where thumbnail is the link of the largest size and thumbnails has a link for each size YouTube made. The image must be a JPEG or PNG file of up to 2 MB, and the channel must be verified to use custom thumbnails.",
      },
      output: thumbnailOutput,
      sample: youtubeSamples.thumbnail,
      config: z.object({ videoId: z.json().default(""), image: z.json().default("") }),
      fields: [
        videoIdField,
        {
          kind: "text",
          name: "image",
          label: "Image",
          placeholder: "{{ nodes.drive_download.output.file }}",
          help: "A JPEG or PNG file from another node, up to 2 MB.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.videoId)) return "Enter a video.";
        return isBlank(config.image) ? "Choose the image." : null;
      },
      run: async ({ config, installed, http, signal, files }) => {
        const id = videoIdOf(config.videoId);
        const image = thumbnailOf(config.image);
        const body = await callYouTube({
          auth: "account",
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            base: youtubeUploadBase,
            path: "/thumbnails/set",
            query: { videoId: id, uploadType: "media" },
            headers: { "Content-Type": image.mimeType },
            bodyBytes: await files.bytes(image, maxThumbnailBytes),
          },
        });
        const [sizes] = itemsOf(body);
        return {
          output: {
            videoId: id,
            thumbnail: bestThumbnailOf(sizes),
            thumbnails: thumbnailUrlsOf(sizes),
          },
        };
      },
    },
    rate_video: {
      label: "Rate Video",
      description: "Like or dislike a video, or remove your rating.",
      keyPrefix: "youtube_rate",
      install: "account",
      docs: { result: "{ videoId, rating }, where rating is like, dislike or none." },
      output: ratingOutput,
      sample: youtubeSamples.rating,
      config: z.object({
        videoId: z.json().default(""),
        rating: z.enum(ratings).default("like"),
      }),
      fields: [
        videoIdField,
        {
          kind: "select",
          name: "rating",
          label: "Rating",
          options: [
            { value: "like", label: "Like" },
            { value: "dislike", label: "Dislike" },
            { value: "none", label: "Remove my rating" },
          ],
        },
      ],
      validate: (config) => (isBlank(config.videoId) ? "Enter a video." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = videoIdOf(config.videoId);
        await callYouTube({
          auth: "account",
          http,
          installed,
          signal,
          scope: writeScope,
          request: { method: "POST", path: "/videos/rate", query: { id, rating: config.rating } },
        });
        return { output: { videoId: id, rating: config.rating } };
      },
    },
    post_comment: {
      label: "Post Comment",
      description: "Post a new comment on a video as your channel.",
      keyPrefix: "youtube_comment",
      install: "account",
      docs: {
        result: `${commentDocs} of the new comment, plus videoId, replyCount and replies. Uses 50 quota units.`,
      },
      output: threadOutput,
      sample: youtubeSamples.postedComment,
      config: z.object({ videoId: z.json().default(""), text: z.json().default("") }),
      fields: [videoIdField, commentTextField],
      validate: (config) => {
        if (isBlank(config.videoId)) return "Enter a video.";
        return isBlank(config.text) ? "Enter the comment." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const created = await callYouTube({
          auth: "account",
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: "/commentThreads",
            query: { part: "snippet" },
            json: {
              snippet: {
                videoId: videoIdOf(config.videoId),
                topLevelComment: {
                  snippet: { textOriginal: requiredTextOf(config.text, "the comment") },
                },
              },
            },
          },
        });
        return { output: threadOf(created) };
      },
    },
    reply_to_comment: {
      label: "Reply to Comment",
      description: "Reply to a comment as your channel.",
      keyPrefix: "youtube_reply",
      install: "account",
      docs: {
        result: `${commentDocs} of the reply. A reply to a reply is added to the same thread. Uses 50 quota units.`,
      },
      output: commentOutput,
      sample: youtubeSamples.reply,
      config: z.object({ commentId: z.json().default(""), text: z.json().default("") }),
      fields: [commentIdField, { ...commentTextField, label: "Reply" }],
      validate: (config) => {
        if (isBlank(config.commentId)) return "Enter a comment ID.";
        return isBlank(config.text) ? "Enter the reply." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const created = await callYouTube({
          auth: "account",
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: "/comments",
            query: { part: "snippet" },
            json: {
              snippet: {
                parentId: parentCommentIdOf(config.commentId),
                textOriginal: requiredTextOf(config.text, "the reply"),
              },
            },
          },
        });
        return { output: commentOf(created) };
      },
    },
    moderate_comment: {
      label: "Moderate Comment",
      description: "Publish, hold or reject a comment on one of your videos.",
      keyPrefix: "youtube_moderate",
      install: "account",
      docs: {
        result:
          "{ commentId, status }, where status is published, heldForReview or rejected. Only works on comments on the videos of your own channel. A rejected comment is hidden from everyone and cannot be published again.",
      },
      output: moderationOutput,
      sample: youtubeSamples.moderation,
      config: z.object({
        commentId: z.json().default(""),
        status: z.enum(moderationStatuses).default("published"),
      }),
      fields: [
        commentIdField,
        {
          kind: "select",
          name: "status",
          label: "Action",
          options: [
            { value: "published", label: "Publish" },
            { value: "heldForReview", label: "Hold for review" },
            { value: "rejected", label: "Reject and hide" },
          ],
        },
      ],
      validate: (config) => (isBlank(config.commentId) ? "Enter a comment ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const id = commentIdOf(config.commentId);
        await callYouTube({
          auth: "account",
          http,
          installed,
          signal,
          scope: writeScope,
          request: {
            method: "POST",
            path: "/comments/setModerationStatus",
            query: { id, moderationStatus: config.status },
          },
        });
        return { output: { commentId: id, status: config.status } };
      },
    },
    key_search: searchAction("api_key"),
    key_get_video: getVideoAction("api_key"),
    key_get_channel: getChannelAction("api_key"),
    key_list_channel_videos: listChannelVideosAction("api_key"),
    key_list_playlist_videos: listPlaylistVideosAction("api_key"),
    key_list_comments: listCommentsAction("api_key"),
  },
});
