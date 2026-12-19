import type { JsonValue } from "../../graph.ts";
import { boolOf, isRecord, listOf, numberOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

export function messageOf(msg: JsonValue, channelId?: string | null): JsonRecord {
  const record = isRecord(msg) ? msg : {};
  const ts = stringOf(record.ts);
  const resolvedChannel = stringOf(record.channel) ?? channelId ?? null;
  const reactions = listOf(record.reactions)
    .filter(isRecord)
    .map((reaction) => ({
      name: stringOf(reaction.name),
      count: numberOf(reaction.count) ?? 0,
      users: listOf(reaction.users).filter((u): u is string => typeof u === "string"),
    }));
  const files = listOf(record.files).filter(isRecord).map(fileOf);
  return {
    ts,
    channelId: resolvedChannel,
    threadTs: stringOf(record.thread_ts),
    userId: stringOf(record.user),
    botId: stringOf(record.bot_id),
    subtype: stringOf(record.subtype),
    text: stringOf(record.text) ?? "",
    replyCount: numberOf(record.reply_count),
    reactions,
    files,
    raw: record,
  };
}

export function channelOf(channel: JsonValue): JsonRecord {
  const record = isRecord(channel) ? channel : {};
  const topic = isRecord(record.topic) ? stringOf(record.topic.value) : null;
  const purpose = isRecord(record.purpose) ? stringOf(record.purpose.value) : null;
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    isChannel: boolOf(record.is_channel) ?? false,
    isPrivate: boolOf(record.is_private) ?? false,
    isIm: boolOf(record.is_im) ?? false,
    isMpim: boolOf(record.is_mpim) ?? false,
    isArchived: boolOf(record.is_archived) ?? false,
    isMember: boolOf(record.is_member),
    topic,
    purpose,
    numMembers: numberOf(record.num_members),
    created: numberOf(record.created),
    creator: stringOf(record.creator),
    raw: record,
  };
}

export function userOf(user: JsonValue): JsonRecord {
  const record = isRecord(user) ? user : {};
  const profile = isRecord(record.profile) ? record.profile : null;
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    realName: stringOf(record.real_name) ?? (profile ? stringOf(profile.real_name) : null),
    displayName: profile ? stringOf(profile.display_name) : null,
    email: profile ? stringOf(profile.email) : null,
    title: profile ? stringOf(profile.title) : null,
    statusText: profile ? stringOf(profile.status_text) : null,
    statusEmoji: profile ? stringOf(profile.status_emoji) : null,
    avatarUrl: profile ? (stringOf(profile.image_192) ?? stringOf(profile.image_72)) : null,
    isBot: boolOf(record.is_bot) ?? false,
    isAdmin: boolOf(record.is_admin) ?? false,
    isOwner: boolOf(record.is_owner) ?? false,
    deleted: boolOf(record.deleted) ?? false,
    timezone: stringOf(record.tz),
    raw: record,
  };
}

export function fileOf(file: JsonValue): JsonRecord {
  const record = isRecord(file) ? file : {};
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    title: stringOf(record.title),
    mimeType: stringOf(record.mimetype),
    filetype: stringOf(record.filetype),
    size: numberOf(record.size),
    userId: stringOf(record.user),
    created: numberOf(record.created),
    permalink: stringOf(record.permalink),
    downloadUrl: stringOf(record.url_private_download) ?? stringOf(record.url_private),
    channels: listOf(record.channels).filter((c): c is string => typeof c === "string"),
    raw: record,
  };
}

export function pinOf(item: JsonValue): JsonRecord {
  const record = isRecord(item) ? item : {};
  const msg = isRecord(record.message) ? messageOf(record.message, stringOf(record.channel)) : null;
  return {
    type: stringOf(record.type),
    channelId: stringOf(record.channel),
    created: numberOf(record.created),
    createdBy: stringOf(record.created_by),
    message: msg,
  };
}

export function bookmarkOf(bookmark: JsonValue): JsonRecord {
  const record = isRecord(bookmark) ? bookmark : {};
  return {
    id: stringOf(record.id),
    channelId: stringOf(record.channel_id),
    title: stringOf(record.title),
    type: stringOf(record.type),
    link: stringOf(record.link),
    emoji: stringOf(record.emoji),
    dateCreated: numberOf(record.date_created),
    dateUpdated: numberOf(record.date_updated),
  };
}

export function scheduledMessageOf(msg: JsonValue): JsonRecord {
  const record = isRecord(msg) ? msg : {};
  return {
    id: stringOf(record.id),
    channelId: stringOf(record.channel_id),
    postAt: numberOf(record.post_at),
    dateCreated: numberOf(record.date_created),
    text: stringOf(record.text),
  };
}

export function reminderOf(reminder: JsonValue): JsonRecord {
  const record = isRecord(reminder) ? reminder : {};
  return {
    id: stringOf(record.id),
    text: stringOf(record.text),
    userId: stringOf(record.user),
    creatorId: stringOf(record.creator),
    time: numberOf(record.time),
    completeTs: numberOf(record.complete_ts),
    recurring: boolOf(record.recurring) ?? false,
  };
}

export function usergroupOf(group: JsonValue): JsonRecord {
  const record = isRecord(group) ? group : {};
  const rawCount = record.user_count;
  const userCount =
    numberOf(rawCount) ??
    (typeof rawCount === "string" && /^\d+$/.test(rawCount.trim())
      ? Number(rawCount.trim())
      : null);
  return {
    id: stringOf(record.id),
    name: stringOf(record.name),
    handle: stringOf(record.handle),
    description: stringOf(record.description),
    isExternal: boolOf(record.is_external) ?? false,
    userCount,
    users: listOf(record.users).filter((u): u is string => typeof u === "string"),
  };
}
