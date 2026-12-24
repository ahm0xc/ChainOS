import { read, write } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const revenuecatSetup: SetupDefinition = {
  always: read("customer_information:customers"),
  nodes: {
    event: write("project_configuration:integrations"),
    get_customer: read("customer_information:customers"),
    list_customers: read("customer_information:customers"),
    check_entitlement: read("customer_information:customers"),
    set_attributes: write("customer_information:customers"),
    list_subscriptions: read("customer_information:subscriptions"),
    list_purchases: read("customer_information:purchases"),
    grant_entitlement: write("customer_information:customers"),
    revoke_entitlement: write("customer_information:customers"),
    list_entitlements: read("project_configuration:entitlements"),
    list_offerings: read("project_configuration:offerings"),
    list_products: read("project_configuration:products"),
    get_overview_metrics: read("charts_metrics:overview"),
    get_revenue: read("charts_metrics:overview"),
  },
  steps: [
    {
      title: "Create a secret key",
      body: "Open your project, then **Project settings**, then **API keys**. Choose **+ New secret API key**, enter a name such as `ChainOS` and choose **API version 2**. A version 1 key does not work.",
      link: { label: "Open RevenueCat", url: "https://app.revenuecat.com" },
    },
    {
      title: "Set its permissions",
      body: "Give the key these permissions and leave the rest off. **Test** needs permission to read customers.",
      showsPermissions: true,
    },
    {
      title: "Copy the key and the project ID",
      body: "The key starts with `sk_`. The project ID is in the address bar: in `app.revenuecat.com/projects/proj1ab2c3d4` it is `proj1ab2c3d4`.",
    },
  ],
};
