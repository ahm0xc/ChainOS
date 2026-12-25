---
title: Shopify
description: Start workflows from orders and other store events, and manage orders, customers, products and inventory.
---

The Shopify plugin starts workflows when something happens in your store, such as a new order, and reads and changes orders, customers, products, stock and discounts.

## Set up

You connect a store through an app that you create for it in the Shopify Dev Dashboard. It takes a few minutes and you do it once for each store.

::steps

:::step{title="Open the Dev Dashboard"}
In the Shopify admin, go to **Settings**, then **Apps**, and choose **Develop apps**. This opens the [Dev Dashboard](https://dev.shopify.com/dashboard/). You need to be the store owner or have the **App developer** role.

::::note
Open the Dev Dashboard from the store you want to connect. The app and the store have to be in the same Shopify organization.
::::

:::

:::step{title="Create an app"}
On **Apps**, choose **Create app**. Under **Start from Dev Dashboard**, enter a name such as `ChainOS` and choose **Create**.
:::

:::step{title="Choose the scopes"}
On the **Versions** page of the app, find **Scopes** in the access section and enter the scopes the nodes you use need. Each node lists its scope below. To use everything, paste this:

```text
read_orders, write_orders, read_customers, write_customers, read_products, write_products, read_inventory, write_inventory, read_locations, read_fulfillments, read_merchant_managed_fulfillment_orders, write_merchant_managed_fulfillment_orders, write_discounts
```

Leave **App URL** as it is and leave the redirect URLs empty. Then choose **Release**.
:::

:::step{title="Allow customer data"}
Shopify keeps names, addresses, email addresses and phone numbers back until the app asks for them. In the app, open **Settings**, then **Access requests**, and choose **Manage** next to **Protected customer data access**. Select the customer data, then select **Name**, **Address**, **Email** and **Phone**, and choose **Request access**. Shopify grants it right away for an app on your own store.

Skip this step if it already says **Included by default**.
:::

:::step{title="Install the app on your store"}
Open the app, choose **Install app** on the **Installs** card, select your store and choose **Install**.
:::

:::step{title="Copy the credentials"}
In the app, open **Settings** and copy the **Client ID** and the **Client secret**.

::::danger
Keep the client secret private. Anyone with it can read and change your store.
::::

:::

:::step{title="Add it in ChainOS"}
In ChainOS, open your project, go to the **Plugins** tab and choose the **+** on **Shopify**. Enter your **Store address**, such as `my-store.myshopify.com`, and paste the **Client ID** and the **Client secret**. Leave **Admin API access token** empty.

Choose **Test**. It names the store and lists the scopes the app has, so you can see at once if one is missing. Then choose **Add plugin**.
:::

::

To add a scope later, enter it on a new version of the app, choose **Release**, and approve the change in the Shopify admin of the store. Nothing changes in ChainOS.

### Apps made in the store admin

Before 2026, apps were made inside the store admin and came with an **Admin API access token**. Such an app still works. Enter its token in **Admin API access token**, its **API key** in **Client ID** and its **API secret key** in **Client secret**. Shopify no longer lets you create apps this way.

## Trigger: Shopify Event

Starts a workflow when something happens in the store.

ChainOS adds the webhook to the store when you turn the workflow on, and removes it when you turn the workflow off. There is nothing to set up in Shopify. This needs:

- the scope of the event, as listed below
- a [public address](/self-hosted/public-address/) that Shopify can reach over HTTPS

| Field         | Options                                                                                                                  |
| ------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Event**     | One of the events below, or **Another webhook topic**.                                                                   |
| **Topic**     | With **Another webhook topic**, any [topic Shopify has](https://shopify.dev/docs/api/webhooks), such as `orders/edited`. |
| **Only when** | Optional. A filter the event has to match, such as `total_price:>=100`. Shopify checks it before it sends anything.      |

| Event                                                                                         | Scope               |
| --------------------------------------------------------------------------------------------- | ------------------- |
| Order created, paid, fulfilled, partially fulfilled, cancelled or updated, and Refund created | `read_orders`       |
| Checkout started or updated                                                                   | `read_orders`       |
| Fulfillment created or updated                                                                | `read_fulfillments` |
| Draft order created                                                                           | `read_draft_orders` |
| Customer created, updated or deleted                                                          | `read_customers`    |
| Product created, updated or deleted                                                           | `read_products`     |
| Inventory level changed                                                                       | `read_inventory`    |

```json
{
  "topic": "orders/create",
  "webhookId": "354ce77e-62d8-37ec-b73d-e5d0535cc45d",
  "eventId": "98880550-7158-44d4-b7cd-2c97c8a091b5",
  "shop": "my-store.myshopify.com",
  "triggeredAt": "2026-11-26T12:34:56Z",
  "id": "5871342649412",
  "gid": "gid://shopify/Order/5871342649412",
  "data": {
    "name": "#1001",
    "email": "jane.doe@example.com",
    "totalPrice": "62.50",
    "currency": "USD",
    "financialStatus": "paid",
    "lineItems": [
      { "title": "Blue Cotton Shirt", "quantity": 2, "price": "29.50", "sku": "SHIRT-BLU-M" }
    ]
  }
}
```

`data` is what Shopify sent, with its names in camel case. `payload` holds the same content untouched. Shopify sends amounts as text here and tags as one text separated by commas.

`id` is the ID of the order, customer or product the event is about. Every Shopify node accepts it, so **Get Order** with `{{ trigger.id }}` reads the order in the same form as the other nodes return it, with amounts as numbers.

Every request is checked against the client secret and has to name the store in **Store address**, so only your store can start the workflow. Shopify can deliver an event twice. Use `webhookId` to skip repeats.

## Actions

### Orders

| Node              | What it does                                                        | Scope                                                                                      |
| ----------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| **Get Order**     | Reads one order by its number or ID.                                | `read_orders`                                                                              |
| **Find Orders**   | Lists orders, filtered by payment, shipping, customer, tag or date. | `read_orders`                                                                              |
| **Update Order**  | Changes the note, the email address or the tags.                    | `write_orders`                                                                             |
| **Cancel Order**  | Cancels an order, with or without a refund and restocking.          | `write_orders`                                                                             |
| **Fulfill Order** | Marks everything that is waiting to ship as shipped, with tracking. | `read_merchant_managed_fulfillment_orders` and `write_merchant_managed_fulfillment_orders` |
| **Create Order**  | Adds an order for products in the store, for a sale made elsewhere. | `write_orders` and `read_products`                                                         |

An order looks like this:

```json
{
  "id": "5871342649412",
  "gid": "gid://shopify/Order/5871342649412",
  "name": "#1001",
  "email": "jane.doe@example.com",
  "financialStatus": "paid",
  "fulfillmentStatus": "unfulfilled",
  "currency": "USD",
  "total": 62.5,
  "subtotal": 53.1,
  "tax": 4.4,
  "shipping": 5,
  "discounts": 5.9,
  "tags": ["vip"],
  "customer": { "id": "7205928108228", "email": "jane.doe@example.com", "name": "Jane Doe" },
  "shippingAddress": { "address1": "150 Elgin Street", "city": "Ottawa", "countryCode": "CA" },
  "lineItems": [
    {
      "title": "Blue Cotton Shirt",
      "sku": "SHIRT-BLU-M",
      "quantity": 2,
      "price": 29.5,
      "variantId": "45121008763076"
    }
  ],
  "adminUrl": "https://admin.shopify.com/store/my-store/orders/5871342649412"
}
```

It also has `phone`, `note`, `discountCodes`, `isTest`, `billingAddress`, `statusUrl`, `cancelReason` and the dates `createdAt`, `updatedAt`, `processedAt`, `cancelledAt` and `closedAt`. `adminUrl` opens the order in the Shopify admin, which is handy in a message to your team.

Shopify only returns orders from the last 60 days. Add the `read_all_orders` scope to reach older ones.

### Customers

| Node                | What it does                                             | Scope             |
| ------------------- | -------------------------------------------------------- | ----------------- |
| **Get Customer**    | Reads one customer by email address, phone number or ID. | `read_customers`  |
| **Find Customers**  | Searches customers by name, email address, tag or date.  | `read_customers`  |
| **Create Customer** | Adds a customer.                                         | `write_customers` |
| **Update Customer** | Changes the name, contact details, note or tags.         | `write_customers` |

A customer has `id`, `gid`, `email`, `phone`, `firstName`, `lastName`, `name`, `note`, `tags`, `state`, `emailMarketing`, `orderCount`, `amountSpent`, `currency`, `defaultAddress`, `createdAt`, `updatedAt` and `adminUrl`.

**Get Customer** fails when nobody matches. To check whether a customer exists, use **Find Customers** with the email address in **Search** and **Most results** set to `1`, then look at `count`.

### Products and stock

| Node                 | What it does                                                      | Scope                                 |
| -------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| **Get Product**      | Reads one product by its ID or handle, with its variants.         | `read_products`                       |
| **Find Products**    | Searches products by title, status, vendor, type or tag.          | `read_products`                       |
| **Create Product**   | Adds a product with a price, a SKU and images.                    | `write_products`                      |
| **Update Product**   | Changes the title, description, status, vendor, type or tags.     | `write_products`                      |
| **Delete Product**   | Deletes a product and its variants for good.                      | `write_products`                      |
| **Update Variant**   | Changes the price, compare-at price, SKU or barcode of a variant. | `write_products`                      |
| **Get Inventory**    | Reads how many of a variant are in stock at each location.        | `read_products` and `read_inventory`  |
| **Update Inventory** | Sets the stock of a variant, or adds to it and takes from it.     | `read_products` and `write_inventory` |
| **List Locations**   | Lists the locations the store keeps stock at.                     | `read_locations`                      |

A product has `id`, `gid`, `title`, `handle`, `description`, `vendor`, `productType`, `tags`, `status`, `totalInventory`, `minPrice`, `maxPrice`, `currency`, `imageUrl`, `url`, `variants`, `createdAt`, `updatedAt` and `adminUrl`. Each variant has `id`, `gid`, `title`, `sku`, `barcode`, `price`, `compareAtPrice`, `inventoryQuantity` and `inventoryItemId`.

**Get Inventory** and **Update Inventory** return:

```json
{
  "variantId": "45121008763076",
  "sku": "SHIRT-BLU-M",
  "productTitle": "Blue Cotton Shirt",
  "isTracked": true,
  "available": 12,
  "locations": [
    {
      "locationId": "72586952900",
      "locationName": "Main warehouse",
      "available": 12,
      "onHand": 14,
      "committed": 2,
      "incoming": 0
    }
  ]
}
```

In **Update Inventory**, **Location** can stay empty when the variant is stocked at one location. With more than one, enter the name of the location.

### Tags, metafields and discounts

| Node                     | What it does                                                              | Scope                            |
| ------------------------ | ------------------------------------------------------------------------- | -------------------------------- |
| **Change Tags**          | Adds tags to an order, customer, product or draft order, or removes them. | The write scope of what you tag  |
| **Set Metafield**        | Saves a custom value on an order, customer, product or variant.           | The write scope of what it is on |
| **Create Discount Code** | Makes a code for a percentage or an amount off an order.                  | `write_discounts`                |

**Change Tags** leaves the other tags alone. The **Tags** field of **Update Order**, **Update Customer** and **Update Product** replaces all of them.

**Create Discount Code** makes a random code when **Code** is empty. With **Total uses** set to `1`, that gives each customer a code of their own, for example in a welcome email.

### Anything else

| Node            | What it does                                          |
| --------------- | ----------------------------------------------------- |
| **Run GraphQL** | Sends any query or mutation to the Shopify Admin API. |

**Run GraphQL** returns `{ data, cost }`. Use it for what the other nodes do not cover, such as refunds, draft orders or collections. IDs in its variables have to be in the `gid://shopify/` form, which every node returns as `gid`. A mutation that returns `userErrors` does not fail the node, so ask for `userErrors { field message }` and check them.

## Entering IDs

You rarely need to look up an ID in a special form.

| Field        | What you can enter                                                                                      |
| ------------ | ------------------------------------------------------------------------------------------------------- |
| **Order**    | The order number with its `#`, such as `#1001`, the order ID, or the address of the order in the admin. |
| **Customer** | An email address, a phone number, or the customer ID.                                                   |
| **Product**  | The product ID, its handle, such as `blue-cotton-shirt`, or its address in the admin or the store.      |
| **Variant**  | A SKU or a variant ID.                                                                                  |

An ID works as the number from the admin address, such as `5871342649412`, or in the `gid://shopify/Order/5871342649412` form. Nodes return both, as `id` and `gid`.

A SKU made only of digits, such as a barcode, is first tried as a variant ID. Start it with `sku:` to skip that.

## Good to know

- You never handle access tokens. ChainOS trades the client ID and secret for a token that lasts a day and renews it on its own.
- When a node says the app is missing a scope, add the scope to a new version of the app, choose **Release**, and approve the change on the store.
- Without the customer data step in [Set up](#set-up), customer names, addresses, email addresses and phone numbers come back empty, in nodes and in the trigger. Shopify gives this data to an app on your own store only on some plans.
- List nodes return `count`, `hasMore` and `items`. **Most results** is 50 by default and 1000 at most. **Find Orders** lists up to 10 line items for each order and **Find Products** up to 10 variants for each product. **Get Order** and **Get Product** return up to 100.
- **Search** takes plain words or [Shopify's search syntax](https://shopify.dev/docs/api/usage/search-syntax), such as `total_price:>100` or `tag_not:wholesale`.
- **Cancel Order** runs in the background at Shopify, so the order can take a moment to show as cancelled. A cancellation cannot be undone.
- **Create Order** takes products from the store only. Each line is a SKU or a variant ID, with a quantity in front when it is more than one, such as `2 x SHIRT-BLU-M`. Lines for the same variant are added together.
- Amounts use a point for decimals, such as `19.99`. A comma only works as a thousands separator, as in `1,234.50`. `19,99` and `1,234` are refused, because they can be read two ways.
- **Update Variant** replaces every barcode of the variant with the one you enter.
- **Update Inventory** only works for a variant with **Track quantity** turned on.
- Shopify limits how much an app can ask for each second. ChainOS waits and tries again when it is told to slow down.
- Shopify removes a webhook when its deliveries fail for about four hours in a row, for example while your server is down. Turn the workflow off and on again to add it back.
- After changing the client secret of the app, add the plugin again with the new one and point your nodes at it.
