import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const isoExample = "2026-01-15T09:30:00.000Z";

const customerIdOutput = out.string("The app user ID of the customer.", "user_8f2k1");

const entitlementIdOutput = out.string("The ID of the entitlement.", "entl1b2c3d4e5f");

function listOutputOf(item: OutputShape, description: string) {
  return out.object(
    {
      count: out.number("How many items are in the list.", 3),
      hasMore: out.boolean("Whether RevenueCat has more than the most results asked for."),
      items: out.list(item, description),
    },
    description,
  );
}

const activeEntitlementsOutput = out.list(
  out.record("One entitlement the customer has.", {
    entitlementId: entitlementIdOutput,
    expiresAt: out.nullable(
      out.string("When the access ends. Empty for access that does not end.", isoExample),
    ),
  }),
  "The entitlements the customer has right now.",
);

const attributeOutput = out.record("One attribute.", {
  name: out.string("The name of the attribute.", "$email"),
  value: out.nullable(out.string("The value of the attribute.", "ada@example.com")),
  updatedAt: out.optional(out.string("When the attribute was last changed.", isoExample)),
});

const customerFields = {
  id: out.string("The app user ID of the customer.", "user_8f2k1"),
  firstSeenAt: out.optional(out.string("When RevenueCat first saw the customer.", isoExample)),
  lastSeenAt: out.optional(
    out.nullable(out.string("When RevenueCat last saw the customer.", isoExample)),
  ),
  lastSeenCountry: out.optional(
    out.nullable(out.string("The country the customer was last seen in.", "DE")),
  ),
  lastSeenPlatform: out.optional(
    out.nullable(out.string("The platform the customer last used.", "ios")),
  ),
  lastSeenAppVersion: out.optional(
    out.nullable(out.string("The app version the customer last used.", "2.4.1")),
  ),
};

export const customerOutput = out.record("The customer.", {
  ...customerFields,
  activeEntitlements: out.optional(activeEntitlementsOutput),
  attributes: out.optional(out.list(attributeOutput, "The attributes saved on the customer.")),
  entitlementIds: out.list(
    out.nullable(entitlementIdOutput),
    "The IDs of the entitlements the customer has right now.",
  ),
});

export const customersOutput = listOutputOf(
  out.record("One customer.", {
    ...customerFields,
    activeEntitlements: out.optional(activeEntitlementsOutput),
  }),
  "The customers that were found.",
);

export const accessOutput = out.object(
  {
    customerId: customerIdOutput,
    entitlementId: entitlementIdOutput,
    hasAccess: out.boolean("Whether the customer has the entitlement right now."),
    expiresAt: out.nullable(
      out.string(
        "When the access ends. Empty without access or for access that does not end.",
        isoExample,
      ),
    ),
  },
  "Whether the customer has access.",
);

export const attributesOutput = out.object(
  {
    customerId: customerIdOutput,
    attributes: out.list(attributeOutput, "The attributes that were saved."),
  },
  "The attributes that were saved on the customer.",
);

const revenueOutputOf = (description: string) =>
  out.record(description, {
    currency: out.optional(out.string("The currency of the amounts.", "USD")),
    gross: out.optional(out.number("The amount the customer paid.", 9.99)),
    commission: out.optional(out.number("The part the store kept.", 1.5)),
    tax: out.optional(out.number("The part that went to taxes.", 0.8)),
    proceeds: out.optional(out.number("The part you keep.", 7.69)),
  });

const entitlementsOutput = out.optional(
  out.list(
    out.object(
      {
        id: out.nullable(entitlementIdOutput),
        lookupKey: out.nullable(out.string("The lookup key of the entitlement.", "premium")),
        displayName: out.nullable(out.string("The name of the entitlement.", "Premium")),
      },
      "One entitlement.",
    ),
    "The entitlements this gives access to.",
  ),
);

export const subscriptionsOutput = listOutputOf(
  out.record("One subscription.", {
    id: out.string("The ID of the subscription.", "sub1a2b3c4d5e"),
    productId: out.optional(
      out.nullable(out.string("The ID of the product that was bought.", "prod1a2b3c4d5e")),
    ),
    store: out.optional(out.string("The store the subscription was bought in.", "app_store")),
    status: out.optional(
      out.string(
        "One of trialing, active, expired, in_grace_period, in_billing_retry, paused or unknown.",
        "active",
      ),
    ),
    givesAccess: out.optional(out.boolean("Whether the subscription gives access right now.")),
    autoRenewalStatus: out.optional(
      out.string("Whether the subscription will renew.", "will_renew"),
    ),
    startsAt: out.optional(out.string("When the subscription started.", isoExample)),
    currentPeriodStartsAt: out.optional(
      out.string("When the current billing period started.", isoExample),
    ),
    currentPeriodEndsAt: out.optional(
      out.nullable(out.string("When the current billing period ends.", "2026-02-15T09:30:00.000Z")),
    ),
    endsAt: out.optional(
      out.nullable(out.string("When the subscription ended or will end.", isoExample)),
    ),
    environment: out.optional(out.string("Either production or sandbox.", "production")),
    totalRevenueInUsd: out.optional(
      revenueOutputOf("The money the subscription has made, in US dollars."),
    ),
    entitlements: entitlementsOutput,
  }),
  "The customer's subscriptions.",
);

