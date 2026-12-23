import type { JsonValue } from "../../graph.ts";
import { adminUrlOf, hasNextPageOf, listOf, nodesOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord, Values } from "./api.ts";
import { legacyIdOf } from "./input.ts";

function lowerOf(value: JsonValue | undefined) {
  return stringOf(value)?.toLowerCase() ?? null;
}

function amountOf(value: JsonValue | undefined) {
  if (typeof value === "number") return value;
  const text = stringOf(value);
  if (text === null || text.trim() === "") return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function moneyOf(bag: JsonValue | undefined) {
  return amountOf(recordOf(recordOf(bag)?.shopMoney)?.amount);
}

function idsOf(node: JsonRecord | null) {
  const gid = stringOf(node?.id);
  return { id: legacyIdOf(gid), gid };
}

function tagsOf(value: JsonValue | undefined) {
  return listOf(value).filter((tag): tag is string => typeof tag === "string");
}

export function addressOf(value: JsonValue | undefined): JsonValue {
  const address = recordOf(value);
  if (!address) return null;
  return {
    name: stringOf(address.name),
    company: stringOf(address.company),
    address1: stringOf(address.address1),
    address2: stringOf(address.address2),
    city: stringOf(address.city),
    province: stringOf(address.province),
    provinceCode: stringOf(address.provinceCode),
    zip: stringOf(address.zip),
    country: stringOf(address.country),
    countryCode: stringOf(address.countryCodeV2),
    phone: stringOf(address.phone),
  };
}

function contactOf(customer: JsonRecord) {
  return {
    email: stringOf(recordOf(customer.defaultEmailAddress)?.emailAddress),
    phone: stringOf(recordOf(customer.defaultPhoneNumber)?.phoneNumber),
    firstName: stringOf(customer.firstName),
    lastName: stringOf(customer.lastName),
    name: stringOf(customer.displayName),
  };
}

function buyerOf(value: JsonValue | undefined): JsonValue {
  const customer = recordOf(value);
  return customer ? { ...idsOf(customer), ...contactOf(customer) } : null;
}

function lineItemOf(item: JsonRecord): JsonValue {
  return {
    ...idsOf(item),
    title: stringOf(item.title),
    variantTitle: stringOf(item.variantTitle),
    sku: stringOf(item.sku),
    quantity: numberOf(item.quantity) ?? 0,
    price: moneyOf(item.originalUnitPriceSet),
    variantId: legacyIdOf(stringOf(recordOf(item.variant)?.id)),
    productId: legacyIdOf(stringOf(recordOf(item.product)?.id)),
  };
}

export function orderOf(values: Values, value: JsonValue | undefined): JsonRecord {
  const order = recordOf(value);
  if (!order) throw new Error("Shopify did not return an order.");
  const ids = idsOf(order);
  return {
    ...ids,
    name: stringOf(order.name),
    email: stringOf(order.email),
    phone: stringOf(order.phone),
    note: stringOf(order.note),
    tags: tagsOf(order.tags),
    financialStatus: lowerOf(order.displayFinancialStatus),
    fulfillmentStatus: lowerOf(order.displayFulfillmentStatus),
    currency: stringOf(order.currencyCode),
    total: moneyOf(order.totalPriceSet),
    subtotal: moneyOf(order.subtotalPriceSet),
    tax: moneyOf(order.totalTaxSet),
    shipping: moneyOf(order.totalShippingPriceSet),
    discounts: moneyOf(order.totalDiscountsSet),
    discountCodes: tagsOf(order.discountCodes),
    isTest: order.test === true,
    createdAt: stringOf(order.createdAt),
    updatedAt: stringOf(order.updatedAt),
    processedAt: stringOf(order.processedAt),
    cancelledAt: stringOf(order.cancelledAt),
    closedAt: stringOf(order.closedAt),
    cancelReason: lowerOf(order.cancelReason),
    customer: buyerOf(order.customer),
    shippingAddress: addressOf(order.shippingAddress),
    billingAddress: addressOf(order.billingAddress),
    lineItems: nodesOf(order.lineItems).map(lineItemOf),
    hasMoreLineItems: hasNextPageOf(order.lineItems),
    statusUrl: stringOf(order.statusPageUrl),
    adminUrl: ids.id ? adminUrlOf(values, `orders/${ids.id}`) : null,
  };
}

export function customerOf(values: Values, value: JsonValue | undefined): JsonRecord {
  const customer = recordOf(value);
  if (!customer) throw new Error("Shopify did not return a customer.");
  const ids = idsOf(customer);
  const spent = recordOf(customer.amountSpent);
  return {
    ...ids,
    ...contactOf(customer),
    note: stringOf(customer.note),
    tags: tagsOf(customer.tags),
    state: lowerOf(customer.state),
    emailMarketing: lowerOf(recordOf(customer.defaultEmailAddress)?.marketingState),
    orderCount: amountOf(customer.numberOfOrders) ?? 0,
    amountSpent: amountOf(spent?.amount),
    currency: stringOf(spent?.currencyCode),
    defaultAddress: addressOf(customer.defaultAddress),
    createdAt: stringOf(customer.createdAt),
    updatedAt: stringOf(customer.updatedAt),
    adminUrl: ids.id ? adminUrlOf(values, `customers/${ids.id}`) : null,
  };
}

export function variantOf(value: JsonValue | undefined): JsonRecord {
  const variant = recordOf(value);
  if (!variant) throw new Error("Shopify did not return a variant.");
  const product = recordOf(variant.product);
  return {
    ...idsOf(variant),
    title: stringOf(variant.title),
    sku: stringOf(variant.sku),
    barcode: stringOf(nodesOf(variant.barcodes)[0]?.value),
    price: amountOf(variant.price),
    compareAtPrice: amountOf(variant.compareAtPrice),
    inventoryQuantity: numberOf(variant.inventoryQuantity),
    inventoryItemId: legacyIdOf(stringOf(recordOf(variant.inventoryItem)?.id)),
    ...(product
      ? { productId: legacyIdOf(stringOf(product.id)), productTitle: stringOf(product.title) }
      : {}),
  };
}

export function productOf(values: Values, value: JsonValue | undefined): JsonRecord {
  const product = recordOf(value);
  if (!product) throw new Error("Shopify did not return a product.");
  const ids = idsOf(product);
  const range = recordOf(product.priceRangeV2);
  const lowest = recordOf(range?.minVariantPrice);
  const image = recordOf(recordOf(recordOf(product.featuredMedia)?.preview)?.image);
  return {
    ...ids,
    title: stringOf(product.title),
    handle: stringOf(product.handle),
    description: stringOf(product.descriptionHtml),
    vendor: stringOf(product.vendor),
    productType: stringOf(product.productType),
    tags: tagsOf(product.tags),
    status: lowerOf(product.status),
    totalInventory: numberOf(product.totalInventory),
    minPrice: amountOf(lowest?.amount),
    maxPrice: amountOf(recordOf(range?.maxVariantPrice)?.amount),
    currency: stringOf(lowest?.currencyCode),
    imageUrl: stringOf(image?.url),
    url: stringOf(product.onlineStoreUrl),
    variants: nodesOf(product.variants).map(variantOf),
    hasMoreVariants: hasNextPageOf(product.variants),
    createdAt: stringOf(product.createdAt),
    updatedAt: stringOf(product.updatedAt),
    adminUrl: ids.id ? adminUrlOf(values, `products/${ids.id}`) : null,
  };
}

function quantitiesOf(level: JsonRecord) {
  const quantities: Record<string, number> = {};
  for (const entry of listOf(level.quantities)) {
    const name = stringOf(recordOf(entry)?.name);
    if (name) quantities[name] = numberOf(recordOf(entry)?.quantity) ?? 0;
  }
  return quantities;
}

export function levelOf(value: JsonRecord): JsonRecord {
  const location = recordOf(value.location);
  const quantities = quantitiesOf(value);
  return {
    locationId: legacyIdOf(stringOf(location?.id)),
    locationName: stringOf(location?.name),
    available: quantities.available ?? 0,
    onHand: quantities.on_hand ?? 0,
    committed: quantities.committed ?? 0,
    incoming: quantities.incoming ?? 0,
  };
}

export function inventoryOf(variant: JsonRecord): JsonRecord {
  const item = recordOf(variant.inventoryItem);
  const product = recordOf(variant.product);
  const levels = nodesOf(item?.inventoryLevels).map(levelOf);
  return {
    variantId: legacyIdOf(stringOf(variant.id)),
    inventoryItemId: legacyIdOf(stringOf(item?.id)),
    sku: stringOf(variant.sku),
    productId: legacyIdOf(stringOf(product?.id)),
    productTitle: stringOf(product?.title),
    variantTitle: stringOf(variant.title),
    isTracked: item?.tracked === true,
    available: levels.reduce((total, level) => total + (numberOf(level.available) ?? 0), 0),
    locations: levels,
  };
}

export function locationOf(value: JsonRecord): JsonRecord {
  const address = recordOf(value.address);
  return {
    ...idsOf(value),
    name: stringOf(value.name),
    isActive: value.isActive === true,
    fulfillsOnlineOrders: value.fulfillsOnlineOrders === true,
    city: stringOf(address?.city),
    province: stringOf(address?.province),
    country: stringOf(address?.country),
    countryCode: stringOf(address?.countryCode),
  };
}
