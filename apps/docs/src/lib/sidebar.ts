import { parseMarkdown } from "hamur/markdown";

type Item = string | { label: string; slug: string };

interface Group {
  label: string;
  items: Item[];
}

export interface SidebarLink {
  label: string;
  path: string;
}

export interface SidebarGroup {
  label: string;
  links: SidebarLink[];
}

export interface SidebarSection {
  label: string;
  groups: SidebarGroup[];
}

const sidebar: { label: string; groups: Group[] }[] = [
  {
    label: "General",
    groups: [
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
          "general/workflows/templates",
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
          "general/plugins/google-cloud",
          "general/plugins/ai-agent",
          "general/plugins/airtable",
          "general/plugins/calendly",
          "general/plugins/clerk",
          "general/plugins/discord",
          "general/plugins/dropbox",
          "general/plugins/elevenlabs",
          "general/plugins/exa",
          "general/plugins/firecrawl",
          "general/plugins/github",
          "general/plugins/gmail",
          "general/plugins/google-calendar",
          "general/plugins/google-drive",
          "general/plugins/google-forms",
          "general/plugins/google-sheets",
          "general/plugins/icloud",
          "general/plugins/icloud-mail",
          "general/plugins/linear",
          "general/plugins/meilisearch",
          "general/plugins/notion",
          "general/plugins/openai-compatible",
          "general/plugins/openrouter",
          "general/plugins/outlook",
          "general/plugins/outlook-calendar",
          "general/plugins/redis",
          "general/plugins/revenuecat",
          "general/plugins/s3",
          "general/plugins/shopify",
          "general/plugins/slack",
          "general/plugins/supabase",
          "general/plugins/telegram",
          "general/plugins/tinyfish",
          "general/plugins/postgresql",
          "general/plugins/todoist",
          "general/plugins/typeform",
          "general/plugins/vercel",
          "general/plugins/whatsapp",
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
    groups: [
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
    groups: [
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
        items: [
          "self-hosted/docker",
          "self-hosted/linux",
          "self-hosted/serveros",
          "self-hosted/railway",
          "self-hosted/render",
        ],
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
];

async function titleOf(contentDir: string, slug: string) {
  const file = Bun.file(`${contentDir}/${slug}.md`);
  if (!(await file.exists()))
    throw new Error(`The sidebar names ${slug}, which has no file in content/`);
  const { title } = await parseMarkdown(await file.text(), { file: `${slug}.md` });
  if (!title) throw new Error(`content/${slug}.md has no title`);
  return title;
}

async function linkOf(contentDir: string, item: Item): Promise<SidebarLink> {
  const slug = typeof item === "string" ? item : item.slug;
  const title = await titleOf(contentDir, slug);
  const label = typeof item === "string" ? title : item.label;
  return { label, path: `/${slug}/` };
}

export function resolveSidebar(contentDir: string): Promise<SidebarSection[]> {
  return Promise.all(
    sidebar.map(async (section) => ({
      label: section.label,
      groups: await Promise.all(
        section.groups.map(async (group) => ({
          label: group.label,
          links: await Promise.all(group.items.map((item) => linkOf(contentDir, item))),
        })),
      ),
    })),
  );
}
