import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, WebhookParseResult } from "../contract.ts";
import { isEnclosedQuery } from "../search-query.ts";
import {
  apiHosts,
  callShopify,
  callShopifyWithCost,
  clientSecretOf,
  hasNextPageOf,
  isRecord,
  listNodes,
  listOf,
  maxListResults,
  mutate,
  nodesOf,
  recordOf,
  shopOf,
  stringOf,
} from "./api.ts";
import type { Call, JsonRecord } from "./api.ts";
import {
  amountOf,
  choices,
  customerRefOf,
  gidOf,
  isBlank,
  jsonRecordOf,
  legacyIdOf,
  limitOf,
  linesOf,
  metafieldOwners,
  optionalText,
  orderRefOf,
  orders,
  percentOf,
  productRefOf,
  requiredText,
  taggable,
  tagsOf,
  termOf,
  timeOf,
  variantRefOf,
  wholeNumberOf,
  withoutEmpty,
} from "./input.ts";
import type { ResourceKind } from "./input.ts";
import {
  cancelOutput,
  customerListOutput,
  customerOutput,
  deletedOutput,
  discountOutput,
  eventOutput,
  fulfillmentOutput,
  graphqlOutput,
  inventoryOutput,
  locationListOutput,
  metafieldOutput,
  orderListOutput,
  orderOutput,
  productListOutput,
  productOutput,
  tagsOutput,
  variantOutput,
} from "./outputs.ts";
import { mutations, queries } from "./queries.ts";
import { shopifySamples } from "./samples.ts";
import { shopifySetup } from "./setup.ts";
import { customerOf, inventoryOf, locationOf, orderOf, productOf, variantOf } from "./shape.ts";
import {
  customEvent,
  eventChoices,
  eventPayloadOf,
  eventValues,
  familyOf,
  rejectionOf,
  topicOf,
} from "./webhook.ts";

type Config = Record<string, JsonValue>;

type Sorting = { sortKey: string; reverse: boolean };

const defaultLimit = 50;

const orderPageSize = 8;
const listedLineItems = 10;
const allLineItems = 100;
const maxOrderItems = 250;

const productPageSize = 12;
const listedVariants = 10;
const allVariants = 100;

const customerPageSize = 50;

const fulfillAction = "CREATE_FULFILLMENT";

const threeDecimalCurrencies = ["BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"];

const orderStatuses = ["any", "open", "closed", "cancelled"] as const;

const paymentStatuses = [
  "any",
  "paid",
  "pending",
  "authorized",
  "partially_paid",
  "partially_refunded",
  "refunded",
  "voided",
] as const;

const fulfillmentStatuses = ["any", "unfulfilled", "partial", "fulfilled"] as const;

const cancelReasons = ["other", "customer", "inventory", "fraud", "declined", "staff"] as const;

const productStatuses = ["any", "active", "draft", "archived"] as const;

const newProductStatuses = ["draft", "active"] as const;

const changedProductStatuses = ["keep", "active", "draft", "archived"] as const;

const inventoryActions = ["set", "adjust"] as const;

const tagActions = ["add", "remove"] as const;

const discountTypes = ["percentage", "amount"] as const;

const metafieldTypes = [
  "single_line_text_field",
  "multi_line_text_field",
  "number_integer",
  "number_decimal",
  "boolean",
  "date",
  "date_time",
  "url",
  "json",
] as const;

const sortings: Record<(typeof orders)[number], Sorting> = {
  newest: { sortKey: "CREATED_AT", reverse: true },
  oldest: { sortKey: "CREATED_AT", reverse: false },
  updated: { sortKey: "UPDATED_AT", reverse: true },
};

const codeAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const orderField: FieldSpec = {
  kind: "text",
  name: "order",
  label: "Order",
  placeholder: "#1001",
  help: "The order number with its #, the order ID, or the address of the order in the Shopify admin.",
};

const customerField: FieldSpec = {
  kind: "text",
  name: "customer",
  label: "Customer",
  placeholder: "jane.doe@example.com",
  help: "An email address, a phone number, or the customer ID.",
};

const productField: FieldSpec = {
  kind: "text",
  name: "product",
  label: "Product",
  placeholder: "blue-cotton-shirt",
  help: "The product ID, its handle, or the address of the product in the admin or the store.",
};

const variantField: FieldSpec = {
  kind: "text",
  name: "variant",
  label: "Variant",
  placeholder: "SHIRT-BLU-M",
  help: "A SKU or a variant ID. Start a SKU made only of digits with sku: so it is not read as an ID.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const orderByField: FieldSpec = {
  kind: "select",
  name: "sort",
  label: "Order",
  options: [
    { value: "newest", label: "Newest first" },
    { value: "oldest", label: "Oldest first" },
    { value: "updated", label: "Last changed first" },
  ],
};

const queryField: FieldSpec = {
  kind: "text",
  name: "query",
  label: "Search",
  help: "Optional. Words to look for, or a filter in Shopify's search syntax.",
};

const tagsField: FieldSpec = {
  kind: "text",
  name: "tags",
  label: "Tags",
  placeholder: "vip, wholesale",
  help: "Separate tags with commas.",
};

const yesNoOptions = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

const limitConfig = z.json().default(String(defaultLimit));

const listDocs =
  "{ count, hasMore, items }. hasMore is true when Shopify has more than the most results asked for.";

const idDocs =
  "id is the number in the admin address and gid is the same ID in GraphQL form. Any field that takes an ID accepts either.";

const orderDocs = `{ id, gid, name, email, phone, note, tags, financialStatus, fulfillmentStatus, currency, total, subtotal, tax, shipping, discounts, discountCodes, isTest, createdAt, updatedAt, processedAt, cancelledAt, closedAt, cancelReason, customer, shippingAddress, billingAddress, lineItems, hasMoreLineItems, statusUrl, adminUrl }. ${idDocs} Amounts are numbers in the currency of the store. customer is { id, gid, email, phone, firstName, lastName, name } or null. Each line item is { id, gid, title, variantTitle, sku, quantity, price, variantId, productId }. adminUrl opens the order in the Shopify admin.`;

const customerDocs = `{ id, gid, email, phone, firstName, lastName, name, note, tags, state, emailMarketing, orderCount, amountSpent, currency, defaultAddress, createdAt, updatedAt, adminUrl }. ${idDocs}`;

const variantDocs =
  "{ id, gid, title, sku, barcode, price, compareAtPrice, inventoryQuantity, inventoryItemId }";

const productDocs = `{ id, gid, title, handle, description, vendor, productType, tags, status, totalInventory, minPrice, maxPrice, currency, imageUrl, url, variants, hasMoreVariants, createdAt, updatedAt, adminUrl }. ${idDocs} description is HTML. Each variant is ${variantDocs}.`;

const inventoryDocs =
  "{ variantId, inventoryItemId, sku, productId, productTitle, variantTitle, isTracked, available, locations }. available is the total over all locations. Each location is { locationId, locationName, available, onHand, committed, incoming }.";

const missingOrder =
  "Shopify could not find that order. Check the ID. An order older than 60 days needs the read_all_orders scope.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function requireField(name: string, message: string) {
  return (config: Config) => (isBlank(config[name]) ? message : null);
}

function ask(call: Call, query: string, variables: JsonRecord = {}) {
  return callShopify({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    query,
    variables,
  });
}

function change(call: Call, name: string, doing: string, query: string, variables: JsonRecord) {
  return mutate({
    http: call.http,
    values: call.installed,
    signal: call.signal,
    name,
    doing,
    query,
    variables,
  });
}

function list(
  call: Call,
  options: {
    field: string;
    query: string;
    variables: JsonRecord;
    max: number;
    pageSize: number;
  },
) {
  return listNodes({ http: call.http, values: call.installed, signal: call.signal, ...options });
}

function listOutput(items: JsonValue[], hasMore: boolean): JsonValue {
  return { count: items.length, hasMore, items };
}

function searchOf(parts: (string | null)[]) {
  const kept = parts.filter((part): part is string => part !== null);
  return kept.length > 0 ? kept.join(" AND ") : null;
}

function rawSearchOf(value: JsonValue) {
  const text = optionalText(value);
  if (text && !isEnclosedQuery(text)) {
    throw new Error("The search has a quote or parenthesis without its pair.");
  }
  return text ? `(${text})` : null;
}

