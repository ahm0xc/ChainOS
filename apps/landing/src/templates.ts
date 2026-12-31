import { docsHref } from "./lib/utils.ts";

export const appUrl = "https://app.chainos.run";

export const templates = {
  title: "Templates",
  lead: "Workflows the ChainOS team has reviewed, ready to import into a project. Each one arrives as a draft that is off, with no credentials inside.",
  docsLink: { label: "How templates work", href: docsHref("/guides/workflows/templates/") },
  searchLabel: "Search templates",
  categoryLabel: "Category",
  allCategories: "All",
  showMore: "Show more",
  noMatchTitle: "No templates match",
  noMatchBody: "Try a shorter search, or another category.",
  clearFilters: "Clear filters",
  emptyTitle: "Templates could not be loaded",
  emptyBody: "The directory did not answer. Browse it in the app instead.",
  emptyAction: { label: "Open the directory", href: `${appUrl}/templates/browse` },
  share: {
    title: "Share a workflow of your own",
    body: "Publish a workflow, share it as a template and ask for a listing. It appears here after the ChainOS team approves it.",
    action: { label: "Read the guide", href: docsHref("/guides/workflows/templates/") },
  },
};

export const templateCategories = [
  { id: "notifications", label: "Notifications" },
  { id: "messaging", label: "Messaging" },
  { id: "data-sync", label: "Data sync" },
  { id: "ai", label: "AI" },
  { id: "devops", label: "DevOps" },
  { id: "crm", label: "CRM" },
  { id: "finance", label: "Finance" },
  { id: "support", label: "Support" },
  { id: "content", label: "Content" },
  { id: "scheduling", label: "Scheduling" },
];

type TemplatePlugin = { name: string; file?: string; tinted?: boolean };

const templatePlugins: Record<string, TemplatePlugin> = {
  ai_agent: { name: "AI Agent", file: "ai-agent", tinted: true },
  airtable: { name: "Airtable" },
  calendar: { name: "Google Calendar" },
  calendly: { name: "Calendly" },
  clerk: { name: "Clerk" },
  clickup: { name: "ClickUp" },
  discord: { name: "Discord" },
  docs: { name: "Google Docs" },
  drive: { name: "Google Drive" },
  dropbox: { name: "Dropbox" },
  elevenlabs: { name: "ElevenLabs", tinted: true },
  exa: { name: "Exa", tinted: true },
  firecrawl: { name: "Firecrawl" },
  forms: { name: "Google Forms" },
  github: { name: "GitHub", tinted: true },
  gmail: { name: "Gmail" },
  hubspot: { name: "HubSpot" },
  icloud: { name: "iCloud Calendar" },
  "icloud-mail": { name: "iCloud Mail" },
  jira: { name: "Jira" },
  linear: { name: "Linear", tinted: true },
  meilisearch: { name: "Meilisearch" },
  "microsoft-excel": { name: "Microsoft Excel" },
  mysql: { name: "MySQL", tinted: true },
  notion: { name: "Notion" },
  "openai-compatible": { name: "OpenAI Compatible", tinted: true },
  openrouter: { name: "OpenRouter", tinted: true },
  outlook: { name: "Outlook" },
  "outlook-calendar": { name: "Outlook Calendar" },
  postgres: { name: "PostgreSQL", tinted: true },
  redis: { name: "Redis" },
  resend: { name: "Resend", tinted: true },
  revenuecat: { name: "RevenueCat" },
  s3: { name: "S3 Bucket" },
  sendgrid: { name: "SendGrid" },
  sheets: { name: "Google Sheets" },
  shopify: { name: "Shopify" },
  slack: { name: "Slack" },
  stripe: { name: "Stripe" },
  supabase: { name: "Supabase" },
  telegram: { name: "Telegram" },
  tinyfish: { name: "TinyFish" },
  todoist: { name: "Todoist" },
  twilio: { name: "Twilio" },
  typeform: { name: "Typeform", tinted: true },
  vercel: { name: "Vercel", tinted: true },
  whatsapp: { name: "WhatsApp Business" },
  youtube: { name: "YouTube" },
};

export type TemplateCard = {
  token: string;
  name: string;
  summary: string;
  category: string | null;
  creatorName: string;
  plugins: string[];
  importCount: number;
};

export function templatePluginOf(id: string) {
  const known = templatePlugins[id];
  if (!known) return { name: id, icon: null, tinted: false };
  return {
    name: known.name,
    icon: `/plugin-icons/${known.file ?? id}.svg`,
    tinted: known.tinted === true,
  };
}

export function templateHrefOf(token: string) {
  return `${appUrl}/t/${encodeURIComponent(token)}`;
}

export function templateCountLabel(shown: number, total: number) {
  const noun = total === 1 ? "template" : "templates";
  return shown === total ? `${total} ${noun}` : `${shown} of ${total} ${noun}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function cardOf(value: unknown): TemplateCard | null {
  if (!isRecord(value)) return null;
  const { token, name, summary, category, creatorName, plugins, importCount } = value;
  if (typeof token !== "string" || typeof name !== "string" || typeof summary !== "string") {
    return null;
  }
  return {
    token,
    name,
    summary,
    category: typeof category === "string" ? category : null,
    creatorName: typeof creatorName === "string" ? creatorName : "",
    plugins: Array.isArray(plugins)
      ? plugins.filter((plugin): plugin is string => typeof plugin === "string")
      : [],
    importCount: typeof importCount === "number" ? importCount : 0,
  };
}

export async function fetchTemplateCards(signal?: AbortSignal) {
  const response = await fetch(`${appUrl}/api/templates/all`, { signal });
  if (!response.ok) throw new Error("The template directory could not be reached.");
  const body: unknown = await response.json();
  if (!isRecord(body) || !Array.isArray(body.items)) {
    throw new Error("The template directory sent an answer that cannot be read.");
  }
  return body.items.map(cardOf).filter((card) => card !== null);
}

export function templateSearchTermsOf(query: string) {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

export function templateHaystackOf(card: TemplateCard) {
  const pluginNames = card.plugins.map((plugin) => templatePluginOf(plugin).name);
  return [card.name, card.summary, card.creatorName, ...card.plugins, ...pluginNames]
    .join("\n")
    .toLowerCase();
}
