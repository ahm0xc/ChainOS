---
title: RevenueCat
description: Look up customers and subscriptions, grant access and react to purchases.
---

The RevenueCat plugin reads customers, subscriptions and revenue, grants access, and starts workflows from purchase events.

## Install

| Install                | Field              | Where to find it                                                                |
| ---------------------- | ------------------ | ------------------------------------------------------------------------------- |
| **RevenueCat project** | **Secret API key** | A V2 secret key from the project's settings, under API keys. Starts with `sk_`. |
|                        | **Project ID**     | In the address of the project's settings page. Starts with `proj`.              |

The key needs the permissions of the nodes you use. They are listed with each node below.

## Trigger: RevenueCat Event

Starts a workflow when RevenueCat reports a purchase event.

ChainOS adds the webhook to your RevenueCat project when you turn the workflow on, and removes it when you turn the workflow off. This needs:

- a RevenueCat Pro plan
- the `project_configuration:integrations:read_write` permission on the key
- a [public address](/docs/self-hosted/public-address/) that RevenueCat can reach

| Field           | Options                                                                                                           |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Events**      | Every event, New purchases and renewals, Cancellations and expirations, Billing issues, or a list of event types. |
| **Environment** | Production and sandbox, Production only, or Sandbox only.                                                         |
| **App ID**      | Optional. Limits the trigger to one app.                                                                          |

```json
{
  "type": "INITIAL_PURCHASE",
  "id": "...",
  "environment": "PRODUCTION",
  "appUserId": "user_123",
  "productId": "pro_monthly",
  "entitlementIds": ["pro"],
  "price": 9.99,
  "currency": "USD",
  "expiresAt": "..."
}
```

RevenueCat can deliver an event twice. Use `id` to skip repeats.

## Actions

| Node                           | What it does                                                | Permission                                  |
| ------------------------------ | ----------------------------------------------------------- | ------------------------------------------- |
| **Get Customer**               | Reads a customer and their active entitlements.             | `customer_information:customers:read`       |
| **List Customers**             | Searches by email, app user id or transaction.              | `customer_information:customers:read`       |
| **Check Entitlement**          | Tells you whether a customer has access.                    | `customer_information:customers:read`       |
| **Set Customer Attributes**    | Sets up to 50 attributes. An empty value removes one.       | `customer_information:customers:read_write` |
| **List Subscriptions**         | Lists a customer's subscriptions.                           | `customer_information:subscriptions:read`   |
| **List Purchases**             | Lists a customer's one-time purchases.                      | `customer_information:purchases:read`       |
| **Grant Entitlement**          | Gives free access for a number of days or until a date.     | `customer_information:customers:read_write` |
| **Revoke Granted Entitlement** | Ends access that was granted, not access that was paid for. | `customer_information:customers:read_write` |
| **List Entitlements**          | Lists the project's entitlements.                           | `project_configuration:entitlements:read`   |
| **List Offerings**             | Lists offerings.                                            | `project_configuration:offerings:read`      |
| **List Products**              | Lists products.                                             | `project_configuration:products:read`       |
| **Get Overview Metrics**       | Reads MRR, active trials and other headline numbers.        | `charts_metrics:overview:read`              |
| **Get Revenue**                | Totals revenue between two dates.                           | `charts_metrics:overview:read`              |

**Check Entitlement** returns:

```json
{ "hasAccess": true, "expiresAt": "..." }
```

## Good to know

- List nodes return `count`, `hasMore` and `items`. **Most results** is 100 by default and 1000 at most.
- **Entitlement ID** means the entitlement's id, not its lookup key. **List Entitlements** shows both.
- **Grant Entitlement** can give up to 3650 days.
- RevenueCat allows 25 metrics requests a minute.
- There are no nodes for refunds or for cancelling a subscription.
