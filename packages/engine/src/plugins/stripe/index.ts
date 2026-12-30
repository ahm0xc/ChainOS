import { z } from "zod";

import type { JsonValue } from "../../graph.ts";
import { definePlugin } from "../contract.ts";
import type { FieldSpec, InstallValues, PluginHttp, WebhookParseResult } from "../contract.ts";
import { pairSchema } from "../core/schemas.ts";
import { savedSecretOf } from "../webhook-secret.ts";
import { keyOf } from "./api.ts";
import {
  accountOf,
  apiHost,
  callStripe,
  listAll,
  listOf,
  maxListResults,
  recordOf,
  stringOf,
} from "./api.ts";
import type { JsonRecord } from "./api.ts";
import {
  amountOf,
  apiPathOf,
  countOf,
  currencyOf,
  idOf,
  intervals,
  isBlank,
  jsonRecordOf,
  limitOf,
  metadataOf,
  optionalIdOf,
  optionalText,
  paymentRefOf,
  recurringOf,
  requiredAmountOf,
  requiredText,
  secondsOf,
  urlOf,
  yesNo,
} from "./input.ts";
import {
  balanceOutput,
  checkoutSessionOutput,
  customerOutput,
  customersOutput,
  deletedOutput,
  eventOutput,
  invoiceItemOutput,
  invoiceOutput,
  invoicesOutput,
  paymentIntentOutput,
  paymentIntentsOutput,
  paymentLinkOutput,
  priceOutput,
  pricesOutput,
  productOutput,
  productsOutput,
  refundOutput,
  refundsOutput,
  requestOutput,
  subscriptionOutput,
  subscriptionsOutput,
} from "./outputs.ts";
import { stripeSamples } from "./samples.ts";
import { stripeSetup } from "./setup.ts";
import {
  shapeBalance,
  shapeCheckoutSession,
  shapeCustomer,
  shapeInvoice,
  shapeInvoiceItem,
  shapePaymentIntent,
  shapePaymentLink,
  shapePrice,
  shapeProduct,
  shapeRefund,
  shapeSubscription,
} from "./shape.ts";
import { eventPayloadOf, eventPresets, eventTypesOf, isWanted, rejectionOf } from "./webhook.ts";

type Run = { http: PluginHttp; installed: InstallValues | null; signal?: AbortSignal };

const defaultLimit = 50;

const webhookLabel = "ChainOS";

const defaultDaysUntilDue = 30;

const extraLabel = "More parameters (JSON)";

const amountHelp = "In the smallest unit of the currency, such as 1999 for 19.99 USD.";

const customerField: FieldSpec = {
  kind: "text",
  name: "customer",
  label: "Customer",
  placeholder: "cus_NffrFeUfNV2Hib",
  help: "The ID of the customer.",
};

const optionalCustomerField: FieldSpec = {
  ...customerField,
  help: "Optional. The ID of the customer.",
};

const paymentIntentField: FieldSpec = {
  kind: "text",
  name: "paymentIntent",
  label: "Payment intent",
  placeholder: "pi_3MtwBwLkdIwHu7ix28a3tqPa",
  help: "The ID of the payment intent.",
};

const invoiceField: FieldSpec = {
  kind: "text",
  name: "invoice",
  label: "Invoice",
  placeholder: "in_1MtHbELkdIwHu7ixl4OzzPMv",
  help: "The ID of the invoice.",
};

const subscriptionField: FieldSpec = {
  kind: "text",
  name: "subscription",
  label: "Subscription",
  placeholder: "sub_1MowQVLkdIwHu7ixeRlqHVzs",
  help: "The ID of the subscription.",
};

const sessionField: FieldSpec = {
  kind: "text",
  name: "session",
  label: "Checkout Session",
  placeholder: "{{ trigger.checkoutSession.id }}",
  help: "The ID of the Checkout Session.",
};

const priceField: FieldSpec = {
  kind: "text",
  name: "price",
  label: "Price",
  placeholder: "price_1MoBy5LkdIwHu7ixZhnattbh",
  help: "The ID of the price.",
};

const quantityField: FieldSpec = {
  kind: "text",
  name: "quantity",
  label: "Quantity",
  help: "Optional. Default 1.",
};

const amountField: FieldSpec = {
  kind: "text",
  name: "amount",
  label: "Amount",
  placeholder: "1999",
  help: amountHelp,
};

const currencyField: FieldSpec = {
  kind: "text",
  name: "currency",
  label: "Currency",
  placeholder: "usd",
  help: "A three-letter code such as usd or eur.",
};

const intervalField: FieldSpec = {
  kind: "select",
  name: "interval",
  label: "Billing",
  options: [
    { value: "one_time", label: "One time" },
    { value: "day", label: "Every day" },
    { value: "week", label: "Every week" },
    { value: "month", label: "Every month" },
    { value: "year", label: "Every year" },
  ],
};

const metadataField: FieldSpec = {
  kind: "pairs",
  name: "metadata",
  label: "Metadata",
  keyPlaceholder: "orderId",
  valuePlaceholder: "{{ trigger.body.orderId }}",
  help: "Optional. Your own names and values, saved with the object in Stripe.",
};

const extraField: FieldSpec = {
  kind: "code",
  language: "json",
  name: "extra",
  label: extraLabel,
  placeholder: '{ "statement_descriptor_suffix": "ACME" }',
  help: "Optional. Any other parameter of the Stripe API for this request, as a JSON object.",
};

const createdAfterField: FieldSpec = {
  kind: "text",
  name: "createdAfter",
  label: "Created after",
  placeholder: "2026-12-01",
  help: "Optional. A date, or a date and time.",
};

const limitField: FieldSpec = {
  kind: "text",
  name: "limit",
  label: "Most results",
  help: `From 1 to ${maxListResults}. Default ${defaultLimit}.`,
};

const activeField: FieldSpec = {
  kind: "select",
  name: "active",
  label: "Show",
  options: [
    { value: "active", label: "Active only" },
    { value: "archived", label: "Archived only" },
    { value: "any", label: "Active and archived" },
  ],
};

const text = z.json().default("");

const metadataConfig = z.array(pairSchema).default([]);

const limitConfig = z.json().default(String(defaultLimit));

const activeConfig = z.enum(["active", "archived", "any"]).default("active");

const moneyDocs =
  "Amounts are whole numbers in the smallest unit of the currency, so 1999 with usd is 19.99 USD. Times are ISO 8601 strings.";

const customerDocs =
  "{ id, email, name, phone, description, currency, balance, isDelinquent, isDeleted, address, url, metadata, livemode, createdAt }. address is { line1, line2, city, state, postalCode, country } or null. url opens the customer in the Stripe Dashboard.";

const paymentIntentDocs =
  "{ id, status, amount, amountReceived, currency, customerId, description, receiptEmail, paymentMethodId, latestChargeId, clientSecret, captureMethod, cancellationReason, failureCode, failureMessage, url, metadata, livemode, createdAt }. status is requires_payment_method, requires_confirmation, requires_action, processing, requires_capture, canceled or succeeded.";

const invoiceDocs =
  "{ id, number, status, customerId, customerEmail, customerName, subscriptionId, currency, amountDue, amountPaid, amountRemaining, subtotal, total, description, collectionMethod, billingReason, hostedInvoiceUrl, invoicePdf, attemptCount, dueDate, periodStart, periodEnd, paidAt, url, metadata, livemode, createdAt }. status is draft, open, paid, uncollectible or void. hostedInvoiceUrl is the page where the customer pays.";

const subscriptionDocs =
  "{ id, status, customerId, priceId, productId, quantity, currency, items, currentPeriodStart, currentPeriodEnd, cancelAtPeriodEnd, cancelAt, canceledAt, endedAt, startedAt, trialStart, trialEnd, latestInvoiceId, defaultPaymentMethodId, collectionMethod, url, metadata, livemode, createdAt }. status is incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid or paused. items is a list of { id, priceId, productId, quantity, unitAmount, currency, interval }, and priceId, productId and quantity are those of the first item.";

