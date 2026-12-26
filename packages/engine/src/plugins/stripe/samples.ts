import type { JsonRecord } from "./api.ts";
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
import { eventPayloadOf } from "./webhook.ts";

const created = 1796117400;

const customerId = "cus_NffrFeUfNV2Hib";

const priceId = "price_1MoBy5LkdIwHu7ixZhnattbh";

const productId = "prod_NWjs8kKbJWmuuc";

const paymentIntentId = "pi_3MtwBwLkdIwHu7ix28a3tqPa";

const subscriptionId = "sub_1MowQVLkdIwHu7ixeRlqHVzs";

const invoiceId = "in_1MtHbELkdIwHu7ixl4OzzPMv";

const rawCustomer: JsonRecord = {
  id: customerId,
  object: "customer",
  email: "jane@example.com",
  name: "Jane Doe",
  phone: "+15555550123",
  description: null,
  currency: "usd",
  balance: 0,
  delinquent: false,
  address: {
    line1: "510 Townsend St",
    line2: null,
    city: "San Francisco",
    state: "CA",
    postal_code: "94103",
    country: "US",
  },
  metadata: { plan: "pro" },
  livemode: false,
  created,
};

const rawPaymentIntent: JsonRecord = {
  id: paymentIntentId,
  object: "payment_intent",
  status: "succeeded",
  amount: 1999,
  amount_received: 1999,
  currency: "usd",
  customer: customerId,
  description: "Pro plan",
  receipt_email: "jane@example.com",
  payment_method: "pm_1MqLiJLkdIwHu7ixUEgbFdYF",
  latest_charge: "ch_3MtwBwLkdIwHu7ix0snN0B15",
  client_secret: "pi_3MtwBwLkdIwHu7ix28a3tqPa_secret_YrKJUKribcBjcG8HVhfZluoGH",
  capture_method: "automatic",
  cancellation_reason: null,
  last_payment_error: null,
  metadata: { orderId: "6735" },
  livemode: false,
  created,
};

const rawPrice: JsonRecord = {
  id: priceId,
  object: "price",
  product: productId,
  active: true,
  currency: "usd",
  unit_amount: 1999,
  type: "recurring",
  recurring: { interval: "month", interval_count: 1 },
  nickname: "Pro monthly",
  lookup_key: "pro_monthly",
  metadata: {},
  livemode: false,
  created,
};

const rawProduct: JsonRecord = {
  id: productId,
  object: "product",
  name: "Pro plan",
  description: "Everything in Free, plus unlimited projects.",
  active: true,
  default_price: priceId,
  images: [],
  url: null,
  metadata: {},
  livemode: false,
  created,
  updated: created,
};

const rawSubscription: JsonRecord = {
  id: subscriptionId,
  object: "subscription",
  status: "active",
  customer: customerId,
  currency: "usd",
  items: {
    object: "list",
    data: [
      {
        id: "si_NcLYdDxLHxlFo7",
        quantity: 1,
        price: rawPrice,
        current_period_start: created,
        current_period_end: created + 30 * 86400,
      },
    ],
  },
  cancel_at_period_end: false,
  cancel_at: null,
  canceled_at: null,
  ended_at: null,
  start_date: created,
  trial_start: null,
  trial_end: null,
  latest_invoice: invoiceId,
  default_payment_method: "pm_1MqLiJLkdIwHu7ixUEgbFdYF",
  collection_method: "charge_automatically",
  metadata: {},
  livemode: false,
  created,
};

const rawInvoice: JsonRecord = {
  id: invoiceId,
  object: "invoice",
  number: "ACME-0001",
  status: "paid",
  customer: customerId,
  customer_email: "jane@example.com",
  customer_name: "Jane Doe",
  parent: { type: "subscription_details", subscription_details: { subscription: subscriptionId } },
  currency: "usd",
  amount_due: 1999,
  amount_paid: 1999,
  amount_remaining: 0,
  subtotal: 1999,
  total: 1999,
  description: null,
  collection_method: "charge_automatically",
  billing_reason: "subscription_cycle",
  hosted_invoice_url: "https://invoice.stripe.com/i/acct_1M2JTkLkdIwHu7ix/test_YWNjdF8x",
  invoice_pdf: "https://pay.stripe.com/invoice/acct_1M2JTkLkdIwHu7ix/test_YWNjdF8x/pdf",
  attempt_count: 1,
  due_date: null,
  period_start: created - 30 * 86400,
  period_end: created,
  status_transitions: { paid_at: created },
  metadata: {},
  livemode: false,
  created,
};

