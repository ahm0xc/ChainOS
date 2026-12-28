import type { SetupDefinition } from "../setup.ts";

export const twilioSetup: SetupDefinition = {
  steps: [
    {
      title: "Copy your Account SID and Auth Token",
      body: "On the Console home page, under **Account Info**, copy the **Account SID** and the **Auth Token**. The token can spend the account's balance, so treat it like a password.",
      link: { label: "Open the Twilio Console", url: "https://console.twilio.com/" },
    },
    {
      title: "Paste them",
      body: "Paste both here. Twilio signs the requests it sends to triggers with the **Auth Token**, so triggers need it.",
    },
    {
      title: "Use an API key if you prefer",
      body: "To send with a key you can revoke on its own, create a **Standard** key, then paste its **SID** and **Secret** as well. Actions then use the key.",
      link: {
        label: "Open API keys",
        url: "https://console.twilio.com/us1/account/keys-credentials/api-keys",
      },
    },
  ],
};