const refundDocs =
  "{ id, status, amount, currency, reason, chargeId, paymentIntentId, failureReason, metadata, createdAt }. status is pending, requires_action, succeeded, failed or canceled.";

const checkoutSessionDocs =
  "{ id, url, mode, status, paymentStatus, customerId, customerEmail, customerName, clientReferenceId, amountSubtotal, amountTotal, currency, paymentIntentId, subscriptionId, invoiceId, paymentLinkId, lineItems, successUrl, cancelUrl, expiresAt, metadata, livemode, createdAt }. status is open, complete or expired and paymentStatus is paid, unpaid or no_payment_required. lineItems is a list of { id, description, quantity, amountTotal, currency, priceId, productId }.";

const productDocs =
  "{ id, name, description, isActive, defaultPriceId, images, url, updatedAt, metadata, livemode, createdAt }.";

const priceDocs =
  "{ id, productId, isActive, currency, unitAmount, type, interval, intervalCount, nickname, lookupKey, metadata, livemode, createdAt }. type is one_time or recurring.";

const listDocs = "{ count, hasMore, items }.";

function answerOf(status: number, body: JsonValue): WebhookParseResult {
  return { response: { status, headers: {}, body } };
}

function get(run: Run, path: string, missing?: string, query?: JsonRecord) {
  return callStripe({
    http: run.http,
    values: run.installed,
    signal: run.signal,
    path,
    missing,
    query,
  });
}

function post(run: Run, path: string, form: JsonRecord, missing?: string) {
  return callStripe({
    http: run.http,
    values: run.installed,
    signal: run.signal,
    method: "POST",
    path,
    form,
    missing,
  });
}

async function list(
  run: Run,
  path: string,
  query: JsonRecord,
  limit: JsonValue,
  shape: (value: JsonValue) => JsonRecord,
) {
  const result = await listAll({
    http: run.http,
    values: run.installed,
    signal: run.signal,
    path,
    query,
    max: limitOf(limit, defaultLimit),
  });
  const items = result.items.map(shape);
  return { output: { count: items.length, hasMore: result.hasMore, items } };
}

function createdOf(value: JsonValue): JsonRecord {
  const seconds = secondsOf(value, "Created after");
  return seconds === null ? {} : { created: { gte: seconds } };
}

function activeOf(value: "active" | "archived" | "any"): JsonRecord {
  return value === "any" ? {} : { active: value === "active" };
}

function filled(entries: Record<string, JsonValue | null | undefined>): JsonRecord {
  return Object.fromEntries(
    Object.entries(entries).filter(([, value]) => value !== null && value !== undefined),
  ) as JsonRecord;
}

function requireChanges(form: JsonRecord) {
  if (Object.keys(form).length === 0) throw new Error("Fill in at least one field to change.");
  return form;
}

function requireField(config: Record<string, JsonValue>, name: string, message: string) {
  return isBlank(config[name]) ? message : null;
}

