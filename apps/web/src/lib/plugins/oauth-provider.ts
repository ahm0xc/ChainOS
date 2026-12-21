import type { OAuthDefinition } from "@repo/engine";

export function oauthProviderOf(oauth: OAuthDefinition) {
  return oauth.provider ?? "Google";
}
