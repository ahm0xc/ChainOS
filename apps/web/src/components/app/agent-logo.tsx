import { PlugIcon as PlugBoldIcon } from "@solar-icons/react/bold/plug";
import { cn } from "cn";

const tinted: Record<string, string> = {
  cursor: "/agent-icons/cursor.svg",
};

export function AgentLogo({ agent, className }: { agent: string; className?: string }) {
  const mask = tinted[agent];
  if (mask) {
    return (
      <span
        aria-hidden
        className={cn("bg-fg-primary shrink-0", className)}
        style={{
          mask: `url(${mask}) center / contain no-repeat`,
          WebkitMask: `url(${mask}) center / contain no-repeat`,
        }}
      />
    );
  }
  if (agent === "claude-code" || agent === "codex") {
    return (
      <img
        src={`/agent-icons/${agent === "codex" ? "codex" : "claude-ai"}.svg`}
        alt=""
        className={cn("shrink-0 object-contain", className)}
      />
    );
  }
  if (agent === "opencode") {
    return (
      <>
        <img
          src="/agent-icons/opencode-light.svg"
          alt=""
          className={cn("shrink-0 object-contain dark:hidden", className)}
        />
        <img
          src="/agent-icons/opencode-dark.svg"
          alt=""
          className={cn("hidden shrink-0 object-contain dark:block", className)}
        />
      </>
    );
  }
  return <PlugBoldIcon className={cn("shrink-0", className)} />;
}
