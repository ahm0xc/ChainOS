export const mcpScopes = [
  "chainos:read",
  "chainos:write",
  "chainos:run",
  "chainos:secrets",
] as const;

export type McpScope = (typeof mcpScopes)[number];

export const identityScopes = ["openid", "profile", "email", "offline_access"] as const;

export const mcpScopeDetails: Record<McpScope, { title: string; description: string }> = {
  "chainos:read": {
    title: "See your work",
    description:
      "Projects, workflows, runs, settings, stored data, installed plugins and the names of secrets.",
  },
  "chainos:write": {
    title: "Change your work",
    description:
      "Create and edit projects and workflows, stored data and settings, and move things to the trash.",
  },
  "chainos:run": {
    title: "Run workflows",
    description: "Start and stop runs, publish workflows and turn them on or off.",
  },
  "chainos:secrets": {
    title: "Manage secrets and plugins",
    description:
      "Add, replace and delete secrets, and install, change and remove plugins. Saved values can never be read back.",
  },
};

export function isMcpScope(value: string): value is McpScope {
  return (mcpScopes as readonly string[]).includes(value);
}
