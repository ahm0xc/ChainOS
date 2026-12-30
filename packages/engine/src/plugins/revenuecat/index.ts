import { z } from "zod";

import { textOf } from "../../expressions.ts";
import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec } from "../contract.ts";
import { pairSchema } from "../core/schemas.ts";
import { newWebhookSecret, savedSecretOf } from "../webhook-secret.ts";
import {
  callRevenueCat,
  isRecord,
  listItems,
  maxListResults,
  projectIdOf,
  projectUrl,
  secretKeyOf,
  stringOf,
} from "./api.ts";
import {
  attributesOf,
  currencyOf,
  dayOf,
  environmentFilters,
  expiryModes,
  expiryOf,
  idOf,
  isBlank,
  limitOf,
  pathIdOf,
  revenueTypes,
} from "./input.ts";
import {
  accessOutput,
  attributesOutput,
  customerOutput,
  customersOutput,
  entitlementListOutput,
  eventOutput,
  grantOutput,
  offeringsOutput,
  overviewOutput,
  productsOutput,
  purchasesOutput,
  revenueOutput,
  revokeOutput,
  subscriptionsOutput,
} from "./outputs.ts";
import { revenuecatSamples } from "./samples.ts";
import { revenuecatSetup } from "./setup.ts";
import { shapeAll, shapeOf } from "./shape.ts";
import {
  environments,
  eventPayloadOf,
  eventPresets,
  eventTypesOf,
  isAuthorized,
  webhookHeaderOf,
} from "./webhook.ts";

const defaultLimit = 100;

const customerField: FieldSpec = {
  kind: "text",
  name: "customerId",
  label: "Customer ID",
  placeholder: "{{ trigger.body.userId }}",
  help: "The app user ID your app gave RevenueCat when the customer logged in.",
};

