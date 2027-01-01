import type { ComponentProps } from "react";

import { Button } from "~/components/ui/button";
import { ChainosMascot } from "~/components/ui/chainos-mascot";
import { Kbd } from "~/components/ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";

import { useAssistant } from "./assistant-provider";

export function AssistantTrigger({
  size = "icon-sm",
  className,
}: Pick<ComponentProps<typeof Button>, "size" | "className">) {
  const assistant = useAssistant();
  if (!assistant.enabled) return null;

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size={size}
            aria-label="Assistant"
            aria-expanded={assistant.open}
            className={className}
            onClick={assistant.toggle}
          />
        }
      >
        <ChainosMascot
          mood={assistant.mood}
          size={24}
          crop="head"
          animated={assistant.mood !== "idle"}
          aria-hidden
          className="pointer-events-none"
        />
      </TooltipTrigger>
      <TooltipContent>
        Assistant
        <Kbd>⌘J</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}
