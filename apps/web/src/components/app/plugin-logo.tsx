import type { RegisteredNode } from "@repo/engine/registry";
import { DangerCircleIcon as DangerCircleBoldIcon } from "@solar-icons/react/bold/danger-circle";
import { cn } from "cn";
import { createElement } from "react";

import { iconOf } from "~/components/editor/node-icons";

type Logo = { src: string; tinted?: boolean };

const logos: Record<string, Logo> = {
  ai_agent: { src: "/plugin-icons/ai-agent.svg", tinted: true },
  airtable: { src: "/plugin-icons/airtable.svg" },
  calendar: { src: "/plugin-icons/calendar.svg" },
  calendly: { src: "/plugin-icons/calendly.svg" },
  clerk: { src: "/plugin-icons/clerk.svg" },
  clickup: { src: "/plugin-icons/clickup.svg" },
  discord: { src: "/plugin-icons/discord.svg" },
  docs: { src: "/plugin-icons/docs.svg" },
  drive: { src: "/plugin-icons/drive.svg" },
  dropbox: { src: "/plugin-icons/dropbox.svg" },
  elevenlabs: { src: "/plugin-icons/elevenlabs.svg", tinted: true },
  exa: { src: "/plugin-icons/exa.svg", tinted: true },
  firecrawl: { src: "/plugin-icons/firecrawl.svg" },
  forms: { src: "/plugin-icons/forms.svg" },
  github: { src: "/plugin-icons/github.svg", tinted: true },
  gmail: { src: "/plugin-icons/gmail.svg" },
  hubspot: { src: "/plugin-icons/hubspot.svg" },
  icloud: { src: "/plugin-icons/icloud.svg" },
  "icloud-mail": { src: "/plugin-icons/icloud-mail.svg" },
  jira: { src: "/plugin-icons/jira.svg" },
  linear: { src: "/plugin-icons/linear.svg", tinted: true },
  meilisearch: { src: "/plugin-icons/meilisearch.svg" },
  "microsoft-excel": { src: "/plugin-icons/microsoft-excel.svg" },
  mysql: { src: "/plugin-icons/mysql.svg", tinted: true },
  notion: { src: "/plugin-icons/notion.svg" },
  "openai-compatible": { src: "/plugin-icons/openai-compatible.svg", tinted: true },
  openrouter: { src: "/plugin-icons/openrouter.svg", tinted: true },
  outlook: { src: "/plugin-icons/outlook.svg" },
  "outlook-calendar": { src: "/plugin-icons/outlook-calendar.svg" },
  postgres: { src: "/plugin-icons/postgres.svg", tinted: true },
  redis: { src: "/plugin-icons/redis.svg" },
  resend: { src: "/plugin-icons/resend.svg", tinted: true },
  revenuecat: { src: "/plugin-icons/revenuecat.svg" },
  s3: { src: "/plugin-icons/s3.svg" },
  sendgrid: { src: "/plugin-icons/sendgrid.svg" },
  sheets: { src: "/plugin-icons/sheets.svg" },
  shopify: { src: "/plugin-icons/shopify.svg" },
  slack: { src: "/plugin-icons/slack.svg" },
  stripe: { src: "/plugin-icons/stripe.svg" },
  supabase: { src: "/plugin-icons/supabase.svg" },
  telegram: { src: "/plugin-icons/telegram.svg" },
  tinyfish: { src: "/plugin-icons/tinyfish.svg" },
  todoist: { src: "/plugin-icons/todoist.svg" },
  twilio: { src: "/plugin-icons/twilio.svg" },
  typeform: { src: "/plugin-icons/typeform.svg", tinted: true },
  vercel: { src: "/plugin-icons/vercel.svg", tinted: true },
  whatsapp: { src: "/plugin-icons/whatsapp.svg" },
  youtube: { src: "/plugin-icons/youtube.svg" },
};

export function PluginGlyph({
  plugin,
  className,
}: {
  plugin: { id: string; icon: string } | null;
  className: string;
}) {
  const logo = plugin ? logos[plugin.id] : undefined;
  if (logo?.tinted) {
    return (
      <span
        aria-hidden
        className={cn("bg-fg-primary shrink-0", className)}
        style={{
          mask: `url(${logo.src}) center / contain no-repeat`,
          WebkitMask: `url(${logo.src}) center / contain no-repeat`,
        }}
      />
    );
  }
  if (logo) {
    return <img src={logo.src} alt="" className={cn("shrink-0 object-contain", className)} />;
  }
  return createElement(iconOf(plugin?.icon ?? ""), {
    className: cn("shrink-0", className),
  });
}

export function NodeGlyph({
  definition,
  className,
}: {
  definition: RegisteredNode | null;
  className: string;
}) {
  if (!definition || definition.plugin.isCore) {
    return createElement(definition ? iconOf(definition.icon) : DangerCircleBoldIcon, {
      className: cn("shrink-0", className),
    });
  }
  return <PluginGlyph plugin={definition.plugin} className={className} />;
}

export function PluginLogo({
  plugin,
  className,
}: {
  plugin: { id: string; icon: string } | null;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-[8px] border-[0.5px] border-edge-tile bg-surface-tile text-fg-secondary shadow-tile",
        className,
      )}
    >
      <PluginGlyph plugin={plugin} className="size-[55%]" />
    </span>
  );
}
