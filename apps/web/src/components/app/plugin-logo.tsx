import { cn } from "cn";
import { createElement } from "react";

import { iconOf } from "~/components/editor/node-icons";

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

export function PluginLogo({
  plugin,
  className,
}: {
  plugin: { id: string; icon: string } | null;
  className?: string;
}) {
  const logo = plugin ? logos[plugin.id] : undefined;
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-[8px] border-[0.5px] border-edge-tile bg-surface-tile text-fg-secondary shadow-tile",
        className,
      )}
    >
      {logo?.tinted ? (
        <span
          aria-hidden
          className="bg-fg-primary size-[55%]"
          style={{
            mask: `url(${logo.src}) center / contain no-repeat`,
            WebkitMask: `url(${logo.src}) center / contain no-repeat`,
          }}
        />
      ) : logo ? (
        <img src={logo.src} alt="" className="size-[55%] object-contain" />
      ) : (
        createElement(iconOf(plugin?.icon ?? ""), {
          weight: "fill",
          className: "size-1/2",
        })
      )}
    </span>
  );
}
