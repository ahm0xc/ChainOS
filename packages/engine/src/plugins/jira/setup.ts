import type { SetupDefinition } from "../setup.ts";

export const jiraSetup: SetupDefinition = {
  steps: [
    {
      title: "Create an API token",
      body: "Choose **Create API token**, enter a name such as `ChainOS`, pick an expiry date and create it. Use the plain **Create API token** button, because a token with scopes does not work with the address of your site.",
      link: {
        label: "Open Atlassian API tokens",
        url: "https://id.atlassian.com/manage-profile/security/api-tokens",
      },
    },
    {
      title: "Copy the token",
      body: "Atlassian shows it only once. Everything the workflow does in Jira is done in the name of this account, with the permissions it has in each project.",
    },
    {
      title: "Fill in the plugin",
      body: "Enter the address you open Jira at, such as `acme.atlassian.net`, the email address of the Atlassian account, and the token. The Jira Event trigger also needs the account to be a Jira admin.",
    },
  ],
};
