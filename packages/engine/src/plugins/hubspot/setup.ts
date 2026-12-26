import { scopes } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const hubspotScopes = [
  "oauth",
  "crm.objects.contacts.read",
  "crm.objects.contacts.write",
  "crm.objects.companies.read",
  "crm.objects.companies.write",
  "crm.objects.deals.read",
  "crm.objects.deals.write",
  "crm.objects.tickets.read",
  "crm.objects.tickets.write",
  "crm.objects.owners.read",
];

export const hubspotSetup: SetupDefinition = {
  always: scopes(...hubspotScopes),
  steps: [
    {
      title: "Create a HubSpot app",
      body: "Create an app with HubSpot's CLI by running `hs project create`, and set `auth.type` to `oauth` and `distribution` to `private` in its `app-hsmeta.json`. A legacy public app you already have works too.",
      link: {
        label: "Open HubSpot's guide to creating an app",
        url: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/create-an-app",
      },
    },
    {
      title: "Add the scopes",
      body: "List exactly these under `requiredScopes`. HubSpot refuses to connect when the app and ChainOS ask for different scopes.",
      showsPermissions: true,
    },
    {
      title: "Add the redirect URL",
      body: "Add the **Redirect URI** that ChainOS shows to `redirectUrls`, then run `hs project upload`.",
    },
    {
      title: "Connect",
      body: "In HubSpot, open the app and copy the **Client ID** and **Client secret** from its **Auth** tab. Paste them and choose **Connect with HubSpot**.",
    },
  ],
};
