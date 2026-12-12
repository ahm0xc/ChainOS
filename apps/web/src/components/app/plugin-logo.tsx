import { cn } from "cn";
import { createElement } from "react";

import { iconOf } from "~/components/editor/node-icons";

const logos: Record<string, string> = {
  discord: "/plugin-icons/discord.svg",
  drive: "/plugin-icons/drive.svg",
  gmail: "/plugin-icons/gmail.svg",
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
      {logo ? (
        <img src={logo} alt="" className="size-[55%] object-contain" />
      ) : (
        createElement(iconOf(plugin?.icon ?? ""), {
          weight: "fill",
          className: "size-1/2",
        })
      )}
    </span>
  );
}
