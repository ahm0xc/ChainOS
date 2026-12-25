import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

const read = "Read content";
const update = "Update content";
const insert = "Insert content";
const readUsers = "Read user information including email addresses";

export const notionSetup: SetupDefinition = {
  always: scopes(read),
  nodes: {
    append_blocks: scopes(insert),
    get_blocks: scopes(read),
    get_block_markdown: scopes(read),
    get_data_source: scopes(read),
    search_data_sources: scopes(read),
    get_database: scopes(read),
    create_database_page: scopes(insert),
    get_database_page: scopes(read),
    find_database_pages: scopes(read),
    update_database_page: scopes(update),
    create_page: scopes(insert),
    archive_page: scopes(update),
    search_pages: scopes(read),
    get_page_markdown: scopes(read),
    update_page_markdown: scopes(update, insert),
    get_user: scopes(readUsers),
    get_users: scopes(readUsers),
  },
  steps: [
    {
      title: "Create an internal integration",
      body: "Choose **New integration**, enter a name such as `ChainOS`, pick the workspace and set the type to **Internal**. You need to be a workspace owner.",
      link: {
        label: "Open Notion integrations",
        url: "https://www.notion.so/profile/integrations",
      },
    },
    {
      title: "Choose its capabilities",
      body: "Open **Capabilities** and tick these. Add access to user information if a workflow looks people up by email.",
      showsPermissions: true,
    },
    {
      title: "Copy the secret",
      body: "Copy the **Internal Integration Secret**, which starts with `ntn_`.",
    },
    {
      title: "Share your pages with it",
      body: "In Notion, open each page or database the workflow uses, choose **•••**, then **Connections**, and add the integration. It cannot see anything you have not shared.",
    },
  ],
};

export const notionWebhookSetup: SetupDefinition = {
  steps: [
    {
      title: "Add this without a token",
      body: "Notion sends the token to the workflow’s address, so leave **Verification token** empty for now.",
    },
    {
      title: "Turn the workflow on",
      body: "Pick this plugin in the **Notion Event** trigger, publish the workflow and turn it on. Copy the trigger’s **Production URL**.",
    },
    {
      title: "Create the subscription",
      body: "Open your integration, go to **Webhooks** and choose **Create a subscription**. Paste the URL and choose the events.",
      link: {
        label: "Open Notion integrations",
        url: "https://www.notion.so/profile/integrations",
      },
    },
    {
      title: "Verify it",
      body: "Open the project’s **Storage** page and copy the value of `notion:verification-token`, without the quotation marks. Paste it into Notion’s **Verify** dialog, then add a second Notion webhook here with that token and pick it in the trigger. No run starts for this step.",
    },
  ],
};