const rawInvoiceItem: JsonRecord = {
  id: "ii_1MtGUtLkdIwHu7ixBYwjAM00",
  object: "invoiceitem",
  invoice: invoiceId,
  customer: customerId,
  amount: 5000,
  currency: "usd",
  description: "Setup fee",
  quantity: 1,
  metadata: {},
  livemode: false,
  date: created,
};

const rawRefund: JsonRecord = {
  id: "re_1Nispe2eZvKYlo2Cd31jOCgZ",
  object: "refund",
  status: "succeeded",
  amount: 1999,
  currency: "usd",
  reason: "requested_by_customer",
  charge: "ch_3MtwBwLkdIwHu7ix0snN0B15",
  payment_intent: paymentIntentId,
  failure_reason: null,
  metadata: {},
  created,
};

const rawCheckoutSession: JsonRecord = {
  id: "cs_test_a11YYufWQzNY63zpQ6QSNRQhkUpVph4W",
  object: "checkout.session",
  url: null,
  mode: "payment",
  status: "complete",
  payment_status: "paid",
  customer: customerId,
  customer_details: { email: "jane@example.com", name: "Jane Doe" },
  client_reference_id: "order_6735",
  amount_subtotal: 1999,
  amount_total: 1999,
  currency: "usd",
  payment_intent: paymentIntentId,
  subscription: null,
  invoice: null,
  payment_link: null,
  line_items: {
    object: "list",
    data: [
      {
        id: "li_1MtwBwLkdIwHu7ixWnFqN1cS",
        description: "Pro plan",
        quantity: 1,
        amount_total: 1999,
        currency: "usd",
        price: rawPrice,
      },
    ],
  },
  success_url: "https://example.com/thanks",
  cancel_url: "https://example.com/pricing",
  expires_at: created + 86400,
  metadata: {},
  livemode: false,
  created,
};

const rawPaymentLink: JsonRecord = {
  id: "plink_1MoC3ULkdIwHu7ixZjtGpVl2",
  object: "payment_link",
  url: "https://buy.stripe.com/test_cN25nr0iZ7bUa7meUY",
  active: true,
  metadata: {},
  livemode: false,
};

const customer = shapeCustomer(rawCustomer);

const paymentIntent = shapePaymentIntent(rawPaymentIntent);

const invoice = shapeInvoice(rawInvoice);

const subscription = shapeSubscription(rawSubscription);

const refund = shapeRefund(rawRefund);

const product = shapeProduct(rawProduct);

const price = shapePrice(rawPrice);

const event = eventPayloadOf({
  id: "evt_3MtwBwLkdIwHu7ix28a3tqPa",
  object: "event",
  api_version: "2026-12-16.endive",
  created,
  livemode: false,
  type: "payment_intent.succeeded",
  data: { object: rawPaymentIntent },
});

function listOf<T>(item: T) {
  return { count: 1, hasMore: false, items: [item] };
}

export const stripeSamples = {
  event,
  customer,
  customers: listOf(customer),
  paymentIntent,
  paymentIntents: listOf(paymentIntent),
  invoice,
  invoices: listOf(invoice),
  invoiceItem: shapeInvoiceItem(rawInvoiceItem),
  subscription,
  subscriptions: listOf(subscription),
  refund,
  refunds: listOf(refund),
  checkoutSession: shapeCheckoutSession(rawCheckoutSession),
  product,
  products: listOf(product),
  price,
  prices: listOf(price),
  paymentLink: shapePaymentLink(rawPaymentLink),
  balance: shapeBalance({
    available: [{ amount: 125000, currency: "usd" }],
    pending: [{ amount: 4200, currency: "usd" }],
    livemode: false,
  }),
  deleted: { id: customerId, deleted: true },
};
