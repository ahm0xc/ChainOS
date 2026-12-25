import { discordUrl, repoUrl } from "../lib/page-links.ts";
import { DiscordIcon, GithubIcon } from "./brand-icons.tsx";

export function SocialLinks() {
  return (
    <>
      <a className="icon-button" href={discordUrl} aria-label="Discord" title="Discord">
        <DiscordIcon />
      </a>
      <a className="icon-button" href={repoUrl} aria-label="GitHub" title="GitHub">
        <GithubIcon />
      </a>
    </>
  );
}
