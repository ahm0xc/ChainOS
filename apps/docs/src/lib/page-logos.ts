interface Logo {
  src: string;
  dark?: string;
  tinted?: boolean;
}

const plugin = (name: string): Logo => ({ src: `/plugin-icons/${name}.svg` });
const tintedPlugin = (name: string): Logo => ({ ...plugin(name), tinted: true });
const dashboard = (name: string, dark?: string): Logo => ({
  src: `/images/plugins/${name}.svg`,
  dark: dark && `/images/plugins/${dark}.svg`,
});
const host = (name: string) => `/images/self-hosted/icons/${name}`;

export const pageLogos: Record<string, Logo> = {
  "plugins/airtable": dashboard("airtable"),
  "plugins/calendly": plugin("calendly"),
  "plugins/clerk": plugin("clerk"),
  "plugins/clickup": plugin("clickup"),
  "plugins/discord": dashboard("discord"),
  "plugins/dropbox": dashboard("dropbox"),
  "plugins/elevenlabs": tintedPlugin("elevenlabs"),
  "plugins/exa": tintedPlugin("exa"),
  "plugins/firecrawl": dashboard("firecrawl"),
  "plugins/github": dashboard("github", "github-light"),
  "plugins/gmail": dashboard("gmail"),
  "plugins/google-calendar": dashboard("google-calendar"),
  "plugins/google-cloud": dashboard("google-cloud"),
  "plugins/google-docs": dashboard("google-docs"),
  "plugins/google-drive": dashboard("google-drive"),
  "plugins/google-forms": dashboard("google-forms"),
  "plugins/google-sheets": dashboard("google-sheets"),
  "plugins/hubspot": plugin("hubspot"),
  "plugins/icloud": dashboard("icloud"),
  "plugins/icloud-mail": plugin("icloud-mail"),
  "plugins/jira": plugin("jira"),
  "plugins/linear": dashboard("linear", "linear-dark"),
  "plugins/meilisearch": dashboard("meilisearch"),
  "plugins/microsoft-excel": plugin("microsoft-excel"),
  "plugins/mysql": tintedPlugin("mysql"),
  "plugins/notion": dashboard("notion", "notion-light"),
  "plugins/openai-compatible": tintedPlugin("openai-compatible"),
  "plugins/openrouter": dashboard("open-router", "open-router-dark"),
  "plugins/outlook": dashboard("microsoft-outlook"),
  "plugins/outlook-calendar": plugin("outlook-calendar"),
  "plugins/postgresql": dashboard("postgresql"),
  "plugins/redis": dashboard("redis"),
  "plugins/resend": tintedPlugin("resend"),
  "plugins/revenuecat": plugin("revenuecat"),
  "plugins/s3": dashboard("s3"),
  "plugins/sendgrid": plugin("sendgrid"),
  "plugins/shopify": dashboard("shopify"),
  "plugins/slack": dashboard("slack"),
  "plugins/stripe": plugin("stripe"),
  "plugins/supabase": dashboard("supabase"),
  "plugins/telegram": dashboard("telegram"),
  "plugins/tinyfish": plugin("tinyfish"),
  "plugins/todoist": dashboard("todoist"),
  "plugins/twilio": plugin("twilio"),
  "plugins/typeform": tintedPlugin("typeform"),
  "plugins/vercel": dashboard("vercel", "vercel-light"),
  "plugins/whatsapp": dashboard("whatsapp"),
  "plugins/youtube": dashboard("youtube"),
  "self-hosted/docker": { src: host("docker-light.svg"), dark: host("docker-dark.svg") },
  "self-hosted/linux": { src: host("linux.svg") },
  "self-hosted/serveros": { src: host("serveros.png") },
  "self-hosted/railway": { src: host("railway-light.svg"), dark: host("railway-dark.svg") },
  "self-hosted/render": { src: host("render-light.svg"), dark: host("render-dark.svg") },
};

export const slugOf = (path: string) => path.replace(/^\/|\/$/g, "");

export const pageIconUrl = (slug: string) => `/page-icons/${slug.replaceAll("/", "-")}.svg`;
