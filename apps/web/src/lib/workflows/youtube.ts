const idPattern = /^[\w-]{11}$/;

export function youtubeIdOf(url: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    return null;
  }
  const host = parsed.hostname.replace(/^(www\.|m\.|music\.)/, "");
  const candidate =
    host === "youtu.be"
      ? parsed.pathname.slice(1)
      : host === "youtube.com" || host === "youtube-nocookie.com"
        ? parsed.pathname === "/watch"
          ? parsed.searchParams.get("v")
          : parsed.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/)?.[1]
        : null;
  return candidate && idPattern.test(candidate) ? candidate : null;
}

function startSecondsOf(url: string) {
  try {
    const value = new URL(url.trim()).searchParams.get("t") ?? "";
    const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
    if (!match) return 0;
    return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  } catch {
    return 0;
  }
}

export function youtubeEmbedUrlOf(url: string): string | null {
  const id = youtubeIdOf(url);
  if (!id) return null;
  const start = startSecondsOf(url);
  return `https://www.youtube-nocookie.com/embed/${id}${start > 0 ? `?start=${start}` : ""}`;
}
