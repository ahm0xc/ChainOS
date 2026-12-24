export function sameOriginReturnPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const path = value.trim();
  if (!path.startsWith("/") || path.startsWith("//") || path.startsWith("/\\")) return null;
  if (path.includes("\\") || path.includes("://") || path.includes("\0")) return null;
  try {
    const url = new URL(path, "https://chainos.invalid");
    if (url.origin !== "https://chainos.invalid") return null;
    if (url.username || url.password || url.pathname.startsWith("//")) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

export function withReturnQuery(path: string, params: Record<string, string>) {
  const safe = sameOriginReturnPath(path);
  if (!safe) return null;
  const url = new URL(safe, "https://chainos.invalid");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return `${url.pathname}${url.search}${url.hash}`;
}

export function templateShareReturnPath(value: unknown): string | null {
  const path = sameOriginReturnPath(value);
  if (!path || !path.startsWith("/t/")) return null;
  const token = path.slice("/t/".length).split(/[/?#]/)[0];
  if (!token) return null;
  return path;
}
