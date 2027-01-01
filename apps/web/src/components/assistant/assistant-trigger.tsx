import { StarsIcon } from "@solar-icons/react/bold/stars";
import type { ComponentProps } from "react";

import { Button } from "~/components/ui/button";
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
        <StarsIcon />
      </TooltipTrigger>
      <TooltipContent>Assistant</TooltipContent>
    </Tooltip>
  );
}
