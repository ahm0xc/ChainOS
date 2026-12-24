import type { JsonValue } from "../../graph.ts";

const key = "user:42";

export const redisSamples = {
  value: { key, value: "Ada", exists: true },
  set: { key, set: true },
  deleted: { deleted: 1 },
  increment: { key: "visits", value: 5 },
  keyInfo: { key, exists: true, type: "string", expiresInSeconds: 3600 },
  expiry: { key, updated: true, expiresInSeconds: 3600 },
  keys: { keys: ["user:41", "user:42"], count: 2 },
  hash: { key, fields: { name: "Ada", plan: "pro" }, exists: true },
  added: { key, added: 1 },
  removed: { key, removed: 1 },
  length: { key: "jobs", length: 3 },
  items: { key: "jobs", items: ["first", "second"], count: 2 },
  addedToSet: { key: "seen", added: 1, isNew: true },
  members: { key: "seen", members: ["a1", "b2"], count: 2, isMember: true },
  scored: { key: "leaderboard", member: "ada", score: 42, added: true },
  ranking: {
    key: "leaderboard",
    items: [
      { member: "ada", score: 42 },
      { member: "grace", score: 37 },
    ],
    count: 2,
  },
  published: { channel: "orders", receivers: 1 },
  streamAdded: { stream: "events", id: "1767000000000-0" },
  rateLimit: { allowed: true, count: 3, limit: 10, remaining: 7, resetInSeconds: 42 },
  command: { command: "HINCRBY", reply: 2 },
  streamEntry: {
    id: "1767000000000-0",
    stream: "events",
    fields: { type: "signup" },
    tooLarge: false,
  },
  listItem: { list: "jobs", value: "send-invoice" },
  changed: { key: "settings:banner", value: "Sale", exists: true, previousExists: true },
} satisfies Record<string, JsonValue>;
