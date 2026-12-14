import { WarningCircleIcon } from "@phosphor-icons/react";
import type { RegisteredNode } from "@repo/engine/registry";
import { cn } from "cn";
import { createElement } from "react";

import { iconOf } from "#app/components/editor/node-icons";

type Logo = { src: string; tinted?: boolean };

const logos: Record<string, Logo> = {
  clerk: { src: "/plugin-icons/clerk.svg" },
  discord: { src: "/plugin-icons/discord.svg" },
  drive: { src: "/plugin-icons/drive.svg" },
  github: { src: "/plugin-icons/github.svg", tinted: true },
  gmail: { src: "/plugin-icons/gmail.svg" },
  openrouter: { src: "/plugin-icons/openrouter.svg", tinted: true },
  revenuecat: { src: "/plugin-icons/revenuecat.svg" },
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
    weight: "fill",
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
    return createElement(definition ? iconOf(definition.icon) : WarningCircleIcon, {
      weight: "fill",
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