const entitlementField: FieldSpec = {
  kind: "text",
  name: "entitlementId",
  label: "Entitlement ID",
  placeholder: "entl1b2c3d4e5f",
  help: "The ID of the entitlement, not its lookup key. List Entitlements shows both.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const limitConfig = z.json().default(String(defaultLimit));

const listDocs =
  "{ count, hasMore, items }. hasMore is true when RevenueCat has more than the most results asked for. Times are ISO dates.";

const environmentField: FieldSpec = {
  kind: "select",
  name: "environment",
  label: "Environment",
  options: [
    { value: "both", label: "Production and sandbox" },
    { value: "production", label: "Production only" },
    { value: "sandbox", label: "Sandbox only" },
  ],
};

function slimEntitlements(item: JsonValue) {
  const shaped = shapeOf(item);
  if (!isRecord(shaped) || !Array.isArray(shaped.entitlements)) return shaped;
  return {
    ...shaped,
    entitlements: shaped.entitlements.map((entitlement) =>
      isRecord(entitlement)
        ? {
            id: entitlement.id ?? null,
            lookupKey: entitlement.lookupKey ?? null,
            displayName: entitlement.displayName ?? null,
          }
        : entitlement,
    ),
  };
}

function listOutput(
  result: { items: JsonValue[]; hasMore: boolean },
  shape: (item: JsonValue) => JsonValue = shapeOf,
) {
  const items = result.items.map(shape);
  return { count: items.length, hasMore: result.hasMore, items };
}

function environmentQuery(value: (typeof environmentFilters)[number]): Record<string, string> {
  return value === "both" ? {} : { environment: value };
}

function requireCustomer(config: Record<string, JsonValue>) {
  return isBlank(config.customerId) ? "Enter a customer ID." : null;
}

export const revenuecatPlugin = definePlugin({
  id: "revenuecat",
  name: "RevenueCat",
  description: "Look up customers and subscriptions, grant access and react to purchases.",
  icon: "CurrencyCircleDollar",
  hosts: ["api.revenuecat.com"],
  installs: {
    api_key: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${secretKeyOf(values)}` } }),
      label: "RevenueCat project",
      description: "Look up customers and subscriptions in one RevenueCat project.",
      setupGuide: "/plugins/revenuecat/#set-up",
      setup: revenuecatSetup,
      fields: [
        { kind: "secret", name: "secretKey", label: "Secret API key", placeholder: "sk_..." },
        {
          kind: "text",
          name: "projectId",
          label: "Project ID",
          placeholder: "proj1ab2c3d4",
        },
      ],
      test: async ({ values, http, signal }) => {
        await callRevenueCat({
          http,
          values,
          signal,
          permission: "customer_information:customers:read",
          missing: "this project",
          request: { url: projectUrl(values, "/customers"), query: { limit: "1" } },
        });
        return `Connected to the project ${projectIdOf(values)}.`;
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "RevenueCat Event",
      description:
        "Start the workflow when a purchase, renewal, cancellation or other event happens.",
      keyPrefix: "revenuecat_event",
      install: "api_key",
      docs: {
        result:
          "{ type, id, eventAt, environment, appUserId, originalAppUserId, aliases, productId, newProductId, entitlementIds, store, periodType, price, priceInPurchasedCurrency, currency, countryCode, purchasedAt, expiresAt, cancelReason, presentedOfferingId, takehomePercentage, commissionPercentage, taxPercentage, subscriberAttributes, transactionId, originalTransactionId, appId, event }. type is the event name such as INITIAL_PURCHASE or TEST. price is in US dollars, negative for refunds and 0 for free trials. subscriberAttributes maps each attribute name to its value. event is the full RevenueCat payload. Runs only while the workflow is published and on. RevenueCat can deliver an event twice, so use id to skip repeats. Webhooks need a RevenueCat Pro plan and an API key with the project_configuration:integrations:read_write permission.",
      },
      output: eventOutput,
      sample: revenuecatSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("all"),
        customEvents: z.json().default(""),
        environment: z.enum(environments).default("both"),
        appId: z.json().default(""),
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Events",
          options: [
            { value: "all", label: "Every event" },
            { value: "purchases", label: "New purchases and renewals" },
            { value: "churn", label: "Cancellations and expirations" },
            { value: "billing", label: "Billing issues" },
            { value: "custom", label: "A list of event types" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "initial_purchase\nrenewal",
          help: "One RevenueCat event type per line, in lowercase.",
          showWhen: { field: "events", equals: ["custom"] },
        },
        {
          kind: "select",
          name: "environment",
          label: "Environment",
          options: [
            { value: "both", label: "Production and sandbox" },
            { value: "production", label: "Production only" },
            { value: "sandbox", label: "Sandbox only" },
          ],
        },
        {
          kind: "text",
          name: "appId",
          label: "App ID",
          placeholder: "app1234567890abcdef",
          help: "Optional. Only send events of one app. Leave empty for every app in the project.",
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event type."
          : null,
      method: () => "POST",
      parse: async ({ request, installed, state }) => {
        const expected = savedSecretOf(state) ?? (await webhookHeaderOf(secretKeyOf(installed)));
        if (!isAuthorized(request.headers.authorization, expected)) {
          return {
            response: {
              status: 401,
              headers: {},
              body: { error: "The authorization header is not the one this workflow set up." },
            },
          };
        }
        return { payload: eventPayloadOf(request.body) };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const appId = textOf(config.appId).trim();
        const secret = newWebhookSecret();
        const suffix = new URL(webhookUrl).pathname.split("/").pop()?.slice(0, 8) ?? "";
        const eventTypes = eventTypesOf(config.events, config.customEvents);
        const call = {
          http,
          values: installed,
          signal,
          permission: "project_configuration:integrations:read_write",
        } as const;
        const existing = await listItems({
          ...call,
          max: maxListResults,
          request: { url: projectUrl(installed, "/integrations/webhooks") },
        });
        for (const item of existing.items) {
          if (!isRecord(item) || item.url !== webhookUrl) continue;
          const staleId = encodeURIComponent(stringOf(item.id) ?? "");
          await callRevenueCat({
            ...call,
            allowMissing: true,
            request: {
              method: "DELETE",
              url: projectUrl(installed, `/integrations/webhooks/${staleId}`),
            },
          });
        }
        const body = await callRevenueCat({
          ...call,
          request: {
            method: "POST",
            url: projectUrl(installed, "/integrations/webhooks"),
            json: {
              name: `Chainos ${suffix}`.trim(),
              url: webhookUrl,
              authorization_header: secret,
              environment: config.environment === "both" ? null : config.environment,
              event_types: eventTypes,
              ...(appId ? { app_id: appId } : {}),
            },
          },
        });
        const integrationId = isRecord(body) ? stringOf(body.id) : null;
        if (!integrationId) throw new Error("RevenueCat did not return the webhook it created.");
        return { integrationId, secret };
      },
      disable: async ({ installed, http, signal, state }) => {
        const integrationId = isRecord(state) ? stringOf(state.integrationId) : null;
        if (!integrationId) return;
        await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "project_configuration:integrations:read_write",
          allowMissing: true,
          request: {
            method: "DELETE",
            url: projectUrl(
              installed,
              `/integrations/webhooks/${encodeURIComponent(integrationId)}`,
            ),
          },
        });
      },
    },
  },
  actions: {
    get_customer: {
      label: "Get Customer",
      description: "Look up a customer and the entitlements they have right now.",
      keyPrefix: "customer",
      install: "api_key",
      docs: {
        result:
          "{ id, firstSeenAt, lastSeenAt, lastSeenCountry, lastSeenPlatform, lastSeenAppVersion, activeEntitlements, attributes, entitlementIds }. activeEntitlements is a list of { entitlementId, expiresAt }, and expiresAt is null for access that does not end. entitlementIds is the same list as plain IDs.",
      },
      output: customerOutput,
      sample: revenuecatSamples.get_customer,
      config: z.object({ customerId: z.json().default("") }),
      fields: [customerField],
      validate: requireCustomer,
      run: async ({ config, installed, http, signal }) => {
        const body = await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "customer_information:customers:read",
          missing: "that customer",
          request: {
            url: projectUrl(installed, `/customers/${pathIdOf(config.customerId, "customer ID")}`),
            query: { expand: "attributes" },
          },
        });
        const customer = shapeOf(body);
        const record = isRecord(customer) ? customer : {};
        const active = Array.isArray(record.activeEntitlements) ? record.activeEntitlements : [];
        return {
          output: {
            ...record,
            entitlementIds: active.map((item) =>
              isRecord(item) ? (item.entitlementId ?? null) : null,
            ),
          },
        };
      },
    },
    list_customers: {
      label: "List Customers",
      description: "Find customers by email, app user ID or store transaction.",
      keyPrefix: "customers",
      install: "api_key",
      docs: { result: `${listDocs} Each item is a customer as returned by Get Customer.` },
      output: customersOutput,
      sample: revenuecatSamples.list_customers,
      config: z.object({ search: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "search",
          label: "Search",
          placeholder: "{{ trigger.body.email }}",
          help: "Optional. An exact email address, an app user ID, a store transaction ID or an Apple order ID. Leave empty to list every customer.",
        },
        limitField,
      ],
      run: async ({ node, config, installed, http, signal }) => {
        const search = textOf(config.search).trim();
        // Only a field the author left empty lists everyone, not one that resolved to nothing.
        if (!search && !isBlank(node.config.search)) {
          throw new Error(
            "Search came out empty. Check what it is filled from, or clear the field to list every customer.",
          );
        }
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "customer_information:customers:read",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: projectUrl(installed, "/customers"),
            query: search ? { search } : {},
          },
        });
        return { output: listOutput(result) };
      },
    },
    check_entitlement: {
      label: "Check Entitlement",
      description: "Find out whether a customer has access to an entitlement right now.",
      keyPrefix: "access",
      install: "api_key",
      docs: {
        result:
          "{ customerId, entitlementId, hasAccess, expiresAt }. expiresAt is null when the customer has no access or the access does not end. A customer RevenueCat has never seen is an error.",
      },
      output: accessOutput,
      sample: revenuecatSamples.check_entitlement,
      config: z.object({ customerId: z.json().default(""), entitlementId: z.json().default("") }),
      fields: [customerField, entitlementField],
      validate: (config) =>
        requireCustomer(config) ??
        (isBlank(config.entitlementId) ? "Enter an entitlement ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const customerId = idOf(config.customerId, "customer ID");
        const entitlementId = idOf(config.entitlementId, "entitlement ID");
        const { items } = await listItems({
          http,
          values: installed,
          signal,
          permission: "customer_information:customers:read",
          missing: "that customer",
          max: maxListResults,
          request: {
            url: projectUrl(
              installed,
              `/customers/${encodeURIComponent(customerId)}/active_entitlements`,
            ),
          },
        });
        const match = shapeAll(items).find(
          (item) => isRecord(item) && item.entitlementId === entitlementId,
        );
        const expiresAt = isRecord(match) ? (match.expiresAt ?? null) : null;
        return { output: { customerId, entitlementId, hasAccess: Boolean(match), expiresAt } };
      },
    },
    set_attributes: {
      label: "Set Customer Attributes",
      description: "Save an email, a name or your own details on a customer.",
      keyPrefix: "attributes",
      install: "api_key",
      docs: {
        result:
          "{ customerId, attributes }. attributes is the list of { name, value, updatedAt } that was saved. A pair with an empty value removes that attribute.",
      },
      output: attributesOutput,
      sample: revenuecatSamples.set_attributes,
      config: z.object({
        customerId: z.json().default(""),
        attributes: z.array(pairSchema).default([]),
      }),
      fields: [
        customerField,
        {
          kind: "pairs",
          name: "attributes",
          label: "Attributes",
          keyPlaceholder: "$email",
          valuePlaceholder: "{{ trigger.body.email }}",
          help: "Names that start with $ are RevenueCat's own, such as $email, $displayName and $phoneNumber. Up to 50. An empty value removes the attribute.",
        },
      ],
      validate: (config) =>
        requireCustomer(config) ??
        (Array.isArray(config.attributes) && config.attributes.length > 0
          ? null
          : "Add at least one attribute."),
      run: async ({ config, installed, http, signal }) => {
        const customerId = idOf(config.customerId, "customer ID");
        const body = await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "customer_information:customers:read_write",
          missing: "that customer",
          request: {
            method: "POST",
            url: projectUrl(installed, `/customers/${encodeURIComponent(customerId)}/attributes`),
            json: { attributes: attributesOf(config.attributes) },
          },
        });
        return { output: { customerId, attributes: shapeOf(body) } };
      },
    },
    list_subscriptions: {
      label: "List Subscriptions",
      description: "See the subscriptions a customer has had.",
      keyPrefix: "subscriptions",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, productId, store, status, givesAccess, autoRenewalStatus, startsAt, currentPeriodStartsAt, currentPeriodEndsAt, endsAt, environment, totalRevenueInUsd { gross, commission, tax, proceeds } and entitlements as a list of { id, lookupKey, displayName }. status is one of trialing, active, expired, in_grace_period, in_billing_retry, paused or unknown.`,
      },
      output: subscriptionsOutput,
      sample: revenuecatSamples.list_subscriptions,
      config: z.object({
        customerId: z.json().default(""),
        environment: z.enum(environmentFilters).default("both"),
        limit: limitConfig,
      }),
      fields: [customerField, environmentField, limitField],
      validate: requireCustomer,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "customer_information:subscriptions:read",
          missing: "that customer",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: projectUrl(
              installed,
              `/customers/${pathIdOf(config.customerId, "customer ID")}/subscriptions`,
            ),
            query: environmentQuery(config.environment),
          },
        });
        return { output: listOutput(result, slimEntitlements) };
      },
    },
    list_purchases: {
      label: "List Purchases",
      description: "See the one-time purchases a customer has made.",
      keyPrefix: "purchases",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, productId, store, status, purchasedAt, quantity, environment, country, revenueInUsd { gross, commission, tax, proceeds } and entitlements as a list of { id, lookupKey, displayName }. status is owned or refunded.`,
      },
      output: purchasesOutput,
      sample: revenuecatSamples.list_purchases,
      config: z.object({
        customerId: z.json().default(""),
        environment: z.enum(environmentFilters).default("both"),
        limit: limitConfig,
      }),
      fields: [customerField, environmentField, limitField],
      validate: requireCustomer,
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "customer_information:purchases:read",
          missing: "that customer",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: projectUrl(
              installed,
              `/customers/${pathIdOf(config.customerId, "customer ID")}/purchases`,
            ),
            query: environmentQuery(config.environment),
          },
        });
        return { output: listOutput(result, slimEntitlements) };
      },
    },
    grant_entitlement: {
      label: "Grant Entitlement",
      description: "Give a customer free access to an entitlement for a while.",
      keyPrefix: "grant",
      install: "api_key",
      docs: {
        result:
          "{ customerId, entitlementId, expiresAt }. expiresAt is when the access ends. RevenueCat ignores a grant that ends within two hours of an existing grant for the same entitlement, so extend by at least two hours.",
      },
      output: grantOutput,
      sample: revenuecatSamples.grant_entitlement,
      config: z.object({
        customerId: z.json().default(""),
        entitlementId: z.json().default(""),
        expiryMode: z.enum(expiryModes).default("days"),
        days: z.json().default("30"),
        expiresAt: z.json().default(""),
      }),
      fields: [
        customerField,
        entitlementField,
        {
          kind: "select",
          name: "expiryMode",
          label: "Access ends",
          options: [
            { value: "days", label: "After a number of days" },
            { value: "date", label: "On a date" },
          ],
        },
        {
          kind: "text",
          name: "days",
          label: "Days",
          placeholder: "30",
          help: "Up to 3650 days.",
          showWhen: { field: "expiryMode", equals: ["days"] },
        },
        {
          kind: "text",
          name: "expiresAt",
          label: "Date and time",
          placeholder: "2026-12-31T00:00:00Z",
          help: "An ISO date and time in the future. Without a time zone it is read in the server's time zone.",
          showWhen: { field: "expiryMode", equals: ["date"] },
        },
      ],
      validate: (config) =>
        requireCustomer(config) ??
        (isBlank(config.entitlementId) ? "Enter an entitlement ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const customerId = idOf(config.customerId, "customer ID");
        const entitlementId = idOf(config.entitlementId, "entitlement ID");
        const expiresAt = expiryOf(config);
        await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "customer_information:customers:read_write",
          missing: "that customer or entitlement",
          request: {
            method: "POST",
            url: projectUrl(
              installed,
              `/customers/${encodeURIComponent(customerId)}/actions/grant_entitlement`,
            ),
            json: { entitlement_id: entitlementId, expires_at: expiresAt },
          },
        });
        return {
          output: { customerId, entitlementId, expiresAt: new Date(expiresAt).toISOString() },
        };
      },
    },
    revoke_entitlement: {
      label: "Revoke Granted Entitlement",
      description: "End the free access you granted a customer.",
      keyPrefix: "revoke",
      install: "api_key",
      docs: {
        result:
          "{ customerId, entitlementId, revoked }. Only access granted with Grant Entitlement is revoked. Paid subscriptions are not touched.",
      },
      output: revokeOutput,
      sample: revenuecatSamples.revoke_entitlement,
      config: z.object({ customerId: z.json().default(""), entitlementId: z.json().default("") }),
      fields: [customerField, entitlementField],
      validate: (config) =>
        requireCustomer(config) ??
        (isBlank(config.entitlementId) ? "Enter an entitlement ID." : null),
      run: async ({ config, installed, http, signal }) => {
        const customerId = idOf(config.customerId, "customer ID");
        const entitlementId = idOf(config.entitlementId, "entitlement ID");
        await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "customer_information:customers:read_write",
          missing: "that customer or entitlement",
          request: {
            method: "POST",
            url: projectUrl(
              installed,
              `/customers/${encodeURIComponent(customerId)}/actions/revoke_granted_entitlement`,
            ),
            json: { entitlement_id: entitlementId },
          },
        });
        return { output: { customerId, entitlementId, revoked: true } };
      },
    },
    list_entitlements: {
      label: "List Entitlements",
      description: "Find the IDs and lookup keys of the entitlements in the project.",
      keyPrefix: "entitlements",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, lookupKey, displayName and createdAt. Use an id in the other nodes.`,
      },
      output: entitlementListOutput,
      sample: revenuecatSamples.list_entitlements,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "project_configuration:entitlements:read",
          max: limitOf(config.limit, defaultLimit),
          request: { url: projectUrl(installed, "/entitlements") },
        });
        return { output: listOutput(result) };
      },
    },
    list_offerings: {
      label: "List Offerings",
      description: "See the offerings customers are shown.",
      keyPrefix: "offerings",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, lookupKey, displayName, isCurrent and createdAt.`,
      },
      output: offeringsOutput,
      sample: revenuecatSamples.list_offerings,
      config: z.object({ limit: limitConfig }),
      fields: [limitField],
      run: async ({ config, installed, http, signal }) => {
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "project_configuration:offerings:read",
          max: limitOf(config.limit, defaultLimit),
          request: { url: projectUrl(installed, "/offerings") },
        });
        return { output: listOutput(result) };
      },
    },
    list_products: {
      label: "List Products",
      description: "See the products customers can buy.",
      keyPrefix: "products",
      install: "api_key",
      docs: {
        result: `${listDocs} Each item has id, storeIdentifier, type (subscription or one_time), displayName, appId, subscription { duration, gracePeriodDuration, trialDuration } and createdAt.`,
      },
      output: productsOutput,
      sample: revenuecatSamples.list_products,
      config: z.object({ appId: z.json().default(""), limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "appId",
          label: "App ID",
          placeholder: "app1a2b3c4",
          help: "Optional. Only list the products of one app.",
        },
        limitField,
      ],
      run: async ({ config, installed, http, signal }) => {
        const appId = textOf(config.appId).trim();
        const result = await listItems({
          http,
          values: installed,
          signal,
          permission: "project_configuration:products:read",
          max: limitOf(config.limit, defaultLimit),
          request: {
            url: projectUrl(installed, "/products"),
            query: appId ? { app_id: appId } : {},
          },
        });
        return { output: listOutput(result) };
      },
    },
    get_overview_metrics: {
      label: "Get Overview Metrics",
      description: "Read the numbers from the RevenueCat overview, such as MRR and active trials.",
      keyPrefix: "metrics",
      install: "api_key",
      docs: {
        result:
          "{ currency, metrics, items }. metrics maps each metric ID, such as mrr, active_subscriptions or active_trials, to its value. items lists every metric as { id, name, unit, period, value, lastUpdatedAt }. RevenueCat allows 25 of these requests a minute.",
      },
      output: overviewOutput,
      config: z.object({ currency: z.json().default("") }),
      fields: [
        {
          kind: "text",
          name: "currency",
          label: "Currency",
          placeholder: "USD",
          help: "Optional. A currency code such as EUR. Defaults to the project's currency.",
        },
      ],
      run: async ({ config, installed, http, signal }) => {
        const currency = currencyOf(config.currency);
        const body = await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "charts_metrics:overview:read",
          request: {
            url: projectUrl(installed, "/metrics/overview"),
            query: currency ? { currency } : {},
          },
        });
        const overview = isRecord(body) ? body : {};
        const items = Array.isArray(overview.metrics) ? shapeAll(overview.metrics) : [];
        const metrics: Record<string, JsonValue> = {};
        for (const item of items) {
          if (isRecord(item) && typeof item.id === "string") metrics[item.id] = item.value ?? null;
        }
        return { output: { currency: stringOf(overview.currency), metrics, items } };
      },
    },
    get_revenue: {
      label: "Get Revenue",
      description: "Add up the project's revenue over a range of dates.",
      keyPrefix: "revenue",
      install: "api_key",
      docs: {
        result:
          "{ startDate, endDate, currency, value, revenueType }. value is the total for the range in currency, which is the project's currency unless set. Both dates are included, and today may be partial. RevenueCat allows 25 of these requests a minute.",
      },
      output: revenueOutput,
      sample: revenuecatSamples.get_revenue,
      config: z.object({
        startDate: z.json().default(""),
        endDate: z.json().default(""),
        revenueType: z.enum(revenueTypes).default("revenue"),
        currency: z.json().default(""),
      }),
      fields: [
        {
          kind: "text",
          name: "startDate",
          label: "From",
          placeholder: "2026-12-01",
          help: "The first day, as YYYY-MM-DD. Use {{ daysAgo(7) }} for a week ago.",
        },
        {
          kind: "text",
          name: "endDate",
          label: "To",
          placeholder: "2026-12-31",
          help: "The last day, as YYYY-MM-DD. Use {{ daysAgo(1) }} for yesterday.",
        },
        {
          kind: "select",
          name: "revenueType",
          label: "Revenue",
          options: [
            { value: "revenue", label: "Gross revenue" },
            { value: "revenue_net_of_taxes", label: "Revenue minus taxes" },
            { value: "proceeds", label: "Proceeds, after taxes and store fees" },
          ],
        },
        {
          kind: "text",
          name: "currency",
          label: "Currency",
          placeholder: "USD",
          help: "Optional. Defaults to the project's currency.",
        },
      ],
      validate: (config) =>
        isBlank(config.startDate) || isBlank(config.endDate) ? "Enter both dates." : null,
      run: async ({ config, installed, http, signal }) => {
        const startDate = dayOf(config.startDate, "From");
        const endDate = dayOf(config.endDate, "To");
        if (startDate > endDate) throw new Error("From must be on or before To.");
        const currency = currencyOf(config.currency);
        const body = await callRevenueCat({
          http,
          values: installed,
          signal,
          permission: "charts_metrics:overview:read",
          request: {
            url: projectUrl(installed, "/metrics/revenue"),
            query: {
              start_date: startDate,
              end_date: endDate,
              revenue_type: config.revenueType,
              ...(currency ? { currency } : {}),
            },
          },
        });
        const revenue = shapeOf(body);
        const record = isRecord(revenue) ? revenue : {};
        return {
          output: {
            startDate: record.startDate ?? startDate,
            endDate: record.endDate ?? endDate,
            currency: record.currency ?? currency,
            value: record.value ?? null,
            revenueType: record.revenueType ?? config.revenueType,
          },
        };
      },
    },
  },
});
