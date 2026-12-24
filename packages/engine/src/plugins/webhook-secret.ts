import type { JsonValue } from "../graph.ts";

export function newWebhookSecret() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function savedSecretOf(state: JsonValue | undefined) {
  if (typeof state !== "object" || state === null || Array.isArray(state)) return null;
  return typeof state.secret === "string" && state.secret ? state.secret : null;
}
