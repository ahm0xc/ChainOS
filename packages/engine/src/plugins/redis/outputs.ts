import { out } from "../output.ts";

const key = out.string("The key.", "user:42");
const items = out.list(out.string("One item."), "The items, in order.");

export const valueOutput = out.object({
  key,
  value: out.unknown("The stored value, or null when the key does not exist."),
  exists: out.boolean("Whether the key exists."),
});

export const setValueOutput = out.object({
  key,
  set: out.boolean("Whether the value was written."),
});

export const deletedOutput = out.object({
  deleted: out.number("How many keys were deleted.", 1),
});

export const incrementOutput = out.object({
  key,
  value: out.number("The counter after the change.", 5),
});

export const keyInfoOutput = out.object({
  key,
  exists: out.boolean("Whether the key exists."),
  type: out.nullable(out.string("The type of value the key holds.", "string")),
  expiresInSeconds: out.nullable(out.number("Seconds until the key expires.", 3600)),
});

export const expiryOutput = out.object({
  key,
  updated: out.boolean("Whether the expiry changed."),
  expiresInSeconds: out.nullable(out.number("The new expiry in seconds.", 3600)),
});

export const findKeysOutput = out.object({
  keys: out.list(key, "The keys that matched."),
  count: out.number("How many keys came back.", 2),
});

export const hashOutput = out.object({
  key,
  fields: out.record("The fields of the hash and their values."),
  exists: out.boolean("Whether the hash exists."),
});

export const addedOutput = out.object({
  key,
  added: out.number("How many were new.", 1),
});

export const removedOutput = out.object({
  key,
  removed: out.number("How many were removed.", 1),
});

export const lengthOutput = out.object({
  key,
  length: out.number("How many items the list holds.", 3),
});

export const itemsOutput = out.object({
  key,
  items,
  count: out.number("How many items came back.", 2),
});

export const addToSetOutput = out.object({
  key,
  added: out.number("How many members were new.", 1),
  isNew: out.boolean("Whether at least one member was new."),
});

export const setMembersOutput = out.object({
  key,
  members: out.list(out.string("One member."), "The members, in no particular order."),
  count: out.number("How many members there are.", 2),
  isMember: out.nullable(out.boolean("Whether the checked member is in the set.")),
});

export const sortedAddOutput = out.object({
  key,
  member: out.string("The member.", "ada"),
  score: out.number("The member's score.", 42),
  added: out.nullable(out.boolean("Whether the member is new.")),
});

export const sortedRangeOutput = out.object({
  key,
  items: out.list(
    out.object({
      member: out.string("The member.", "ada"),
      score: out.nullable(out.number("Its score.", 42)),
    }),
    "The members with their scores.",
  ),
  count: out.number("How many members came back.", 2),
});

export const publishOutput = out.object({
  channel: out.string("The channel.", "orders"),
  receivers: out.number("How many subscribers got the message.", 1),
});

export const streamAddOutput = out.object({
  stream: out.string("The stream.", "events"),
  id: out.string("The ID of the new entry.", "1767000000000-0"),
});

export const rateLimitOutput = out.object({
  allowed: out.boolean("Whether this run is within the limit."),
  count: out.number("Runs counted in this window, including this one.", 3),
  limit: out.number("The limit.", 10),
  remaining: out.number("How many more runs are allowed in this window.", 7),
  resetInSeconds: out.number("Seconds until the window ends.", 42),
});

export const commandOutput = out.object({
  command: out.string("The command that ran.", "HINCRBY"),
  reply: out.unknown("The reply from Redis."),
});

export const streamEntryOutput = out.object({
  id: out.string("The ID of the entry.", "1767000000000-0"),
  stream: out.string("The stream.", "events"),
  fields: out.record("The fields of the entry and their values."),
  tooLarge: out.boolean("Whether the entry was over 5 MB, so its fields were left out."),
});

export const listItemOutput = out.object({
  list: out.string("The list.", "jobs"),
  value: out.unknown("The item that was taken off the list."),
});

export const keyChangedOutput = out.object({
  key,
  value: out.unknown("The new value, or null when the key was deleted."),
  exists: out.boolean("Whether the key exists now."),
  previousExists: out.boolean("Whether the key existed at the last check."),
});
