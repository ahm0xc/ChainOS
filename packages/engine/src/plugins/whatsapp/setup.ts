import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const whatsappSetup: SetupDefinition = {
  always: scopes("whatsapp_business_messaging", "whatsapp_business_management"),
  steps: [
    {
      title: "Create a Meta app",
      body: "Sign in to **Meta for Developers** with a Facebook account and accept the developer terms if asked. Choose **My Apps** > **Create App**, pick the use case **Connect with customers through WhatsApp**, and choose or create a business portfolio for your business.",
      link: { label: "Open My Apps", url: "https://developers.facebook.com/apps/" },
    },
    {
      title: "Copy the two WhatsApp IDs",
      body: "In the app, open **WhatsApp** > **API Setup**. Meta gives you a free test number there. Copy its **Phone number ID** into **Phone number ID** and the **WhatsApp Business Account ID** into **WhatsApp Business Account ID**. A test number can only message the recipients you add on that page. To use your own number, add it there and verify it.",
    },
    {
      title: "Create a permanent access token",
      body: "In **Business settings**, open **Users** > **System users** and add one with the **Admin** role. Choose **Assign assets**, give it full control of your app and of your WhatsApp account. Then choose **Generate token**, pick your app, set the expiry to **Never**, tick the permissions below and copy the token into **Access token**. The token on the API Setup page expires within hours, so do not use that one.",
      link: {
        label: "Open system users",
        url: "https://business.facebook.com/settings/system-users",
      },
      showsPermissions: true,
    },
    {
      title: "Copy the app secret",
      body: "In the app, open **App settings** > **Basic**, choose **Show** next to **App secret** and copy it into **App secret**.",
    },
    {
      title: "Publish the app",
      body: "On the same page, add a privacy policy address, then switch the app to **Live** with **Publish**. An unpublished app only receives test events. You do not need to enter a webhook address, ChainOS registers it when you turn a workflow on.",
    },
  ],
};
