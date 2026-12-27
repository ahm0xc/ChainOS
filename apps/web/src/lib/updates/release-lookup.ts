const releaseApi = "https://api.github.com/repos/ahm0xc/ChainOS/releases/latest";
const keepSuccessFor = 60 * 60 * 1000;
const keepFailureFor = 5 * 60 * 1000;

export type LatestRelease = { tagName: string; url: string };

async function fetchLatestRelease(): Promise<LatestRelease | null> {
  const response = await fetch(releaseApi, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "chainos-update-check" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const release = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
  if (typeof release.tag_name !== "string" || typeof release.html_url !== "string") return null;
  return { tagName: release.tag_name, url: release.html_url };
}

export function createReleaseLookup() {
  const cache: { lookup: Promise<LatestRelease | null> | null; expiresAt: number } = {
    lookup: null,
    expiresAt: 0,
  };

  return function lookUpLatestRelease(now = Date.now()) {
    if (cache.lookup && now < cache.expiresAt) return cache.lookup;
    const lookup = fetchLatestRelease();
    cache.lookup = lookup;
    cache.expiresAt = now + keepSuccessFor;
    lookup.catch(() => {
      if (cache.lookup === lookup) cache.expiresAt = now + keepFailureFor;
    });
    return lookup;
  };
}

export const lookUpLatestRelease = createReleaseLookup();
