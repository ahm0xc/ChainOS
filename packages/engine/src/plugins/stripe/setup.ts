import { read, write } from "../setup.ts";
import type { SetupDefinition } from "../setup.ts";

export const stripeSetup: SetupDefinition = {
  nodes: {
    event: write("Webhook Endpoints"),
    create_customer: write("Customers"),
    update_customer: write("Customers"),
    get_customer: read("Customers"),
    find_customers: read("Customers"),
    delete_customer: write("Customers"),
    create_payment_intent: write("PaymentIntents"),
    get_payment_intent: read("PaymentIntents"),
    list_payment_intents: read("PaymentIntents"),
    capture_payment_intent: write("PaymentIntents"),
    cancel_payment_intent: write("PaymentIntents"),
    create_refund: write("Charges and Refunds"),
    get_refund: read("Charges and Refunds"),
    list_refunds: read("Charges and Refunds"),
    create_invoice: write("Invoices"),
    add_invoice_item: write("Invoices"),
    finalize_invoice: write("Invoices"),
    get_invoice: read("Invoices"),
    list_invoices: read("Invoices"),
    void_invoice: write("Invoices"),
    create_subscription: write("Subscriptions"),
    update_subscription: write("Subscriptions"),
    get_subscription: read("Subscriptions"),
    list_subscriptions: read("Subscriptions"),
    cancel_subscription: write("Subscriptions"),
    create_checkout_session: write("Checkout Sessions"),
    get_checkout_session: read("Checkout Sessions"),
    expire_checkout_session: write("Checkout Sessions"),
    create_payment_link: write("Payment Links"),
    create_product: write("Products"),
    list_products: read("Products"),
    create_price: write("Prices"),
    list_prices: read("Prices"),
    get_balance: read("Balance"),
    api_request: [],
  },
  steps: (permissions) => [
    {
      title: "Open your API keys",
      body: "Sign in to Stripe and open **Developers**, **API keys**. Turn on **Test mode** first if you want to try the workflow without moving real money.",
      link: { label: "Open Stripe API keys", url: "https://dashboard.stripe.com/apikeys" },
    },
    {
      title: "Create a key",
      body:
        permissions.length > 0
          ? "The **Secret key** works for everything. For a key that can do less, choose **Create restricted key** and give it only these permissions."
          : "Copy the **Secret key**, or choose **Create restricted key** and give it only the permissions your workflows need.",
      showsPermissions: permissions.length > 0,
    },
    {
      title: "Paste the key",
      body: "Paste it into **API key**. It starts with `sk_` or `rk_`. A key with `_test_` in it works on test data only.",
    },
  ],
};
