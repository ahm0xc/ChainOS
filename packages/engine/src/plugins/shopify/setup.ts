import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { scopes } from "../setup.ts";
import type { SetupDefinition, SetupPermission } from "../setup.ts";

type Config = Record<string, JsonValue> | null;

const readOrders = scopes("read_orders");

const eventScopes: Record<string, SetupPermission[]> = {
  order_created: readOrders,
  order_paid: readOrders,
  order_fulfilled: readOrders,
  order_partially_fulfilled: readOrders,
  order_cancelled: readOrders,
  order_updated: readOrders,
  refund_created: readOrders,
  checkout_started: readOrders,
  checkout_updated: readOrders,
  fulfillment_created: scopes("read_fulfillments"),
  fulfillment_updated: scopes("read_fulfillments"),
  draft_order_created: scopes("read_draft_orders"),
  customer_created: scopes("read_customers"),
  customer_updated: scopes("read_customers"),
  customer_deleted: scopes("read_customers"),
  product_created: scopes("read_products"),
  product_updated: scopes("read_products"),
  product_deleted: scopes("read_products"),
  inventory_changed: scopes("read_inventory"),
};

const resourceScopes: Record<string, SetupPermission[]> = {
  order: scopes("write_orders"),
  customer: scopes("write_customers"),
  product: scopes("write_products"),
  variant: scopes("write_products"),
  draft_order: scopes("write_draft_orders"),
};

function chosenIn(byChoice: Record<string, SetupPermission[]>, field: string, fallback: string) {
  return (config: Config) =>
    config ? (byChoice[textOf(config[field] ?? fallback)] ?? []) : Object.values(byChoice).flat();
}

export const shopifySetup: SetupDefinition = {
  nodes: {
    event: chosenIn(eventScopes, "event", "order_created"),
    get_order: readOrders,
    find_orders: readOrders,
    update_order: scopes("write_orders"),
    cancel_order: scopes("write_orders"),
    fulfill_order: scopes(
      "read_merchant_managed_fulfillment_orders",
      "write_merchant_managed_fulfillment_orders",
    ),
    create_order: scopes("write_orders", "read_products"),
    get_customer: scopes("read_customers"),
    find_customers: scopes("read_customers"),
    create_customer: scopes("write_customers"),
    update_customer: scopes("write_customers"),
    get_product: scopes("read_products"),
    find_products: scopes("read_products"),
    create_product: scopes("write_products"),
    update_product: scopes("write_products"),
    delete_product: scopes("write_products"),
    update_variant: scopes("write_products"),
    get_inventory: scopes("read_products", "read_inventory"),
    update_inventory: scopes("read_products", "write_inventory"),
    list_locations: scopes("read_locations"),
    change_tags: chosenIn(resourceScopes, "resource", "order"),
    set_metafield: chosenIn(resourceScopes, "resource", "customer"),
    create_discount_code: scopes("write_discounts"),
    graphql: [],
  },
  steps: [
    {
      title: "Create an app",
      body: "In the Shopify admin of your store, go to **Settings**, then **Apps**, and choose **Develop apps** to open the Dev Dashboard. Choose **Create app**, enter a name such as `ChainOS` and choose **Create**.",
      link: { label: "Open the Dev Dashboard", url: "https://dev.shopify.com/dashboard/" },
    },
    {
      title: "Add the scopes",
      body: "On the app’s **Versions** page, paste these into **Scopes**, then choose **Release**. **Run GraphQL** needs the scopes of whatever its query reads or changes.",
      showsPermissions: true,
    },
    {
      title: "Allow customer data",
      body: "If the workflow uses names, emails, phone numbers or addresses, open **Settings**, then **Access requests**, and request them under **Protected customer data access**.",
    },
    {
      title: "Install the app on your store",
      body: "Choose **Install app** on the **Installs** card and pick the store.",
    },
    {
      title: "Copy the credentials",
      body: "Copy the **Client ID** and **Client secret** from the app’s **Settings**, and enter the store’s `myshopify.com` address. Leave **Admin API access token** empty.",
    },
  ],
};
