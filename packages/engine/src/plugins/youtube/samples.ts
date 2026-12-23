import type { JsonValue } from "../../graph.ts";

const videoId = "aB3dE5fG7hI";
const secondVideoId = "Qw8rT2yU4iO";
const channelId = "UCx1Y2z3A4b5C6d7E8f9G0hI";
const viewerChannelId = "UCk9L8m7N6o5P4q3R2s1T0uV";
const commentId = "UgzDE2tasfmrYLyNkGt4AaABAg";
const channelTitle = "Jane Doe Codes";

function thumbnailOf(id: string, file: string) {
  return `https://i.ytimg.com/vi/${id}/${file}.jpg`;
}

function watchUrlOf(id: string) {
  return `https://www.youtube.com/watch?v=${id}`;
}

const video = {
  id: videoId,
  url: watchUrlOf(videoId),
  title: "Automate your inbox in 10 minutes",
  description:
    "A step-by-step walkthrough of building an email workflow.\n\n00:00 Intro\n02:15 Setting up the trigger\n07:40 Sending the summary",
  channelId,
  channelTitle,
  publishedAt: "2026-01-15T09:30:00Z",
  tags: ["automation", "tutorial", "email"],
  categoryId: "28",
  thumbnail: thumbnailOf(videoId, "maxresdefault"),
  duration: "PT12M34S",
  durationSeconds: 754,
  liveStatus: "none",
  privacyStatus: "public",
  madeForKids: false,
  viewCount: 15230,
  likeCount: 842,
  commentCount: 57,
} satisfies JsonValue;

const channel = {
  id: channelId,
  url: `https://www.youtube.com/channel/${channelId}`,
  title: channelTitle,
  description: "Short, practical tutorials about workflow automation.",
  handle: "@janedoecodes",
  country: "US",
  publishedAt: "2019-03-04T17:12:45Z",
  thumbnail: "https://yt3.ggpht.com/example-channel-picture=s800-c-k-c0x00ffffff-no-rj",
  subscriberCount: 12800,
  viewCount: 1950000,
  videoCount: 214,
  uploadsPlaylistId: "UUx1Y2z3A4b5C6d7E8f9G0hI",
} satisfies JsonValue;

const playlistVideos = [
  {
    id: videoId,
    url: watchUrlOf(videoId),
    title: video.title,
    description: video.description,
    channelId,
    channelTitle,
    publishedAt: video.publishedAt,
    position: 0,
    thumbnail: thumbnailOf(videoId, "maxresdefault"),
  },
  {
    id: secondVideoId,
    url: watchUrlOf(secondVideoId),
    title: "Five webhook tricks you should know",
    description: "Retries, signatures and replying from a workflow.",
    channelId,
    channelTitle,
    publishedAt: "2026-01-08T15:00:00Z",
    position: 1,
    thumbnail: thumbnailOf(secondVideoId, "maxresdefault"),
  },
] satisfies JsonValue;

const reply = {
  id: `${commentId}.A0bC1dE2fG3hI4jK5lM6nO`,
  text: "Glad it helped! The template is linked in the description.",
  author: channelTitle,
  authorChannelId: channelId,
  likeCount: 1,
  publishedAt: "2026-01-16T11:05:12Z",
  updatedAt: "2026-01-16T11:05:12Z",
  parentId: commentId,
  moderationStatus: null,
} satisfies JsonValue;

const topComment = {
  id: commentId,
  text: "This saved me hours, thank you!",
  author: "John Smith",
  authorChannelId: viewerChannelId,
  likeCount: 3,
  publishedAt: "2026-01-16T08:42:31Z",
  updatedAt: "2026-01-16T08:42:31Z",
  parentId: null,
  moderationStatus: null,
} satisfies JsonValue;

const thread = {
  ...topComment,
  videoId,
  replyCount: 1,
  replies: [reply],
} satisfies JsonValue;

export const youtubeSamples = {
  search: {
    results: [
      {
        type: "video",
        id: videoId,
        url: watchUrlOf(videoId),
        title: video.title,
        description: "A step-by-step walkthrough of building an email workflow.",
        channelId,
        channelTitle,
        publishedAt: video.publishedAt,
        thumbnail: thumbnailOf(videoId, "hqdefault"),
      },
      {
        type: "video",
        id: secondVideoId,
        url: watchUrlOf(secondVideoId),
        title: playlistVideos[1]!.title,
        description: playlistVideos[1]!.description,
        channelId,
        channelTitle,
        publishedAt: playlistVideos[1]!.publishedAt,
        thumbnail: thumbnailOf(secondVideoId, "hqdefault"),
      },
    ],
    count: 2,
    hasMore: true,
  } satisfies JsonValue,
  video,
  channel,
  playlistVideos: { videos: playlistVideos, count: 2, hasMore: false } satisfies JsonValue,
  channelVideos: {
    videos: playlistVideos,
    count: 2,
    hasMore: true,
    channelId,
  } satisfies JsonValue,
  comments: { comments: [thread], count: 1, hasMore: false } satisfies JsonValue,
  postedComment: {
    ...topComment,
    id: "UgwK3mN8pQ2rS5tV7xYzAaABAg",
    text: "Thanks for watching!",
    author: channelTitle,
    authorChannelId: channelId,
    likeCount: 0,
    publishedAt: "2026-01-16T12:00:00Z",
    updatedAt: "2026-01-16T12:00:00Z",
    videoId,
    replyCount: 0,
    replies: [],
  } satisfies JsonValue,
  reply,
  thumbnail: {
    videoId,
    thumbnail: thumbnailOf(videoId, "maxresdefault"),
    thumbnails: {
      maxres: thumbnailOf(videoId, "maxresdefault"),
      standard: thumbnailOf(videoId, "sddefault"),
      high: thumbnailOf(videoId, "hqdefault"),
      medium: thumbnailOf(videoId, "mqdefault"),
      default: thumbnailOf(videoId, "default"),
    },
  } satisfies JsonValue,
  rating: (config: { rating: string }): JsonValue => ({ videoId, rating: config.rating }),
  moderation: (config: { status: string }): JsonValue => ({
    commentId,
    status: config.status,
  }),
};
