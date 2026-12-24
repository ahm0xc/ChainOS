import type { SetupDefinition } from "../setup.ts";

export const microsoftSetup: SetupDefinition = {
  steps: [
    {
      title: "Register an app",
      body: "Microsoft plugins sign in through an app you own. It is free, and one app works for both Outlook and Outlook Calendar. If you already added one of them, choose **Import from** next to **Client ID** and skip to the last step. Otherwise go to **Entra ID**, then **App registrations**, and choose **New registration**.",
      link: { label: "Open Microsoft Entra", url: "https://entra.microsoft.com" },
    },
    {
      title: "Choose who can sign in",
      body: "Enter a name such as `ChainOS`. Under **Supported account types**, choose **Accounts in any organizational directory and personal Microsoft accounts**.",
    },
    {
      title: "Add the redirect URI",
      body: "Under **Redirect URI**, choose the platform **Web** and paste the **Redirect URI** that ChainOS shows when you add the plugin. Then choose **Register**.",
    },
    {
      title: "Copy the client ID and secret",
      body: "Copy **Application (client) ID** from the **Overview** page. Then open **Certificates & secrets**, choose **New client secret** and copy its **Value**. Microsoft shows it only once, and the **Secret ID** next to it does not work.",
    },
    {
      title: "Connect",
      body: "Paste both and choose **Connect with Microsoft**. The permissions are requested when you sign in. A work account may need an administrator to approve the app.",
    },
  ],
};
