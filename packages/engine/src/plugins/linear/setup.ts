import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const linearSetup: SetupDefinition = {
  always: scopes("Read"),
  nodes: {
    event: scopes("Admin"),
    create_issue: scopes("Write"),
    update_issue: scopes("Write"),
    get_issue: scopes("Read"),
    list_issues: scopes("Read"),
    archive_issue: scopes("Write"),
    add_comment: scopes("Write"),
    list_comments: scopes("Read"),
    add_link: scopes("Write"),
    list_projects: scopes("Read"),
    create_project_update: scopes("Write"),
    list_teams: scopes("Read"),
    list_users: scopes("Read"),
    list_labels: scopes("Read"),
    graphql: scopes("Read", "Write"),
  },
  steps: [
    {
      title: "Create a personal API key",
      body: "Under **Personal API keys**, choose **New API key** and enter a name such as `ChainOS`.",
      link: {
        label: "Open Linear security settings",
        url: "https://linear.app/settings/account/security",
      },
    },
    {
      title: "Limit what it can do",
      body: "**Full access** works for everything. To limit the key, choose only these permissions. You can also limit it to some teams.",
      showsPermissions: true,
    },
    {
      title: "Copy the key",
      body: "It starts with `lin_api_` and Linear shows it only once. Everything the workflow does in Linear is done in your name.",
    },
  ],
};
