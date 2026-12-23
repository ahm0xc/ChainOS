import type { JsonValue } from "../../graph.ts";
import type { JsonRecord } from "./api.ts";
import { customerOf, inventoryOf, locationOf, orderOf, productOf, variantOf } from "./shape.ts";
import { eventPayloadOf } from "./webhook.ts";
import type { EventFamily } from "./webhook.ts";

const store = { shop: "my-store.myshopify.com" };

const placedAt = "2026-11-26T12:34:56Z";

const changedAt = "2026-11-27T08:10:02Z";

const orderId = "5871342649412";

const customerId = "7205928108228";

const productId = "8412937650372";

const variantId = "45121008763076";

const inventoryItemId = "47215873294532";

const locationId = "72586952900";

function moneyOf(amount: string): JsonRecord {
  return { shopMoney: { amount } };
}

const rawAddress: JsonRecord = {
  name: "Jane Doe",
  company: null,
  address1: "150 Elgin Street",
  address2: "Suite 800",
  city: "Ottawa",
  province: "Ontario",
  provinceCode: "ON",
  zip: "K2P 1L4",
  country: "Canada",
  countryCodeV2: "CA",
  phone: "+16135550123",
};

const rawCustomer: JsonRecord = {
  id: `gid://shopify/Customer/${customerId}`,
  displayName: "Jane Doe",
  firstName: "Jane",
  lastName: "Doe",
  note: "Prefers email.",
  tags: ["vip"],
  state: "ENABLED",
  numberOfOrders: "3",
  amountSpent: { amount: "204.5", currencyCode: "USD" },
  defaultEmailAddress: { emailAddress: "jane.doe@example.com", marketingState: "SUBSCRIBED" },
  defaultPhoneNumber: { phoneNumber: "+16135550123" },
  defaultAddress: rawAddress,
  createdAt: "2026-03-02T09:15:00Z",
  updatedAt: changedAt,
};

const rawOrder: JsonRecord = {
  id: `gid://shopify/Order/${orderId}`,
  name: "#1001",
  email: "jane.doe@example.com",
  phone: "+16135550123",
  note: "Leave at the front desk.",
  tags: ["vip"],
  createdAt: placedAt,
  updatedAt: changedAt,
  processedAt: placedAt,
  cancelledAt: null,
  closedAt: null,
  cancelReason: null,
  displayFinancialStatus: "PAID",
  displayFulfillmentStatus: "UNFULFILLED",
  currencyCode: "USD",
  test: false,
  statusPageUrl:
    "https://my-store.myshopify.com/61234567890/orders/9f8e7d6c5b4a/authenticate?key=3c2b1a",
  discountCodes: ["WELCOME10"],
  totalPriceSet: moneyOf("62.5"),
  subtotalPriceSet: moneyOf("53.1"),
  totalTaxSet: moneyOf("4.4"),
  totalShippingPriceSet: moneyOf("5.0"),
  totalDiscountsSet: moneyOf("5.9"),
  customer: rawCustomer,
  shippingAddress: rawAddress,
  billingAddress: rawAddress,
  lineItems: {
    nodes: [
      {
        id: "gid://shopify/LineItem/14829018374212",
        title: "Blue Cotton Shirt",
        variantTitle: "Medium",
        sku: "SHIRT-BLU-M",
        quantity: 2,
        originalUnitPriceSet: moneyOf("29.5"),
        variant: { id: `gid://shopify/ProductVariant/${variantId}` },
        product: { id: `gid://shopify/Product/${productId}` },
      },
    ],
    pageInfo: { hasNextPage: false },
  },
};

const rawVariant: JsonRecord = {
  id: `gid://shopify/ProductVariant/${variantId}`,
  title: "Medium",
  sku: "SHIRT-BLU-M",
  barcodes: { nodes: [{ value: "012345678905" }] },
  price: "29.50",
  compareAtPrice: "35.00",
  inventoryQuantity: 12,
  inventoryItem: { id: `gid://shopify/InventoryItem/${inventoryItemId}` },
};

