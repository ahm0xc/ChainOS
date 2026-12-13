// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

import { codeLabel } from "./src/lib/code-label.ts";

export default defineConfig({
  site: "https://docs.chainos.run",
  base: "/docs",
  redirects: {
    "/": "/docs/general/getting-started/introduction/",
    "/general": "/docs/general/getting-started/introduction/",
    "/cloud": "/docs/cloud/overview/",
    "/self-hosted": "/docs/self-hosted/overview/",
  },
  prefetch: { prefetchAll: true, defaultStrategy: "hover" },
  integrations: [
    starlight({
      title: "ChainOS",
      description:
        "Documentation for ChainOS, the self-hosted workflow automation tool you run on your own server.",
      favicon: "/favicon.svg",
      customCss: ["./src/styles/theme.css"],
      credits: false,
      pagefind: false,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 3 },
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/ahm0xc/ChainOS" }],
      components: {
        Head: "./src/components/head.astro",
        PageFrame: "./src/components/page-frame.astro",
        Header: "./src/components/header.astro",
        Sidebar: "./src/components/sidebar.astro",
        TwoColumnContent: "./src/components/two-column-content.astro",
        PageSidebar: "./src/components/page-sidebar.astro",
        PageTitle: "./src/components/page-title.astro",
        Footer: "./src/components/footer.astro",
      },
      expressiveCode: {
        themes: ["github-dark-default", "github-light-default"],
        useStarlightUiThemeColors: false,
        plugins: [codeLabel()],
        defaultProps: { frame: "none" },
        styleOverrides: {
          borderRadius: "0",
          borderWidth: "0",
          codeBackground: "transparent",
          codeFontFamily: "var(--font-mono)",
          codeFontSize: "0.875rem",
          codeLineHeight: "1.625",
          codePaddingBlock: "0.625rem",
          codePaddingInline: "0.75rem",
          uiFontFamily: "var(--font-sans)",
          frames: {
            frameBoxShadowCssValue: "none",
            inlineButtonBackground: "transparent",
            inlineButtonBorder: "transparent",
            inlineButtonForeground: "var(--muted-foreground)",
            tooltipSuccessBackground: "var(--card)",
            tooltipSuccessForeground: "var(--foreground)",
          },
        },
      },
      sidebar: [
        {
          label: "General",
          items: [
            {
              label: "Getting started",
              items: ["general/getting-started/introduction", "general/getting-started/concepts"],
            },
            {
              label: "Workflows",
              items: [
                "general/workflows/editor",
                "general/workflows/triggers",
                "general/workflows/expressions",
                "general/workflows/publishing",
                "general/workflows/runs",
                "general/workflows/errors",
              ],
            },
            {
              label: "Nodes",
              items: [
                "general/nodes/http-request",
                "general/nodes/code",
                "general/nodes/logic",
                "general/nodes/data",
                "general/nodes/webhook-replies",
                "general/nodes/run-workflow",
              ],
            },
            {
              label: "Projects",
              items: [
                { label: "Overview", slug: "general/projects/overview" },
                "general/projects/secrets",
                "general/projects/storage",
                "general/projects/trash",
              ],
            },
            {
              label: "Plugins",
              items: [
                { label: "Overview", slug: "general/plugins/overview" },
                "general/plugins/clerk",
                "general/plugins/discord",
                "general/plugins/github",
                "general/plugins/gmail",
                "general/plugins/google-drive",
                "general/plugins/openrouter",
                "general/plugins/revenuecat",
                "general/plugins/youtube",
              ],
            },
            {
              label: "Coding agents",
              items: ["general/agents/connect", "general/agents/tools"],
            },
            {
              label: "Reference",
              items: ["general/reference/limits", "general/reference/faq"],
            },
          ],
        },
        {
          label: "Cloud",
          items: [
            {
              label: "Getting started",
              items: [{ label: "Overview", slug: "cloud/overview" }, "cloud/account"],
            },
            {
              label: "Plans and billing",
              items: ["cloud/subscription", "cloud/billing", "cloud/usage"],
            },
            {
              label: "Help",
              items: ["cloud/support"],
            },
          ],
        },
        {
          label: "Self-hosted",
          items: [
            {
              label: "Getting started",
              items: [
                { label: "Overview", slug: "self-hosted/overview" },
                "self-hosted/installation",
                "self-hosted/upgrading",
              ],
            },
            {
              label: "Install",
              items: ["self-hosted/docker", "self-hosted/linux"],
            },
            {
              label: "Run it",
              items: [
                "self-hosted/public-address",
                "self-hosted/configuration",
                "self-hosted/scheduling",
                "self-hosted/backups-and-upgrades",
              ],
            },
          ],
        },
      ],
    }),
  ],
});
