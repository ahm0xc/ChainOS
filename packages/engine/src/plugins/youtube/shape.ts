import type { JsonValue } from "../../graph.ts";
import { isRecord } from "../google/api.ts";
import type { JsonRecord } from "../google/api.ts";

const thumbnailSizes = ["maxres", "standard", "high", "medium", "default"] as const;
const durationPattern = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
const entities: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
};

export function stringOf(value: JsonValue | undefined) {
  return typeof value === "string" ? value : null;
}

export function recordOf(value: JsonValue | undefined): JsonRecord {
  return isRecord(value) ? value : {};
}

export function itemsOf(body: JsonValue) {
  const items = recordOf(body).items;
  return Array.isArray(items) ? items : [];
}

export function hasMoreOf(body: JsonValue) {
  return typeof recordOf(body).nextPageToken === "string";
}

function countOf(value: JsonValue | undefined) {
  const count = typeof value === "string" && value ? Number(value) : value;
  return typeof count === "number" && Number.isFinite(count) ? count : null;
}

function decoded(value: JsonValue | undefined) {
  const text = stringOf(value);
  return text === null
    ? null
    : text.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => entities[entity] ?? entity);
}

export function thumbnailUrlsOf(value: JsonValue | undefined): JsonRecord {
  const thumbnails = recordOf(value);
  const urls: JsonRecord = {};
  for (const size of thumbnailSizes) {
    const url = stringOf(recordOf(thumbnails[size]).url);
    if (url) urls[size] = url;
  }
  return urls;
}

export function bestThumbnailOf(value: JsonValue | undefined) {
  const urls = thumbnailUrlsOf(value);
  for (const size of thumbnailSizes) {
    const url = stringOf(urls[size]);
    if (url) return url;
  }
  return null;
}

export function durationSecondsOf(value: JsonValue | undefined) {
  const match = durationPattern.exec(stringOf(value) ?? "");
  if (!match) return null;
  const [days, hours, minutes, seconds] = match.slice(1).map((part) => Number(part ?? 0));
  return (days ?? 0) * 86_400 + (hours ?? 0) * 3600 + (minutes ?? 0) * 60 + (seconds ?? 0);
}

export function videoUrlOf(id: string | null) {
  return id ? `https://www.youtube.com/watch?v=${id}` : null;
}

function channelUrlOf(id: string | null) {
  return id ? `https://www.youtube.com/channel/${id}` : null;
}

function playlistUrlOf(id: string | null) {
  return id ? `https://www.youtube.com/playlist?list=${id}` : null;
}

export function videoOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  const snippet = recordOf(record.snippet);
  const details = recordOf(record.contentDetails);
  const statistics = recordOf(record.statistics);
  const status = recordOf(record.status);
  const id = stringOf(record.id);
  return {
    id,
    url: videoUrlOf(id),
    title: stringOf(snippet.title),
    description: stringOf(snippet.description),
    channelId: stringOf(snippet.channelId),
    channelTitle: stringOf(snippet.channelTitle),
    publishedAt: stringOf(snippet.publishedAt),
    tags: Array.isArray(snippet.tags) ? snippet.tags : [],
    categoryId: stringOf(snippet.categoryId),
    thumbnail: bestThumbnailOf(snippet.thumbnails),
    duration: stringOf(details.duration),
    durationSeconds: durationSecondsOf(details.duration),
    liveStatus: stringOf(snippet.liveBroadcastContent),
    privacyStatus: stringOf(status.privacyStatus),
    madeForKids: typeof status.madeForKids === "boolean" ? status.madeForKids : null,
    viewCount: countOf(statistics.viewCount),
    likeCount: countOf(statistics.likeCount),
    commentCount: countOf(statistics.commentCount),
  };
}

export function channelOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  const snippet = recordOf(record.snippet);
  const statistics = recordOf(record.statistics);
  const id = stringOf(record.id);
  return {
    id,
    url: channelUrlOf(id),
    title: stringOf(snippet.title),
    description: stringOf(snippet.description),
    handle: stringOf(snippet.customUrl),
    country: stringOf(snippet.country),
    publishedAt: stringOf(snippet.publishedAt),
    thumbnail: bestThumbnailOf(snippet.thumbnails),
    subscriberCount:
      statistics.hiddenSubscriberCount === true ? null : countOf(statistics.subscriberCount),
    viewCount: countOf(statistics.viewCount),
    videoCount: countOf(statistics.videoCount),
    uploadsPlaylistId: uploadsPlaylistOf(item),
  };
}

export function uploadsPlaylistOf(item: JsonValue) {
  const details = recordOf(recordOf(item).contentDetails);
  return stringOf(recordOf(details.relatedPlaylists).uploads);
}

export function searchResultOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  const snippet = recordOf(record.snippet);
  const found = recordOf(record.id);
  const videoId = stringOf(found.videoId);
  const playlistId = stringOf(found.playlistId);
  const channelId = stringOf(found.channelId);
  const type = videoId ? "video" : playlistId ? "playlist" : "channel";
  return {
    type,
    id: videoId ?? playlistId ?? channelId,
    url: videoId
      ? videoUrlOf(videoId)
      : playlistId
        ? playlistUrlOf(playlistId)
        : channelUrlOf(channelId),
    title: decoded(snippet.title),
    description: decoded(snippet.description),
    channelId: stringOf(snippet.channelId),
    channelTitle: decoded(snippet.channelTitle),
    publishedAt: stringOf(snippet.publishedAt),
    thumbnail: bestThumbnailOf(snippet.thumbnails),
  };
}

export function playlistVideoOf(item: JsonValue): JsonRecord {
  const record = recordOf(item);
  const snippet = recordOf(record.snippet);
  const details = recordOf(record.contentDetails);
  const id = stringOf(details.videoId) ?? stringOf(recordOf(snippet.resourceId).videoId);
  return {
    id,
    url: videoUrlOf(id),
    title: stringOf(snippet.title),
    description: stringOf(snippet.description),
    channelId: stringOf(snippet.videoOwnerChannelId) ?? stringOf(snippet.channelId),
    channelTitle: stringOf(snippet.videoOwnerChannelTitle) ?? stringOf(snippet.channelTitle),
    publishedAt: stringOf(details.videoPublishedAt) ?? stringOf(snippet.publishedAt),
    position: typeof snippet.position === "number" ? snippet.position : null,
    thumbnail: bestThumbnailOf(snippet.thumbnails),
  };
}

export function commentOf(comment: JsonValue | undefined): JsonRecord {
  const record = recordOf(comment);
  const snippet = recordOf(record.snippet);
  return {
    id: stringOf(record.id),
    text: stringOf(snippet.textOriginal) ?? stringOf(snippet.textDisplay),
    author: stringOf(snippet.authorDisplayName),
    authorChannelId: stringOf(recordOf(snippet.authorChannelId).value),
    likeCount: countOf(snippet.likeCount),
    publishedAt: stringOf(snippet.publishedAt),
    updatedAt: stringOf(snippet.updatedAt),
    parentId: stringOf(snippet.parentId),
    moderationStatus: stringOf(snippet.moderationStatus),
  };
}

export function threadOf(thread: JsonValue): JsonRecord {
  const record = recordOf(thread);
  const snippet = recordOf(record.snippet);
  const replies = recordOf(record.replies).comments;
  return {
    ...commentOf(snippet.topLevelComment),
    videoId: stringOf(snippet.videoId),
    replyCount: countOf(snippet.totalReplyCount) ?? 0,
    replies: (Array.isArray(replies) ? replies : []).map(commentOf),
  };
}