export const purchasesOutput = listOutputOf(
  out.record("One purchase.", {
    id: out.string("The ID of the purchase.", "purch1a2b3c4d5e"),
    productId: out.optional(out.string("The ID of the product that was bought.", "prod1a2b3c4d5e")),
    store: out.optional(out.string("The store the purchase was made in.", "app_store")),
    status: out.optional(out.string("Either owned or refunded.", "owned")),
    purchasedAt: out.optional(out.string("When the purchase was made.", isoExample)),
    quantity: out.optional(out.number("How many were bought.", 1)),
    environment: out.optional(out.string("Either production or sandbox.", "production")),
    country: out.optional(out.nullable(out.string("The country the purchase was made in.", "US"))),
    revenueInUsd: out.optional(revenueOutputOf("The money the purchase made, in US dollars.")),
    entitlements: entitlementsOutput,
  }),
  "The customer's one-time purchases.",
);

export const grantOutput = out.object(
  {
    customerId: customerIdOutput,
    entitlementId: entitlementIdOutput,
    expiresAt: out.string("When the granted access ends.", "2026-02-14T09:30:00.000Z"),
  },
  "The access that was granted.",
);

export const revokeOutput = out.object(
  {
    customerId: customerIdOutput,
    entitlementId: entitlementIdOutput,
    revoked: out.boolean("Always true when the granted access was ended."),
  },
  "The access that was ended.",
);

const createdAtOutput = out.optional(out.string("When it was created.", isoExample));

export const entitlementListOutput = listOutputOf(
  out.record("One entitlement.", {
    id: out.string("The ID of the entitlement, used by the other nodes.", "entl1b2c3d4e5f"),
    lookupKey: out.optional(out.string("The lookup key of the entitlement.", "premium")),
    displayName: out.optional(out.string("The name of the entitlement.", "Premium")),
    createdAt: createdAtOutput,
  }),
  "The entitlements in the project.",
);

export const offeringsOutput = listOutputOf(
  out.record("One offering.", {
    id: out.string("The ID of the offering.", "ofrng1a2b3c4d5"),
    lookupKey: out.optional(out.string("The lookup key of the offering.", "default")),
    displayName: out.optional(out.string("The name of the offering.", "Standard plans")),
    isCurrent: out.optional(out.boolean("Whether this is the offering customers see by default.")),
    createdAt: createdAtOutput,
  }),
  "The offerings in the project.",
);

export const productsOutput = listOutputOf(
  out.record("One product.", {
    id: out.string("The ID of the product.", "prod1a2b3c4d5e"),
    storeIdentifier: out.optional(
      out.string("The product's ID in the store.", "com.example.pro.monthly"),
    ),
    type: out.optional(out.string("Either subscription or one_time.", "subscription")),
    displayName: out.optional(out.nullable(out.string("The name of the product.", "Pro monthly"))),
    appId: out.optional(out.string("The ID of the app the product belongs to.", "app1a2b3c4")),
    subscription: out.optional(
      out.nullable(
        out.record("The subscription terms, for subscription products.", {
          duration: out.optional(
            out.nullable(out.string("How long one billing period lasts.", "P1M")),
          ),
          gracePeriodDuration: out.optional(
            out.nullable(out.string("How long the grace period lasts.", "P3D")),
          ),
          trialDuration: out.optional(
            out.nullable(out.string("How long the free trial lasts.", "P1W")),
          ),
        }),
      ),
    ),
    createdAt: createdAtOutput,
  }),
  "The products in the project.",
);

export const overviewOutput = out.object(
  {
    currency: out.nullable(out.string("The currency of the money amounts.", "USD")),
    metrics: out.record("Each metric ID mapped to its value.", {
      mrr: out.optional(out.number("The monthly recurring revenue.", 1250.5)),
      active_subscriptions: out.optional(out.number("How many subscriptions are active.", 240)),
      active_trials: out.optional(out.number("How many free trials are active.", 18)),
    }),
    items: out.list(
      out.record("One metric.", {
        id: out.string("The ID of the metric.", "mrr"),
        name: out.optional(out.string("The name of the metric.", "MRR")),
        unit: out.optional(out.string("The unit of the value.", "$")),
        period: out.optional(out.string("The period the value covers.", "P28D")),
        value: out.optional(out.number("The value of the metric.", 1250.5)),
        lastUpdatedAt: out.optional(
          out.nullable(out.string("When the metric was last refreshed.", isoExample)),
        ),
      }),
      "Every metric with its name and unit.",
    ),
  },
  "The numbers from the RevenueCat overview.",
);

