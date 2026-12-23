import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";
import type { EventFamily } from "./webhook.ts";

const exampleTime = "2026-11-26T12:34:56Z";

const exampleOrderId = "5871342649412";

const exampleCustomerId = "7205928108228";

const exampleProductId = "8412937650372";

const exampleVariantId = "45121008763076";

const exampleLocationId = "72586952900";

function listOf(item: OutputShape, things: string) {
  return out.object({
    count: out.number(`How many ${things} are in items.`, 1),
    hasMore: out.boolean(`Whether Shopify has more ${things} than were asked for.`),
    items: out.list(item, `The ${things} that were found.`),
  });
}

function idFields(thing: string, id: string, type: string) {
  return {
    id: out.nullable(out.string(`The ID of the ${thing}, as in its admin address.`, id)),
    gid: out.nullable(
      out.string(`The same ID in the form the GraphQL API uses.`, `gid://shopify/${type}/${id}`),
    ),
  };
}

const addressOutput = out.nullable(
  out.object({
    name: out.nullable(out.string("The name of the person.", "Jane Doe")),
    company: out.nullable(out.string("The company.", "Acme Inc")),
    address1: out.nullable(out.string("The first line of the address.", "150 Elgin Street")),
    address2: out.nullable(out.string("The second line of the address.", "Suite 800")),
    city: out.nullable(out.string("The city.", "Ottawa")),
    province: out.nullable(out.string("The state or province.", "Ontario")),
    provinceCode: out.nullable(out.string("The code of the state or province.", "ON")),
    zip: out.nullable(out.string("The postal code.", "K2P 1L4")),
    country: out.nullable(out.string("The country.", "Canada")),
    countryCode: out.nullable(out.string("The two letter code of the country.", "CA")),
    phone: out.nullable(out.string("The phone number.", "+16135550123")),
  }),
);

const contactFields = {
  email: out.nullable(out.string("The email address.", "jane.doe@example.com")),
  phone: out.nullable(out.string("The phone number.", "+16135550123")),
  firstName: out.nullable(out.string("The first name.", "Jane")),
  lastName: out.nullable(out.string("The last name.", "Doe")),
  name: out.nullable(out.string("The full name.", "Jane Doe")),
};

const lineItemOutput = out.object({
  ...idFields("line item", "14829018374212", "LineItem"),
  title: out.nullable(out.string("The name of the product.", "Blue Cotton Shirt")),
  variantTitle: out.nullable(out.string("The name of the variant.", "Medium")),
  sku: out.nullable(out.string("The SKU.", "SHIRT-BLU-M")),
  quantity: out.number("How many were ordered.", 2),
  price: out.nullable(out.number("The price of one, before discounts.", 29.5)),
  variantId: out.nullable(out.string("The ID of the variant.", exampleVariantId)),
  productId: out.nullable(out.string("The ID of the product.", exampleProductId)),
});

export const orderOutput = out.object({
  ...idFields("order", exampleOrderId, "Order"),
  name: out.nullable(out.string("The order number as customers see it.", "#1001")),
  email: out.nullable(out.string("The email address on the order.", "jane.doe@example.com")),
  phone: out.nullable(out.string("The phone number on the order.", "+16135550123")),
  note: out.nullable(out.string("The note on the order.", "Leave at the front desk.")),
  tags: out.list(out.string(), "The tags of the order."),
  financialStatus: out.nullable(
    out.string("The payment state, such as paid, pending or refunded.", "paid"),
  ),
  fulfillmentStatus: out.nullable(
    out.string("The shipping state, such as unfulfilled or fulfilled.", "unfulfilled"),
  ),
  currency: out.nullable(out.string("The currency of the store.", "USD")),
  total: out.nullable(out.number("The total, with tax, shipping and discounts.", 68.4)),
  subtotal: out.nullable(out.number("The price of the items after discounts.", 59)),
  tax: out.nullable(out.number("The tax.", 4.4)),
  shipping: out.nullable(out.number("The shipping cost.", 5)),
  discounts: out.nullable(out.number("How much was taken off by discounts.", 0)),
  discountCodes: out.list(out.string(), "The discount codes that were used."),
  isTest: out.boolean("Whether it is a test order."),
  createdAt: out.nullable(out.string("When the order was placed.", exampleTime)),
  updatedAt: out.nullable(out.string("When the order was last changed.", exampleTime)),
  processedAt: out.nullable(out.string("When the order was processed.", exampleTime)),
  cancelledAt: out.nullable(out.string("When the order was cancelled.", exampleTime)),
  closedAt: out.nullable(out.string("When the order was archived.", exampleTime)),
  cancelReason: out.nullable(out.string("Why the order was cancelled.", "customer")),
  customer: out.nullable(
    out.object(
      { ...idFields("customer", exampleCustomerId, "Customer"), ...contactFields },
      "The customer who placed the order.",
    ),
  ),
  shippingAddress: addressOutput,
  billingAddress: addressOutput,
  lineItems: out.list(lineItemOutput, "The items that were ordered."),
  hasMoreLineItems: out.boolean("Whether the order has more items than are listed here."),
  statusUrl: out.nullable(
    out.string(
      "The page where the customer follows the order.",
      "https://my-store.myshopify.com/1234/orders/abc/authenticate?key=def",
    ),
  ),
  adminUrl: out.nullable(
    out.string(
      "The order in the Shopify admin.",
      `https://admin.shopify.com/store/my-store/orders/${exampleOrderId}`,
    ),
  ),
});