const rawProduct: JsonRecord = {
  id: `gid://shopify/Product/${productId}`,
  title: "Blue Cotton Shirt",
  handle: "blue-cotton-shirt",
  descriptionHtml: "<p>Soft and light, for warm days.</p>",
  vendor: "Acme",
  productType: "Shirts",
  tags: ["cotton", "summer"],
  status: "ACTIVE",
  totalInventory: 12,
  onlineStoreUrl: "https://my-store.myshopify.com/products/blue-cotton-shirt",
  createdAt: "2026-05-11T14:00:00Z",
  updatedAt: changedAt,
  featuredMedia: {
    preview: {
      image: { url: "https://cdn.shopify.com/s/files/1/0612/3456/7890/files/blue-shirt.jpg" },
    },
  },
  priceRangeV2: {
    minVariantPrice: { amount: "29.5", currencyCode: "USD" },
    maxVariantPrice: { amount: "29.5" },
  },
  variants: { nodes: [rawVariant], pageInfo: { hasNextPage: false } },
};

const rawProductOfVariant: JsonRecord = {
  id: rawProduct.id ?? null,
  title: rawProduct.title ?? null,
};

const rawStock: JsonRecord = {
  id: rawVariant.id ?? null,
  title: "Medium",
  sku: "SHIRT-BLU-M",
  product: rawProductOfVariant,
  inventoryItem: {
    id: `gid://shopify/InventoryItem/${inventoryItemId}`,
    tracked: true,
    inventoryLevels: {
      nodes: [
        {
          location: { id: `gid://shopify/Location/${locationId}`, name: "Main warehouse" },
          quantities: [
            { name: "available", quantity: 12 },
            { name: "on_hand", quantity: 14 },
            { name: "committed", quantity: 2 },
            { name: "incoming", quantity: 0 },
          ],
        },
      ],
    },
  },
};

const rawLocation: JsonRecord = {
  id: `gid://shopify/Location/${locationId}`,
  name: "Main warehouse",
  isActive: true,
  fulfillsOnlineOrders: true,
  address: { city: "Ottawa", province: "Ontario", country: "Canada", countryCode: "CA" },
};

const order = orderOf(store, rawOrder);

const customer = customerOf(store, rawCustomer);

const product = productOf(store, rawProduct);

function listOf(items: JsonValue[]): JsonValue {
  return { count: items.length, hasMore: false, items };
}

const restAddress: JsonRecord = {
  first_name: "Jane",
  last_name: "Doe",
  address1: "150 Elgin Street",
  address2: "Suite 800",
  city: "Ottawa",
  province: "Ontario",
  province_code: "ON",
  zip: "K2P 1L4",
  country: "Canada",
  country_code: "CA",
  phone: "+16135550123",
};

const restCustomer: JsonRecord = {
  id: Number(customerId),
  admin_graphql_api_id: `gid://shopify/Customer/${customerId}`,
  email: "jane.doe@example.com",
  first_name: "Jane",
  last_name: "Doe",
  phone: "+16135550123",
  tags: "vip",
  note: "Prefers email.",
  state: "enabled",
  currency: "USD",
  created_at: "2026-03-02T04:15:00-05:00",
  updated_at: "2026-11-27T03:10:02-05:00",
  default_address: restAddress,
};

const restOrder: JsonRecord = {
  id: Number(orderId),
  admin_graphql_api_id: `gid://shopify/Order/${orderId}`,
  name: "#1001",
  order_number: 1001,
  email: "jane.doe@example.com",
  phone: "+16135550123",
  note: "Leave at the front desk.",
  tags: "vip",
  currency: "USD",
  total_price: "62.50",
  subtotal_price: "53.10",
  total_tax: "4.40",
  total_discounts: "5.90",
  financial_status: "paid",
  fulfillment_status: null,
  test: false,
  created_at: "2026-11-26T07:34:56-05:00",
  updated_at: "2026-11-26T07:34:58-05:00",
  customer: restCustomer,
  shipping_address: restAddress,
  billing_address: restAddress,
  line_items: [
    {
      id: 14829018374212,
      title: "Blue Cotton Shirt",
      variant_title: "Medium",
      sku: "SHIRT-BLU-M",
      quantity: 2,
      price: "29.50",
      product_id: Number(productId),
      variant_id: Number(variantId),
    },
  ],
};

