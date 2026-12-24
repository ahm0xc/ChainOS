import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const dropboxSetup: SetupDefinition = {
  always: scopes(
    "account_info.read",
    "files.metadata.read",
    "files.content.read",
    "files.content.write",
    "sharing.read",
    "sharing.write",
  ),
  steps: [
    {
      title: "Create a Dropbox app",
      body: "Choose **Create app**, then **Scoped access**, then **Full Dropbox**. Enter a name such as `ChainOS` and choose **Create app**.",
      link: {
        label: "Open the App Console",
        url: "https://www.dropbox.com/developers/apps",
      },
    },
    {
      title: "Turn on the permissions",
      body: "Open the **Permissions** tab, tick these and choose **Submit**. Do this before you connect, because Dropbox only counts what was ticked at that moment.",
      showsPermissions: true,
    },
    {
      title: "Add the redirect URI",
      body: "On the **Settings** tab, under **OAuth 2**, paste the **Redirect URI** that ChainOS shows when you add the plugin and choose **Add**.",
    },
    {
      title: "Connect",
      body: "Copy the **App key** and **App secret** from the **Settings** tab, paste them and choose **Connect with Dropbox**.",
    },
  ],
};
