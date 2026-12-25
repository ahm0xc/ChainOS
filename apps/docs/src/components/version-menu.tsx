import { useRuntimeConfig } from "@hamur/adapter-react";
import { AltArrowDownIcon } from "@solar-icons/react/outline/alt-arrow-down";
import { HistoryIcon } from "@solar-icons/react/outline/history";

import { changelogUrl, repoUrl } from "../lib/page-links.ts";
import { GithubIcon } from "./brand-icons.tsx";
import { Menu } from "./menu.tsx";

export function VersionMenu() {
  const { release } = useRuntimeConfig().public as { release: string };
  return (
    <Menu
      label={`Latest release ${release}`}
      triggerClassName="version-pill"
      trigger={
        <>
          {release}
          <AltArrowDownIcon className="menu-caret" aria-hidden="true" />
        </>
      }
    >
      <a href={changelogUrl}>
        <HistoryIcon aria-hidden="true" />
        Changelog
      </a>
      <a href={`${repoUrl}/releases`}>
        <GithubIcon />
        GitHub releases
      </a>
    </Menu>
  );
}
