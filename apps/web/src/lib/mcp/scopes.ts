export const mcpScopes = [
  "chainos:read",
  "chainos:write",
  "chainos:run",
  "chainos:secrets",
  "chainos:share",
] as const;

export type McpScope = (typeof mcpScopes)[number];

export const identityScopes = ["openid", "profile", "email", "offline_access"] as const;

export const mcpScopeDetails: Record<McpScope, { title: string; description: string }> = {
  "chainos:read": {
    title: "See your work",
    description:
      "Projects, workflows, runs, usage, settings, stored data, installed plugins and the names of secrets.",
  },
  "chainos:write": {
    title: "Change your work",
    description:
      "Create and edit projects and workflows, stored data and settings, move things to the trash and delete trashed things for good.",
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
  "chainos:share": {
    title: "Share workflows as public templates",
    description:
      "Create templates from published workflows, update them and their public details, turn sharing and directory listing on or off, reset share links, export template files and delete templates.",
  },
};

export function isMcpScope(value: string): value is McpScope {
  return (mcpScopes as readonly string[]).includes(value);
}
