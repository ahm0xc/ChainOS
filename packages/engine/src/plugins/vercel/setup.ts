import type { SetupDefinition } from "../setup.ts";

export const vercelSetup: SetupDefinition = {
  steps: [
    {
      title: "Create a token",
      body: "Enter a name such as `ChainOS`. Under **Scope**, pick the team that owns your projects, or your personal account. Choose an **Expiration** and then **Create**. Workflows stop when the token expires.",
      link: { label: "Open your Vercel tokens", url: "https://vercel.com/account/settings/tokens" },
    },
    {
      title: "Paste the token",
      body: "Vercel shows it only once. For a team, also fill in **Team** with its slug, which is `acme` in `vercel.com/acme`.",
    },
  ],
};
