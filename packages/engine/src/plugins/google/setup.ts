import type { SetupDefinition } from "../setup.ts";

export function googleSetup(api: { name: string; id: string }): SetupDefinition {
  return {
    steps: [
      {
        title: "Pick a Google Cloud project",
        body: "Google plugins sign in through an app you own. It is free, and one app works for every Google plugin. If you already added one, choose **Import from** next to **Client ID**, then only do the next step.",
        link: {
          label: "Create a project",
          url: "https://console.cloud.google.com/projectcreate",
        },
      },
      {
        title: `Turn on the ${api.name}`,
        body: "Check that your project is selected at the top of the page, then choose **Enable**.",
        link: {
          label: `Open the ${api.name}`,
          url: `https://console.cloud.google.com/apis/library/${api.id}`,
        },
      },
      {
        title: "Describe your app",
        body: "Choose **Get started**, enter an app name and your email, and choose **External** as the audience. You do not need a logo, domains or scopes.",
        link: {
          label: "Open Branding",
          url: "https://console.cloud.google.com/auth/branding",
        },
      },
      {
        title: "Allow your account",
        body: "Under **Test users**, add the Google account you want to connect. While the app is in **Testing**, Google ends the connection after 7 days. Choose **Publish app** on the same page to avoid that.",
        link: {
          label: "Open Audience",
          url: "https://console.cloud.google.com/auth/audience",
        },
      },
      {
        title: "Create the OAuth client",
        body: "Choose **Create client** and set the type to **Web application**. Under **Authorized redirect URIs**, add the **Redirect URI** that ChainOS shows when you add the plugin.",
        link: {
          label: "Open Clients",
          url: "https://console.cloud.google.com/auth/clients",
        },
      },
      {
        title: "Connect",
        body: "Paste the **Client ID** and **Client secret** and choose **Connect with Google**. If Google says it hasn’t verified the app, choose **Advanced**, then continue. It is your own app, so this is expected.",
      },
    ],
  };
}