export const orderListOutput = listOf(orderOutput, "orders");

export const customerOutput = out.object({
  ...idFields("customer", exampleCustomerId, "Customer"),
  ...contactFields,
  note: out.nullable(out.string("The note on the customer.", "Prefers email.")),
  tags: out.list(out.string(), "The tags of the customer."),
  state: out.nullable(out.string("The state of the customer account.", "enabled")),
  emailMarketing: out.nullable(
    out.string("Whether the customer gets marketing email.", "subscribed"),
  ),
  orderCount: out.number("How many orders the customer has placed.", 3),
  amountSpent: out.nullable(out.number("How much the customer has spent.", 204.5)),
  currency: out.nullable(out.string("The currency of the amount spent.", "USD")),
  defaultAddress: addressOutput,
  createdAt: out.nullable(out.string("When the customer was added.", exampleTime)),
  updatedAt: out.nullable(out.string("When the customer was last changed.", exampleTime)),
  adminUrl: out.nullable(
    out.string(
      "The customer in the Shopify admin.",
      `https://admin.shopify.com/store/my-store/customers/${exampleCustomerId}`,
    ),
  ),
});

export const customerListOutput = listOf(customerOutput, "customers");

const variantFields = {
  ...idFields("variant", exampleVariantId, "ProductVariant"),
  title: out.nullable(out.string("The name of the variant.", "Medium")),
  sku: out.nullable(out.string("The SKU.", "SHIRT-BLU-M")),
  barcode: out.nullable(out.string("The barcode.", "012345678905")),
  price: out.nullable(out.number("The price.", 29.5)),
  compareAtPrice: out.nullable(out.number("The price before a sale.", 35)),
  inventoryQuantity: out.nullable(out.number("How many can be sold, over all locations.", 12)),
  inventoryItemId: out.nullable(out.string("The ID of the inventory item.", "47215873294532")),
};

export const variantOutput = out.object({
  ...variantFields,
  productId: out.nullable(out.string("The ID of the product.", exampleProductId)),
  productTitle: out.nullable(out.string("The name of the product.", "Blue Cotton Shirt")),
});

export const productOutput = out.object({
  ...idFields("product", exampleProductId, "Product"),
  title: out.nullable(out.string("The name of the product.", "Blue Cotton Shirt")),
  handle: out.nullable(out.string("The name used in the product's address.", "blue-cotton-shirt")),
  description: out.nullable(out.string("The description, as HTML.", "<p>Soft and light.</p>")),
  vendor: out.nullable(out.string("The vendor.", "Acme")),
  productType: out.nullable(out.string("The product type.", "Shirts")),
  tags: out.list(out.string(), "The tags of the product."),
  status: out.nullable(out.string("Either active, draft or archived.", "active")),
  totalInventory: out.nullable(out.number("How many can be sold, over all variants.", 36)),
  minPrice: out.nullable(out.number("The lowest variant price.", 29.5)),
  maxPrice: out.nullable(out.number("The highest variant price.", 32)),
  currency: out.nullable(out.string("The currency of the prices.", "USD")),
  imageUrl: out.nullable(
    out.string("The main image.", "https://cdn.shopify.com/s/files/1/0000/0001/files/shirt.jpg"),
  ),
  url: out.nullable(
    out.string(
      "The product in the online store, when it is published there.",
      "https://my-store.myshopify.com/products/blue-cotton-shirt",
    ),
  ),
  variants: out.list(out.object(variantFields), "The variants of the product."),
  hasMoreVariants: out.boolean("Whether the product has more variants than are listed here."),
  createdAt: out.nullable(out.string("When the product was added.", exampleTime)),
  updatedAt: out.nullable(out.string("When the product was last changed.", exampleTime)),
  adminUrl: out.nullable(
    out.string(
      "The product in the Shopify admin.",
      `https://admin.shopify.com/store/my-store/products/${exampleProductId}`,
    ),
  ),
});