const restProduct: JsonRecord = {
  id: Number(productId),
  admin_graphql_api_id: `gid://shopify/Product/${productId}`,
  title: "Blue Cotton Shirt",
  handle: "blue-cotton-shirt",
  body_html: "<p>Soft and light, for warm days.</p>",
  vendor: "Acme",
  product_type: "Shirts",
  status: "active",
  tags: "cotton, summer",
  created_at: "2026-05-11T10:00:00-04:00",
  updated_at: "2026-11-27T03:10:02-05:00",
  variants: [
    {
      id: Number(variantId),
      title: "Medium",
      sku: "SHIRT-BLU-M",
      price: "29.50",
      inventory_quantity: 12,
      inventory_item_id: Number(inventoryItemId),
    },
  ],
};

const restInventoryLevel: JsonRecord = {
  inventory_item_id: Number(inventoryItemId),
  location_id: Number(locationId),
  available: 11,
  updated_at: "2026-11-27T03:10:02-05:00",
  admin_graphql_api_id: `gid://shopify/InventoryLevel/106172350660?inventory_item_id=${inventoryItemId}`,
};

const eventBodies: Record<EventFamily, { topic: string; body: JsonRecord }> = {
  order: { topic: "orders/create", body: restOrder },
  customer: { topic: "customers/create", body: restCustomer },
  product: { topic: "products/update", body: restProduct },
  inventory: { topic: "inventory_levels/update", body: restInventoryLevel },
  other: { topic: "orders/create", body: restOrder },
};

function eventOf(family: EventFamily) {
  const { topic, body } = eventBodies[family];
  return eventPayloadOf(body, {
    "x-shopify-topic": topic,
    "x-shopify-webhook-id": "354ce77e-62d8-37ec-b73d-e5d0535cc45d",
    "x-shopify-event-id": "98880550-7158-44d4-b7cd-2c97c8a091b5",
    "x-shopify-shop-domain": store.shop,
    "x-shopify-triggered-at": placedAt,
  });
}

export const shopifySamples = {
  event: eventOf,
  order,
  orderList: listOf([order]),
  cancel: { cancelled: true, orderId },
  fulfillment: {
    id: "5340293562436",
    gid: "gid://shopify/Fulfillment/5340293562436",
    status: "success",
    trackingNumber: "1Z999AA10123456784",
    trackingCompany: "UPS",
    trackingUrl: "https://www.ups.com/track?tracknum=1Z999AA10123456784",
    orderId,
    createdAt: changedAt,
  },
  customer,
  customerList: listOf([customer]),
  product,
  productList: listOf([product]),
  deleted: { deleted: true, id: productId },
  variant: variantOf({ ...rawVariant, product: rawProductOfVariant }),
  inventory: inventoryOf(rawStock),
  locations: { count: 1, items: [locationOf(rawLocation)] },
  tags: { id: orderId, gid: `gid://shopify/Order/${orderId}`, tags: ["vip", "wholesale"] },
  metafield: {
    id: "31029384756292",
    namespace: "custom",
    key: "loyalty_tier",
    type: "single_line_text_field",
    value: "gold",
    ownerId: customerId,
    updatedAt: changedAt,
  },
  discount: {
    id: "1432958763204",
    gid: "gid://shopify/DiscountCodeNode/1432958763204",
    code: "WELCOME-7F3K",
    title: "Welcome 10%",
    status: "active",
    startsAt: placedAt,
    endsAt: null,
    usageLimit: 1,
  },
  graphql: {
    data: { shop: { name: "My Store", currencyCode: "USD" } },
    cost: {
      requestedQueryCost: 1,
      actualQueryCost: 1,
      throttleStatus: { maximumAvailable: 2000, currentlyAvailable: 1999, restoreRate: 100 },
    },
  },
} satisfies Record<string, JsonValue | ((family: EventFamily) => JsonValue)>;