export const stripePlugin = definePlugin({
  id: "stripe",
  name: "Stripe",
  description:
    "Start workflows from payments, invoices and subscriptions, and manage customers and billing.",
  icon: "CurrencyCircleDollar",
  hosts: [apiHost],
  installs: {
    key: {
      httpAuth: ({ values }) => ({ headers: { Authorization: `Bearer ${keyOf(values)}` } }),
      label: "Stripe account",
      description:
        "Read and change customers, payments, invoices and subscriptions, and react to events.",
      setupGuide: "/plugins/stripe/#set-up",
      setup: stripeSetup,
      fields: [
        {
          kind: "secret",
          name: "apiKey",
          label: "API key",
          placeholder: "sk_live_... or rk_live_...",
        },
      ],
      test: async ({ values, http }) => {
        const { name, mode } = await accountOf({ http, values });
        return name
          ? `Connected to Stripe as ${name} in ${mode} mode.`
          : `Connected to Stripe in ${mode} mode.`;
      },
    },
  },
  triggers: {
    event: {
      kind: "webhook",
      label: "Stripe Event",
      description:
        "Start the workflow when a payment succeeds or fails, an invoice is paid, a subscription changes or a checkout completes.",
      keyPrefix: "stripe_event",
      install: "key",
      docs: {
        result: `{ id, event, kind, createdAt, livemode, apiVersion, customerId, customerEmail, customer, paymentIntent, checkoutSession, invoice, subscription, refund, object, changed, previous, payload }. event is the Stripe event type, such as payment_intent.succeeded, and kind is what it is about, such as payment_intent, invoice, subscription, checkout.session or customer. The one of customer, paymentIntent, checkoutSession, invoice, subscription and refund that matches kind is set and the others are null. paymentIntent is ${paymentIntentDocs} invoice is ${invoiceDocs} subscription is ${subscriptionDocs} checkoutSession is ${checkoutSessionDocs} Its lineItems is empty in an event, so use Get Checkout Session to read what was bought. customer is ${customerDocs} object is what the event is about as Stripe sent it, which is where charges, disputes and other objects keep their fields. For an update, changed lists the fields that changed and previous holds their old values. payload is the full Stripe event. ${moneyDocs} Runs only while the workflow is published and on. Turning the workflow on adds a webhook endpoint to the Stripe account and turning it off removes it, so a restricted key needs write access to Webhook Endpoints. Every request is checked against the signature Stripe adds. A key for test mode receives test events only. After replacing the API key, turn the workflow off and on again.`,
      },
      output: eventOutput,
      sample: stripeSamples.event,
      config: z.object({
        events: z.enum(eventPresets).default("payment_succeeded"),
        customEvents: text,
      }),
      fields: [
        {
          kind: "select",
          name: "events",
          label: "Event",
          options: [
            { value: "payment_succeeded", label: "Payment succeeded" },
            { value: "payment_failed", label: "Payment failed" },
            { value: "checkout_completed", label: "Checkout completed" },
            { value: "invoice_paid", label: "Invoice paid" },
            { value: "invoice_payment_failed", label: "Invoice payment failed" },
            { value: "subscription_created", label: "Subscription created" },
            { value: "subscription_updated", label: "Subscription updated" },
            { value: "subscription_cancelled", label: "Subscription cancelled" },
            { value: "subscription_any", label: "Subscription created, updated or cancelled" },
            { value: "customer_created", label: "Customer created" },
            { value: "charge_refunded", label: "Charge refunded" },
            { value: "dispute_created", label: "Dispute opened" },
            { value: "custom", label: "A list of event types" },
          ],
        },
        {
          kind: "textarea",
          name: "customEvents",
          label: "Event types",
          rows: 3,
          placeholder: "invoice.finalized\ncustomer.updated",
          help: "One Stripe event type per line, such as invoice.finalized, customer.updated or payout.paid. Use * for every event.",
          showWhen: { field: "events", equals: ["custom"] },
        },
      ],
      validate: (config) =>
        config.events === "custom" && isBlank(config.customEvents)
          ? "Enter at least one event type."
          : null,
      method: () => "POST",
      parse: async ({ request, config, state }) => {
        const rejection = await rejectionOf(request, savedSecretOf(state));
        if (rejection) return answerOf(401, { error: rejection });
        if (!isWanted(eventTypesOf(config.events, config.customEvents), request.body)) {
          return answerOf(200, { skipped: true });
        }
        return {
          payload: eventPayloadOf(request.body),
          dedupeKey: stringOf(recordOf(request.body).id) ?? undefined,
        };
      },
      enable: async ({ config, installed, http, signal, webhookUrl }) => {
        const endpoint = await post({ http, installed, signal }, "/v1/webhook_endpoints", {
          url: webhookUrl,
          enabled_events: eventTypesOf(config.events, config.customEvents),
          description: webhookLabel,
        });
        const webhookId = stringOf(endpoint.id);
        const secret = stringOf(endpoint.secret);
        if (!webhookId || !secret) {
          throw new Error("Stripe did not return the signing secret of the new webhook.");
        }
        return { webhookId, secret };
      },
      disable: async ({ installed, http, signal, state }) => {
        const webhookId = stringOf(recordOf(state).webhookId);
        if (!webhookId) return;
        await callStripe({
          http,
          values: installed,
          signal,
          method: "DELETE",
          path: `/v1/webhook_endpoints/${webhookId}`,
          allowMissing: true,
        });
      },
    },
  },
  actions: {
    create_customer: {
      label: "Create Customer",
      description: "Add a customer with an email address, a name and metadata.",
      keyPrefix: "new_customer",
      install: "key",
      docs: {
        result: `The new customer: ${customerDocs} Stripe does not stop two customers from sharing an email address, so use Find Customers first to avoid a duplicate.`,
      },
      output: customerOutput,
      sample: stripeSamples.customer,
      config: z.object({
        email: text,
        name: text,
        phone: text,
        description: text,
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        { kind: "text", name: "email", label: "Email", placeholder: "jane@example.com" },
        { kind: "text", name: "name", label: "Name", placeholder: "Jane Doe", help: "Optional." },
        { kind: "text", name: "phone", label: "Phone", help: "Optional." },
        { kind: "text", name: "description", label: "Description", help: "Optional." },
        metadataField,
        extraField,
      ],
      validate: (config) =>
        isBlank(config.email) && isBlank(config.name) ? "Enter an email address or a name." : null,
      run: async (run) => {
        const { config } = run;
        if (isBlank(config.email) && isBlank(config.name)) {
          throw new Error("Enter an email address or a name.");
        }
        const customer = await post(run, "/v1/customers", {
          ...filled({
            email: optionalText(config.email),
            name: optionalText(config.name),
            phone: optionalText(config.phone),
            description: optionalText(config.description),
          }),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapeCustomer(customer) };
      },
    },
    update_customer: {
      label: "Update Customer",
      description: "Change the email address, name, phone or metadata of a customer.",
      keyPrefix: "updated_customer",
      install: "key",
      docs: {
        result: `The customer after the change: ${customerDocs} Only the fields you fill in change. Metadata is merged, so names you leave out keep their values.`,
      },
      output: customerOutput,
      sample: stripeSamples.customer,
      config: z.object({
        customer: text,
        email: text,
        name: text,
        phone: text,
        description: text,
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        customerField,
        { kind: "text", name: "email", label: "Email", help: "Optional." },
        { kind: "text", name: "name", label: "Name", help: "Optional." },
        { kind: "text", name: "phone", label: "Phone", help: "Optional." },
        { kind: "text", name: "description", label: "Description", help: "Optional." },
        metadataField,
        extraField,
      ],
      validate: (config) => requireField(config, "customer", "Enter a customer."),
      run: async (run) => {
        const { config } = run;
        const id = idOf(config.customer, "customer");
        const customer = await post(
          run,
          `/v1/customers/${id}`,
          requireChanges({
            ...filled({
              email: optionalText(config.email),
              name: optionalText(config.name),
              phone: optionalText(config.phone),
              description: optionalText(config.description),
            }),
            ...metadataOf(config.metadata),
            ...jsonRecordOf(config.extra, extraLabel),
          }),
          "that customer",
        );
        return { output: shapeCustomer(customer) };
      },
    },
    get_customer: {
      label: "Get Customer",
      description: "Read one customer by ID.",
      keyPrefix: "customer",
      install: "key",
      docs: { result: `${customerDocs} isDeleted is true for a customer that was deleted.` },
      output: customerOutput,
      sample: stripeSamples.customer,
      config: z.object({ customer: text }),
      fields: [customerField],
      validate: (config) => requireField(config, "customer", "Enter a customer."),
      run: async (run) => {
        const id = idOf(run.config.customer, "customer");
        return { output: shapeCustomer(await get(run, `/v1/customers/${id}`, "that customer")) };
      },
    },
    find_customers: {
      label: "Find Customers",
      description: "Find customers by email address, or with a Stripe search query.",
      keyPrefix: "customers",
      install: "key",
      docs: {
        result: `${listDocs} Each item is ${customerDocs} Email matches the whole address and capital letters matter. Search query takes the Stripe search language, such as name~"jane" or metadata["plan"]:"pro", and replaces the other filters. Newly created customers can take a minute to show up in a search. With every filter empty, the newest customers are returned.`,
      },
      output: customersOutput,
      sample: stripeSamples.customers,
      config: z.object({ email: text, query: text, createdAfter: text, limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "email",
          label: "Email",
          placeholder: "{{ trigger.body.email }}",
          help: "Optional. The whole email address.",
        },
        {
          kind: "text",
          name: "query",
          label: "Search query",
          placeholder: 'name~"jane"',
          help: "Optional. A query in the Stripe search language. Replaces the other filters.",
        },
        createdAfterField,
        limitField,
      ],
      run: async (run) => {
        const { config } = run;
        const query = optionalText(config.query);
        if (query) return list(run, "/v1/customers/search", { query }, config.limit, shapeCustomer);
        return list(
          run,
          "/v1/customers",
          { ...filled({ email: optionalText(config.email) }), ...createdOf(config.createdAfter) },
          config.limit,
          shapeCustomer,
        );
      },
    },
    delete_customer: {
      label: "Delete Customer",
      description: "Delete a customer for good and cancel their subscriptions.",
      keyPrefix: "deleted_customer",
      install: "key",
      docs: {
        result:
          "{ id, deleted }. Deleting cannot be undone. It cancels the active subscriptions of the customer right away. Their payments and invoices stay in Stripe.",
      },
      output: deletedOutput,
      sample: stripeSamples.deleted,
      config: z.object({ customer: text }),
      fields: [customerField],
      validate: (config) => requireField(config, "customer", "Enter a customer."),
      run: async (run) => {
        const id = idOf(run.config.customer, "customer");
        const answer = await callStripe({
          http: run.http,
          values: run.installed,
          signal: run.signal,
          method: "DELETE",
          path: `/v1/customers/${id}`,
          missing: "that customer",
        });
        return { output: { id: stringOf(answer.id) ?? id, deleted: answer.deleted === true } };
      },
    },
    create_payment_intent: {
      label: "Create Payment Intent",
      description: "Start a payment, or charge a payment method a customer saved earlier.",
      keyPrefix: "new_payment",
      install: "key",
      docs: {
        result: `The new payment intent: ${paymentIntentDocs} ${moneyDocs} Without Charge now, the payment waits for your frontend to complete it with clientSecret. With Charge now, Stripe charges the saved payment method while the customer is away, and the node fails when the card is declined or needs the customer to confirm. Hold the money makes status requires_capture, and Capture Payment Intent takes it.`,
      },
      output: paymentIntentOutput,
      sample: stripeSamples.paymentIntent,
      config: z.object({
        amount: text,
        currency: z.json().default("usd"),
        customer: text,
        description: text,
        receiptEmail: text,
        paymentMethod: text,
        confirm: z.enum(yesNo).default("no"),
        capture: z.enum(["automatic", "manual"]).default("automatic"),
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        amountField,
        currencyField,
        optionalCustomerField,
        { kind: "text", name: "description", label: "Description", help: "Optional." },
        {
          kind: "text",
          name: "receiptEmail",
          label: "Receipt email",
          help: "Optional. Where Stripe sends the receipt.",
        },
        {
          kind: "text",
          name: "paymentMethod",
          label: "Payment method",
          placeholder: "pm_1MqLiJLkdIwHu7ixUEgbFdYF",
          help: "Optional. The ID of a payment method saved on the customer.",
        },
        {
          kind: "select",
          name: "confirm",
          label: "Charge now",
          options: [
            { value: "no", label: "No, my frontend completes the payment" },
            { value: "yes", label: "Yes, charge the saved payment method" },
          ],
        },
        {
          kind: "select",
          name: "capture",
          label: "Capture",
          options: [
            { value: "automatic", label: "Take the money right away" },
            { value: "manual", label: "Hold the money and capture it later" },
          ],
        },
        metadataField,
        extraField,
      ],
      validate: (config) => {
        if (isBlank(config.amount)) return "Enter an amount.";
        if (isBlank(config.currency)) return "Enter a currency.";
        if (
          config.confirm === "yes" &&
          (isBlank(config.customer) || isBlank(config.paymentMethod))
        ) {
          return "Enter a customer and a payment method to charge now.";
        }
        return null;
      },
      run: async (run) => {
        const { config } = run;
        const charges = config.confirm === "yes";
        const customer = optionalIdOf(config.customer, "customer");
        const paymentMethod = optionalIdOf(config.paymentMethod, "payment method");
        if (charges && (!customer || !paymentMethod)) {
          throw new Error("Enter a customer and a payment method to charge now.");
        }
        const intent = await post(run, "/v1/payment_intents", {
          amount: requiredAmountOf(config.amount),
          currency: currencyOf(config.currency),
          ...filled({
            customer,
            description: optionalText(config.description),
            receipt_email: optionalText(config.receiptEmail),
            payment_method: paymentMethod,
          }),
          ...(charges ? { confirm: true, off_session: true } : {}),
          ...(config.capture === "manual" ? { capture_method: "manual" } : {}),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapePaymentIntent(intent) };
      },
    },
    get_payment_intent: {
      label: "Get Payment Intent",
      description: "Read one payment by the ID of its payment intent.",
      keyPrefix: "payment",
      install: "key",
      docs: { result: `${paymentIntentDocs} ${moneyDocs}` },
      output: paymentIntentOutput,
      sample: stripeSamples.paymentIntent,
      config: z.object({ paymentIntent: text }),
      fields: [paymentIntentField],
      validate: (config) => requireField(config, "paymentIntent", "Enter a payment intent."),
      run: async (run) => {
        const id = idOf(run.config.paymentIntent, "payment intent");
        const intent = await get(run, `/v1/payment_intents/${id}`, "that payment intent");
        return { output: shapePaymentIntent(intent) };
      },
    },
    list_payment_intents: {
      label: "List Payment Intents",
      description: "List payments, newest first, for everyone or for one customer.",
      keyPrefix: "payments",
      install: "key",
      docs: { result: `${listDocs} Each item is ${paymentIntentDocs} ${moneyDocs}` },
      output: paymentIntentsOutput,
      sample: stripeSamples.paymentIntents,
      config: z.object({ customer: text, createdAfter: text, limit: limitConfig }),
      fields: [optionalCustomerField, createdAfterField, limitField],
      run: async (run) => {
        const { config } = run;
        return list(
          run,
          "/v1/payment_intents",
          {
            ...filled({ customer: optionalIdOf(config.customer, "customer") }),
            ...createdOf(config.createdAfter),
          },
          config.limit,
          shapePaymentIntent,
        );
      },
    },
    capture_payment_intent: {
      label: "Capture Payment Intent",
      description: "Take the money of a payment that was held for later capture.",
      keyPrefix: "captured_payment",
      install: "key",
      docs: {
        result: `The payment intent after the capture: ${paymentIntentDocs} ${moneyDocs} Works on a payment with status requires_capture. Leave Amount empty to capture all of it. A smaller amount releases the rest.`,
      },
      output: paymentIntentOutput,
      sample: stripeSamples.paymentIntent,
      config: z.object({ paymentIntent: text, amount: text }),
      fields: [
        paymentIntentField,
        { ...amountField, help: `Optional. Empty captures the whole amount. ${amountHelp}` },
      ],
      validate: (config) => requireField(config, "paymentIntent", "Enter a payment intent."),
      run: async (run) => {
        const id = idOf(run.config.paymentIntent, "payment intent");
        const intent = await post(
          run,
          `/v1/payment_intents/${id}/capture`,
          filled({ amount_to_capture: amountOf(run.config.amount) }),
          "that payment intent",
        );
        return { output: shapePaymentIntent(intent) };
      },
    },
    cancel_payment_intent: {
      label: "Cancel Payment Intent",
      description: "Cancel a payment that has not been completed, and release held money.",
      keyPrefix: "canceled_payment",
      install: "key",
      docs: {
        result: `The payment intent after it was canceled: ${paymentIntentDocs} A payment that already succeeded cannot be canceled. Use Create Refund for that.`,
      },
      output: paymentIntentOutput,
      sample: stripeSamples.paymentIntent,
      config: z.object({
        paymentIntent: text,
        reason: z
          .enum(["none", "requested_by_customer", "duplicate", "fraudulent", "abandoned"])
          .default("none"),
      }),
      fields: [
        paymentIntentField,
        {
          kind: "select",
          name: "reason",
          label: "Reason",
          options: [
            { value: "none", label: "No reason" },
            { value: "requested_by_customer", label: "Requested by the customer" },
            { value: "duplicate", label: "Duplicate" },
            { value: "fraudulent", label: "Fraudulent" },
            { value: "abandoned", label: "Abandoned" },
          ],
        },
      ],
      validate: (config) => requireField(config, "paymentIntent", "Enter a payment intent."),
      run: async (run) => {
        const id = idOf(run.config.paymentIntent, "payment intent");
        const { reason } = run.config;
        const intent = await post(
          run,
          `/v1/payment_intents/${id}/cancel`,
          reason === "none" ? {} : { cancellation_reason: reason },
          "that payment intent",
        );
        return { output: shapePaymentIntent(intent) };
      },
    },
    create_refund: {
      label: "Create Refund",
      description: "Refund a payment in full or in part.",
      keyPrefix: "new_refund",
      install: "key",
      docs: {
        result: `The new refund: ${refundDocs} ${moneyDocs} Leave Amount empty to refund everything that is left. A refund cannot be undone.`,
      },
      output: refundOutput,
      sample: stripeSamples.refund,
      config: z.object({
        payment: text,
        amount: text,
        reason: z
          .enum(["none", "requested_by_customer", "duplicate", "fraudulent"])
          .default("none"),
        metadata: metadataConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "payment",
          label: "Payment",
          placeholder: "{{ trigger.paymentIntent.id }}",
          help: "The ID of the payment intent, which starts with pi_, or of the charge, which starts with ch_.",
        },
        { ...amountField, help: `Optional. Empty refunds the whole payment. ${amountHelp}` },
        {
          kind: "select",
          name: "reason",
          label: "Reason",
          options: [
            { value: "none", label: "No reason" },
            { value: "requested_by_customer", label: "Requested by the customer" },
            { value: "duplicate", label: "Duplicate" },
            { value: "fraudulent", label: "Fraudulent" },
          ],
        },
        metadataField,
      ],
      validate: (config) => requireField(config, "payment", "Enter a payment."),
      run: async (run) => {
        const { config } = run;
        const refund = await post(run, "/v1/refunds", {
          ...paymentRefOf(config.payment),
          ...filled({ amount: amountOf(config.amount) }),
          ...(config.reason === "none" ? {} : { reason: config.reason }),
          ...metadataOf(config.metadata),
        });
        return { output: shapeRefund(refund) };
      },
    },
    get_refund: {
      label: "Get Refund",
      description: "Read one refund by ID.",
      keyPrefix: "refund",
      install: "key",
      docs: { result: `${refundDocs} ${moneyDocs}` },
      output: refundOutput,
      sample: stripeSamples.refund,
      config: z.object({ refund: text }),
      fields: [
        {
          kind: "text",
          name: "refund",
          label: "Refund",
          placeholder: "re_1Nispe2eZvKYlo2Cd31jOCgZ",
          help: "The ID of the refund.",
        },
      ],
      validate: (config) => requireField(config, "refund", "Enter a refund."),
      run: async (run) => {
        const id = idOf(run.config.refund, "refund");
        return { output: shapeRefund(await get(run, `/v1/refunds/${id}`, "that refund")) };
      },
    },
    list_refunds: {
      label: "List Refunds",
      description: "List refunds, newest first, for the account or for one payment.",
      keyPrefix: "refunds",
      install: "key",
      docs: { result: `${listDocs} Each item is ${refundDocs} ${moneyDocs}` },
      output: refundsOutput,
      sample: stripeSamples.refunds,
      config: z.object({ payment: text, createdAfter: text, limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "payment",
          label: "Payment",
          help: "Optional. The ID of a payment intent or a charge.",
        },
        createdAfterField,
        limitField,
      ],
      run: async (run) => {
        const { config } = run;
        return list(
          run,
          "/v1/refunds",
          {
            ...(isBlank(config.payment) ? {} : paymentRefOf(config.payment)),
            ...createdOf(config.createdAfter),
          },
          config.limit,
          shapeRefund,
        );
      },
    },
    create_invoice: {
      label: "Create Invoice",
      description: "Start a draft invoice for a customer.",
      keyPrefix: "new_invoice",
      install: "key",
      docs: {
        result: `The new draft invoice: ${invoiceDocs} ${moneyDocs} The draft starts empty. Add lines with Add Invoice Item, giving it the id of this invoice, then use Finalize Invoice to send or charge it. Include pending items pulls in the items that were added to the customer without an invoice.`,
      },
      output: invoiceOutput,
      sample: stripeSamples.invoice,
      config: z.object({
        customer: text,
        description: text,
        collection: z.enum(["send_invoice", "charge_automatically"]).default("send_invoice"),
        daysUntilDue: z.json().default(String(defaultDaysUntilDue)),
        pendingItems: z.enum(["exclude", "include"]).default("exclude"),
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        customerField,
        {
          kind: "text",
          name: "description",
          label: "Description",
          help: "Optional. Shown on the invoice as a memo.",
        },
        {
          kind: "select",
          name: "collection",
          label: "Payment",
          options: [
            { value: "send_invoice", label: "Email the invoice for the customer to pay" },
            { value: "charge_automatically", label: "Charge the saved payment method" },
          ],
        },
        {
          kind: "text",
          name: "daysUntilDue",
          label: "Days until due",
          help: `Default ${defaultDaysUntilDue}.`,
          showWhen: { field: "collection", equals: ["send_invoice"] },
        },
        {
          kind: "select",
          name: "pendingItems",
          label: "Pending items",
          options: [
            { value: "exclude", label: "Start with an empty invoice" },
            { value: "include", label: "Include the pending items of the customer" },
          ],
        },
        metadataField,
        extraField,
      ],
      validate: (config) => requireField(config, "customer", "Enter a customer."),
      run: async (run) => {
        const { config } = run;
        const sends = config.collection === "send_invoice";
        const invoice = await post(run, "/v1/invoices", {
          customer: idOf(config.customer, "customer"),
          collection_method: config.collection,
          pending_invoice_items_behavior: config.pendingItems,
          auto_advance: false,
          ...(sends
            ? {
                days_until_due:
                  countOf(config.daysUntilDue, "Days until due") ?? defaultDaysUntilDue,
              }
            : {}),
          ...filled({ description: optionalText(config.description) }),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapeInvoice(invoice) };
      },
    },
    add_invoice_item: {
      label: "Add Invoice Item",
      description: "Add a line with an amount to a draft invoice, or to the next invoice.",
      keyPrefix: "invoice_item",
      install: "key",
      docs: {
        result: `{ id, invoiceId, customerId, amount, currency, description, quantity, metadata, livemode, createdAt }. ${moneyDocs} With Invoice empty, the item waits on the customer and lands on their next invoice.`,
      },
      output: invoiceItemOutput,
      sample: stripeSamples.invoiceItem,
      config: z.object({
        customer: text,
        invoice: text,
        amount: text,
        currency: z.json().default("usd"),
        description: text,
      }),
      fields: [
        customerField,
        {
          ...invoiceField,
          placeholder: "{{ new_invoice.id }}",
          help: "Optional. The ID of a draft invoice. Empty adds the item to the next invoice of the customer.",
        },
        amountField,
        currencyField,
        {
          kind: "text",
          name: "description",
          label: "Description",
          placeholder: "Setup fee",
          help: "Optional. Shown on the invoice line.",
        },
      ],
      validate: (config) => {
        if (isBlank(config.customer)) return "Enter a customer.";
        return isBlank(config.amount) ? "Enter an amount." : null;
      },
      run: async (run) => {
        const { config } = run;
        const item = await post(run, "/v1/invoiceitems", {
          customer: idOf(config.customer, "customer"),
          amount: requiredAmountOf(config.amount),
          currency: currencyOf(config.currency),
          ...filled({
            invoice: optionalIdOf(config.invoice, "invoice"),
            description: optionalText(config.description),
          }),
        });
        return { output: shapeInvoiceItem(item) };
      },
    },
    finalize_invoice: {
      label: "Finalize Invoice",
      description: "Close a draft invoice so it can be paid, and email it to the customer.",
      keyPrefix: "finalized_invoice",
      install: "key",
      docs: {
        result: `The invoice after it was finalized: ${invoiceDocs} ${moneyDocs} A finalized invoice gets a number and a hostedInvoiceUrl and can no longer be edited. Email the invoice sends it to the email address of the customer. An invoice that charges automatically is paid by Stripe about an hour after it is finalized.`,
      },
      output: invoiceOutput,
      sample: stripeSamples.invoice,
      config: z.object({ invoice: text, send: z.enum(yesNo).default("yes") }),
      fields: [
        invoiceField,
        {
          kind: "select",
          name: "send",
          label: "Email the invoice",
          options: [
            { value: "yes", label: "Yes" },
            { value: "no", label: "No" },
          ],
        },
      ],
      validate: (config) => requireField(config, "invoice", "Enter an invoice."),
      run: async (run) => {
        const id = idOf(run.config.invoice, "invoice");
        const finalized = await post(
          run,
          `/v1/invoices/${id}/finalize`,
          { auto_advance: true },
          "that invoice",
        );
        if (run.config.send === "no") return { output: shapeInvoice(finalized) };
        const sent = await post(run, `/v1/invoices/${id}/send`, {}, "that invoice");
        return { output: shapeInvoice(sent) };
      },
    },
    get_invoice: {
      label: "Get Invoice",
      description: "Read one invoice by ID.",
      keyPrefix: "invoice",
      install: "key",
      docs: { result: `${invoiceDocs} ${moneyDocs}` },
      output: invoiceOutput,
      sample: stripeSamples.invoice,
      config: z.object({ invoice: text }),
      fields: [invoiceField],
      validate: (config) => requireField(config, "invoice", "Enter an invoice."),
      run: async (run) => {
        const id = idOf(run.config.invoice, "invoice");
        return { output: shapeInvoice(await get(run, `/v1/invoices/${id}`, "that invoice")) };
      },
    },
    list_invoices: {
      label: "List Invoices",
      description: "List invoices, newest first, by customer, subscription or status.",
      keyPrefix: "invoices",
      install: "key",
      docs: { result: `${listDocs} Each item is ${invoiceDocs} ${moneyDocs}` },
      output: invoicesOutput,
      sample: stripeSamples.invoices,
      config: z.object({
        customer: text,
        subscription: text,
        status: z.enum(["any", "draft", "open", "paid", "uncollectible", "void"]).default("any"),
        createdAfter: text,
        limit: limitConfig,
      }),
      fields: [
        optionalCustomerField,
        { ...subscriptionField, help: "Optional. The ID of a subscription." },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "any", label: "Any status" },
            { value: "draft", label: "Draft" },
            { value: "open", label: "Open" },
            { value: "paid", label: "Paid" },
            { value: "uncollectible", label: "Uncollectible" },
            { value: "void", label: "Void" },
          ],
        },
        createdAfterField,
        limitField,
      ],
      run: async (run) => {
        const { config } = run;
        return list(
          run,
          "/v1/invoices",
          {
            ...filled({
              customer: optionalIdOf(config.customer, "customer"),
              subscription: optionalIdOf(config.subscription, "subscription"),
              status: config.status === "any" ? null : config.status,
            }),
            ...createdOf(config.createdAfter),
          },
          config.limit,
          shapeInvoice,
        );
      },
    },
    void_invoice: {
      label: "Void Invoice",
      description: "Cancel a finalized invoice that has not been paid.",
      keyPrefix: "voided_invoice",
      install: "key",
      docs: {
        result: `The invoice after it was voided: ${invoiceDocs} Works on an open or uncollectible invoice and cannot be undone. A paid invoice needs a refund instead.`,
      },
      output: invoiceOutput,
      sample: stripeSamples.invoice,
      config: z.object({ invoice: text }),
      fields: [invoiceField],
      validate: (config) => requireField(config, "invoice", "Enter an invoice."),
      run: async (run) => {
        const id = idOf(run.config.invoice, "invoice");
        const invoice = await post(run, `/v1/invoices/${id}/void`, {}, "that invoice");
        return { output: shapeInvoice(invoice) };
      },
    },
    create_subscription: {
      label: "Create Subscription",
      description: "Subscribe a customer to a recurring price, with an optional trial.",
      keyPrefix: "new_subscription",
      install: "key",
      docs: {
        result: `The new subscription: ${subscriptionDocs} ${moneyDocs} The customer needs a saved payment method unless the subscription starts with a trial. When the first payment fails, the subscription is created with status incomplete.`,
      },
      output: subscriptionOutput,
      sample: stripeSamples.subscription,
      config: z.object({
        customer: text,
        price: text,
        quantity: text,
        trialDays: text,
        coupon: text,
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        customerField,
        { ...priceField, help: "The ID of a recurring price." },
        quantityField,
        {
          kind: "text",
          name: "trialDays",
          label: "Trial days",
          help: "Optional. How many days the customer gets before the first payment.",
        },
        {
          kind: "text",
          name: "coupon",
          label: "Coupon",
          placeholder: "SUMMER25",
          help: "Optional. The ID of a coupon to apply.",
        },
        metadataField,
        extraField,
      ],
      validate: (config) => {
        if (isBlank(config.customer)) return "Enter a customer.";
        return isBlank(config.price) ? "Enter a price." : null;
      },
      run: async (run) => {
        const { config } = run;
        const coupon = optionalIdOf(config.coupon, "coupon");
        const subscription = await post(run, "/v1/subscriptions", {
          customer: idOf(config.customer, "customer"),
          items: [
            {
              price: idOf(config.price, "price"),
              ...filled({ quantity: countOf(config.quantity, "Quantity") }),
            },
          ],
          ...filled({ trial_period_days: countOf(config.trialDays, "Trial days") }),
          ...(coupon ? { discounts: [{ coupon }] } : {}),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapeSubscription(subscription) };
      },
    },
    update_subscription: {
      label: "Update Subscription",
      description: "Move a subscription to another price, change its quantity or its metadata.",
      keyPrefix: "updated_subscription",
      install: "key",
      docs: {
        result: `The subscription after the change: ${subscriptionDocs} ${moneyDocs} Only the fields you fill in change. Price and Quantity change the one price of the subscription, so a subscription with several prices needs ${extraLabel}. End at period end set to No brings back a subscription that was set to end.`,
      },
      output: subscriptionOutput,
      sample: stripeSamples.subscription,
      config: z.object({
        subscription: text,
        price: text,
        quantity: text,
        cancelAtPeriodEnd: z.enum(["keep", "yes", "no"]).default("keep"),
        proration: z
          .enum(["create_prorations", "always_invoice", "none"])
          .default("create_prorations"),
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        subscriptionField,
        { ...priceField, help: "Optional. The ID of the price to move the subscription to." },
        { ...quantityField, help: "Optional." },
        {
          kind: "select",
          name: "cancelAtPeriodEnd",
          label: "End at period end",
          options: [
            { value: "keep", label: "Leave as it is" },
            { value: "yes", label: "Yes, end when the current period does" },
            { value: "no", label: "No, keep renewing" },
          ],
        },
        {
          kind: "select",
          name: "proration",
          label: "Price difference",
          options: [
            { value: "create_prorations", label: "Add it to the next invoice" },
            { value: "always_invoice", label: "Invoice it right away" },
            { value: "none", label: "Do not charge or credit it" },
          ],
        },
        metadataField,
        extraField,
      ],
      validate: (config) => requireField(config, "subscription", "Enter a subscription."),
      run: async (run) => {
        const { config } = run;
        const id = idOf(config.subscription, "subscription");
        const path = `/v1/subscriptions/${id}`;
        const price = optionalIdOf(config.price, "price");
        const quantity = countOf(config.quantity, "Quantity");
        const changes: JsonRecord = {
          ...(config.cancelAtPeriodEnd === "keep"
            ? {}
            : { cancel_at_period_end: config.cancelAtPeriodEnd === "yes" }),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        };
        if (price || quantity !== null) {
          const current = await get(run, path, "that subscription");
          const items = listOf(recordOf(current.items).data);
          const itemId = stringOf(recordOf(items[0]).id);
          if (items.length !== 1 || !itemId) {
            throw new Error(
              `The subscription has ${items.length} prices, so Price and Quantity cannot tell which one to change. Use ${extraLabel} with items instead.`,
            );
          }
          changes.items = [{ id: itemId, ...filled({ price, quantity }) }];
          changes.proration_behavior = config.proration;
        }
        const subscription = await post(run, path, requireChanges(changes), "that subscription");
        return { output: shapeSubscription(subscription) };
      },
    },
    get_subscription: {
      label: "Get Subscription",
      description: "Read one subscription by ID.",
      keyPrefix: "subscription",
      install: "key",
      docs: { result: `${subscriptionDocs} ${moneyDocs}` },
      output: subscriptionOutput,
      sample: stripeSamples.subscription,
      config: z.object({ subscription: text }),
      fields: [subscriptionField],
      validate: (config) => requireField(config, "subscription", "Enter a subscription."),
      run: async (run) => {
        const id = idOf(run.config.subscription, "subscription");
        const subscription = await get(run, `/v1/subscriptions/${id}`, "that subscription");
        return { output: shapeSubscription(subscription) };
      },
    },
    list_subscriptions: {
      label: "List Subscriptions",
      description: "List subscriptions, newest first, by customer, price or status.",
      keyPrefix: "subscriptions",
      install: "key",
      docs: {
        result: `${listDocs} Each item is ${subscriptionDocs} ${moneyDocs} Any status includes canceled subscriptions.`,
      },
      output: subscriptionsOutput,
      sample: stripeSamples.subscriptions,
      config: z.object({
        customer: text,
        price: text,
        status: z
          .enum([
            "all",
            "active",
            "trialing",
            "past_due",
            "unpaid",
            "canceled",
            "incomplete",
            "paused",
          ])
          .default("all"),
        limit: limitConfig,
      }),
      fields: [
        optionalCustomerField,
        { ...priceField, help: "Optional. Only subscriptions to this price." },
        {
          kind: "select",
          name: "status",
          label: "Status",
          options: [
            { value: "all", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "trialing", label: "Trialing" },
            { value: "past_due", label: "Past due" },
            { value: "unpaid", label: "Unpaid" },
            { value: "canceled", label: "Canceled" },
            { value: "incomplete", label: "Incomplete" },
            { value: "paused", label: "Paused" },
          ],
        },
        limitField,
      ],
      run: async (run) => {
        const { config } = run;
        return list(
          run,
          "/v1/subscriptions",
          {
            status: config.status,
            ...filled({
              customer: optionalIdOf(config.customer, "customer"),
              price: optionalIdOf(config.price, "price"),
            }),
          },
          config.limit,
          shapeSubscription,
        );
      },
    },
    cancel_subscription: {
      label: "Cancel Subscription",
      description: "End a subscription right away, or when the current period ends.",
      keyPrefix: "canceled_subscription",
      install: "key",
      docs: {
        result: `The subscription after the change: ${subscriptionDocs} Ending it right away sets status to canceled and cannot be undone. Ending it at the period end keeps it active until then with cancelAtPeriodEnd set, and Update Subscription can bring it back.`,
      },
      output: subscriptionOutput,
      sample: stripeSamples.subscription,
      config: z.object({
        subscription: text,
        when: z.enum(["period_end", "now"]).default("period_end"),
      }),
      fields: [
        subscriptionField,
        {
          kind: "select",
          name: "when",
          label: "When",
          options: [
            { value: "period_end", label: "At the end of the current period" },
            { value: "now", label: "Right away" },
          ],
        },
      ],
      validate: (config) => requireField(config, "subscription", "Enter a subscription."),
      run: async (run) => {
        const id = idOf(run.config.subscription, "subscription");
        const path = `/v1/subscriptions/${id}`;
        const subscription =
          run.config.when === "now"
            ? await callStripe({
                http: run.http,
                values: run.installed,
                signal: run.signal,
                method: "DELETE",
                path,
                missing: "that subscription",
              })
            : await post(run, path, { cancel_at_period_end: true }, "that subscription");
        return { output: shapeSubscription(subscription) };
      },
    },
    create_checkout_session: {
      label: "Create Checkout Session",
      description: "Make a Stripe payment page for a price and get its link.",
      keyPrefix: "checkout",
      install: "key",
      docs: {
        result: `The new Checkout Session: ${checkoutSessionDocs} ${moneyDocs} Send the customer to url to pay. The session expires after 24 hours. Use the Stripe Event trigger with Checkout completed to act on the payment, and Reference to find your own order again in clientReferenceId. Subscription needs a recurring price and Payment a one-time price.`,
      },
      output: checkoutSessionOutput,
      sample: stripeSamples.checkoutSession,
      config: z.object({
        mode: z.enum(["payment", "subscription", "setup"]).default("payment"),
        price: text,
        quantity: text,
        successUrl: text,
        cancelUrl: text,
        customer: text,
        customerEmail: text,
        reference: text,
        promotionCodes: z.enum(yesNo).default("no"),
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        {
          kind: "select",
          name: "mode",
          label: "Mode",
          options: [
            { value: "payment", label: "One-time payment" },
            { value: "subscription", label: "Subscription" },
            { value: "setup", label: "Save a payment method for later" },
          ],
        },
        { ...priceField, showWhen: { field: "mode", equals: ["payment", "subscription"] } },
        { ...quantityField, showWhen: { field: "mode", equals: ["payment", "subscription"] } },
        {
          kind: "text",
          name: "successUrl",
          label: "Success URL",
          placeholder: "https://example.com/thanks",
          help: "Where the customer lands after paying.",
        },
        {
          kind: "text",
          name: "cancelUrl",
          label: "Cancel URL",
          placeholder: "https://example.com/pricing",
          help: "Optional. Where the customer lands after going back.",
        },
        {
          ...optionalCustomerField,
          help: "Optional. The ID of an existing customer. Empty lets Stripe create one.",
        },
        {
          kind: "text",
          name: "customerEmail",
          label: "Customer email",
          help: "Optional. Fills in the email address on the page. Not together with Customer.",
        },
        {
          kind: "text",
          name: "reference",
          label: "Reference",
          placeholder: "{{ trigger.body.orderId }}",
          help: "Optional. Your own ID for the order, returned as clientReferenceId.",
        },
        {
          kind: "select",
          name: "promotionCodes",
          label: "Promotion codes",
          options: [
            { value: "no", label: "Do not ask for one" },
            { value: "yes", label: "Let the customer enter one" },
          ],
        },
        metadataField,
        extraField,
      ],
      validate: (config) => {
        if (config.mode !== "setup" && isBlank(config.price)) return "Enter a price.";
        if (isBlank(config.successUrl)) return "Enter a success URL.";
        if (!isBlank(config.customer) && !isBlank(config.customerEmail)) {
          return "Enter a customer or a customer email, not both.";
        }
        return null;
      },
      run: async (run) => {
        const { config } = run;
        const customer = optionalIdOf(config.customer, "customer");
        const customerEmail = optionalText(config.customerEmail);
        if (customer && customerEmail) {
          throw new Error("Enter a customer or a customer email, not both.");
        }
        const lineItems: JsonRecord =
          config.mode === "setup"
            ? {}
            : {
                line_items: [
                  {
                    price: idOf(config.price, "price"),
                    quantity: countOf(config.quantity, "Quantity") ?? 1,
                  },
                ],
              };
        const session = await post(run, "/v1/checkout/sessions", {
          mode: config.mode,
          success_url: urlOf(requiredText(config.successUrl, "a success URL"), "Success URL"),
          ...lineItems,
          ...filled({
            cancel_url: urlOf(config.cancelUrl, "Cancel URL"),
            customer,
            customer_email: customerEmail,
            client_reference_id: optionalText(config.reference),
          }),
          ...(config.promotionCodes === "yes" ? { allow_promotion_codes: true } : {}),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapeCheckoutSession(session) };
      },
    },
    get_checkout_session: {
      label: "Get Checkout Session",
      description: "Read a Checkout Session together with what was bought.",
      keyPrefix: "checkout_session",
      install: "key",
      docs: {
        result: `${checkoutSessionDocs} ${moneyDocs} lineItems holds up to 100 lines. Use this after the Stripe Event trigger to read what the customer bought.`,
      },
      output: checkoutSessionOutput,
      sample: stripeSamples.checkoutSession,
      config: z.object({ session: text }),
      fields: [sessionField],
      validate: (config) => requireField(config, "session", "Enter a Checkout Session."),
      run: async (run) => {
        const id = idOf(run.config.session, "checkout session");
        const path = `/v1/checkout/sessions/${id}`;
        const missing = "that Checkout Session";
        const session = await get(run, path, missing);
        const lines = await get(run, `${path}/line_items`, missing, { limit: 100 });
        return { output: shapeCheckoutSession({ ...session, line_items: lines }) };
      },
    },
    expire_checkout_session: {
      label: "Expire Checkout Session",
      description: "Close an open Checkout Session so it can no longer be paid.",
      keyPrefix: "expired_checkout",
      install: "key",
      docs: {
        result: `The Checkout Session after it was closed: ${checkoutSessionDocs} Works only while status is open.`,
      },
      output: checkoutSessionOutput,
      sample: stripeSamples.checkoutSession,
      config: z.object({ session: text }),
      fields: [sessionField],
      validate: (config) => requireField(config, "session", "Enter a Checkout Session."),
      run: async (run) => {
        const id = idOf(run.config.session, "checkout session");
        const session = await post(
          run,
          `/v1/checkout/sessions/${id}/expire`,
          {},
          "that Checkout Session",
        );
        return { output: shapeCheckoutSession(session) };
      },
    },
    create_payment_link: {
      label: "Create Payment Link",
      description: "Make a link for a price that any number of customers can pay through.",
      keyPrefix: "payment_link",
      install: "key",
      docs: {
        result:
          "{ id, url, isActive, metadata, livemode }. url is the link to share. Unlike a Checkout Session it does not expire and can be used many times. Metadata is copied to every Checkout Session the link starts.",
      },
      output: paymentLinkOutput,
      sample: stripeSamples.paymentLink,
      config: z.object({
        price: text,
        quantity: text,
        redirectUrl: text,
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        priceField,
        quantityField,
        {
          kind: "text",
          name: "redirectUrl",
          label: "Redirect URL",
          placeholder: "https://example.com/thanks",
          help: "Optional. Where the customer lands after paying. Empty shows the Stripe confirmation page.",
        },
        metadataField,
        extraField,
      ],
      validate: (config) => requireField(config, "price", "Enter a price."),
      run: async (run) => {
        const { config } = run;
        const redirectUrl = urlOf(config.redirectUrl, "Redirect URL");
        const link = await post(run, "/v1/payment_links", {
          line_items: [
            {
              price: idOf(config.price, "price"),
              quantity: countOf(config.quantity, "Quantity") ?? 1,
            },
          ],
          ...(redirectUrl
            ? { after_completion: { type: "redirect", redirect: { url: redirectUrl } } }
            : {}),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapePaymentLink(link) };
      },
    },
    create_product: {
      label: "Create Product",
      description: "Add a product, with a price in the same step.",
      keyPrefix: "new_product",
      install: "key",
      docs: {
        result: `The new product: ${productDocs} With an Amount, the product gets a price right away and defaultPriceId is its ID, ready for Create Checkout Session or Create Subscription.`,
      },
      output: productOutput,
      sample: stripeSamples.product,
      config: z.object({
        name: text,
        description: text,
        amount: text,
        currency: z.json().default("usd"),
        interval: z.enum(intervals).default("one_time"),
        metadata: metadataConfig,
        extra: text,
      }),
      fields: [
        { kind: "text", name: "name", label: "Name", placeholder: "Pro plan" },
        { kind: "text", name: "description", label: "Description", help: "Optional." },
        {
          ...amountField,
          help: `Optional. Empty creates the product without a price. ${amountHelp}`,
        },
        currencyField,
        intervalField,
        metadataField,
        extraField,
      ],
      validate: (config) => requireField(config, "name", "Enter a name."),
      run: async (run) => {
        const { config } = run;
        const amount = amountOf(config.amount);
        const product = await post(run, "/v1/products", {
          name: requiredText(config.name, "a name"),
          ...filled({ description: optionalText(config.description) }),
          ...(amount === null
            ? {}
            : {
                default_price_data: {
                  unit_amount: amount,
                  currency: currencyOf(config.currency),
                  ...recurringOf(config.interval),
                },
              }),
          ...metadataOf(config.metadata),
          ...jsonRecordOf(config.extra, extraLabel),
        });
        return { output: shapeProduct(product) };
      },
    },
    list_products: {
      label: "List Products",
      description: "List the products of the account, newest first.",
      keyPrefix: "products",
      install: "key",
      docs: { result: `${listDocs} Each item is ${productDocs}` },
      output: productsOutput,
      sample: stripeSamples.products,
      config: z.object({ active: activeConfig, limit: limitConfig }),
      fields: [activeField, limitField],
      run: async (run) =>
        list(run, "/v1/products", activeOf(run.config.active), run.config.limit, shapeProduct),
    },
    create_price: {
      label: "Create Price",
      description: "Add a one-time or recurring price to a product.",
      keyPrefix: "new_price",
      install: "key",
      docs: {
        result: `The new price: ${priceDocs} ${moneyDocs} The amount of a price cannot be changed later. Create a new price instead.`,
      },
      output: priceOutput,
      sample: stripeSamples.price,
      config: z.object({
        product: text,
        amount: text,
        currency: z.json().default("usd"),
        interval: z.enum(intervals).default("one_time"),
        nickname: text,
        lookupKey: text,
        metadata: metadataConfig,
      }),
      fields: [
        {
          kind: "text",
          name: "product",
          label: "Product",
          placeholder: "prod_NWjs8kKbJWmuuc",
          help: "The ID of the product.",
        },
        amountField,
        currencyField,
        intervalField,
        {
          kind: "text",
          name: "nickname",
          label: "Nickname",
          help: "Optional. A name for the price that customers do not see.",
        },
        {
          kind: "text",
          name: "lookupKey",
          label: "Lookup key",
          help: "Optional. A name of your own to find the price by.",
        },
        metadataField,
      ],
      validate: (config) => {
        if (isBlank(config.product)) return "Enter a product.";
        return isBlank(config.amount) ? "Enter an amount." : null;
      },
      run: async (run) => {
        const { config } = run;
        const price = await post(run, "/v1/prices", {
          product: idOf(config.product, "product"),
          unit_amount: requiredAmountOf(config.amount),
          currency: currencyOf(config.currency),
          ...recurringOf(config.interval),
          ...filled({
            nickname: optionalText(config.nickname),
            lookup_key: optionalText(config.lookupKey),
          }),
          ...metadataOf(config.metadata),
        });
        return { output: shapePrice(price) };
      },
    },
    list_prices: {
      label: "List Prices",
      description: "List prices, newest first, for the account or for one product.",
      keyPrefix: "prices",
      install: "key",
      docs: { result: `${listDocs} Each item is ${priceDocs} ${moneyDocs}` },
      output: pricesOutput,
      sample: stripeSamples.prices,
      config: z.object({ product: text, active: activeConfig, limit: limitConfig }),
      fields: [
        {
          kind: "text",
          name: "product",
          label: "Product",
          help: "Optional. The ID of a product.",
        },
        activeField,
        limitField,
      ],
      run: async (run) => {
        const { config } = run;
        return list(
          run,
          "/v1/prices",
          {
            ...filled({ product: optionalIdOf(config.product, "product") }),
            ...activeOf(config.active),
          },
          config.limit,
          shapePrice,
        );
      },
    },
    get_balance: {
      label: "Get Balance",
      description: "Read what the account has available and pending, for each currency.",
      keyPrefix: "balance",
      install: "key",
      docs: {
        result: `{ available, pending, livemode }. available and pending are lists of { amount, currency }. ${moneyDocs}`,
      },
      output: balanceOutput,
      sample: stripeSamples.balance,
      config: z.object({}),
      fields: [],
      run: async (run) => ({ output: shapeBalance(await get(run, "/v1/balance")) }),
    },
    api_request: {
      label: "API Request",
      description: "Call any endpoint of the Stripe API.",
      keyPrefix: "stripe",
      install: "key",
      docs: {
        result:
          "The answer as Stripe returned it, with the field names and Unix times of the Stripe API. Use this for anything the other nodes do not cover, such as coupons, payouts, disputes or payment methods. Parameters are sent in the query for GET and DELETE and in the body for POST, and nested objects and lists are written the way Stripe expects. A request Stripe answers with an error fails the node.",
      },
      output: requestOutput,
      config: z.object({
        method: z.enum(["GET", "POST", "DELETE"]).default("GET"),
        path: text,
        params: text,
      }),
      fields: [
        {
          kind: "select",
          name: "method",
          label: "Method",
          options: [
            { value: "GET", label: "GET" },
            { value: "POST", label: "POST" },
            { value: "DELETE", label: "DELETE" },
          ],
        },
        {
          kind: "text",
          name: "path",
          label: "Path",
          placeholder: "/v1/coupons",
          help: "The path of the endpoint, such as /v1/coupons or /v1/payouts/po_123.",
        },
        {
          kind: "code",
          language: "json",
          name: "params",
          label: "Parameters (JSON)",
          placeholder: '{ "percent_off": 25, "duration": "once" }',
          help: "Optional. The parameters of the request, as a JSON object.",
        },
      ],
      validate: (config) => requireField(config, "path", "Enter a path."),
      run: async (run) => {
        const { config } = run;
        const params = jsonRecordOf(config.params, "Parameters (JSON)");
        const output = await callStripe({
          http: run.http,
          values: run.installed,
          signal: run.signal,
          method: config.method,
          path: apiPathOf(config.path),
          ...(config.method === "POST" ? { form: params } : { query: params }),
        });
        return { output };
      },
    },
  },
});
