import type { JsonValue } from "../../graph.ts";
import type { revenueTypes } from "./input.ts";
import { eventPayloadOf } from "./webhook.ts";

const customerId = "4c1f7e2a-9b3d-4e8a-b5c6-2d7f0a1e3b94";

const projectId = "proj5e6f7a8b";

const entitlementId = "entla1b2c3d4e5";

const productId = "prod1a2b3c4d5e";

const purchasedAt = "2026-01-07T12:32:04.000Z";

const periodEndsAt = "2026-02-07T12:32:04.000Z";

const activeEntitlements = [{ entitlementId, expiresAt: periodEndsAt }];

const premium = { id: entitlementId, lookupKey: "premium", displayName: "Premium" };

const customer = {
  id: customerId,
  projectId,
  firstSeenAt: "2025-11-20T08:14:55.301Z",
  lastSeenAt: "2026-01-14T19:02:41.877Z",
  lastSeenAppVersion: "2.4.1",
  lastSeenCountry: "US",
  lastSeenPlatform: "android",
  lastSeenPlatformVersion: "35",
  activeEntitlements,
} satisfies JsonValue;

const attributes = [
  { name: "$email", value: "jane.doe@example.com", updatedAt: "2025-11-20T08:16:02.114Z" },
  { name: "$displayName", value: "Jane Doe", updatedAt: "2025-11-20T08:16:02.114Z" },
];

const event = {
  type: "INITIAL_PURCHASE",
  id: "3f2b8c1e-5d4a-4e7b-9c6f-1a2b3c4d5e6f",
  app_id: "app1a2b3c4",
  event_timestamp_ms: 1767789127512,
  product_id: "com.example.premium.monthly",
  period_type: "NORMAL",
  purchased_at_ms: 1767789124000,
  expiration_at_ms: 1770467524000,
  environment: "PRODUCTION",
  entitlement_id: null,
  entitlement_ids: ["premium"],
  presented_offering_id: "default",
  transaction_id: "2000000812345678",
  original_transaction_id: "2000000812345678",
  is_family_share: false,
  country_code: "US",
  app_user_id: customerId,
  aliases: [customerId],
  original_app_user_id: customerId,
  currency: "USD",
  price: 9.99,
  price_in_purchased_currency: 9.99,
  subscriber_attributes: {
    $email: { value: "jane.doe@example.com", updated_at_ms: 1763626495301 },
  },
  store: "APP_STORE",
  takehome_percentage: 0.7,
  offer_code: null,
  tax_percentage: 0.0,
  commission_percentage: 0.3,
} satisfies JsonValue;

const revenue = {
  startDate: "2026-01-01",
  endDate: "2026-01-31",
  currency: "USD",
  value: 12345.67,
};

export const revenuecatSamples = {
  event: eventPayloadOf({ api_version: "1.0", event }),
  get_customer: {
    ...customer,
    attributes,
    entitlementIds: [entitlementId],
  } satisfies JsonValue,
  list_customers: { count: 1, hasMore: false, items: [customer] } satisfies JsonValue,
  check_entitlement: {
    customerId,
    entitlementId,
    hasAccess: true,
    expiresAt: periodEndsAt,
  } satisfies JsonValue,
  set_attributes: { customerId, attributes } satisfies JsonValue,
  list_subscriptions: {
    count: 1,
    hasMore: false,
    items: [
      {
        id: "sub1ab2c3d4e5",
        customerId,
        originalCustomerId: customerId,
        productId,
        startsAt: purchasedAt,
        currentPeriodStartsAt: purchasedAt,
        currentPeriodEndsAt: periodEndsAt,
        endsAt: periodEndsAt,
        givesAccess: true,
        pendingPayment: false,
        autoRenewalStatus: "will_renew",
        status: "active",
        totalRevenueInUsd: {
          currency: "USD",
          gross: 9.99,
          commission: 3.0,
          tax: 0,
          proceeds: 6.99,
        },
        presentedOfferingId: "ofrnge1a2b3c4d5",
        entitlements: [premium],
        environment: "production",
        store: "app_store",
        storeSubscriptionIdentifier: "2000000812345678",
        ownership: "purchased",
        country: "US",
        managementUrl: "https://apps.apple.com/account/subscriptions",
      },
    ],
  } satisfies JsonValue,
  list_purchases: {
    count: 1,
    hasMore: false,
    items: [
      {
        id: "purch1a2b3c4d5e",
        customerId,
        originalCustomerId: customerId,
        productId: "prod6f7g8h9i0j",
        purchasedAt: "2025-12-02T17:45:10.000Z",
        revenueInUsd: { currency: "USD", gross: 4.99, commission: 1.5, tax: 0, proceeds: 3.49 },
        quantity: 1,
        status: "owned",
        presentedOfferingId: null,
        entitlements: [premium],
        environment: "production",
        store: "app_store",
        storePurchaseIdentifier: "2000000798765432",
        ownership: "purchased",
        country: "US",
      },
    ],
  } satisfies JsonValue,
  grant_entitlement: {
    customerId,
    entitlementId,
    expiresAt: "2026-02-13T09:30:00.000Z",
  } satisfies JsonValue,
  revoke_entitlement: { customerId, entitlementId, revoked: true } satisfies JsonValue,
  list_entitlements: {
    count: 1,
    hasMore: false,
    items: [{ ...premium, projectId, createdAt: "2025-10-03T10:12:45.218Z" }],
  } satisfies JsonValue,
  list_offerings: {
    count: 1,
    hasMore: false,
    items: [
      {
        id: "ofrnge1a2b3c4d5",
        lookupKey: "default",
        displayName: "Standard plans",
        isCurrent: true,
        createdAt: "2025-10-03T10:20:11.904Z",
        projectId,
      },
    ],
  } satisfies JsonValue,
  list_products: {
    count: 1,
    hasMore: false,
    items: [
      {
        id: productId,
        storeIdentifier: "com.example.premium.monthly",
        type: "subscription",
        subscription: { duration: "P1M", gracePeriodDuration: "P3D", trialDuration: "P1W" },
        createdAt: "2025-10-03T10:15:37.660Z",
        appId: "app1a2b3c4",
        displayName: "Premium monthly",
      },
    ],
  } satisfies JsonValue,
  get_revenue: (config: { revenueType: (typeof revenueTypes)[number] }): JsonValue => ({
    ...revenue,
    revenueType: config.revenueType,
  }),
};
