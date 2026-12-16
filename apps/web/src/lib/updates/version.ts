type Version = { core: [number, number, number]; prerelease: string | null };

export function parseVersion(value: string): Version | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(value.trim());
  if (!match) return null;
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease: match[4] ?? null,
  };
}

export function isNewer(candidate: string, current: string) {
  const next = parseVersion(candidate);
  const now = parseVersion(current);
  if (!next || !now) return false;
  for (let index = 0; index < 3; index++) {
    if (next.core[index] !== now.core[index]) return next.core[index] > now.core[index];
  }
  return now.prerelease !== null && next.prerelease === null;
}

export function displayVersion(value: string) {
  return value.startsWith("v") ? value : `v${value}`;
}
