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
  "general/plugins/airtable": dashboard("airtable"),
  "general/plugins/calendly": plugin("calendly"),
  "general/plugins/clerk": plugin("clerk"),
  "general/plugins/discord": dashboard("discord"),
  "general/plugins/dropbox": dashboard("dropbox"),
  "general/plugins/elevenlabs": tintedPlugin("elevenlabs"),
  "general/plugins/exa": tintedPlugin("exa"),
  "general/plugins/firecrawl": dashboard("firecrawl"),
  "general/plugins/github": dashboard("github", "github-light"),
  "general/plugins/gmail": dashboard("gmail"),
  "general/plugins/google-calendar": dashboard("google-calendar"),
  "general/plugins/google-cloud": dashboard("google-cloud"),
  "general/plugins/google-drive": dashboard("google-drive"),
  "general/plugins/google-forms": dashboard("google-forms"),
  "general/plugins/google-sheets": dashboard("google-sheets"),
  "general/plugins/icloud": dashboard("icloud"),
  "general/plugins/icloud-mail": plugin("icloud-mail"),
  "general/plugins/linear": dashboard("linear", "linear-dark"),
  "general/plugins/meilisearch": dashboard("meilisearch"),
  "general/plugins/notion": dashboard("notion", "notion-light"),
  "general/plugins/openai-compatible": tintedPlugin("openai-compatible"),
  "general/plugins/openrouter": dashboard("open-router", "open-router-dark"),
  "general/plugins/outlook": dashboard("microsoft-outlook"),
  "general/plugins/outlook-calendar": plugin("outlook-calendar"),
  "general/plugins/postgresql": dashboard("postgresql"),
  "general/plugins/redis": dashboard("redis"),
  "general/plugins/revenuecat": plugin("revenuecat"),
  "general/plugins/s3": dashboard("s3"),
  "general/plugins/shopify": dashboard("shopify"),
  "general/plugins/slack": dashboard("slack"),
  "general/plugins/supabase": dashboard("supabase"),
  "general/plugins/telegram": dashboard("telegram"),
  "general/plugins/tinyfish": plugin("tinyfish"),
  "general/plugins/todoist": dashboard("todoist"),
  "general/plugins/typeform": tintedPlugin("typeform"),
  "general/plugins/vercel": dashboard("vercel", "vercel-light"),
  "general/plugins/whatsapp": dashboard("whatsapp"),
  "general/plugins/youtube": dashboard("youtube"),
  "self-hosted/docker": { src: host("docker-light.svg"), dark: host("docker-dark.svg") },
  "self-hosted/linux": { src: host("linux.svg") },
  "self-hosted/serveros": { src: host("serveros.png") },
  "self-hosted/railway": { src: host("railway-light.svg"), dark: host("railway-dark.svg") },
  "self-hosted/render": { src: host("render-light.svg"), dark: host("render-dark.svg") },
};

export const slugOf = (path: string) => path.replace(/^\/|\/$/g, "");

export const pageIconUrl = (slug: string) => `/page-icons/${slug.replaceAll("/", "-")}.svg`;
