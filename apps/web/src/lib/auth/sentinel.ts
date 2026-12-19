import { createIsomorphicFn } from "@tanstack/react-start";

export const sentinelAttribute = "data-sentinel";

export const sentinelEnabled = createIsomorphicFn()
  .server(() => Boolean(process.env.BETTER_AUTH_API_KEY))
  .client(() => document.documentElement.hasAttribute(sentinelAttribute));
