import { getRequestIP } from "@tanstack/react-start/server";

import { env } from "~/env";

const windows = new Map<string, { count: number; resetAt: number }>();
const windowMs = 60_000;
const readLimit = 60;

// Each proxy adds the address it was called from to the end of X-Forwarded-For, and a client can put
// anything before that. So only the entries added by proxies known to be there can be trusted.
export function clientIpOf(request: Request, trustedProxies = env.TRUSTED_PROXY_COUNT) {
  const forwarded = (request.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((address) => address.trim())
    .filter(Boolean);
  const claimed = forwarded[0] ?? request.headers.get("x-real-ip")?.trim();
  const known =
    trustedProxies === undefined
      ? claimed
      : trustedProxies > 0
        ? forwarded.at(-trustedProxies)
        : undefined;
  return known || getRequestIP() || "unknown";
}

// The time comes from a clock that is never set back, so windows end in the order they started.
export function allowPublicTemplateRequest(ip: string, now = performance.now()) {
  for (const [known, window] of windows) {
    if (window.resetAt > now) break;
    windows.delete(known);
  }
  const current = windows.get(ip);
  if (!current) {
    windows.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (current.count >= readLimit) return false;
  current.count += 1;
  return true;
}
