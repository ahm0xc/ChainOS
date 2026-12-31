import { redirect } from "@tanstack/react-router";
import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestUrl } from "@tanstack/react-start/server";

export function signedOAuthSearch(search: string) {
  const params = new URLSearchParams(search);
  return params.has("sig") && params.has("ba_param") ? search : "";
}

// The router re-serialises search params (repeated `ba_param` keys become one JSON value), which breaks the signature, so the signed query is read from the raw URL and passed on untouched.
export const currentSignedOAuthSearch = createIsomorphicFn()
  .server(() => signedOAuthSearch(getRequestUrl().search))
  .client(() => signedOAuthSearch(window.location.search));

export function oauthLoginRedirect() {
  const search = currentSignedOAuthSearch();
  if (search) return redirect({ href: `/login${search}`, reloadDocument: true });
}
