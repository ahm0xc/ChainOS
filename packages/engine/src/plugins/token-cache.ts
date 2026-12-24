export type CachedToken = { token: string; expiresAt: number };

export function cacheToken(cache: Map<string, CachedToken>, key: string, token: CachedToken) {
  const now = Date.now();
  for (const [known, { expiresAt }] of cache) if (expiresAt <= now) cache.delete(known);
  cache.set(key, token);
}
