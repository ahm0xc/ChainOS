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

const plugins = (names: string[]) => names.map((name) => `plugins/${name}`);

const sidebar: { label: string; groups: Group[] }[] = [
  {
    label: "Guides",
    groups: [
      {
        label: "Getting started",
        items: [
          "guides/getting-started/introduction",
          "guides/getting-started/quickstart",
          "guides/getting-started/concepts",
        ],
      },
      {
        label: "Build",
        items: [
          "guides/workflows/editor",
          "guides/workflows/triggers",
          "guides/workflows/expressions",
          "guides/workflows/errors",
        ],
      },
      {
        label: "Nodes",
        items: [
          "guides/nodes/http-request",
          "guides/nodes/code",
          "guides/nodes/logic",
          "guides/nodes/merge",
          "guides/nodes/lists",
          "guides/nodes/data",
          "guides/nodes/webhook-replies",
          "guides/nodes/run-workflow",
        ],
      },
      {
        label: "Test and ship",
        items: [
          "guides/workflows/runs",
          "guides/workflows/publishing",
          "guides/workflows/templates",
          "guides/workflows/files",
        ],
      },
      {
        label: "Build with AI",
        items: ["guides/agents/connect", "guides/agents/tools"],
      },
      {
        label: "Build with code",
        items: [{ label: "API", slug: "guides/api/overview" }, "guides/api/reference"],
      },
      {
        label: "Projects",
        items: [
          { label: "Overview", slug: "guides/projects/overview" },
          "guides/projects/secrets",
          "guides/projects/storage",
          "guides/projects/trash",
        ],
      },
      {
        label: "Reference",
        items: ["guides/reference/limits", "guides/reference/faq"],
      },
    ],
  },
  {
    label: "Plugins",
    groups: [
      {
        label: "Getting started",
        items: [
          { label: "Overview", slug: "plugins/overview" },
          "plugins/google-cloud",
          "plugins/http-credentials",
        ],
      },
      {
        label: "AI",
        items: plugins([
          "ai-agent",
          "openrouter",
          "openai-compatible",
          "elevenlabs",
          "exa",
          "firecrawl",
          "tinyfish",
        ]),
      },
      {
        label: "Messaging",
        items: plugins(["slack", "discord", "telegram", "whatsapp", "twilio"]),
      },
      {
        label: "Email and calendar",
        items: plugins([
          "gmail",
          "outlook",
          "icloud-mail",
          "resend",
          "sendgrid",
          "google-calendar",
          "outlook-calendar",
          "icloud",
          "calendly",
        ]),
      },
      {
        label: "Files and media",
        items: plugins(["google-drive", "dropbox", "s3", "youtube"]),
      },
      {
        label: "Databases and data",
        items: plugins([
          "postgresql",
          "mysql",
          "supabase",
          "redis",
          "airtable",
          "google-sheets",
          "microsoft-excel",
          "meilisearch",
        ]),
      },
      {
        label: "Productivity and forms",
        items: plugins([
          "notion",
          "linear",
          "jira",
          "todoist",
          "clickup",
          "google-docs",
          "google-forms",
          "typeform",
        ]),
      },
      {
        label: "Developer and commerce",
        items: plugins(["github", "vercel", "clerk", "shopify", "stripe", "revenuecat", "hubspot"]),
      },
    ],
  },
  {
    label: "Self-hosted",
    groups: [
      {
        label: "Getting started",
        items: [{ label: "Overview", slug: "self-hosted/overview" }, "self-hosted/first-steps"],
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
        label: "Set up",
        items: [
          "self-hosted/public-address",
          "self-hosted/configuration",
          "self-hosted/scheduling",
        ],
      },
      {
        label: "Maintain",
        items: ["self-hosted/backups", "self-hosted/upgrading"],
      },
    ],
  },
  {
    label: "Cloud",
    groups: [
      {
        label: "Getting started",
        items: [{ label: "Overview", slug: "cloud/overview" }, "cloud/account", "cloud/support"],
      },
      {
        label: "Plans and billing",
        items: ["cloud/subscription", "cloud/billing", "cloud/usage"],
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
