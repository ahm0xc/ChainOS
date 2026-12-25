export const repoUrl = "https://github.com/ahm0xc/ChainOS";
export const discordUrl = "https://discord.gg/UdydDa7Dm4";
export const siteUrl = "https://chainos.run";
export const changelogUrl = `${siteUrl}/changelog`;

const withoutSlash = (path: string) => path.replace(/\/$/, "");

export const rawPathOf = (path: string) => `/raw${withoutSlash(path)}.md`;

export const editUrlOf = (path: string) =>
  `${repoUrl}/edit/main/apps/docs/content${withoutSlash(path)}.md`;
