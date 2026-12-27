import { existsSync } from "node:fs";

import { env } from "~/env";

import { lookUpLatestRelease } from "./release-lookup";
import { displayVersion, isNewer, parseVersion } from "./version";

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

  const release = await lookUpLatestRelease();
  if (!release || !isNewer(release.tagName, currentVersion)) return null;

  return {
    current: displayVersion(currentVersion),
    latest: displayVersion(release.tagName),
    releaseUrl: release.url,
    upgradeUrl: `${upgradeGuide}${upgradeSection()}`,
  };
}