function sinceOf(field: string, value: JsonValue, label: string) {
  const time = timeOf(value, label);
  return time ? `${field}:>='${time}'` : null;
}

function untilOf(field: string, value: JsonValue, label: string) {
  const time = timeOf(value, label);
  return time ? `${field}:<='${time}'` : null;
}

function tagTermOf(value: JsonValue) {
  const tag = optionalText(value);
  return tag ? termOf("tag", tag) : null;
}

async function orderGidOf(call: Call, value: JsonValue) {
  const ref = orderRefOf(value);
  if ("gid" in ref) return ref.gid;
  const data = await ask(call, queries.orderId, { query: termOf("name", ref.name) });
  const found = nodesOf(data.orders).filter(
    (node) => stringOf(node.name)?.toLowerCase() === ref.name.toLowerCase(),
  );
  const gid = stringOf(found[0]?.id);
  if (!gid) {
    throw new Error(
      `Shopify has no order named ${ref.name}. Use the order number with its #, such as #1001, or the order ID.`,
    );
  }
  return gid;
}

async function getOrder(call: Call, gid: string) {
  const data = await ask(call, queries.order, { id: gid, lineItems: allLineItems });
  if (!data.order) throw new Error(missingOrder);
  return orderOf(call.installed, data.order);
}

async function findCustomer(call: Call, value: JsonValue) {
  const ref = customerRefOf(value);
  if ("gid" in ref) return (await ask(call, queries.customer, { id: ref.gid })).customer ?? null;
  const identifier: JsonRecord =
    "email" in ref ? { emailAddress: ref.email } : { phoneNumber: ref.phone };
  const data = await ask(call, queries.customerByIdentifier, { identifier });
  return data.customerByIdentifier ?? null;
}

async function requireCustomer(call: Call, value: JsonValue) {
  const found = recordOf(await findCustomer(call, value));
  if (!found) {
    throw new Error(
      `Shopify has no customer for ${textOf(value).trim()}. Check the email address or the ID.`,
    );
  }
  return found;
}

async function findProduct(call: Call, value: JsonValue, variants: number) {
  const ref = productRefOf(value);
  const data =
    "gid" in ref
      ? await ask(call, queries.product, { id: ref.gid, variants })
      : await ask(call, queries.productByIdentifier, {
          identifier: { handle: ref.handle },
          variants,
        });
  const found = recordOf("gid" in ref ? data.product : data.productByIdentifier);
  if (!found) {
    throw new Error(
      `Shopify has no product for ${textOf(value).trim()}. Check the ID or the handle.`,
    );
  }
  return found;
}

async function withAllLevels(call: Call, variant: JsonRecord): Promise<JsonRecord> {
  const item = recordOf(variant.inventoryItem);
  let connection = recordOf(item?.inventoryLevels);
  if (!hasNextPageOf(connection)) return variant;
  const nodes = nodesOf(connection);
  while (hasNextPageOf(connection)) {
    const after = stringOf(recordOf(connection?.pageInfo)?.endCursor);
    if (!after) throw new Error("Shopify did not return every location of this variant.");
    const data = await ask(call, queries.stockLevels, { id: variant.id ?? null, after });
    connection = recordOf(recordOf(recordOf(data.productVariant)?.inventoryItem)?.inventoryLevels);
    nodes.push(...nodesOf(connection));
  }
  return { ...variant, inventoryItem: { ...item, inventoryLevels: { nodes } } };
}

async function moneyOf(call: Call, value: JsonValue, label: string) {
  const amount = amountOf(value, label);
  if (amount === null || !/\.\d{3}$/.test(amount)) return amount;
  const { shop } = await ask(call, queries.shopCurrency);
  const currency = stringOf(recordOf(shop)?.currencyCode) ?? "";
  if (threeDecimalCurrencies.includes(currency)) return amount;
  return String(Math.round(Math.round(Number(amount) * 1000) / 10) / 100);
}

async function findVariant(call: Call, value: JsonValue, detail: "variant" | "stock") {
  const complete = (found: JsonRecord) => (detail === "stock" ? withAllLevels(call, found) : found);
  const ref = variantRefOf(value);
  const entered = textOf(value).trim();
  if ("gid" in ref) {
    const query = detail === "stock" ? queries.stock : queries.variant;
    const found = recordOf((await ask(call, query, { id: ref.gid })).productVariant);
    if (found) return complete(found);
    if (ref.isCertain) throw new Error(`Shopify has no variant with the ID ${entered}.`);
  }
  const sku = "sku" in ref ? ref.sku : entered;
  const query = detail === "stock" ? queries.stockBySku : queries.variantsBySku;
  const data = await ask(call, query, { query: termOf("sku", sku) });
  const matches = nodesOf(data.productVariants).filter(
    (node) => stringOf(node.sku)?.toLowerCase() === sku.toLowerCase(),
  );
  if (matches.length > 1) {
    throw new Error(`More than one variant has the SKU ${sku}. Use the variant ID instead.`);
  }
  const found = matches[0];
  if (!found) {
    throw new Error(
      "gid" in ref
        ? `Shopify has no variant with the ID or SKU ${entered}.`
        : `Shopify has no variant with the SKU ${sku}.`,
    );
  }
  return complete(found);
}

async function resourceGidOf(call: Call, kind: ResourceKind, value: JsonValue) {
  if (kind === "order") return orderGidOf(call, value);
  if (kind === "customer")
    return requiredText(stringOf((await requireCustomer(call, value)).id), "a customer");
  if (kind === "product") {
    return requiredText(stringOf((await findProduct(call, value, 1)).id), "a product");
  }
  if (kind === "variant") {
    return requiredText(stringOf((await findVariant(call, value, "variant")).id), "a variant");
  }
  return gidOf(value, kind);
}

function levelFor(stock: JsonRecord, value: JsonValue) {
  const levels = nodesOf(recordOf(stock.inventoryItem)?.inventoryLevels);
  const names = levels.map((level) => stringOf(recordOf(level.location)?.name) ?? "");
  const wanted = optionalText(value);
  if (!wanted) {
    if (levels.length === 1) return levels[0]!;
    throw new Error(
      levels.length === 0
        ? "This variant is not stocked at any location. Stock it at one in the Shopify admin first."
        : `This variant is stocked at more than one location. Enter one of: ${names.join(", ")}.`,
    );
  }
  const found = levels.find((level) => {
    const location = recordOf(level.location);
    const id = stringOf(location?.id);
    return (
      stringOf(location?.name)?.toLowerCase() === wanted.toLowerCase() ||
      id === wanted ||
      legacyIdOf(id) === wanted
    );
  });
  if (!found) {
    throw new Error(
      `This variant is not stocked at ${wanted}. Its locations are: ${names.join(", ") || "none"}.`,
    );
  }
  return found;
}

function randomCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (byte) => codeAlphabet[byte % codeAlphabet.length]).join("");
}

function metafieldKeyOf(value: JsonValue) {
  const text = requiredText(value, "a metafield key");
  const dot = text.indexOf(".");
  const namespace = dot > 0 ? text.slice(0, dot) : "custom";
  const key = dot > 0 ? text.slice(dot + 1) : text;
  if (!key || /\s/.test(text)) {
    throw new Error(
      `${text} is not a metafield key. Use a namespace and a key, such as custom.loyalty_tier.`,
    );
  }
  return { namespace, key };
}

function orderItemsOf(value: JsonValue) {
  const lines = linesOf(value);
  if (lines.length === 0) throw new Error("Enter at least one item.");
  if (lines.length > maxOrderItems) throw new Error(`Enter at most ${maxOrderItems} items.`);
  return lines.map((line) => {
    const counted = /^(\d+)\s*[x×*]\s+(.+)$/i.exec(line);
    const quantity = counted ? Number(counted[1]) : 1;
    if (quantity < 1)
      throw new Error(`${line} has no quantity. Start it with a number, such as 2 x SHIRT-BLU-M.`);
    return { quantity, variant: counted ? counted[2]!.trim() : line };
  });
}

