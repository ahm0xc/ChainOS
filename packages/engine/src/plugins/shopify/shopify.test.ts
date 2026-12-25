import { beforeEach, describe, expect, test } from "bun:test";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { noNet } from "../../test-net.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { forgetAllTokens, shopOf } from "./api.ts";
import {
  amountOf,
  customerRefOf,
  gidOf,
  orderRefOf,
  percentOf,
  productRefOf,
  variantRefOf,
  wholeNumberOf,
} from "./input.ts";
import { signatureOf, topicOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

type Sent = { query: string; variables: Record<string, JsonValue> };

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  function next(input: PluginHttpRequest) {
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? {} };
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => next(input),
      downloadFile: async (input: PluginHttpRequest): Promise<HttpFileResponse> => ({
        ...next(input),
        file: null,
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const install: InstallValues = {
  shop: "my-store.myshopify.com",
  clientId: "client_123",
  clientSecret: "secret_456",
};

const legacyInstall: InstallValues = { ...install, accessToken: "shpat_abc" };

const graphqlUrl = "https://my-store.myshopify.com/admin/api/2026-10/graphql.json";

const tokenUrl = "https://my-store.myshopify.com/admin/oauth/access_token";

const tokenReply: Reply = {
  body: { access_token: "minted_1", scope: "read_orders", expires_in: 86399 },
};

function data(body: JsonValue): Reply {
  return { body: { data: body } };
}

function sentOf(request: PluginHttpRequest | undefined): Sent {
  return request?.json as Sent;
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = legacyInstall,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function webhookOf() {
  const definition = nodeOf("shopify.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

const orderGid = "gid://shopify/Order/5871342649412";

const rawOrder: JsonValue = {
  id: orderGid,
  name: "#1001",
  email: "jane.doe@example.com",
  tags: ["vip"],
  displayFinancialStatus: "PAID",
  displayFulfillmentStatus: "UNFULFILLED",
  currencyCode: "USD",
  totalPriceSet: { shopMoney: { amount: "62.5" } },
  customer: {
    id: "gid://shopify/Customer/7205928108228",
    displayName: "Jane Doe",
    defaultEmailAddress: { emailAddress: "jane.doe@example.com" },
  },
  lineItems: {
    nodes: [
      {
        id: "gid://shopify/LineItem/1",
        title: "Blue Cotton Shirt",
        quantity: 2,
        originalUnitPriceSet: { shopMoney: { amount: "29.5" } },
        variant: { id: "gid://shopify/ProductVariant/45121008763076" },
        product: { id: "gid://shopify/Product/8412937650372" },
      },
    ],
    pageInfo: { hasNextPage: false },
  },
};

beforeEach(() => {
  forgetAllTokens();
});

describe("shopify plugin", () => {
  test("is registered with one install that every node uses", () => {
    const plugin = plugins.find((item) => item.id === "shopify");
    expect(plugin?.hosts).toEqual(["*.myshopify.com"]);
    expect(installOf("shopify", "store")?.fields.map((field) => field.name)).toEqual([
      "shop",
      "clientId",
      "clientSecret",
      "accessToken",
    ]);
    expect(nodeOf("shopify.get_order")?.install?.name).toBe("store");
    expect(nodeOf("shopify.event")?.trigger?.kind).toBe("webhook");
  });
});

describe("store address", () => {
  test("accepts the handle, the domain, a link and the admin address", () => {
    for (const shop of [
      "my-store",
      "My-Store.myshopify.com",
      "https://my-store.myshopify.com/admin/orders",
      "https://admin.shopify.com/store/my-store/products/1",
    ]) {
      expect(shopOf({ shop })).toBe("my-store.myshopify.com");
    }
  });

  test("refuses the store's own domain", () => {
    expect(() => shopOf({ shop: "www.example.com" })).toThrow("myshopify.com address");
  });
});

describe("ids", () => {
  test("an ID can be a number, a gid or an admin address", () => {
    for (const value of [
      "5871342649412",
      5871342649412,
      orderGid,
      "https://admin.shopify.com/store/my-store/orders/5871342649412?x=1",
    ]) {
      expect(gidOf(value, "order")).toBe(orderGid);
    }
  });

  test("an ID of another kind of thing is refused by name", () => {
    expect(() => gidOf("gid://shopify/Customer/1", "order")).toThrow(
      "is the ID of a Customer, and this field needs an order",
    );
  });

  test("an order can be given by its number", () => {
    expect(orderRefOf("#1001")).toEqual({ name: "#1001" });
    expect(orderRefOf("5871342649412")).toEqual({ gid: orderGid });
  });

  test("a customer can be given by ID, email or phone", () => {
    expect(customerRefOf("Jane@Example.com")).toEqual({ email: "jane@example.com" });
    expect(customerRefOf("+1 (613) 555-0123")).toEqual({ phone: "+16135550123" });
    expect(customerRefOf("7205928108228")).toEqual({ gid: "gid://shopify/Customer/7205928108228" });
  });

  test("a product can be given by ID, handle or store address", () => {
    expect(productRefOf("blue-cotton-shirt")).toEqual({ handle: "blue-cotton-shirt" });
    expect(productRefOf("https://shop.example.com/products/blue-cotton-shirt?variant=1")).toEqual({
      handle: "blue-cotton-shirt",
    });
    expect(productRefOf("8412937650372")).toEqual({ gid: "gid://shopify/Product/8412937650372" });
  });

  test("a product handle can use letters of any alphabet", () => {
    expect(productRefOf("一辆车")).toEqual({ handle: "一辆车" });
    expect(productRefOf("https://shop.example.com/products/%D1%91%D0%B6%D0%B8%D0%BA")).toEqual({
      handle: "ёжик",
    });
    expect(() => productRefOf("blue shirt")).toThrow("is not a product");
  });

  test("amounts are read without guessing what a comma means", () => {
    for (const value of ["19,99", "1,234", "1.234,56", "1e3", "0x10", "-1"]) {
      expect(() => amountOf(value, "Price")).toThrow("Price must be a number");
    }
    expect(amountOf("1.005", "Price")).toBe("1.005");
    expect(amountOf("1,234.5", "Price")).toBe("1234.5");
    expect(amountOf("1,234,567", "Price")).toBe("1234567");
    expect(amountOf(0.1 + 0.2, "Price")).toBe("0.3");
    expect(wholeNumberOf("+5", "Quantity")).toBe(5);
    expect(wholeNumberOf("1,000", "Quantity")).toBe(1000);
    expect(() => wholeNumberOf("1,5", "Quantity")).toThrow("whole number");
    expect(() => percentOf("0,5", "Value")).toThrow("above 0");
  });

  test("a variant given as a number may be an ID or a SKU", () => {
    expect(variantRefOf("012345678905")).toEqual({
      gid: "gid://shopify/ProductVariant/012345678905",
      isCertain: false,
    });
    expect(variantRefOf("sku: 012345678905")).toEqual({ sku: "012345678905" });
    expect(variantRefOf("SHIRT-BLU-M")).toEqual({ sku: "SHIRT-BLU-M" });
  });
});

describe("access tokens", () => {
  test("the client ID and secret are traded for a token that is reused", async () => {
    const definition = nodeOf("shopify.get_order")!;
    const { http, requests } = fakeHttp([
      tokenReply,
      data({ order: rawOrder }),
      data({ order: rawOrder }),
    ]);
    const context = {
      config: definition.config.parse({ order: "5871342649412" }),
      installed: install,
      http,
      limits: defaultLimits,
    } as never;
    await definition.run!(context);
    await definition.run!(context);
    expect(requests.map((request) => request.url)).toEqual([tokenUrl, graphqlUrl, graphqlUrl]);
    expect(requests[0]?.body).toBe(
      "grant_type=client_credentials&client_id=client_123&client_secret=secret_456",
    );
    expect(requests[1]?.headers).toEqual({ "X-Shopify-Access-Token": "minted_1" });
  });

  test("a token Shopify stops accepting is replaced once", async () => {
    const { requests } = await runAction(
      "shopify.get_order",
      { order: "5871342649412" },
      [
        tokenReply,
        { status: 401, body: { errors: "[API] Invalid API key or access token" } },
        { body: { access_token: "minted_2", expires_in: 86399 } },
        data({ order: rawOrder }),
      ],
      install,
    );
    expect(requests.map((request) => request.url)).toEqual([
      tokenUrl,
      graphqlUrl,
      tokenUrl,
      graphqlUrl,
    ]);
    expect(requests[3]?.headers).toEqual({ "X-Shopify-Access-Token": "minted_2" });
  });

  test("a saved Admin API access token is used as it is", async () => {
    const { requests } = await runAction("shopify.get_order", { order: "5871342649412" }, [
      data({ order: rawOrder }),
    ]);
    expect(requests).toHaveLength(1);
    expect(requests[0]?.headers).toEqual({ "X-Shopify-Access-Token": "shpat_abc" });
  });

  test("an app in another organization is explained", async () => {
    const run = runAction(
      "shopify.get_order",
      { order: "1" },
      [
        {
          status: 400,
          body: {
            error: "shop_not_permitted",
            error_description: "Client credentials cannot be performed on this shop.",
          },
        },
      ],
      install,
    );
    await expect(run).rejects.toThrow("not in the same Shopify organization");
  });

  test("an app that is not installed is explained", async () => {
    const run = runAction(
      "shopify.get_order",
      { order: "1" },
      [{ status: 400, body: { error: "app_not_installed" } }],
      install,
    );
    await expect(run).rejects.toThrow("The app is not installed on my-store.myshopify.com");
  });
});

describe("errors", () => {
  test("a missing scope is named", async () => {
    const run = runAction("shopify.get_order", { order: "1" }, [
      {
        body: {
          errors: [
            {
              message: "Access denied for order field.",
              extensions: {
                code: "ACCESS_DENIED",
                requiredAccess: "`read_orders` access scope.",
              },
            },
          ],
        },
      },
    ]);
    await expect(run).rejects.toThrow("The app is missing the read_orders scope.");
  });

  test("a throttled request waits for the bucket and is sent again", async () => {
    const { requests, output } = await runAction("shopify.get_order", { order: "1" }, [
      {
        body: {
          errors: [{ message: "Throttled", extensions: { code: "THROTTLED" } }],
          extensions: {
            cost: {
              requestedQueryCost: 10,
              throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 9, restoreRate: 100 },
            },
          },
        },
      },
      data({ order: rawOrder }),
    ]);
    expect(requests).toHaveLength(2);
    expect(output.name).toBe("#1001");
  });

  test("what a mutation refuses is reported with its field", async () => {
    const run = runAction("shopify.create_customer", { email: "nope" }, [
      data({
        customerCreate: {
          customer: null,
          userErrors: [{ field: ["input", "email"], message: "Email is invalid" }],
        },
      }),
    ]);
    await expect(run).rejects.toThrow("Shopify could not create the customer: Email is invalid");
  });
});

describe("webhook topics", () => {
  test("a listed event maps to its topic and a custom one is normalized", () => {
    expect(topicOf("order_paid", "")).toBe("ORDERS_PAID");
    expect(topicOf("custom", "orders/edited")).toBe("ORDERS_EDITED");
    expect(topicOf("custom", "ORDERS_EDITED")).toBe("ORDERS_EDITED");
    expect(() => topicOf("custom", "nope")).toThrow("is not a webhook topic");
  });
});

describe("shopify.event", () => {
  const text = JSON.stringify({
    id: 5871342649412,
    admin_graphql_api_id: orderGid,
    name: "#1001",
    total_price: "62.50",
    line_items: [{ title: "Blue Cotton Shirt", variant_id: 1 }],
  });

  async function requestOf(secret: string) {
    return {
      method: "POST",
      query: {},
      text,
      body: JSON.parse(text) as JsonValue,
      headers: {
        "x-shopify-hmac-sha256": await signatureOf(secret, text),
        "x-shopify-topic": "orders/create",
        "x-shopify-webhook-id": "delivery_1",
        "x-shopify-event-id": "event_1",
        "x-shopify-shop-domain": "my-store.myshopify.com",
        "x-shopify-triggered-at": "2026-11-26T12:34:56Z",
      },
    };
  }

  test("a signed delivery becomes the trigger payload", async () => {
    const { definition, webhook } = webhookOf();
    const result = await webhook.parse({
      request: await requestOf("secret_456"),
      config: definition.config.parse({}),
      installed: install,
    });
    expect("payload" in result && result.payload).toMatchObject({
      topic: "orders/create",
      webhookId: "delivery_1",
      eventId: "event_1",
      shop: "my-store.myshopify.com",
      id: "5871342649412",
      gid: orderGid,
      data: { totalPrice: "62.50", lineItems: [{ title: "Blue Cotton Shirt", variantId: 1 }] },
      payload: { total_price: "62.50" },
    });
  });

  test("a delivery signed with another secret is refused", async () => {
    const { definition, webhook } = webhookOf();
    const result = await webhook.parse({
      request: await requestOf("other"),
      config: definition.config.parse({}),
      installed: install,
    });
    expect(result.response?.status).toBe(401);
    expect("payload" in result).toBe(false);
  });

  test("a delivery from another store or without a topic is refused", async () => {
    const { definition, webhook } = webhookOf();
    const request = await requestOf("secret_456");
    const { "x-shopify-topic": _topic, ...untitled } = request.headers;
    for (const headers of [
      untitled,
      { ...request.headers, "x-shopify-shop-domain": "other-store.myshopify.com" },
    ]) {
      const result = await webhook.parse({
        request: { ...request, headers: headers as Record<string, string> },
        config: definition.config.parse({}),
        installed: install,
      });
      expect(result.response?.status).toBe(401);
    }
  });

  test("a delivery without a signature is refused", async () => {
    const { definition, webhook } = webhookOf();
    const request = await requestOf("secret_456");
    const result = await webhook.parse({
      request: { ...request, headers: {} },
      config: definition.config.parse({}),
      installed: install,
    });
    expect(result.response?.status).toBe(401);
  });
});

const variantGid = "gid://shopify/ProductVariant/45121008763076";

const itemGid = "gid://shopify/InventoryItem/47215873294532";

function stockOf(levels: { name: string; available: number }[], tracked = true): JsonValue {
  return {
    id: variantGid,
    title: "Medium",
    sku: "SHIRT-BLU-M",
    product: { id: "gid://shopify/Product/8412937650372", title: "Blue Cotton Shirt" },
    inventoryItem: {
      id: itemGid,
      tracked,
      inventoryLevels: {
        nodes: levels.map((level, index) => ({
          location: { id: `gid://shopify/Location/${index + 1}`, name: level.name },
          quantities: [{ name: "available", quantity: level.available }],
        })),
      },
    },
  };
}

describe("partial answers", () => {
  test("customer fields the app may not read come back empty instead of failing", async () => {
    const { output } = await runAction("shopify.get_order", { order: "1" }, [
      {
        body: {
          data: { order: { ...(rawOrder as object), email: null } },
          errors: [
            { message: "This app is not approved to use the email field. See https://shopify.dev" },
          ],
        },
      },
    ]);
    expect(output.email).toBeNull();
    expect(output.name).toBe("#1001");
  });

  test("an app without any customer data access is told where to ask for it", async () => {
    const run = runAction("shopify.get_order", { order: "1" }, [
      {
        body: {
          data: { order: null },
          errors: [
            {
              message:
                "This app is not approved to access the Order object. See https://shopify.dev",
            },
          ],
        },
      },
    ]);
    await expect(run).rejects.toThrow("Protected customer data access");
  });
});

describe("orders", () => {
  test("get order shapes the order with plain IDs, numbers and an admin link", async () => {
    const { output, requests } = await runAction("shopify.get_order", { order: "5871342649412" }, [
      data({ order: rawOrder }),
    ]);
    expect(sentOf(requests[0]).variables).toEqual({ id: orderGid, lineItems: 100 });
    expect(output).toMatchObject({
      id: "5871342649412",
      gid: orderGid,
      name: "#1001",
      financialStatus: "paid",
      fulfillmentStatus: "unfulfilled",
      total: 62.5,
      customer: { id: "7205928108228", email: "jane.doe@example.com", name: "Jane Doe" },
      lineItems: [
        { title: "Blue Cotton Shirt", quantity: 2, price: 29.5, variantId: "45121008763076" },
      ],
      adminUrl: "https://admin.shopify.com/store/my-store/orders/5871342649412",
    });
  });

  test("an order number is looked up by name first", async () => {
    const { requests } = await runAction("shopify.get_order", { order: "#1001" }, [
      data({ orders: { nodes: [{ id: orderGid, name: "#1001" }] } }),
      data({ order: rawOrder }),
    ]);
    expect(sentOf(requests[0]).variables).toEqual({ query: 'name:"#1001"' });
    expect(sentOf(requests[1]).variables.id).toBe(orderGid);
  });

  test("an unknown order number says how to enter one", async () => {
    const run = runAction("shopify.get_order", { order: "#9" }, [data({ orders: { nodes: [] } })]);
    await expect(run).rejects.toThrow("Shopify has no order named #9");
  });

  test("find orders builds the search and pages until the limit", async () => {
    const page = (cursor: string, hasNextPage: boolean) =>
      data({ orders: { nodes: [rawOrder], pageInfo: { hasNextPage, endCursor: cursor } } });
    const { output, requests } = await runAction(
      "shopify.find_orders",
      {
        payment: "paid",
        fulfillment: "unfulfilled",
        customer: "jane.doe@example.com",
        tag: "vip",
        since: "2026-12-01",
        query: "total_price:>100",
        limit: 2,
      },
      [page("a", true), page("b", true)],
    );
    expect(sentOf(requests[0]).variables).toMatchObject({
      first: 2,
      after: null,
      sortKey: "CREATED_AT",
      reverse: true,
      query:
        'financial_status:paid AND fulfillment_status:unfulfilled AND email:"jane.doe@example.com" AND tag:"vip" AND created_at:>=\'2026-12-01T00:00:00.000Z\' AND (total_price:>100)',
    });
    expect(sentOf(requests[1]).variables).toMatchObject({ first: 1, after: "a" });
    expect(output).toMatchObject({ count: 2, hasMore: true });
  });

  test("a page that costs too much is asked for again at half the size", async () => {
    const { requests } = await runAction("shopify.find_orders", { limit: 8 }, [
      {
        body: {
          errors: [
            {
              message: "Query cost is 1200, which exceeds the single query max cost limit (1000).",
              extensions: { code: "MAX_COST_EXCEEDED" },
            },
          ],
        },
      },
      data({ orders: { nodes: [], pageInfo: { hasNextPage: false, endCursor: null } } }),
    ]);
    expect(requests.map((request) => sentOf(request).variables.first)).toEqual([8, 4]);
  });

  test("update order refuses to run with nothing to change", async () => {
    await expect(runAction("shopify.update_order", { order: "1" })).rejects.toThrow(
      "Fill in at least one field to change.",
    );
  });

  test("cancel order sends the choices and reports its own errors", async () => {
    const { output, requests } = await runAction(
      "shopify.cancel_order",
      { order: "1", reason: "customer", refund: "yes", notify: "yes" },
      [data({ orderCancel: { job: { id: "gid://shopify/Job/1" }, orderCancelUserErrors: [] } })],
    );
    expect(sentOf(requests[0]).variables).toEqual({
      orderId: "gid://shopify/Order/1",
      reason: "CUSTOMER",
      restock: true,
      notifyCustomer: true,
      staffNote: null,
      refundMethod: { originalPaymentMethodsRefund: true },
    });
    expect(output).toEqual({ cancelled: true, orderId: "1" });
    const refused = runAction("shopify.cancel_order", { order: "1" }, [
      data({
        orderCancel: {
          job: null,
          orderCancelUserErrors: [{ field: null, message: "Order has already been cancelled" }],
        },
      }),
    ]);
    await expect(refused).rejects.toThrow(
      "Shopify could not cancel the order: Order has already been cancelled",
    );
  });

  test("fulfill order ships what can be shipped, with tracking", async () => {
    const { output, requests } = await runAction(
      "shopify.fulfill_order",
      { order: "1", trackingNumber: "1Z999", trackingCompany: "UPS" },
      [
        data({
          order: {
            id: "gid://shopify/Order/1",
            name: "#1001",
            fulfillmentOrders: {
              nodes: [
                {
                  id: "gid://shopify/FulfillmentOrder/1",
                  status: "OPEN",
                  supportedActions: [{ action: "CREATE_FULFILLMENT" }],
                },
                { id: "gid://shopify/FulfillmentOrder/2", status: "CLOSED", supportedActions: [] },
              ],
            },
          },
        }),
        data({
          fulfillmentCreate: {
            fulfillment: {
              id: "gid://shopify/Fulfillment/9",
              status: "SUCCESS",
              createdAt: "2026-11-27T08:10:02Z",
              trackingInfo: [{ number: "1Z999", company: "UPS", url: "https://ups.example/1Z999" }],
            },
            userErrors: [],
          },
        }),
      ],
    );
    expect(sentOf(requests[1]).variables).toEqual({
      fulfillment: {
        lineItemsByFulfillmentOrder: [{ fulfillmentOrderId: "gid://shopify/FulfillmentOrder/1" }],
        notifyCustomer: true,
        trackingInfo: { number: "1Z999", company: "UPS" },
      },
    });
    expect(output).toMatchObject({
      id: "9",
      status: "success",
      trackingUrl: "https://ups.example/1Z999",
      orderId: "1",
    });
  });

  test("fulfill order explains an order with nothing to ship", async () => {
    const order = (status: string) =>
      data({
        order: {
          id: "gid://shopify/Order/1",
          name: "#1001",
          fulfillmentOrders: { nodes: [{ id: "x", status, supportedActions: [] }] },
        },
      });
    await expect(
      runAction("shopify.fulfill_order", { order: "1" }, [order("CLOSED")]),
    ).rejects.toThrow("#1001 has nothing left to fulfill.");
    await expect(
      runAction("shopify.fulfill_order", { order: "1" }, [order("ON_HOLD")]),
    ).rejects.toThrow("on hold");
  });

  test("create order resolves each SKU and upserts the customer by email", async () => {
    const variant = { id: variantGid, sku: "SHIRT-BLU-M", product: { id: "p", title: "Shirt" } };
    const { requests } = await runAction(
      "shopify.create_order",
      { items: "2 x SHIRT-BLU-M", email: "jane.doe@example.com", paid: "no" },
      [
        data({ productVariants: { nodes: [variant] } }),
        data({ orderCreate: { order: rawOrder, userErrors: [] } }),
      ],
    );
    expect(sentOf(requests[1]).variables).toMatchObject({
      order: {
        lineItems: [{ variantId: variantGid, quantity: 2 }],
        email: "jane.doe@example.com",
        customer: { toUpsert: { email: "jane.doe@example.com" } },
        financialStatus: "PENDING",
      },
      options: { sendReceipt: false, inventoryBehaviour: "DECREMENT_OBEYING_POLICY" },
    });
  });
});

describe("customers", () => {
  test("a customer is found by email through the identifier query", async () => {
    const { output, requests } = await runAction(
      "shopify.get_customer",
      { customer: "Jane.Doe@example.com" },
      [
        data({
          customerByIdentifier: {
            id: "gid://shopify/Customer/7",
            displayName: "Jane Doe",
            numberOfOrders: "3",
            amountSpent: { amount: "204.5", currencyCode: "USD" },
            defaultEmailAddress: {
              emailAddress: "jane.doe@example.com",
              marketingState: "SUBSCRIBED",
            },
          },
        }),
      ],
    );
    expect(sentOf(requests[0]).variables).toEqual({
      identifier: { emailAddress: "jane.doe@example.com" },
    });
    expect(output).toMatchObject({
      id: "7",
      email: "jane.doe@example.com",
      orderCount: 3,
      amountSpent: 204.5,
      emailMarketing: "subscribed",
    });
  });

  test("a missing customer is named", async () => {
    const run = runAction("shopify.get_customer", { customer: "nobody@example.com" }, [
      data({ customerByIdentifier: null }),
    ]);
    await expect(run).rejects.toThrow("Shopify has no customer for nobody@example.com");
  });

  test("create customer sends consent only when asked", async () => {
    const reply = data({
      customerCreate: { customer: { id: "gid://shopify/Customer/7" }, userErrors: [] },
    });
    const plain = await runAction(
      "shopify.create_customer",
      { email: "a@example.com", tags: "vip, new" },
      [reply],
    );
    expect(sentOf(plain.requests[0]).variables).toEqual({
      input: { email: "a@example.com", tags: ["vip", "new"] },
    });
    const subscribed = await runAction(
      "shopify.create_customer",
      { email: "a@example.com", emailMarketing: "yes" },
      [reply],
    );
    expect(sentOf(subscribed.requests[0]).variables.input).toMatchObject({
      emailMarketingConsent: { marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN" },
    });
  });
});

describe("products and stock", () => {
  test("create product sets the price and SKU on the first variant", async () => {
    const created = {
      id: "gid://shopify/Product/8",
      title: "Cap",
      variants: { nodes: [{ id: variantGid }], pageInfo: { hasNextPage: false } },
    };
    const { requests, output } = await runAction(
      "shopify.create_product",
      {
        title: "Cap",
        price: "19.999",
        sku: "CAP-RED",
        images: "https://example.com/cap.jpg",
        status: "active",
      },
      [
        data({ shop: { currencyCode: "USD" } }),
        data({ productCreate: { product: created, userErrors: [] } }),
        data({ productVariantsBulkUpdate: { productVariants: [], userErrors: [] } }),
        data({ product: { ...created, status: "ACTIVE" } }),
      ],
    );
    expect(sentOf(requests[1]).variables).toMatchObject({
      product: { title: "Cap", status: "ACTIVE" },
      media: [{ originalSource: "https://example.com/cap.jpg", mediaContentType: "IMAGE" }],
    });
    expect(sentOf(requests[2]).variables).toEqual({
      productId: "gid://shopify/Product/8",
      variants: [{ id: variantGid, price: "20", inventoryItem: { sku: "CAP-RED" } }],
    });
    expect(output).toMatchObject({ id: "8", status: "active" });
  });

  test("a store with a three decimal currency keeps the third decimal", async () => {
    const { requests } = await runAction(
      "shopify.create_product",
      { title: "Cap", price: "1.005" },
      [
        data({ shop: { currencyCode: "KWD" } }),
        data({
          productCreate: {
            product: { id: "gid://shopify/Product/8", variants: { nodes: [{ id: variantGid }] } },
            userErrors: [],
          },
        }),
        data({ productVariantsBulkUpdate: { productVariants: [], userErrors: [] } }),
        data({ product: { id: "gid://shopify/Product/8" } }),
      ],
    );
    expect(sentOf(requests[2]).variables.variants).toEqual([{ id: variantGid, price: "1.005" }]);
  });

  test("a product whose price cannot be set is deleted again", async () => {
    const created = { id: "gid://shopify/Product/8", variants: { nodes: [{ id: variantGid }] } };
    const failing = data({
      productVariantsBulkUpdate: { userErrors: [{ field: ["price"], message: "Too high" }] },
    });
    const replies = [data({ productCreate: { product: created, userErrors: [] } }), failing];
    const config = { title: "Cap", price: "5" };
    const removed = runAction("shopify.create_product", config, [
      ...replies,
      data({ productDelete: { deletedProductId: created.id, userErrors: [] } }),
    ]);
    await expect(removed).rejects.toThrow("Too high The new product was deleted again");
    const kept = runAction("shopify.create_product", config, [
      ...replies,
      data({ productDelete: { userErrors: [{ message: "No" }] } }),
    ]);
    await expect(kept).rejects.toThrow("The product 8 was still created");
  });

  test("the same variant on two order lines is ordered twice", async () => {
    const found = data({ productVariant: { id: variantGid } });
    const { requests } = await runAction(
      "shopify.create_order",
      { items: "45121008763076\n2 x 45121008763076" },
      [found, found, data({ orderCreate: { order: rawOrder, userErrors: [] } })],
    );
    expect(sentOf(requests[2]).variables.order).toMatchObject({
      lineItems: [{ variantId: variantGid, quantity: 3 }],
    });
  });

  test("stock is read at every location", async () => {
    const first = stockOf([{ name: "Main", available: 4 }]) as {
      inventoryItem: { inventoryLevels: Record<string, JsonValue> };
    };
    first.inventoryItem.inventoryLevels.pageInfo = { hasNextPage: true, endCursor: "next" };
    const rest = stockOf([{ name: "Outlet", available: 1 }]);
    const { requests, output } = await runAction(
      "shopify.get_inventory",
      { variant: "SHIRT-BLU-M" },
      [data({ productVariants: { nodes: [first] } }), data({ productVariant: rest })],
    );
    expect(sentOf(requests[1]).variables).toEqual({ id: variantGid, after: "next" });
    expect(output).toMatchObject({ available: 5 });
  });

  test("a number is tried as a variant ID and then as a SKU", async () => {
    const { requests, output } = await runAction(
      "shopify.get_inventory",
      { variant: "012345678905" },
      [
        data({ productVariant: null }),
        data({
          productVariants: {
            nodes: [
              { ...(stockOf([{ name: "Main", available: 4 }]) as object), sku: "012345678905" },
            ],
          },
        }),
      ],
    );
    expect(sentOf(requests[0]).variables).toEqual({
      id: "gid://shopify/ProductVariant/012345678905",
    });
    expect(sentOf(requests[1]).variables).toEqual({ query: 'sku:"012345678905"' });
    expect(output).toMatchObject({ available: 4, isTracked: true });
  });

  test("set inventory sends an idempotency key and skips the compare check", async () => {
    const { requests, output } = await runAction(
      "shopify.update_inventory",
      { variant: "SHIRT-BLU-M", quantity: "10" },
      [
        data({ productVariants: { nodes: [stockOf([{ name: "Main", available: 4 }])] } }),
        data({ inventorySetQuantities: { inventoryAdjustmentGroup: { id: "g" }, userErrors: [] } }),
        data({ productVariant: stockOf([{ name: "Main", available: 10 }]) }),
      ],
    );
    const sent = sentOf(requests[1]);
    expect(sent.query).toContain("@idempotent(key: $key)");
    expect(typeof sent.variables.key).toBe("string");
    expect(sent.variables.input).toEqual({
      name: "available",
      reason: "correction",
      quantities: [
        {
          inventoryItemId: itemGid,
          locationId: "gid://shopify/Location/1",
          quantity: 10,
          changeFromQuantity: null,
        },
      ],
    });
    expect(output.available).toBe(10);
  });

  test("adjust inventory needs a location when there are several", async () => {
    const stock = stockOf([
      { name: "Main", available: 4 },
      { name: "Outlet", available: 1 },
    ]);
    const missing = runAction(
      "shopify.update_inventory",
      { variant: "SHIRT-BLU-M", action: "adjust", quantity: -1 },
      [data({ productVariants: { nodes: [stock] } })],
    );
    await expect(missing).rejects.toThrow("Enter one of: Main, Outlet.");
    const { requests } = await runAction(
      "shopify.update_inventory",
      { variant: "SHIRT-BLU-M", action: "adjust", quantity: -1, location: "outlet" },
      [
        data({ productVariants: { nodes: [stock] } }),
        data({
          inventoryAdjustQuantities: { inventoryAdjustmentGroup: { id: "g" }, userErrors: [] },
        }),
        data({ productVariant: stock }),
      ],
    );
    expect(sentOf(requests[1]).variables.input).toMatchObject({
      changes: [{ locationId: "gid://shopify/Location/2", delta: -1, changeFromQuantity: null }],
    });
  });

  test("an untracked variant is explained", async () => {
    const run = runAction("shopify.update_inventory", { variant: "SHIRT-BLU-M", quantity: 1 }, [
      data({ productVariants: { nodes: [stockOf([{ name: "Main", available: 0 }], false)] } }),
    ]);
    await expect(run).rejects.toThrow("Turn on Track quantity");
  });
});

describe("tags, metafields and discounts", () => {
  test("change tags finds a customer by email and returns the tags it has now", async () => {
    const { requests, output } = await runAction(
      "shopify.change_tags",
      { resource: "customer", id: "jane.doe@example.com", tags: "vip, wholesale" },
      [
        data({ customerByIdentifier: { id: "gid://shopify/Customer/7" } }),
        data({ tagsAdd: { node: { id: "gid://shopify/Customer/7" }, userErrors: [] } }),
        data({ node: { id: "gid://shopify/Customer/7", tags: ["vip", "wholesale", "old"] } }),
      ],
    );
    expect(sentOf(requests[1]).variables).toEqual({
      id: "gid://shopify/Customer/7",
      tags: ["vip", "wholesale"],
    });
    expect(output).toEqual({
      id: "7",
      gid: "gid://shopify/Customer/7",
      tags: ["vip", "wholesale", "old"],
    });
  });

  test("set metafield splits the namespace from the key", async () => {
    const { requests } = await runAction(
      "shopify.set_metafield",
      { resource: "order", id: "1", key: "custom.loyalty_tier", value: "gold" },
      [
        data({
          metafieldsSet: {
            metafields: [{ id: "gid://shopify/Metafield/3", key: "loyalty_tier" }],
            userErrors: [],
          },
        }),
      ],
    );
    expect(sentOf(requests[0]).variables).toEqual({
      metafields: [
        {
          ownerId: "gid://shopify/Order/1",
          namespace: "custom",
          key: "loyalty_tier",
          type: "single_line_text_field",
          value: "gold",
        },
      ],
    });
  });

  test("a discount code is a fraction for a percentage and gets a random code when none is given", async () => {
    const reply = data({
      discountCodeBasicCreate: {
        codeDiscountNode: {
          id: "gid://shopify/DiscountCodeNode/5",
          codeDiscount: { status: "ACTIVE" },
        },
        userErrors: [],
      },
    });
    const { requests, output } = await runAction(
      "shopify.create_discount_code",
      { value: "10%", usageLimit: "1" },
      [reply],
    );
    const sent = sentOf(requests[0]).variables.basicCodeDiscount as Record<string, JsonValue>;
    expect(sent).toMatchObject({
      usageLimit: 1,
      appliesOncePerCustomer: true,
      context: { all: "ALL" },
      customerGets: { items: { all: true }, value: { percentage: 0.1 } },
    });
    expect(sent.code).toMatch(/^[A-Z2-9]{10}$/);
    expect(output).toMatchObject({ id: "5", code: sent.code, status: "active" });
    const amount = await runAction(
      "shopify.create_discount_code",
      { code: "FIVE", type: "amount", value: 5 },
      [reply],
    );
    expect(sentOf(amount.requests[0]).variables.basicCodeDiscount).toMatchObject({
      code: "FIVE",
      customerGets: { value: { discountAmount: { amount: "5", appliesOnEachItem: false } } },
    });
  });

  test("run graphql returns the data and what it cost", async () => {
    const { output, requests } = await runAction(
      "shopify.graphql",
      {
        query: "query ($id: ID!) { order(id: $id) { name } }",
        variables: '{ "id": "gid://shopify/Order/1" }',
      },
      [
        {
          body: {
            data: { order: { name: "#1001" } },
            extensions: { cost: { actualQueryCost: 1 } },
          },
        },
      ],
    );
    expect(sentOf(requests[0]).variables).toEqual({ id: "gid://shopify/Order/1" });
    expect(output).toEqual({ data: { order: { name: "#1001" } }, cost: { actualQueryCost: 1 } });
  });
});

describe("webhook lifecycle", () => {
  const webhookUrl = "https://chainos.example.com/api/hooks/tok_123";

  test("turning on clears a stale webhook at the address and adds a new one", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([
      data({ webhookSubscriptions: { nodes: [{ id: "gid://shopify/WebhookSubscription/1" }] } }),
      data({ webhookSubscriptionDelete: { deletedWebhookSubscriptionId: "x", userErrors: [] } }),
      data({
        webhookSubscriptionCreate: {
          webhookSubscription: { id: "gid://shopify/WebhookSubscription/2" },
          userErrors: [],
        },
      }),
    ]);
    const state = await webhook.enable!({
      config: definition.config.parse({ event: "order_paid", filter: "total_price:>=100" }),
      installed: legacyInstall,
      http,
      webhookUrl,
    } as never);
    expect(sentOf(requests[0]).variables).toEqual({ uri: webhookUrl });
    expect(sentOf(requests[2]).variables).toEqual({
      topic: "ORDERS_PAID",
      webhookSubscription: { uri: webhookUrl, filter: "total_price:>=100" },
    });
    expect(state).toEqual({ id: "gid://shopify/WebhookSubscription/2" });
  });

  test("a filter Shopify refuses is reported", async () => {
    const { definition, webhook } = webhookOf();
    const { http } = fakeHttp([
      data({ webhookSubscriptions: { nodes: [] } }),
      data({
        webhookSubscriptionCreate: {
          webhookSubscription: null,
          userErrors: [{ field: ["webhookSubscription", "filter"], message: "Filter is invalid" }],
        },
      }),
    ]);
    const enabling = webhook.enable!({
      config: definition.config.parse({ filter: "nope" }),
      installed: legacyInstall,
      http,
      webhookUrl,
    } as never);
    await expect(enabling).rejects.toThrow("Shopify could not add the webhook: Filter is invalid");
  });

  test("turning off removes the webhook it added", async () => {
    const { definition, webhook } = webhookOf();
    const { http, requests } = fakeHttp([data({ webhookSubscriptionDelete: { userErrors: [] } })]);
    await webhook.disable!({
      config: definition.config.parse({}),
      installed: legacyInstall,
      http,
      webhookUrl,
      state: { id: "gid://shopify/WebhookSubscription/2" },
    } as never);
    expect(sentOf(requests[0]).variables).toEqual({ id: "gid://shopify/WebhookSubscription/2" });
  });
});

describe("install test", () => {
  test("names the store and lists the scopes of the app", async () => {
    const { http } = fakeHttp([
      data({
        shop: { name: "My Store" },
        currentAppInstallation: {
          accessScopes: [{ handle: "read_orders" }, { handle: "write_orders" }],
        },
      }),
    ]);
    const message = await installOf("shopify", "store")!.test!({
      values: legacyInstall,
      http,
      net: noNet,
    });
    expect(message).toBe(
      "Connected to My Store. The app has these scopes: read_orders, write_orders.",
    );
  });
});

describe("trigger samples", () => {
  test.each([
    "order_created",
    "customer_created",
    "product_updated",
    "inventory_changed",
    "refund_created",
  ])("the sample of %s holds every field its shape declares", (event) => {
    const definition = nodeOf("shopify.event")!;
    const config = { ...definition.config.parse({ event }) } as Record<string, JsonValue>;
    const shape = definition.outputShape(config)!;
    const sample = definition.sampleOutput(config) as Record<string, JsonValue>;
    const declared = Object.entries(shape.fields?.data?.fields ?? {}).filter(
      ([, field]) => !field.optional,
    );
    for (const [key] of declared) expect(sample.data).toHaveProperty(key);
    expect(Object.keys(sample)).toEqual(Object.keys(shape.fields ?? {}));
  });
});
