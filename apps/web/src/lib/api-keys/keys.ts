import { randomToken } from "~/lib/id";

import { apiKeyPrefix } from "./schemas";

const secretLength = 40;
const shownCharacters = 4;

export function newApiKey() {
  return `${apiKeyPrefix}${randomToken(secretLength)}`;
}

export function looksLikeApiKey(value: string) {
  return value.startsWith(apiKeyPrefix) && value.length === apiKeyPrefix.length + secretLength;
}

export function previewOf(key: string) {
  return `${key.slice(0, apiKeyPrefix.length + shownCharacters)}…${key.slice(-shownCharacters)}`;
}

export async function hashApiKey(key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