export const shopifyPlugin = definePlugin({
  id: "shopify",
  name: "Shopify",
  description:
    "Start workflows from orders and other store events, and manage orders, customers, products and inventory.",
  icon: "CurrencyCircleDollar",
  hosts: apiHosts,
  installs: {
    store: {
      label: "Shopify store",
      description: "Read and change one store, and react to what happens in it.",
      setupGuide: "/general/plugins/shopify/#set-up",
      setup: shopifySetup,
      fields: [
        {
          kind: "text",
          name: "shop",
          label: "Store address",
          placeholder: "my-store.myshopify.com",
          help: "The myshopify.com address of the store, not its own domain.",
        },
        {
          kind: "text",
          name: "clientId",
          label: "Client ID",
          help: "From the Settings page of your app in the Shopify Dev Dashboard.",
        },
        {
          kind: "secret",
          name: "clientSecret",
          label: "Client secret",
          placeholder: "shpss_...",
        },
        {
          kind: "secret",
          name: "accessToken",
          label: "Admin API access token",
          placeholder: "shpat_...",
          help: "Only for an app that was made inside the store admin. Leave empty for a Dev Dashboard app.",
          optional: true,
        },
      ],
      test: async ({ values, http, signal }) => {
        const data = await callShopify({ http, values, signal, query: queries.shop });
        const name = stringOf(recordOf(data.shop)?.name) ?? "Shopify";
        const scopes = listOf(recordOf(data.currentAppInstallation)?.accessScopes)
          .map((scope) => stringOf(recordOf(scope)?.handle))
          .filter((scope) => scope !== null);
        return scopes.length > 0
          ? `Connected to ${name}. The app has these scopes: ${scopes.join(", ")}.`
          : `Connected to ${name}. The app has no scopes yet, so add them to a version of the app in the Dev Dashboard.`;
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Shopify Event",
      description:
        "Start the workflow when an order is placed or paid, a customer signs up, a product changes or stock moves.",
      keyPrefix: "shopify_event",
      install: "store",
      docs: {
        result:
          "{ topic, webhookId, eventId, shop, triggeredAt, id, gid, data, payload }. topic is what happened, such as orders/create. id is the ID of the order, customer or product, as text, and every Shopify node accepts it, so Get Order with {{ trigger.id }} reads the order in full. data is what Shopify sent with its names in camel case, for example data.totalPrice, data.customer.email or data.lineItems. Shopify sends amounts as text and tags as one comma separated text here. payload is the same content untouched. Runs only while the workflow is published and on. Turning the workflow on adds a webhook to the store and turning it off removes it. Each request is checked against the client secret. Shopify can deliver an event twice, so use webhookId to skip repeats. Shopify removes the webhook when deliveries keep failing for four hours, so turn the workflow off and on again after a long outage.",
      },
      output: (config) => eventOutput(familyOf(config.event)),
      sample: (config) => shopifySamples.event(familyOf(config.event)),
      config: z.object({
        event: z.enum(eventValues).default("order_created"),
        topic: z.json().default(""),
        filter: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "event",
          label: "Event",
          options: [
            ...eventChoices.map((choice) => ({ value: choice.value, label: choice.label })),
            { value: customEvent, label: "Another webhook topic" },
          ],
        },
        {
          kind: "text",
          name: "topic",
          label: "Topic",
          placeholder: "orders/edited",
          help: "Any topic from Shopify's list of webhook topics.",
          showWhen: { field: "event", equals: [customEvent] },
        },
        {
          kind: "text",
          name: "filter",
          label: "Only when",
          placeholder: "total_price:>=100",
          help: "Optional. A filter in Shopify's search syntax that the event has to match, checked by Shopify before it sends anything.",
        },
      ],
      validate: (config) =>
        config.event === customEvent && isBlank(config.topic) ? "Enter a webhook topic." : null,
      method: () => "POST",
      parse: async ({ request, config, installed }) => {
        const rejection = await rejectionOf(request, clientSecretOf(installed));
        if (rejection) return answerOf(401, { error: rejection });
        const topic = request.headers["x-shopify-topic"];
        if (!topic) return answerOf(401, { error: "The request has no Shopify topic." });
        if (request.headers["x-shopify-shop-domain"]?.toLowerCase() !== shopOf(installed)) {
          return answerOf(401, { error: "The request is not from the store of this plugin." });
        }
        const isOther = topicOf("custom", topic) !== topicOf(config.event, config.topic);
        if (isOther || !isRecord(request.body)) return answerOf(200, { skipped: true });
        return { payload: eventPayloadOf(request.body, request.headers) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const call = { http, installed, signal };
        const variables = {
          topic: topicOf(config.event, config.topic),
          webhookSubscription: withoutEmpty({
            uri: webhookUrl,
            filter: optionalText(config.filter),
          }),
        };
        const stale = await ask(call, queries.webhooks, { uri: webhookUrl });
        for (const item of nodesOf(stale.webhookSubscriptions)) {
          await ask(call, mutations.webhookDelete, { id: item.id ?? null });
        }
        const payload = await change(
          call,
          "webhookSubscriptionCreate",
          "add the webhook",
          mutations.webhookCreate,
          variables,
        );
        const id = stringOf(recordOf(payload.webhookSubscription)?.id);
        if (!id) throw new Error("Shopify did not return the webhook it created.");
        return { id };
      },
      disable: async ({ installed, http, signal, state }) => {
        const id = isRecord(state) ? stringOf(state.id) : null;
        if (!id) return;
        await ask({ http, installed, signal }, mutations.webhookDelete, { id });
      },
    },
  },
  actions: {
    get_order: {
      label: "Get Order",
      description: "Look up an order by its number or ID.",
      keyPrefix: "order",
      install: "store",
      docs: { result: `An order with ${orderDocs}` },
      output: orderOutput,
      sample: shopifySamples.order,
      config: z.object({ order: z.json().default("") }),
      fields: [orderField],
      validate: requireField("order", "Enter an order."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        return { output: await getOrder(call, await orderGidOf(call, config.order)) };
      },
    },
    find_orders: {
      label: "Find Orders",
      description: "List orders, filtered by payment, shipping, customer, tag or date.",
      keyPrefix: "orders",
      install: "store",
      docs: {
        result: `${listDocs} Each item is an order as returned by Get Order, with up to ${listedLineItems} line items. Orders older than 60 days are left out unless the app has the read_all_orders scope.`,
      },
      output: orderListOutput,
      sample: shopifySamples.orderList,
      config: z.object({
        status: z.enum(orderStatuses).default("any"),
        payment: z.enum(paymentStatuses).default("any"),
        fulfillment: z.enum(fulfillmentStatuses).default("any"),
        customer: z.json().default(""),
        tag: z.json().default(""),
        since: z.json().default(""),
        until: z.json().default(""),
        query: z.json().default(""),
        sort: z.enum(orders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "open", label: "Open" },
            { value: "closed", label: "Archived" },
            { value: "cancelled", label: "Cancelled" },
          ],
        },
        {
          kind: "select",
          name: "payment",
          label: "Payment",
          options: [
            { value: "any", label: "Any payment state" },
            { value: "paid", label: "Paid" },
            { value: "pending", label: "Pending" },
            { value: "authorized", label: "Authorized" },
            { value: "partially_paid", label: "Partially paid" },
            { value: "partially_refunded", label: "Partially refunded" },
            { value: "refunded", label: "Refunded" },
            { value: "voided", label: "Voided" },
          ],
        },
        {
          kind: "select",
          name: "fulfillment",
          label: "Shipping",
          options: [
            { value: "any", label: "Any shipping state" },
            { value: "unfulfilled", label: "Unfulfilled" },
            { value: "partial", label: "Partially fulfilled" },
            { value: "fulfilled", label: "Fulfilled" },
          ],
        },
        {
          kind: "text",
          name: "customer",
          label: "Customer email",
          placeholder: "jane.doe@example.com",
          help: "Optional. Only orders placed with this email address.",
        },
        { kind: "text", name: "tag", label: "Tag", help: "Optional. Only orders with this tag." },
        {
          kind: "text",
          name: "since",
          label: "Placed after",
          placeholder: "2026-12-01",
          help: "Optional. A date, or a date and time.",
        },
        {
          kind: "text",
          name: "until",
          label: "Placed before",
          placeholder: "2026-12-31",
          help: "Optional. A date, or a date and time.",
        },
        queryField,
        orderByField,
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const email = optionalText(config.customer);
        const result = await list(
          { http, installed, signal },
          {
            field: "orders",
            query: queries.orders,
            max: limitOf(config.limit, defaultLimit),
            pageSize: orderPageSize,
            variables: {
              lineItems: listedLineItems,
              ...sortings[config.sort],
              query: searchOf([
                config.status === "any" ? null : `status:${config.status}`,
                config.payment === "any" ? null : `financial_status:${config.payment}`,
                config.fulfillment === "any" ? null : `fulfillment_status:${config.fulfillment}`,
                email ? termOf("email", email) : null,
                tagTermOf(config.tag),
                sinceOf("created_at", config.since, "Placed after"),
                untilOf("created_at", config.until, "Placed before"),
                rawSearchOf(config.query),
              ]),
            },
          },
        );
        return {
          output: listOutput(
            result.items.map((item) => orderOf(installed, item)),
            result.hasMore,
          ),
        };
      },
    },
    update_order: {
      label: "Update Order",
      description: "Change the note, the email address or the tags of an order.",
      keyPrefix: "updated_order",
      install: "store",
      docs: {
        result: `The order after the change, with ${orderDocs} A field left empty keeps its value.`,
      },
      output: orderOutput,
      sample: shopifySamples.order,
      config: z.object({
        order: z.json().default(""),
        note: z.json().default(""),
        email: z.json().default(""),
        tags: z.json().default(""),
      }),
      fields: [
        orderField,
        { kind: "textarea", name: "note", label: "Note", rows: 3, help: "Optional." },
        { kind: "text", name: "email", label: "Email", help: "Optional." },
        {
          ...tagsField,
          help: "Optional. Replaces every tag of the order. Use Change Tags to add or remove some.",
        },
      ],
      validate: requireField("order", "Enter an order."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const changes = withoutEmpty({
          note: optionalText(config.note),
          email: optionalText(config.email),
          tags: isBlank(config.tags) ? null : tagsOf(config.tags),
        });
        if (Object.keys(changes).length === 0)
          throw new Error("Fill in at least one field to change.");
        const payload = await change(
          call,
          "orderUpdate",
          "update the order",
          mutations.orderUpdate,
          {
            input: { id: await orderGidOf(call, config.order), ...changes },
            lineItems: allLineItems,
          },
        );
        return { output: orderOf(installed, payload.order) };
      },
    },
    cancel_order: {
      label: "Cancel Order",
      description: "Cancel an order, and choose whether to refund and restock it.",
      keyPrefix: "cancelled_order",
      install: "store",
      docs: {
        result:
          "{ cancelled, orderId }. Shopify cancels the order in the background, so it can take a moment before Get Order shows it as cancelled.",
      },
      output: cancelOutput,
      sample: shopifySamples.cancel,
      config: z.object({
        order: z.json().default(""),
        reason: z.enum(cancelReasons).default("other"),
        refund: z.enum(choices).default("no"),
        restock: z.enum(choices).default("yes"),
        notify: z.enum(choices).default("no"),
        staffNote: z.json().default(""),
      }),
      fields: [
        orderField,
        {
          kind: "select",
          name: "reason",
          label: "Reason",
          options: [
            { value: "other", label: "Other" },
            { value: "customer", label: "The customer asked" },
            { value: "inventory", label: "Out of stock" },
            { value: "fraud", label: "Fraud" },
            { value: "declined", label: "Payment declined" },
            { value: "staff", label: "Staff mistake" },
          ],
        },
        {
          kind: "select",
          name: "refund",
          label: "Refund the payment",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "restock",
          label: "Put the items back in stock",
          options: yesNoOptions,
        },
        {
          kind: "select",
          name: "notify",
          label: "Email the customer",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "staffNote",
          label: "Staff note",
          help: "Optional. Shown to staff on the order, not to the customer.",
        },
      ],
      validate: requireField("order", "Enter an order."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const orderId = await orderGidOf(call, config.order);
        await change(call, "orderCancel", "cancel the order", mutations.orderCancel, {
          orderId,
          reason: config.reason.toUpperCase(),
          restock: config.restock === "yes",
          notifyCustomer: config.notify === "yes",
          staffNote: optionalText(config.staffNote),
          refundMethod: config.refund === "yes" ? { originalPaymentMethodsRefund: true } : null,
        });
        return { output: { cancelled: true, orderId: legacyIdOf(orderId) } };
      },
    },
    fulfill_order: {
      label: "Fulfill Order",
      description: "Mark an order as shipped, with a tracking number for the customer.",
      keyPrefix: "fulfillment",
      install: "store",
      docs: {
        result:
          "{ id, gid, status, trackingNumber, trackingCompany, trackingUrl, orderId, createdAt }. Everything on the order that is still waiting to ship is fulfilled at once. Fails when the order has nothing left to fulfill.",
      },
      output: fulfillmentOutput,
      sample: shopifySamples.fulfillment,
      config: z.object({
        order: z.json().default(""),
        trackingNumber: z.json().default(""),
        trackingCompany: z.json().default(""),
        trackingUrl: z.json().default(""),
        notify: z.enum(choices).default("yes"),
      }),
      fields: [
        orderField,
        { kind: "text", name: "trackingNumber", label: "Tracking number", help: "Optional." },
        {
          kind: "text",
          name: "trackingCompany",
          label: "Carrier",
          placeholder: "UPS",
          help: "Optional. With a carrier Shopify knows, the tracking link is made for you.",
        },
        {
          kind: "text",
          name: "trackingUrl",
          label: "Tracking link",
          help: "Optional. Only needed for a carrier Shopify does not know.",
        },
        {
          kind: "select",
          name: "notify",
          label: "Email the customer",
          options: yesNoOptions,
        },
      ],
      validate: requireField("order", "Enter an order."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const orderId = await orderGidOf(call, config.order);
        const order = recordOf((await ask(call, queries.fulfillmentOrders, { id: orderId })).order);
        if (!order) throw new Error(missingOrder);
        const waiting = nodesOf(order.fulfillmentOrders);
        const open = waiting.filter((item) =>
          listOf(item.supportedActions).some((entry) => recordOf(entry)?.action === fulfillAction),
        );
        if (open.length === 0) {
          const name = stringOf(order.name) ?? "The order";
          const isOnHold = waiting.some((item) => item.status === "ON_HOLD");
          throw new Error(
            isOnHold
              ? `${name} cannot be fulfilled while its fulfillment is on hold. Release the hold in the Shopify admin first.`
              : `${name} has nothing left to fulfill.`,
          );
        }
        const tracking = withoutEmpty({
          number: optionalText(config.trackingNumber),
          company: optionalText(config.trackingCompany),
          url: optionalText(config.trackingUrl),
        });
        const payload = await change(
          call,
          "fulfillmentCreate",
          "fulfill the order",
          mutations.fulfillmentCreate,
          {
            fulfillment: {
              lineItemsByFulfillmentOrder: open.map((item) => ({
                fulfillmentOrderId: item.id ?? null,
              })),
              notifyCustomer: config.notify === "yes",
              ...(Object.keys(tracking).length > 0 ? { trackingInfo: tracking } : {}),
            },
          },
        );
        const fulfillment = recordOf(payload.fulfillment);
        const gid = stringOf(fulfillment?.id);
        const sent = nodesOf({ nodes: fulfillment?.trackingInfo ?? [] })[0];
        return {
          output: {
            id: legacyIdOf(gid),
            gid,
            status: stringOf(fulfillment?.status)?.toLowerCase() ?? null,
            trackingNumber: stringOf(sent?.number),
            trackingCompany: stringOf(sent?.company),
            trackingUrl: stringOf(sent?.url),
            orderId: legacyIdOf(orderId),
            createdAt: stringOf(fulfillment?.createdAt),
          },
        };
      },
    },
    create_order: {
      label: "Create Order",
      description: "Add an order for products in the store, for a sale made somewhere else.",
      keyPrefix: "new_order",
      install: "store",
      docs: {
        result: `The new order with ${orderDocs} Each item is a SKU or a variant ID, with a quantity in front when it is more than one. Items are sold at their price in the store, and stock is taken off as for any order.`,
      },
      output: orderOutput,
      sample: shopifySamples.order,
      config: z.object({
        items: z.json().default(""),
        email: z.json().default(""),
        note: z.json().default(""),
        tags: z.json().default(""),
        paid: z.enum(choices).default("yes"),
        receipt: z.enum(choices).default("no"),
      }),
      fields: [
        {
          kind: "textarea",
          name: "items",
          label: "Items",
          rows: 3,
          placeholder: "2 x SHIRT-BLU-M\nCAP-RED",
          help: "One item per line, as a SKU or a variant ID. Start a line with a number and an x for more than one.",
        },
        {
          kind: "text",
          name: "email",
          label: "Customer email",
          placeholder: "jane.doe@example.com",
          help: "Optional. The customer is added to the store when the address is new.",
        },
        { kind: "textarea", name: "note", label: "Note", rows: 2, help: "Optional." },
        { ...tagsField, help: "Optional. Separate tags with commas." },
        {
          kind: "select",
          name: "paid",
          label: "Payment",
          options: [
            { value: "yes", label: "Already paid" },
            { value: "no", label: "Payment pending" },
          ],
        },
        {
          kind: "select",
          name: "receipt",
          label: "Email a receipt",
          options: yesNoOptions,
        },
      ],
      validate: requireField("items", "Enter at least one item."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const quantities = new Map<JsonValue, number>();
        for (const item of orderItemsOf(config.items)) {
          const variantId = (await findVariant(call, item.variant, "variant")).id ?? null;
          quantities.set(variantId, (quantities.get(variantId) ?? 0) + item.quantity);
        }
        const lineItems = Array.from(quantities, ([variantId, quantity]) => ({
          variantId,
          quantity,
        }));
        const email = optionalText(config.email);
        const tags = tagsOf(config.tags);
        const payload = await change(
          call,
          "orderCreate",
          "create the order",
          mutations.orderCreate,
          {
            order: withoutEmpty({
              lineItems,
              email,
              customer: email ? { toUpsert: { email } } : null,
              note: optionalText(config.note),
              tags: tags.length > 0 ? tags : null,
              financialStatus: config.paid === "yes" ? "PAID" : "PENDING",
            }),
            options: {
              sendReceipt: config.receipt === "yes",
              inventoryBehaviour: "DECREMENT_OBEYING_POLICY",
            },
            lineItems: allLineItems,
          },
        );
        return { output: orderOf(installed, payload.order) };
      },
    },
    get_customer: {
      label: "Get Customer",
      description: "Look up a customer by email address, phone number or ID.",
      keyPrefix: "customer",
      install: "store",
      docs: { result: `A customer with ${customerDocs} Fails when no customer matches.` },
      output: customerOutput,
      sample: shopifySamples.customer,
      config: z.object({ customer: z.json().default("") }),
      fields: [customerField],
      validate: requireField("customer", "Enter a customer."),
      run: async ({ config, installed, http, signal }) => {
        const found = await requireCustomer({ http, installed, signal }, config.customer);
        return { output: customerOf(installed, found) };
      },
    },
    find_customers: {
      label: "Find Customers",
      description: "Search customers by name, email address, tag or sign-up date.",
      keyPrefix: "customers",
      install: "store",
      docs: {
        result: `${listDocs} Each item is a customer as returned by Get Customer. With an email address in Search and Most results set to 1, an empty items list tells you the customer is new.`,
      },
      output: customerListOutput,
      sample: shopifySamples.customerList,
      config: z.object({
        query: z.json().default(""),
        tag: z.json().default(""),
        since: z.json().default(""),
        sort: z.enum(orders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        {
          ...queryField,
          placeholder: "jane",
          help: "Optional. A name or an email address, or a filter in Shopify's search syntax.",
        },
        {
          kind: "text",
          name: "tag",
          label: "Tag",
          help: "Optional. Only customers with this tag.",
        },
        {
          kind: "text",
          name: "since",
          label: "Added after",
          placeholder: "2026-12-01",
          help: "Optional. A date, or a date and time.",
        },
        orderByField,
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const result = await list(
          { http, installed, signal },
          {
            field: "customers",
            query: queries.customers,
            max: limitOf(config.limit, defaultLimit),
            pageSize: customerPageSize,
            variables: {
              ...sortings[config.sort],
              query: searchOf([
                tagTermOf(config.tag),
                sinceOf("customer_date", config.since, "Added after"),
                rawSearchOf(config.query),
              ]),
            },
          },
        );
        return {
          output: listOutput(
            result.items.map((item) => customerOf(installed, item)),
            result.hasMore,
          ),
        };
      },
    },
    create_customer: {
      label: "Create Customer",
      description: "Add a customer to the store.",
      keyPrefix: "new_customer",
      install: "store",
      docs: {
        result: `The new customer with ${customerDocs} Fails when the email address or the phone number is already taken.`,
      },
      output: customerOutput,
      sample: shopifySamples.customer,
      config: z.object({
        email: z.json().default(""),
        phone: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        note: z.json().default(""),
        tags: z.json().default(""),
        emailMarketing: z.enum(choices).default("no"),
      }),
      fields: [
        { kind: "text", name: "email", label: "Email", placeholder: "jane.doe@example.com" },
        {
          kind: "text",
          name: "phone",
          label: "Phone",
          placeholder: "+16135550123",
          help: "Optional. With the country code.",
        },
        { kind: "text", name: "firstName", label: "First name", help: "Optional." },
        { kind: "text", name: "lastName", label: "Last name", help: "Optional." },
        { kind: "textarea", name: "note", label: "Note", rows: 2, help: "Optional." },
        { ...tagsField, help: "Optional. Separate tags with commas." },
        {
          kind: "select",
          name: "emailMarketing",
          label: "Subscribed to marketing email",
          help: "Choose Yes only when the person agreed to it.",
          options: yesNoOptions,
        },
      ],
      validate: (config) =>
        isBlank(config.email) && isBlank(config.phone) && isBlank(config.firstName)
          ? "Enter an email address, a phone number or a name."
          : null,
      run: async ({ config, installed, http, signal }) => {
        const email = optionalText(config.email);
        const tags = tagsOf(config.tags);
        const payload = await change(
          { http, installed, signal },
          "customerCreate",
          "create the customer",
          mutations.customerCreate,
          {
            input: withoutEmpty({
              email,
              phone: optionalText(config.phone),
              firstName: optionalText(config.firstName),
              lastName: optionalText(config.lastName),
              note: optionalText(config.note),
              tags: tags.length > 0 ? tags : null,
              emailMarketingConsent:
                email && config.emailMarketing === "yes"
                  ? { marketingState: "SUBSCRIBED", marketingOptInLevel: "SINGLE_OPT_IN" }
                  : null,
            }),
          },
        );
        return { output: customerOf(installed, payload.customer) };
      },
    },
    update_customer: {
      label: "Update Customer",
      description: "Change the name, contact details, note or tags of a customer.",
      keyPrefix: "updated_customer",
      install: "store",
      docs: {
        result: `The customer after the change, with ${customerDocs} A field left empty keeps its value.`,
      },
      output: customerOutput,
      sample: shopifySamples.customer,
      config: z.object({
        customer: z.json().default(""),
        email: z.json().default(""),
        phone: z.json().default(""),
        firstName: z.json().default(""),
        lastName: z.json().default(""),
        note: z.json().default(""),
        tags: z.json().default(""),
      }),
      fields: [
        customerField,
        { kind: "text", name: "email", label: "New email", help: "Optional." },
        { kind: "text", name: "phone", label: "Phone", help: "Optional." },
        { kind: "text", name: "firstName", label: "First name", help: "Optional." },
        { kind: "text", name: "lastName", label: "Last name", help: "Optional." },
        { kind: "textarea", name: "note", label: "Note", rows: 2, help: "Optional." },
        {
          ...tagsField,
          help: "Optional. Replaces every tag of the customer. Use Change Tags to add or remove some.",
        },
      ],
      validate: requireField("customer", "Enter a customer."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const changes = withoutEmpty({
          email: optionalText(config.email),
          phone: optionalText(config.phone),
          firstName: optionalText(config.firstName),
          lastName: optionalText(config.lastName),
          note: optionalText(config.note),
          tags: isBlank(config.tags) ? null : tagsOf(config.tags),
        });
        if (Object.keys(changes).length === 0)
          throw new Error("Fill in at least one field to change.");
        const found = await requireCustomer(call, config.customer);
        const payload = await change(
          call,
          "customerUpdate",
          "update the customer",
          mutations.customerUpdate,
          { input: { id: found.id ?? null, ...changes } },
        );
        return { output: customerOf(installed, payload.customer) };
      },
    },
    get_product: {
      label: "Get Product",
      description: "Look up a product by its ID or handle.",
      keyPrefix: "product",
      install: "store",
      docs: { result: `A product with ${productDocs}` },
      output: productOutput,
      sample: shopifySamples.product,
      config: z.object({ product: z.json().default("") }),
      fields: [productField],
      validate: requireField("product", "Enter a product."),
      run: async ({ config, installed, http, signal }) => {
        const found = await findProduct({ http, installed, signal }, config.product, allVariants);
        return { output: productOf(installed, found) };
      },
    },
    find_products: {
      label: "Find Products",
      description: "Search products by title, status, vendor, type or tag.",
      keyPrefix: "products",
      install: "store",
      docs: {
        result: `${listDocs} Each item is a product as returned by Get Product, with up to ${listedVariants} variants.`,
      },
      output: productListOutput,
      sample: shopifySamples.productList,
      config: z.object({
        query: z.json().default(""),
        status: z.enum(productStatuses).default("any"),
        vendor: z.json().default(""),
        productType: z.json().default(""),
        tag: z.json().default(""),
        sort: z.enum(orders).default("newest"),
        limit: limitConfig,
      }),
      fields: [
        {
          ...queryField,
          placeholder: "shirt",
          help: "Optional. Words from the title, or a filter in Shopify's search syntax.",
        },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "draft", label: "Draft" },
            { value: "archived", label: "Archived" },
          ],
        },
        { kind: "text", name: "vendor", label: "Vendor", help: "Optional." },
        { kind: "text", name: "productType", label: "Product type", help: "Optional." },
        { kind: "text", name: "tag", label: "Tag", help: "Optional. Only products with this tag." },
        orderByField,
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const vendor = optionalText(config.vendor);
        const productType = optionalText(config.productType);
        const result = await list(
          { http, installed, signal },
          {
            field: "products",
            query: queries.products,
            max: limitOf(config.limit, defaultLimit),
            pageSize: productPageSize,
            variables: {
              variants: listedVariants,
              ...sortings[config.sort],
              query: searchOf([
                config.status === "any" ? null : `status:${config.status}`,
                vendor ? termOf("vendor", vendor) : null,
                productType ? termOf("product_type", productType) : null,
                tagTermOf(config.tag),
                rawSearchOf(config.query),
              ]),
            },
          },
        );
        return {
          output: listOutput(
            result.items.map((item) => productOf(installed, item)),
            result.hasMore,
          ),
        };
      },
    },
    create_product: {
      label: "Create Product",
      description: "Add a product with a price, a SKU and images.",
      keyPrefix: "new_product",
      install: "store",
      docs: {
        result: `The new product with ${productDocs} The product has one variant, which gets the price and the SKU. Images are fetched by Shopify from their links after the product is made, so imageUrl can be empty at first.`,
      },
      output: productOutput,
      sample: shopifySamples.product,
      config: z.object({
        title: z.json().default(""),
        description: z.json().default(""),
        price: z.json().default(""),
        compareAtPrice: z.json().default(""),
        sku: z.json().default(""),
        vendor: z.json().default(""),
        productType: z.json().default(""),
        tags: z.json().default(""),
        images: z.json().default(""),
        status: z.enum(newProductStatuses).default("draft"),
      }),
      fields: [
        { kind: "text", name: "title", label: "Title" },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 4,
          help: "Optional. HTML works here.",
        },
        { kind: "text", name: "price", label: "Price", placeholder: "29.50", help: "Optional." },
        {
          kind: "text",
          name: "compareAtPrice",
          label: "Compare-at price",
          help: "Optional. The price before a sale, shown crossed out.",
        },
        { kind: "text", name: "sku", label: "SKU", help: "Optional." },
        { kind: "text", name: "vendor", label: "Vendor", help: "Optional." },
        { kind: "text", name: "productType", label: "Product type", help: "Optional." },
        { ...tagsField, help: "Optional. Separate tags with commas." },
        {
          kind: "textarea",
          name: "images",
          label: "Image links",
          rows: 2,
          placeholder: "https://example.com/shirt.jpg",
          help: "Optional. One public link per line.",
        },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "draft", label: "Draft, hidden from customers" },
            { value: "active", label: "Active" },
          ],
        },
      ],
      validate: requireField("title", "Enter a title."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const tags = tagsOf(config.tags);
        const variantChanges = withoutEmpty({
          price: await moneyOf(call, config.price, "Price"),
          compareAtPrice: await moneyOf(call, config.compareAtPrice, "Compare-at price"),
          inventoryItem: optionalText(config.sku) ? { sku: optionalText(config.sku) } : null,
        });
        const payload = await change(
          call,
          "productCreate",
          "create the product",
          mutations.productCreate,
          {
            product: withoutEmpty({
              title: requiredText(config.title, "a title"),
              descriptionHtml: optionalText(config.description),
              vendor: optionalText(config.vendor),
              productType: optionalText(config.productType),
              tags: tags.length > 0 ? tags : null,
              status: config.status.toUpperCase(),
            }),
            media: [...new Set(linesOf(config.images))].map((link) => ({
              originalSource: link,
              mediaContentType: "IMAGE",
            })),
            variants: allVariants,
          },
        );
        const created = recordOf(payload.product);
        const variantId = stringOf(nodesOf(created?.variants)[0]?.id);
        if (!created || !variantId || Object.keys(variantChanges).length === 0) {
          return { output: productOf(installed, created) };
        }
        try {
          await change(
            call,
            "productVariantsBulkUpdate",
            "set the price and the SKU of the new product",
            mutations.variantsUpdate,
            { productId: created.id ?? null, variants: [{ id: variantId, ...variantChanges }] },
          );
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          const isRemoved = await change(
            call,
            "productDelete",
            "delete the new product",
            mutations.productDelete,
            { input: { id: created.id ?? null } },
          ).then(
            () => true,
            () => false,
          );
          throw new Error(
            isRemoved
              ? `${reason} The new product was deleted again, so nothing was added.`
              : `${reason} The product ${legacyIdOf(stringOf(created.id))} was still created without them. Delete it, or set them with Update Variant.`,
          );
        }
        const data = await ask(call, queries.product, {
          id: created.id ?? null,
          variants: allVariants,
        });
        return { output: productOf(installed, data.product ?? created) };
      },
    },
    update_product: {
      label: "Update Product",
      description: "Change the title, description, status, vendor, type or tags of a product.",
      keyPrefix: "updated_product",
      install: "store",
      docs: {
        result: `The product after the change, with ${productDocs} A field left empty keeps its value. Use Update Variant for prices and SKUs.`,
      },
      output: productOutput,
      sample: shopifySamples.product,
      config: z.object({
        product: z.json().default(""),
        title: z.json().default(""),
        description: z.json().default(""),
        status: z.enum(changedProductStatuses).default("keep"),
        vendor: z.json().default(""),
        productType: z.json().default(""),
        tags: z.json().default(""),
      }),
      fields: [
        productField,
        { kind: "text", name: "title", label: "Title", help: "Optional." },
        {
          kind: "textarea",
          name: "description",
          label: "Description",
          rows: 4,
          help: "Optional. HTML works here.",
        },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "keep", label: "Keep as it is" },
            { value: "active", label: "Active" },
            { value: "draft", label: "Draft" },
            { value: "archived", label: "Archived" },
          ],
        },
        { kind: "text", name: "vendor", label: "Vendor", help: "Optional." },
        { kind: "text", name: "productType", label: "Product type", help: "Optional." },
        {
          ...tagsField,
          help: "Optional. Replaces every tag of the product. Use Change Tags to add or remove some.",
        },
      ],
      validate: requireField("product", "Enter a product."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const changes = withoutEmpty({
          title: optionalText(config.title),
          descriptionHtml: optionalText(config.description),
          status: config.status === "keep" ? null : config.status.toUpperCase(),
          vendor: optionalText(config.vendor),
          productType: optionalText(config.productType),
          tags: isBlank(config.tags) ? null : tagsOf(config.tags),
        });
        if (Object.keys(changes).length === 0)
          throw new Error("Fill in at least one field to change.");
        const found = await findProduct(call, config.product, 1);
        const payload = await change(
          call,
          "productUpdate",
          "update the product",
          mutations.productUpdate,
          { product: { id: found.id ?? null, ...changes }, variants: allVariants },
        );
        return { output: productOf(installed, payload.product) };
      },
    },
    delete_product: {
      label: "Delete Product",
      description: "Delete a product and its variants for good.",
      keyPrefix: "deleted_product",
      install: "store",
      docs: { result: "{ deleted, id }. This cannot be undone." },
      output: deletedOutput,
      sample: shopifySamples.deleted,
      config: z.object({ product: z.json().default("") }),
      fields: [productField],
      validate: requireField("product", "Enter a product."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const found = await findProduct(call, config.product, 1);
        const payload = await change(
          call,
          "productDelete",
          "delete the product",
          mutations.productDelete,
          { input: { id: found.id ?? null } },
        );
        return {
          output: { deleted: true, id: legacyIdOf(stringOf(payload.deletedProductId)) },
        };
      },
    },
    update_variant: {
      label: "Update Variant",
      description: "Change the price, compare-at price, SKU or barcode of a variant.",
      keyPrefix: "variant",
      install: "store",
      docs: {
        result: `The variant after the change, with ${variantDocs}, productId and productTitle. A field left empty keeps its value.`,
      },
      output: variantOutput,
      sample: shopifySamples.variant,
      config: z.object({
        variant: z.json().default(""),
        price: z.json().default(""),
        compareAtPrice: z.json().default(""),
        sku: z.json().default(""),
        barcode: z.json().default(""),
      }),
      fields: [
        variantField,
        { kind: "text", name: "price", label: "Price", placeholder: "29.50", help: "Optional." },
        {
          kind: "text",
          name: "compareAtPrice",
          label: "Compare-at price",
          help: "Optional. The price before a sale, shown crossed out.",
        },
        { kind: "text", name: "sku", label: "New SKU", help: "Optional." },
        { kind: "text", name: "barcode", label: "Barcode", help: "Optional." },
      ],
      validate: requireField("variant", "Enter a variant ID or SKU."),
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const sku = optionalText(config.sku);
        const changes = withoutEmpty({
          price: await moneyOf(call, config.price, "Price"),
          compareAtPrice: await moneyOf(call, config.compareAtPrice, "Compare-at price"),
          barcodes: optionalText(config.barcode) ? [{ value: optionalText(config.barcode) }] : null,
          inventoryItem: sku ? { sku } : null,
        });
        if (Object.keys(changes).length === 0)
          throw new Error("Fill in at least one field to change.");
        const found = await findVariant(call, config.variant, "variant");
        const payload = await change(
          call,
          "productVariantsBulkUpdate",
          "update the variant",
          mutations.variantsUpdate,
          {
            productId: recordOf(found.product)?.id ?? null,
            variants: [{ id: found.id ?? null, ...changes }],
          },
        );
        return { output: variantOf(nodesOf({ nodes: payload.productVariants ?? [] })[0] ?? found) };
      },
    },
    get_inventory: {
      label: "Get Inventory",
      description: "Read how many of a variant are in stock at each location.",
      keyPrefix: "inventory",
      install: "store",
      docs: { result: inventoryDocs },
      output: inventoryOutput,
      sample: shopifySamples.inventory,
      config: z.object({ variant: z.json().default("") }),
      fields: [variantField],
      validate: requireField("variant", "Enter a variant ID or SKU."),
      run: async ({ config, installed, http, signal }) => {
        const found = await findVariant({ http, installed, signal }, config.variant, "stock");
        return { output: inventoryOf(found) };
      },
    },
    update_inventory: {
      label: "Update Inventory",
      description: "Set the stock of a variant to a number, or add to it and take from it.",
      keyPrefix: "stock",
      install: "store",
      docs: {
        result: `The stock after the change, as ${inventoryDocs} Location can stay empty when the variant is stocked at one location only.`,
      },
      output: inventoryOutput,
      sample: shopifySamples.inventory,
      config: z.object({
        variant: z.json().default(""),
        action: z.enum(inventoryActions).default("set"),
        quantity: z.json().default(""),
        location: z.json().default(""),
      }),
      fields: [
        variantField,
        {
          kind: "select",
          name: "action",
          label: "Change",
          options: [
            { value: "set", label: "Set the stock to" },
            { value: "adjust", label: "Add to the stock" },
          ],
        },
        {
          kind: "text",
          name: "quantity",
          label: "Quantity",
          placeholder: "10",
          help: "A whole number. With Add to the stock, a negative number takes away.",
        },
        {
          kind: "text",
          name: "location",
          label: "Location",
          placeholder: "Main warehouse",
          help: "Optional. The name or the ID of a location. List Locations shows them.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.variant)) return "Enter a variant ID or SKU.";
        return isBlank(config.quantity) ? "Enter a quantity." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const quantity = wholeNumberOf(config.quantity, "Quantity");
        if (quantity === null) throw new Error("Enter a quantity.");
        if (config.action === "set" && quantity < 0) {
          throw new Error("Quantity must be zero or more when the stock is set to a number.");
        }
        const found = await findVariant(call, config.variant, "stock");
        const item = recordOf(found.inventoryItem);
        if (item?.tracked !== true) {
          throw new Error(
            "Shopify does not keep count of this variant. Turn on Track quantity for it in the Shopify admin first.",
          );
        }
        const level = levelFor(found, config.location);
        const target = {
          inventoryItemId: item.id ?? null,
          locationId: recordOf(level.location)?.id ?? null,
        };
        if (config.action === "set") {
          await change(call, "inventorySetQuantities", "set the stock", mutations.inventorySet, {
            key: crypto.randomUUID(),
            input: {
              name: "available",
              reason: "correction",
              quantities: [{ ...target, quantity, changeFromQuantity: null }],
            },
          });
        } else {
          await change(
            call,
            "inventoryAdjustQuantities",
            "change the stock",
            mutations.inventoryAdjust,
            {
              key: crypto.randomUUID(),
              input: {
                name: "available",
                reason: "correction",
                changes: [{ ...target, delta: quantity, changeFromQuantity: null }],
              },
            },
          );
        }
        return { output: inventoryOf(await findVariant(call, stringOf(found.id), "stock")) };
      },
    },
    list_locations: {
      label: "List Locations",
      description: "List the locations the store keeps stock at.",
      keyPrefix: "locations",
      install: "store",
      docs: {
        result:
          "{ count, items }. Each item is { id, gid, name, isActive, fulfillsOnlineOrders, city, province, country, countryCode }.",
      },
      output: locationListOutput,
      sample: shopifySamples.locations,
      config: z.object({}),
      fields: [],
      run: async ({ installed, http, signal }) => {
        const data = await ask({ http, installed, signal }, queries.locations);
        const items = nodesOf(data.locations).map(locationOf);
        return { output: { count: items.length, items } };
      },
    },
    change_tags: {
      label: "Change Tags",
      description: "Add tags to an order, customer or product, or remove them.",
      keyPrefix: "tags",
      install: "store",
      docs: {
        result:
          "{ id, gid, tags }. tags is every tag it has after the change. Other tags are left as they are.",
      },
      output: tagsOutput,
      sample: shopifySamples.tags,
      config: z.object({
        resource: z.enum(taggable).default("order"),
        id: z.json().default(""),
        action: z.enum(tagActions).default("add"),
        tags: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "resource",
          label: "On",
          options: [
            { value: "order", label: "An order" },
            { value: "customer", label: "A customer" },
            { value: "product", label: "A product" },
            { value: "draft_order", label: "A draft order" },
          ],
        },
        {
          kind: "text",
          name: "id",
          label: "Which one",
          placeholder: "#1001",
          help: "Its ID. An order also works by its number, a customer by email address and a product by its handle.",
        },
        {
          kind: "select",
          name: "action",
          label: "Change",
          options: [
            { value: "add", label: "Add tags" },
            { value: "remove", label: "Remove tags" },
          ],
        },
        tagsField,
      ],
      validate: (config) => {
        if (isBlank(config.id)) return "Enter what to tag.";
        return isBlank(config.tags) ? "Enter at least one tag." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const tags = tagsOf(config.tags);
        if (tags.length === 0) throw new Error("Enter at least one tag.");
        const id = await resourceGidOf(call, config.resource, config.id);
        const isAdding = config.action === "add";
        await change(
          call,
          isAdding ? "tagsAdd" : "tagsRemove",
          isAdding ? "add the tags" : "remove the tags",
          isAdding ? mutations.tagsAdd : mutations.tagsRemove,
          { id, tags },
        );
        const node = recordOf((await ask(call, queries.tags, { id })).node);
        return {
          output: {
            id: legacyIdOf(id),
            gid: id,
            tags: Array.isArray(node?.tags) ? node.tags : [],
          },
        };
      },
    },
    set_metafield: {
      label: "Set Metafield",
      description: "Save a custom value on an order, customer, product or variant.",
      keyPrefix: "metafield",
      install: "store",
      docs: {
        result:
          "{ id, namespace, key, type, value, ownerId, updatedAt }. The metafield is made when it does not exist yet, and replaced when it does.",
      },
      output: metafieldOutput,
      sample: shopifySamples.metafield,
      config: z.object({
        resource: z.enum(metafieldOwners).default("customer"),
        id: z.json().default(""),
        key: z.json().default(""),
        type: z.enum(metafieldTypes).default("single_line_text_field"),
        value: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "resource",
          label: "On",
          options: [
            { value: "order", label: "An order" },
            { value: "customer", label: "A customer" },
            { value: "product", label: "A product" },
            { value: "variant", label: "A variant" },
            { value: "draft_order", label: "A draft order" },
          ],
        },
        {
          kind: "text",
          name: "id",
          label: "Which one",
          help: "Its ID. An order also works by its number, a customer by email address, a product by its handle and a variant by its SKU.",
        },
        {
          kind: "text",
          name: "key",
          label: "Metafield",
          placeholder: "custom.loyalty_tier",
          help: "The namespace and the key, with a dot between them.",
        },
        {
          kind: "select",
          name: "type",
          label: "Type",
          help: "Must match the definition when the metafield has one in the Shopify admin.",
          options: [
            { value: "single_line_text_field", label: "Text" },
            { value: "multi_line_text_field", label: "Text with several lines" },
            { value: "number_integer", label: "Whole number" },
            { value: "number_decimal", label: "Decimal number" },
            { value: "boolean", label: "True or false" },
            { value: "date", label: "Date" },
            { value: "date_time", label: "Date and time" },
            { value: "url", label: "Link" },
            { value: "json", label: "JSON" },
          ],
        },
        { kind: "textarea", name: "value", label: "Value", rows: 2 },
      ],
      validate: (config) => {
        if (isBlank(config.id)) return "Enter what the metafield belongs to.";
        return isBlank(config.key) ? "Enter a metafield key." : null;
      },
      run: async ({ config, installed, http, signal }) => {
        const call = { http, installed, signal };
        const value =
          typeof config.value === "string" ? config.value : JSON.stringify(config.value ?? "");
        const ownerId = await resourceGidOf(call, config.resource, config.id);
        const payload = await change(
          call,
          "metafieldsSet",
          "save the metafield",
          mutations.metafieldsSet,
          {
            metafields: [{ ownerId, ...metafieldKeyOf(config.key), type: config.type, value }],
          },
        );
        const saved = nodesOf({ nodes: payload.metafields ?? [] })[0];
        return {
          output: {
            id: legacyIdOf(stringOf(saved?.id)),
            namespace: stringOf(saved?.namespace),
            key: stringOf(saved?.key),
            type: stringOf(saved?.type),
            value: stringOf(saved?.value),
            ownerId: legacyIdOf(ownerId),
            updatedAt: stringOf(saved?.updatedAt),
          },
        };
      },
    },
    create_discount_code: {
      label: "Create Discount Code",
      description: "Make a discount code for a percentage or an amount off an order.",
      keyPrefix: "discount",
      install: "store",
      docs: {
        result:
          "{ id, gid, code, title, status, startsAt, endsAt, usageLimit }. The code works for every customer and every product from now on. Leave Code empty to get a random one, which suits one code for each customer.",
      },
      output: discountOutput,
      sample: shopifySamples.discount,
      config: z.object({
        code: z.json().default(""),
        type: z.enum(discountTypes).default("percentage"),
        value: z.json().default(""),
        usageLimit: z.json().default(""),
        oncePerCustomer: z.enum(choices).default("yes"),
        endsAt: z.json().default(""),
        title: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "code",
          label: "Code",
          placeholder: "WELCOME10",
          help: "Optional. Leave empty for a random code.",
        },
        {
          kind: "select",
          name: "type",
          label: "Discount",
          options: [
            { value: "percentage", label: "A percentage off" },
            { value: "amount", label: "An amount off" },
          ],
        },
        {
          kind: "text",
          name: "value",
          label: "Value",
          placeholder: "10",
          help: "The percentage, such as 10 for 10%, or the amount in the currency of the store.",
        },
        {
          kind: "text",
          name: "usageLimit",
          label: "Total uses",
          placeholder: "1",
          help: "Optional. How many times the code can be used by everyone together.",
        },
        {
          kind: "select",
          name: "oncePerCustomer",
          label: "Once for each customer",
          options: yesNoOptions,
        },
        {
          kind: "text",
          name: "endsAt",
          label: "Ends",
          placeholder: "2026-12-31",
          help: "Optional. A date, or a date and time.",
        },
        {
          kind: "text",
          name: "title",
          label: "Name in the admin",
          help: "Optional. The code is used when this is empty.",
        },
      ],
      validate: requireField("value", "Enter a value."),
      run: async ({ config, installed, http, signal }) => {
        const code = optionalText(config.code) ?? randomCode();
        const amount =
          config.type === "amount"
            ? await moneyOf({ http, installed, signal }, config.value, "Value")
            : null;
        if (config.type === "amount" && (amount === null || Number(amount) === 0)) {
          throw new Error("Value must be an amount above zero.");
        }
        const usageLimit = wholeNumberOf(config.usageLimit, "Total uses");
        if (usageLimit !== null && usageLimit < 1) throw new Error("Total uses must be 1 or more.");
        const payload = await change(
          { http, installed, signal },
          "discountCodeBasicCreate",
          "create the discount code",
          mutations.discountCreate,
          {
            basicCodeDiscount: withoutEmpty({
              title: optionalText(config.title) ?? code,
              code,
              startsAt: new Date().toISOString(),
              endsAt: timeOf(config.endsAt, "Ends"),
              usageLimit,
              appliesOncePerCustomer: config.oncePerCustomer === "yes",
              context: { all: "ALL" },
              customerGets: {
                items: { all: true },
                value: amount
                  ? { discountAmount: { amount, appliesOnEachItem: false } }
                  : { percentage: percentOf(config.value, "Value") },
              },
            }),
          },
        );
        const node = recordOf(payload.codeDiscountNode);
        const discount = recordOf(node?.codeDiscount);
        const gid = stringOf(node?.id);
        return {
          output: {
            id: legacyIdOf(gid),
            gid,
            code: stringOf(nodesOf(discount?.codes)[0]?.code) ?? code,
            title: stringOf(discount?.title),
            status: stringOf(discount?.status)?.toLowerCase() ?? null,
            startsAt: stringOf(discount?.startsAt),
            endsAt: stringOf(discount?.endsAt),
            usageLimit: typeof discount?.usageLimit === "number" ? discount.usageLimit : null,
          },
        };
      },
    },
    graphql: {
      label: "Run GraphQL",
      description: "Send any query or mutation to the Shopify Admin API.",
      keyPrefix: "shopify",
      install: "store",
      docs: {
        result:
          "{ data, cost }. data is what Shopify returned for the query. cost is what the query cost against the rate limit. For anything the other nodes do not cover. A mutation that returns userErrors does not fail the node, so ask for userErrors { field message } and check them.",
      },
      output: graphqlOutput,
      sample: shopifySamples.graphql,
      config: z.object({
        query: z.json().default(""),
        variables: z.json().default(""),
      }),
      fields: [
        {
          kind: "textarea",
          name: "query",
          label: "Query",
          rows: 8,
          placeholder: "query ($id: ID!) {\n  order(id: $id) { name note }\n}",
        },
        {
          kind: "code",
          language: "json",
          name: "variables",
          label: "Variables (JSON)",
          placeholder: '{ "id": "gid://shopify/Order/5871342649412" }',
          help: "Optional. IDs here have to be in the gid://shopify/ form, which every Shopify node returns as gid.",
        },
      ],
      validate: requireField("query", "Enter a query."),
      run: async ({ config, installed, http, signal }) => {
        const result = await callShopifyWithCost({
          http,
          values: installed,
          signal,
          query: requiredText(config.query, "a query"),
          variables: jsonRecordOf(config.variables, "Variables") ?? {},
        });
        return { output: { data: result.data, cost: result.cost } };
      },
    },
  },
});
