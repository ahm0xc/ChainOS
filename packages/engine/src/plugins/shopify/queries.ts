const pageInfo = "pageInfo { hasNextPage endCursor }";

const address =
  "name company address1 address2 city province provinceCode zip country countryCodeV2 phone";

const money = "{ shopMoney { amount } }";

const buyer =
  "id displayName firstName lastName defaultEmailAddress { emailAddress } defaultPhoneNumber { phoneNumber }";

const order = `
  id name email phone note tags createdAt updatedAt processedAt cancelledAt closedAt cancelReason
  displayFinancialStatus displayFulfillmentStatus currencyCode test statusPageUrl discountCodes
  totalPriceSet ${money}
  subtotalPriceSet ${money}
  totalTaxSet ${money}
  totalShippingPriceSet ${money}
  totalDiscountsSet ${money}
  customer { ${buyer} }
  shippingAddress { ${address} }
  billingAddress { ${address} }
  lineItems(first: $lineItems) {
    nodes {
      id title variantTitle sku quantity
      originalUnitPriceSet ${money}
      variant { id }
      product { id }
    }
    pageInfo { hasNextPage }
  }`;

const customer = `
  id displayName firstName lastName note tags state numberOfOrders createdAt updatedAt
  amountSpent { amount currencyCode }
  defaultEmailAddress { emailAddress marketingState }
  defaultPhoneNumber { phoneNumber }
  defaultAddress { ${address} }`;

const variant =
  "id title sku price compareAtPrice inventoryQuantity inventoryItem { id } barcodes(first: 1) { nodes { value } }";

const product = `
  id title handle descriptionHtml vendor productType tags status totalInventory onlineStoreUrl
  createdAt updatedAt
  featuredMedia { preview { image { url } } }
  priceRangeV2 { minVariantPrice { amount currencyCode } maxVariantPrice { amount } }
  variants(first: $variants) {
    nodes { ${variant} }
    pageInfo { hasNextPage }
  }`;

const stockLevel = `
  location { id name }
  quantities(names: ["available", "on_hand", "committed", "incoming"]) { name quantity }`;

const stock = `
  id title sku
  product { id title }
  inventoryItem {
    id tracked
    inventoryLevels(first: 50) {
      nodes { ${stockLevel} }
      ${pageInfo}
    }
  }`;

export const queries = {
  shop: `query {
    shop { name }
    currentAppInstallation { accessScopes { handle } }
  }`,

  order: `query ($id: ID!, $lineItems: Int!) { order(id: $id) { ${order} } }`,

  orders: `query ($first: Int!, $after: String, $query: String, $sortKey: OrderSortKeys, $reverse: Boolean, $lineItems: Int!) {
    orders(first: $first, after: $after, query: $query, sortKey: $sortKey, reverse: $reverse) {
      nodes { ${order} }
      ${pageInfo}
    }
  }`,

  orderId: `query ($query: String!) { orders(first: 2, query: $query) { nodes { id name } } }`,

  fulfillmentOrders: `query ($id: ID!) {
    order(id: $id) {
      id name
      fulfillmentOrders(first: 50) {
        nodes { id status supportedActions { action } }
      }
    }
  }`,

  customer: `query ($id: ID!) { customer(id: $id) { ${customer} } }`,

  customerByIdentifier: `query ($identifier: CustomerIdentifierInput!) {
    customerByIdentifier(identifier: $identifier) { ${customer} }
  }`,

  customers: `query ($first: Int!, $after: String, $query: String, $sortKey: CustomerSortKeys, $reverse: Boolean) {
    customers(first: $first, after: $after, query: $query, sortKey: $sortKey, reverse: $reverse) {
      nodes { ${customer} }
      ${pageInfo}
    }
  }`,

  product: `query ($id: ID!, $variants: Int!) { product(id: $id) { ${product} } }`,

  productByIdentifier: `query ($identifier: ProductIdentifierInput!, $variants: Int!) {
    productByIdentifier(identifier: $identifier) { ${product} }
  }`,

  products: `query ($first: Int!, $after: String, $query: String, $sortKey: ProductSortKeys, $reverse: Boolean, $variants: Int!) {
    products(first: $first, after: $after, query: $query, sortKey: $sortKey, reverse: $reverse) {
      nodes { ${product} }
      ${pageInfo}
    }
  }`,

  variant: `query ($id: ID!) { productVariant(id: $id) { ${variant} product { id title } } }`,

  variantsBySku: `query ($query: String!) {
    productVariants(first: 5, query: $query) { nodes { ${variant} product { id title } } }
  }`,

  stock: `query ($id: ID!) { productVariant(id: $id) { ${stock} } }`,

  stockBySku: `query ($query: String!) { productVariants(first: 5, query: $query) { nodes { ${stock} } } }`,

  stockLevels: `query ($id: ID!, $after: String) {
    productVariant(id: $id) {
      inventoryItem {
        inventoryLevels(first: 50, after: $after) {
          nodes { ${stockLevel} }
          ${pageInfo}
        }
      }
    }
  }`,

  shopCurrency: `query { shop { currencyCode } }`,

  locations: `query {
    locations(first: 100, includeInactive: true) {
      nodes { id name isActive fulfillsOnlineOrders address { city province country countryCode } }
    }
  }`,

  tags: `query ($id: ID!) {
    node(id: $id) {
      id
      ... on Order { tags }
      ... on Customer { tags }
      ... on Product { tags }
      ... on DraftOrder { tags }
    }
  }`,

  webhooks: `query ($uri: String!) {
    webhookSubscriptions(first: 25, uri: $uri) { nodes { id topic uri } }
  }`,
};