export const productListOutput = listOf(productOutput, "products");

const levelOutput = out.object({
  locationId: out.nullable(out.string("The ID of the location.", exampleLocationId)),
  locationName: out.nullable(out.string("The name of the location.", "Main warehouse")),
  available: out.number("How many can be sold.", 12),
  onHand: out.number("How many are at the location.", 14),
  committed: out.number("How many belong to orders that are not shipped yet.", 2),
  incoming: out.number("How many are on their way to the location.", 0),
});

export const inventoryOutput = out.object({
  variantId: out.nullable(out.string("The ID of the variant.", exampleVariantId)),
  inventoryItemId: out.nullable(out.string("The ID of the inventory item.", "47215873294532")),
  sku: out.nullable(out.string("The SKU.", "SHIRT-BLU-M")),
  productId: out.nullable(out.string("The ID of the product.", exampleProductId)),
  productTitle: out.nullable(out.string("The name of the product.", "Blue Cotton Shirt")),
  variantTitle: out.nullable(out.string("The name of the variant.", "Medium")),
  isTracked: out.boolean("Whether Shopify keeps count of this variant."),
  available: out.number("How many can be sold, over all locations.", 12),
  locations: out.list(levelOutput, "The count at each location."),
});

export const locationListOutput = out.object({
  count: out.number("How many locations are in items.", 1),
  items: out.list(
    out.object({
      ...idFields("location", exampleLocationId, "Location"),
      name: out.nullable(out.string("The name of the location.", "Main warehouse")),
      isActive: out.boolean("Whether the location is in use."),
      fulfillsOnlineOrders: out.boolean("Whether online orders ship from it."),
      city: out.nullable(out.string("The city.", "Ottawa")),
      province: out.nullable(out.string("The state or province.", "Ontario")),
      country: out.nullable(out.string("The country.", "Canada")),
      countryCode: out.nullable(out.string("The two letter code of the country.", "CA")),
    }),
    "The locations of the store.",
  ),
});

export const fulfillmentOutput = out.object({
  ...idFields("fulfillment", "5340293562436", "Fulfillment"),
  status: out.nullable(out.string("The state of the fulfillment.", "success")),
  trackingNumber: out.nullable(out.string("The tracking number.", "1Z999AA10123456784")),
  trackingCompany: out.nullable(out.string("The carrier.", "UPS")),
  trackingUrl: out.nullable(
    out.string("The tracking page.", "https://www.ups.com/track?tracknum=1Z999AA10123456784"),
  ),
  orderId: out.nullable(out.string("The ID of the order.", exampleOrderId)),
  createdAt: out.nullable(out.string("When the fulfillment was made.", exampleTime)),
});

export const cancelOutput = out.object({
  cancelled: out.boolean("Whether Shopify accepted the cancellation."),
  orderId: out.nullable(out.string("The ID of the order.", exampleOrderId)),
});

export const deletedOutput = out.object({
  deleted: out.boolean("Whether it was deleted."),
  id: out.nullable(out.string("The ID of what was deleted.", exampleProductId)),
});

export const tagsOutput = out.object({
  id: out.nullable(out.string("The ID of what was tagged.", exampleOrderId)),
  gid: out.nullable(out.string("The same ID in the form the GraphQL API uses.")),
  tags: out.list(out.string(), "Every tag it has now."),
});

export const metafieldOutput = out.object({
  id: out.nullable(out.string("The ID of the metafield.", "31029384756292")),
  namespace: out.nullable(out.string("The namespace.", "custom")),
  key: out.nullable(out.string("The key.", "loyalty_tier")),
  type: out.nullable(out.string("The type.", "single_line_text_field")),
  value: out.nullable(out.string("The value, as text.", "gold")),
  ownerId: out.nullable(out.string("The ID of what it belongs to.", exampleCustomerId)),
  updatedAt: out.nullable(out.string("When it was last changed.", exampleTime)),
});

export const discountOutput = out.object({
  ...idFields("discount", "1432958763204", "DiscountCodeNode"),
  code: out.nullable(out.string("The code customers enter.", "WELCOME-7F3K")),
  title: out.nullable(out.string("The name of the discount in the admin.", "Welcome 10%")),
  status: out.nullable(out.string("Either active, scheduled or expired.", "active")),
  startsAt: out.nullable(out.string("When the code starts to work.", exampleTime)),
  endsAt: out.nullable(out.string("When the code stops working.", exampleTime)),
  usageLimit: out.nullable(out.number("How many times the code can be used in total.", 1)),
});

