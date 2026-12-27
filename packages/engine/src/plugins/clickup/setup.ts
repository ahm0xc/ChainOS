import type { SetupDefinition } from "../setup.ts";

export const clickupSetup: SetupDefinition = {
  steps: [
    {
      title: "Create an API token",
      body: "Click your avatar, choose **Settings**, then **Apps** in the sidebar. Under **API Token**, choose **Generate**, or **Regenerate** if one exists.",
      link: { label: "Open ClickUp", url: "https://app.clickup.com/settings/apps" },
    },
    {
      title: "Paste the token",
      body: "It starts with `pk_`. Paste it into **API token**. Everything the workflow does in ClickUp is done in your name, in every Workspace you belong to.",
    },
  ],
};