export const mutations = {
  webhookCreate: `mutation ($topic: WebhookSubscriptionTopic!, $webhookSubscription: WebhookSubscriptionInput!) {
    webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhookSubscription) {
      webhookSubscription { id }
      userErrors { field message }
    }
  }`,

  webhookDelete: `mutation ($id: ID!) {
    webhookSubscriptionDelete(id: $id) {
      deletedWebhookSubscriptionId
      userErrors { field message }
    }
  }`,

  orderUpdate: `mutation ($input: OrderInput!, $lineItems: Int!) {
    orderUpdate(input: $input) {
      order { ${order} }
      userErrors { field message }
    }
  }`,

  orderCancel: `mutation ($orderId: ID!, $reason: OrderCancelReason!, $restock: Boolean!, $notifyCustomer: Boolean, $staffNote: String, $refundMethod: OrderCancelRefundMethodInput) {
    orderCancel(orderId: $orderId, reason: $reason, restock: $restock, notifyCustomer: $notifyCustomer, staffNote: $staffNote, refundMethod: $refundMethod) {
      job { id }
      orderCancelUserErrors { field message }
    }
  }`,

  orderCreate: `mutation ($order: OrderCreateOrderInput!, $options: OrderCreateOptionsInput, $lineItems: Int!) {
    orderCreate(order: $order, options: $options) {
      order { ${order} }
      userErrors { field message }
    }
  }`,

  fulfillmentCreate: `mutation ($fulfillment: FulfillmentInput!) {
    fulfillmentCreate(fulfillment: $fulfillment) {
      fulfillment { id status createdAt trackingInfo { number company url } }
      userErrors { field message }
    }
  }`,

  inventorySet: `mutation ($input: InventorySetQuantitiesInput!, $key: String!) {
    inventorySetQuantities(input: $input) @idempotent(key: $key) {
      inventoryAdjustmentGroup { id }
      userErrors { field message }
    }
  }`,

  inventoryAdjust: `mutation ($input: InventoryAdjustQuantitiesInput!, $key: String!) {
    inventoryAdjustQuantities(input: $input) @idempotent(key: $key) {
      inventoryAdjustmentGroup { id }
      userErrors { field message }
    }
  }`,

  discountCreate: `mutation ($basicCodeDiscount: DiscountCodeBasicInput!) {
    discountCodeBasicCreate(basicCodeDiscount: $basicCodeDiscount) {
      codeDiscountNode {
        id
        codeDiscount {
          ... on DiscountCodeBasic {
            title status startsAt endsAt usageLimit
            codes(first: 1) { nodes { code } }
          }
        }
      }
      userErrors { field message }
    }
  }`,

  customerCreate: `mutation ($input: CustomerInput!) {
    customerCreate(input: $input) {
      customer { ${customer} }
      userErrors { field message }
    }
  }`,

  customerUpdate: `mutation ($input: CustomerInput!) {
    customerUpdate(input: $input) {
      customer { ${customer} }
      userErrors { field message }
    }
  }`,

  productCreate: `mutation ($product: ProductCreateInput!, $media: [CreateMediaInput!], $variants: Int!) {
    productCreate(product: $product, media: $media) {
      product { ${product} }
      userErrors { field message }
    }
  }`,

  productUpdate: `mutation ($product: ProductUpdateInput!, $variants: Int!) {
    productUpdate(product: $product) {
      product { ${product} }
      userErrors { field message }
    }
  }`,

  productDelete: `mutation ($input: ProductDeleteInput!) {
    productDelete(input: $input) {
      deletedProductId
      userErrors { field message }
    }
  }`,

  variantsUpdate: `mutation ($productId: ID!, $variants: [ProductVariantsBulkInput!]!) {
    productVariantsBulkUpdate(productId: $productId, variants: $variants) {
      productVariants { ${variant} product { id title } }
      userErrors { field message }
    }
  }`,

  tagsAdd: `mutation ($id: ID!, $tags: [String!]!) {
    tagsAdd(id: $id, tags: $tags) {
      node { id }
      userErrors { field message }
    }
  }`,

  tagsRemove: `mutation ($id: ID!, $tags: [String!]!) {
    tagsRemove(id: $id, tags: $tags) {
      node { id }
      userErrors { field message }
    }
  }`,

  metafieldsSet: `mutation ($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields { id namespace key type value updatedAt }
      userErrors { field message }
    }
  }`,
};