export const graphqlOutput = out.object({
  data: out.record("What Shopify returned for the query."),
  cost: out.nullable(out.record("What the query cost against the rate limit.")),
});

const eventFields = {
  topic: out.nullable(out.string("What happened.", "orders/create")),
  webhookId: out.nullable(
    out.string(
      "The ID of this delivery. Shopify repeats it when it sends the same delivery again.",
      "354ce77e-62d8-37ec-b73d-e5d0535cc45d",
    ),
  ),
  eventId: out.nullable(
    out.string("The ID of what happened in the store.", "98880550-7158-44d4-b7cd-2c97c8a091b5"),
  ),
  shop: out.nullable(out.string("The store the event came from.", "my-store.myshopify.com")),
  triggeredAt: out.nullable(out.string("When it happened.", exampleTime)),
};

const orderEventData = out.record("The order, with the names Shopify uses in camel case.", {
  id: out.number("The ID of the order.", 5871342649412),
  name: out.string("The order number as customers see it.", "#1001"),
  email: out.nullable(out.string("The email address on the order.", "jane.doe@example.com")),
  totalPrice: out.string("The total, as text.", "68.40"),
  currency: out.string("The currency.", "USD"),
  financialStatus: out.nullable(out.string("The payment state.", "paid")),
  fulfillmentStatus: out.nullable(out.string("The shipping state.", "fulfilled")),
  tags: out.string("The tags, separated by commas.", "vip"),
  createdAt: out.string("When the order was placed.", exampleTime),
  customer: out.optional(out.nullable(out.record("The customer who placed the order."))),
  shippingAddress: out.optional(out.nullable(out.record("Where the order ships to."))),
  lineItems: out.list(
    out.record("An item that was ordered.", {
      title: out.string("The name of the product.", "Blue Cotton Shirt"),
      quantity: out.number("How many were ordered.", 2),
      price: out.string("The price of one, as text.", "29.50"),
      sku: out.nullable(out.string("The SKU.", "SHIRT-BLU-M")),
    }),
    "The items that were ordered.",
  ),
});

const customerEventData = out.record("The customer, with the names Shopify uses in camel case.", {
  id: out.number("The ID of the customer.", 7205928108228),
  email: out.nullable(out.string("The email address.", "jane.doe@example.com")),
  firstName: out.nullable(out.string("The first name.", "Jane")),
  lastName: out.nullable(out.string("The last name.", "Doe")),
  phone: out.nullable(out.string("The phone number.", "+16135550123")),
  tags: out.string("The tags, separated by commas.", "vip"),
  createdAt: out.string("When the customer was added.", exampleTime),
});

const productEventData = out.record("The product, with the names Shopify uses in camel case.", {
  id: out.number("The ID of the product.", 8412937650372),
  title: out.string("The name of the product.", "Blue Cotton Shirt"),
  handle: out.string("The name used in the product's address.", "blue-cotton-shirt"),
  vendor: out.nullable(out.string("The vendor.", "Acme")),
  productType: out.nullable(out.string("The product type.", "Shirts")),
  status: out.string("Either active, draft or archived.", "active"),
  tags: out.string("The tags, separated by commas.", "summer"),
  variants: out.list(out.record("A variant of the product."), "The variants of the product."),
});

const inventoryEventData = out.record("The new count at one location.", {
  inventoryItemId: out.number("The ID of the inventory item.", 47215873294532),
  locationId: out.number("The ID of the location.", 72586952900),
  available: out.nullable(out.number("How many can be sold now.", 11)),
  updatedAt: out.string("When the count changed.", exampleTime),
});

const eventData: Record<EventFamily, OutputShape> = {
  order: orderEventData,
  customer: customerEventData,
  product: productEventData,
  inventory: inventoryEventData,
  other: out.record("What Shopify sent, with its names in camel case."),
};

export function eventOutput(family: EventFamily) {
  return out.object({
    ...eventFields,
    id: out.nullable(
      out.string("The ID of the order, customer or product the event is about.", exampleOrderId),
    ),
    gid: out.nullable(
      out.string(
        "The same ID in the form the GraphQL API uses.",
        `gid://shopify/Order/${exampleOrderId}`,
      ),
    ),
    data: eventData[family],
    payload: out.record("The payload exactly as Shopify sent it."),
  });
}
