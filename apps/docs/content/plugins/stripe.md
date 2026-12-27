---
title: Stripe
description: Start workflows from payments, invoices and subscriptions, and manage customers and billing.
---

The Stripe plugin starts workflows when a payment succeeds or fails, an invoice is paid, a subscription changes or a checkout completes. It also creates and updates customers, payments, invoices, subscriptions, refunds, Checkout Sessions, products and prices.

## Set up

::steps

:::step{title="Open your API keys"}
Sign in to Stripe and open [Developers, API keys](https://dashboard.stripe.com/apikeys). To try a workflow without moving real money, switch to **Test mode** or a sandbox first.
:::

:::step{title="Create a key"}
The **Secret key** works for every node. It starts with `sk_`.

For a key that can do less, choose **Create restricted key** and give it only the permissions your workflows need. The setup dialog in ChainOS lists them for the nodes you use. A restricted key starts with `rk_`.

::::danger
Stripe shows a live key only once, and the key can move money. Treat it like a password.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Stripe**. Paste the key into **API key**. Choose **Test**, then **Add plugin**. **Test** reports the account and whether the key is for test or live mode.
:::

::

A test key and a live key see different data. To use both, install the plugin twice and give each install a name.

## Trigger: Stripe Event

Starts a workflow when something happens in the Stripe account.

ChainOS adds a webhook endpoint to the account when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- a secret key, or a restricted key with write access to **Webhook Endpoints**
- a [public address](/self-hosted/public-address/) that Stripe can reach over HTTPS

| Event                                          | Runs when                                                                                         |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| **Payment succeeded**                          | A payment intent succeeds. `payment_intent.succeeded`                                             |
| **Payment failed**                             | A payment attempt fails. `payment_intent.payment_failed`                                          |
| **Checkout completed**                         | A customer finishes a Checkout Session or a payment link, including delayed payments that arrive. |
| **Invoice paid**                               | An invoice is paid, such as each renewal of a subscription. `invoice.paid`                        |
| **Invoice payment failed**                     | The payment of an invoice fails. `invoice.payment_failed`                                         |
| **Subscription created**                       | A customer is subscribed. `customer.subscription.created`                                         |
| **Subscription updated**                       | A subscription changes price, status, quantity or its end date. `customer.subscription.updated`   |
| **Subscription cancelled**                     | A subscription ends. `customer.subscription.deleted`                                              |
| **Subscription created, updated or cancelled** | Any of the three above.                                                                           |
| **Customer created**                           | A customer is added. `customer.created`                                                           |
| **Charge refunded**                            | A charge is refunded in full or in part. `charge.refunded`                                        |
| **Dispute opened**                             | A customer disputes a charge with their bank. `charge.dispute.created`                            |
| **A list of event types**                      | The [Stripe event types](https://docs.stripe.com/api/events/types) you list, or `*` for all.      |

```json
{
  "id": "evt_...",
  "event": "payment_intent.succeeded",
  "kind": "payment_intent",
  "createdAt": "2026-12-01T09:30:00.000Z",
  "livemode": false,
  "customerId": "cus_NffrFeUfNV2Hib",
  "customerEmail": "jane@example.com",
  "paymentIntent": {
    "id": "pi_...",
    "status": "succeeded",
    "amount": 1999,
    "amountReceived": 1999,
    "currency": "usd",
    "customerId": "cus_NffrFeUfNV2Hib",
    "description": "Pro plan",
    "metadata": { "orderId": "6735" }
  },
  "invoice": null,
  "subscription": null,
  "checkoutSession": null,
  "customer": null,
  "refund": null,
  "changed": [],
  "previous": null
}
```

`kind` says what the event is about, and the field of that kind is filled in: `paymentIntent`, `invoice`, `subscription`, `checkoutSession`, `customer` or `refund`. The others are `null`. `object` holds what the event is about as Stripe sent it, which is where charges, disputes and other objects keep their fields. For an update, `changed` lists the fields that changed and `previous` holds their old values. `payload` holds the full Stripe event.

Every request is checked against the signature Stripe adds, and a request older than five minutes is refused, so only the webhook endpoint ChainOS set up can start the workflow. Stripe sends an event again when it gets no answer, and ChainOS skips an event it has already seen.

::caution
Stripe does not promise the order of events. For a decision that depends on the current state, read the object again with a **Get** node instead of trusting an older event.
::

## Actions

| Node                        | What it does                                                               |
| --------------------------- | -------------------------------------------------------------------------- |
| **Create Customer**         | Adds a customer with an email address, a name and metadata.                |
| **Update Customer**         | Changes the email address, name, phone or metadata of a customer.          |
| **Get Customer**            | Reads one customer.                                                        |
| **Find Customers**          | Finds customers by email address, or with a Stripe search query.           |
| **Delete Customer**         | Deletes a customer for good and cancels their subscriptions.               |
| **Create Payment Intent**   | Starts a payment, or charges a payment method a customer saved earlier.    |
| **Get Payment Intent**      | Reads one payment.                                                         |
| **List Payment Intents**    | Lists payments for everyone or for one customer.                           |
| **Capture Payment Intent**  | Takes the money of a payment that was held.                                |
| **Cancel Payment Intent**   | Cancels a payment that has not been completed.                             |
| **Create Refund**           | Refunds a payment in full or in part.                                      |
| **Get Refund**              | Reads one refund.                                                          |
| **List Refunds**            | Lists refunds for the account or for one payment.                          |
| **Create Invoice**          | Starts a draft invoice for a customer.                                     |
| **Add Invoice Item**        | Adds a line with an amount to a draft invoice, or to the next invoice.     |
| **Finalize Invoice**        | Closes a draft invoice so it can be paid, and emails it to the customer.   |
| **Get Invoice**             | Reads one invoice.                                                         |
| **List Invoices**           | Lists invoices by customer, subscription or status.                        |
| **Void Invoice**            | Cancels a finalized invoice that has not been paid.                        |
| **Create Subscription**     | Subscribes a customer to a recurring price, with an optional trial.        |
| **Update Subscription**     | Moves a subscription to another price, or changes its quantity.            |
| **Get Subscription**        | Reads one subscription.                                                    |
| **List Subscriptions**      | Lists subscriptions by customer, price or status.                          |
| **Cancel Subscription**     | Ends a subscription right away, or when the current period ends.           |
| **Create Checkout Session** | Makes a Stripe payment page for a price and returns its link.              |
| **Get Checkout Session**    | Reads a Checkout Session together with what was bought.                    |
| **Expire Checkout Session** | Closes an open Checkout Session.                                           |
| **Create Payment Link**     | Makes a link for a price that any number of customers can pay through.     |
| **Create Product**          | Adds a product, with a price in the same step.                             |
| **List Products**           | Lists the products of the account.                                         |
| **Create Price**            | Adds a one-time or recurring price to a product.                           |
| **List Prices**             | Lists prices for the account or for one product.                           |
| **Get Balance**             | Reads what the account has available and pending.                          |
| **API Request**             | Calls any endpoint of the Stripe API, for anything the nodes do not cover. |

## Amounts and IDs

Amounts are whole numbers in the smallest unit of the currency. `1999` with `usd` is 19.99 USD, and `500` with `jpy` is 500 yen, because the yen has no smaller unit. Both the fields you fill in and the values the nodes return work this way.

The nodes take the IDs Stripe shows in the Dashboard and in events.

| Field                | Looks like                             |
| -------------------- | -------------------------------------- |
| **Customer**         | `cus_NffrFeUfNV2Hib`                   |
| **Payment intent**   | `pi_3MtwBwLkdIwHu7ix28a3tqPa`          |
| **Invoice**          | `in_1MtHbELkdIwHu7ixl4OzzPMv`          |
| **Subscription**     | `sub_1MowQVLkdIwHu7ixeRlqHVzs`         |
| **Price**            | `price_1MoBy5LkdIwHu7ixZhnattbh`       |
| **Product**          | `prod_NWjs8kKbJWmuuc`                  |
| **Checkout Session** | `cs_test_...` or `cs_live_...`         |
| **Payment**          | A payment intent, or a charge `ch_...` |

Times are returned as ISO 8601 strings, such as `2026-12-01T09:30:00.000Z`.

## Send an invoice

An invoice takes three nodes:

1. **Create Invoice** starts an empty draft for the customer.
2. **Add Invoice Item** adds a line. Put `{{ new_invoice.id }}` in **Invoice**. Use one node for each line.
3. **Finalize Invoice** closes the draft and emails it. The result holds `hostedInvoiceUrl`, the page where the customer pays.

## Good to know

- **Update** nodes change only the fields you fill in. **Metadata** is merged, so names you leave out keep their values.
- **More parameters (JSON)** takes any other parameter of the [Stripe API](https://docs.stripe.com/api) for that request, such as `{ "payment_method_types": ["card"] }`. It wins over the fields when both set the same parameter.
- List nodes return `count`, `hasMore` and `items`, newest first. **Most results** is 50 by default and 1000 at most.
- **Find Customers** matches the whole email address, and capital letters matter. **Search query** takes the [Stripe search language](https://docs.stripe.com/search), such as `name~"jane"`. A new customer can take a minute to show up in a search.
- **Create Customer** does not check for an existing customer with the same email address. Use **Find Customers** first.
- **Create Payment Intent** with **Charge now** charges a saved payment method while the customer is away. The node fails when the card is declined or the bank wants the customer to confirm.
- The line items of a Checkout Session are not part of the event. Use **Get Checkout Session** with `{{ trigger.checkoutSession.id }}` to read what was bought.
- **Reference** in **Create Checkout Session** comes back as `clientReferenceId` in the **Checkout completed** event, which is the simplest way to find your own order again.
- **Update Subscription** changes the price or quantity of a subscription with one price. For a subscription with several, pass `items` in **More parameters (JSON)**.
- **Delete Customer**, **Create Refund**, **Void Invoice** and ending a subscription right away cannot be undone.
- Every request that creates or changes something carries an idempotency key, so a request that is sent again after a network failure does not charge twice.
- When Stripe limits the rate of requests, the node waits and tries again, and fails if the limit holds.
- After replacing the API key, turn workflows with the trigger off and on again.