export const revenueOutput = out.object(
  {
    startDate: out.string("The first day of the range.", "2026-01-01"),
    endDate: out.string("The last day of the range.", "2026-01-31"),
    currency: out.nullable(out.string("The currency of the total.", "USD")),
    value: out.nullable(out.number("The total revenue for the range.", 12345.67)),
    revenueType: out.string("One of revenue, revenue_net_of_taxes or proceeds.", "revenue"),
  },
  "The revenue for the range of dates.",
);

export const eventOutput = out.object(
  {
    type: out.nullable(out.string("The name of the event.", "INITIAL_PURCHASE")),
    id: out.nullable(
      out.string(
        "The ID of the event. Use it to skip repeats.",
        "12345678-1234-1234-1234-123456789012",
      ),
    ),
    eventAt: out.nullable(out.string("When the event happened.", isoExample)),
    environment: out.nullable(out.string("Either PRODUCTION or SANDBOX.", "PRODUCTION")),
    appUserId: out.nullable(out.string("The app user ID of the customer.", "user_8f2k1")),
    originalAppUserId: out.nullable(
      out.string("The first app user ID the customer had.", "user_8f2k1"),
    ),
    aliases: out.list(
      out.string("One app user ID.", "user_8f2k1"),
      "Every app user ID the customer has had.",
    ),
    productId: out.nullable(out.string("The product's ID in the store.", "pro_monthly")),
    newProductId: out.nullable(
      out.string("The product the customer changed to, for product changes.", "pro_yearly"),
    ),
    entitlementIds: out.list(
      out.string("One entitlement.", "pro"),
      "The entitlements the product gives access to.",
    ),
    store: out.nullable(out.string("The store the purchase was made in.", "APP_STORE")),
    periodType: out.nullable(out.string("The kind of period, such as TRIAL or NORMAL.", "NORMAL")),
    price: out.nullable(
      out.number("The price in US dollars. Negative for refunds and 0 for free trials.", 9.99),
    ),
    priceInPurchasedCurrency: out.nullable(
      out.number("The price in the currency the customer paid in.", 9.99),
    ),
    currency: out.nullable(out.string("The currency the customer paid in.", "USD")),
    countryCode: out.nullable(out.string("The country of the customer.", "US")),
    purchasedAt: out.nullable(out.string("When the purchase was made.", isoExample)),
    expiresAt: out.nullable(out.string("When the access ends.", "2026-02-15T09:30:00.000Z")),
    cancelReason: out.nullable(
      out.string("Why the subscription was cancelled or expired.", "UNSUBSCRIBE"),
    ),
    presentedOfferingId: out.nullable(
      out.string("The offering the customer was shown.", "default"),
    ),
    takehomePercentage: out.nullable(
      out.number("The share of the price you keep, from 0 to 1.", 0.7),
    ),
    commissionPercentage: out.nullable(
      out.number("The share of the price the store keeps, from 0 to 1.", 0.3),
    ),
    taxPercentage: out.nullable(
      out.number("The share of the price that goes to taxes, from 0 to 1.", 0.08),
    ),
    subscriberAttributes: out.record("Each attribute name of the customer mapped to its value.", {
      $email: out.optional(out.nullable(out.string("The customer's email.", "ada@example.com"))),
    }),
    transactionId: out.nullable(
      out.string("The store's ID of the transaction.", "170000869511114"),
    ),
    originalTransactionId: out.nullable(
      out.string("The store's ID of the first transaction.", "170000869511114"),
    ),
    appId: out.nullable(out.string("The ID of the app the event came from.", "app1a2b3c4")),
    event: out.record("The full event exactly as RevenueCat sent it.", {
      type: out.optional(out.string("The name of the event.", "INITIAL_PURCHASE")),
      id: out.optional(out.string("The ID of the event.")),
      event_timestamp_ms: out.optional(
        out.number("When the event happened, in milliseconds.", 1700000000000),
      ),
      app_user_id: out.optional(out.string("The app user ID of the customer.", "user_8f2k1")),
      product_id: out.optional(out.string("The product's ID in the store.", "pro_monthly")),
    }),
  },
  "The RevenueCat event.",
);
