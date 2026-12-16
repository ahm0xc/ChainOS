import { existsSync } from "node:fs";

import { env } from "~/env";

import { displayVersion, isNewer, parseVersion } from "./version";

const releaseApi = "https://api.github.com/repos/ahm0xc/ChainOS/releases/latest";
const upgradeGuide = "https://docs.chainos.run/self-hosted/upgrading/";
const currentVersion = __CHAINOS_VERSION__;

export type UpdateStatus = {
  current: string;
  latest: string;
  releaseUrl: string;
  upgradeUrl: string;
};

function upgradeSection() {
  const inContainer = existsSync("/.dockerenv") || existsSync("/run/.containerenv");
  return inContainer ? "#upgrade-on-docker" : "#upgrade-on-linux";
}

export async function checkForUpdate(): Promise<UpdateStatus | null> {
  if (env.UPDATE_CHECK !== "true" || !parseVersion(currentVersion)) return null;

  const response = await fetch(releaseApi, {
    headers: { Accept: "application/vnd.github+json", "User-Agent": "chainos-update-check" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  const release = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
  if (typeof release.tag_name !== "string" || typeof release.html_url !== "string") return null;
  if (!isNewer(release.tag_name, currentVersion)) return null;

  return {
    current: displayVersion(currentVersion),
    latest: displayVersion(release.tag_name),
    releaseUrl: release.html_url,
    upgradeUrl: `${upgradeGuide}${upgradeSection()}`,
  };
}
