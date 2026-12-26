import { out } from "../output.ts";
import type { OutputShape } from "../output.ts";

const dateExample = "2026-01-15T09:30:00.000Z";
const customerIdExample = "cus_NffrFeUfNV2Hib";

const text = (description: string, example?: string) =>
  out.nullable(out.string(description, example));

const amount = (description: string, example = 1999) =>
  out.nullable(out.number(`${description} In the smallest unit of the currency.`, example));

const time = (description: string) => out.nullable(out.string(description, dateExample));

const currency = text("The three-letter currency code, in lowercase.", "usd");

const baseFields = {
  metadata: out.record("The metadata saved with it, as names and values."),
  livemode: out.boolean("Whether it is live rather than test data."),
  createdAt: time("When it was created."),
};

function listOf(item: OutputShape, description: string) {
  return out.object(
    {
      count: out.number("How many were returned.", 1),
      hasMore: out.boolean("Whether there are more results than were returned."),
      items: out.list(item, description),
    },
    description,
  );
}

const customerFields = {
  id: text("The ID of the customer.", customerIdExample),
  email: text("The email address.", "jane@example.com"),
  name: text("The name.", "Jane Doe"),
  phone: text("The phone number.", "+15555550123"),
  description: text("The description."),
  currency,
  balance: out.number("The customer's balance, in the smallest unit of the currency.", 0),
  isDelinquent: out.boolean("Whether the latest invoice of the customer is unpaid."),
  isDeleted: out.boolean("Whether the customer was deleted."),
  address: out.nullable(
    out.object(
      {
        line1: text("The first address line.", "510 Townsend St"),
        line2: text("The second address line."),
        city: text("The city.", "San Francisco"),
        state: text("The state or region.", "CA"),
        postalCode: text("The postal code.", "94103"),
        country: text("The two-letter country code.", "US"),
      },
      "The billing address.",
    ),
  ),
  url: text("The link to the customer in the Stripe Dashboard."),
  ...baseFields,
};

export const customerOutput = out.object(customerFields, "The customer.");

export const customersOutput = listOf(customerOutput, "The customers.");

const paymentIntentFields = {
  id: text("The ID of the payment intent.", "pi_3MtwBwLkdIwHu7ix28a3tqPa"),
  status: text(
    "requires_payment_method, requires_confirmation, requires_action, processing, requires_capture, canceled or succeeded.",
    "succeeded",
  ),
  amount: amount("The amount to collect."),
  amountReceived: out.number("The amount received, in the smallest unit of the currency.", 1999),
  currency,
  customerId: text("The ID of the customer.", customerIdExample),
  description: text("The description."),
  receiptEmail: text("Where the receipt is sent.", "jane@example.com"),
  paymentMethodId: text("The ID of the payment method.", "pm_1MqLiJLkdIwHu7ixUEgbFdYF"),
  latestChargeId: text("The ID of the latest charge.", "ch_3MtwBwLkdIwHu7ix0snN0B15"),
  clientSecret: text("The secret your frontend uses to complete the payment."),
  captureMethod: text("automatic or manual.", "automatic"),
  cancellationReason: text("Why the payment was canceled."),
  failureCode: text("The decline or error code of the last failed attempt.", "card_declined"),
  failureMessage: text("What went wrong in the last failed attempt."),
  url: text("The link to the payment in the Stripe Dashboard."),
  ...baseFields,
};

export const paymentIntentOutput = out.object(paymentIntentFields, "The payment intent.");

export const paymentIntentsOutput = listOf(paymentIntentOutput, "The payment intents.");

const invoiceFields = {
  id: text("The ID of the invoice.", "in_1MtHbELkdIwHu7ixl4OzzPMv"),
  number: text("The invoice number.", "ACME-0001"),
  status: text("draft, open, paid, uncollectible or void.", "paid"),
  customerId: text("The ID of the customer.", customerIdExample),
  customerEmail: text("The email address of the customer.", "jane@example.com"),
  customerName: text("The name of the customer.", "Jane Doe"),
  subscriptionId: text("The ID of the subscription the invoice is for."),
  currency,
  amountDue: amount("The amount due."),
  amountPaid: amount("The amount paid."),
  amountRemaining: amount("The amount still to pay.", 0),
  subtotal: amount("The total before discounts and tax."),
  total: amount("The total after discounts and tax."),
  description: text("The description shown on the invoice."),
  collectionMethod: text("charge_automatically or send_invoice.", "charge_automatically"),
  billingReason: text("Why the invoice was created, such as subscription_cycle or manual."),
  hostedInvoiceUrl: text("The page where the customer can pay the invoice."),
  invoicePdf: text("The link to the PDF of the invoice."),
  attemptCount: out.number("How many times payment was tried.", 1),
  dueDate: time("When the invoice is due."),
  periodStart: time("The start of the period the invoice covers."),
  periodEnd: time("The end of the period the invoice covers."),
  paidAt: time("When the invoice was paid."),
  url: text("The link to the invoice in the Stripe Dashboard."),
  ...baseFields,
};

export const invoiceOutput = out.object(invoiceFields, "The invoice.");

export const invoicesOutput = listOf(invoiceOutput, "The invoices.");

export const invoiceItemOutput = out.object(
  {
    id: text("The ID of the invoice item.", "ii_1MtGUtLkdIwHu7ixBYwjAM00"),
    invoiceId: text("The ID of the invoice the item is on."),
    customerId: text("The ID of the customer.", customerIdExample),
    amount: amount("The amount of the item."),
    currency,
    description: text("The description of the item."),
    quantity: out.nullable(out.number("The quantity.", 1)),
    ...baseFields,
  },
  "The invoice item.",
);

const subscriptionItem = out.object(
  {
    id: text("The ID of the subscription item.", "si_NcLYdDxLHxlFo7"),
    priceId: text("The ID of the price.", "price_1MoBy5LkdIwHu7ixZhnattbh"),
    productId: text("The ID of the product.", "prod_NWjs8kKbJWmuuc"),
    quantity: out.nullable(out.number("The quantity.", 1)),
    unitAmount: amount("The price of one unit."),
    currency,
    interval: text("day, week, month or year.", "month"),
  },
  "One price of the subscription.",
);

const subscriptionFields = {
  id: text("The ID of the subscription.", "sub_1MowQVLkdIwHu7ixeRlqHVzs"),
  status: text(
    "incomplete, incomplete_expired, trialing, active, past_due, canceled, unpaid or paused.",
    "active",
  ),
  customerId: text("The ID of the customer.", customerIdExample),
  priceId: text("The ID of the first price.", "price_1MoBy5LkdIwHu7ixZhnattbh"),
  productId: text("The ID of the product of the first price.", "prod_NWjs8kKbJWmuuc"),
  quantity: out.nullable(out.number("The quantity of the first price.", 1)),
  currency,
  items: out.list(subscriptionItem, "The prices the subscription bills for."),
  currentPeriodStart: time("The start of the current billing period."),
  currentPeriodEnd: time("The end of the current billing period."),
  cancelAtPeriodEnd: out.boolean("Whether it ends when the current period does."),
  cancelAt: time("When it is set to end."),
  canceledAt: time("When it was canceled."),
  endedAt: time("When it ended."),
  startedAt: time("When it started."),
  trialStart: time("When the trial started."),
  trialEnd: time("When the trial ends."),
  latestInvoiceId: text("The ID of the latest invoice."),
  defaultPaymentMethodId: text("The ID of the payment method it charges."),
  collectionMethod: text("charge_automatically or send_invoice.", "charge_automatically"),
  url: text("The link to the subscription in the Stripe Dashboard."),
  ...baseFields,
};

export const subscriptionOutput = out.object(subscriptionFields, "The subscription.");

export const subscriptionsOutput = listOf(subscriptionOutput, "The subscriptions.");

const refundFields = {
  id: text("The ID of the refund.", "re_1Nispe2eZvKYlo2Cd31jOCgZ"),
  status: text("pending, requires_action, succeeded, failed or canceled.", "succeeded"),
  amount: amount("The amount refunded."),
  currency,
  reason: text("duplicate, fraudulent or requested_by_customer.", "requested_by_customer"),
  chargeId: text("The ID of the charge that was refunded."),
  paymentIntentId: text("The ID of the payment intent that was refunded."),
  failureReason: text("Why the refund failed."),
  metadata: out.record("The metadata saved with it, as names and values."),
  createdAt: time("When it was created."),
};

export const refundOutput = out.object(refundFields, "The refund.");

export const refundsOutput = listOf(refundOutput, "The refunds.");

const lineItem = out.object(
  {
    id: text("The ID of the line item."),
    description: text("What was bought.", "Pro plan"),
    quantity: out.nullable(out.number("The quantity.", 1)),
    amountTotal: amount("The total of the line."),
    currency,
    priceId: text("The ID of the price.", "price_1MoBy5LkdIwHu7ixZhnattbh"),
    productId: text("The ID of the product.", "prod_NWjs8kKbJWmuuc"),
  },
  "One line of the session.",
);

const checkoutSessionFields = {
  id: text("The ID of the Checkout Session.", "cs_test_a11YYufWQzNY63zpQ6QSNRQhkUpVph4W"),
  url: text("The payment page to send the customer to."),
  mode: text("payment, subscription or setup.", "payment"),
  status: text("open, complete or expired.", "complete"),
  paymentStatus: text("paid, unpaid or no_payment_required.", "paid"),
  customerId: text("The ID of the customer.", customerIdExample),
  customerEmail: text("The email address the customer entered.", "jane@example.com"),
  customerName: text("The name the customer entered.", "Jane Doe"),
  clientReferenceId: text("Your own reference, as passed when the session was created."),
  amountSubtotal: amount("The total before discounts and tax."),
  amountTotal: amount("The total after discounts and tax."),
  currency,
  paymentIntentId: text("The ID of the payment intent, for a one-time payment."),
  subscriptionId: text("The ID of the subscription the session started."),
  invoiceId: text("The ID of the invoice the session created."),
  paymentLinkId: text("The ID of the payment link the session came from."),
  lineItems: out.list(
    lineItem,
    "What was bought. Filled in by Get Checkout Session, and empty in events.",
  ),
  successUrl: text("Where the customer lands after paying."),
  cancelUrl: text("Where the customer lands after going back."),
  expiresAt: time("When the session expires."),
  ...baseFields,
};

export const checkoutSessionOutput = out.object(checkoutSessionFields, "The Checkout Session.");

const productFields = {
  id: text("The ID of the product.", "prod_NWjs8kKbJWmuuc"),
  name: text("The name of the product.", "Pro plan"),
  description: text("The description of the product."),
  isActive: out.boolean("Whether the product can be bought."),
  defaultPriceId: text("The ID of the default price.", "price_1MoBy5LkdIwHu7ixZhnattbh"),
  images: out.list(out.string(), "The links of the product images."),
  url: text("The public page of the product."),
  updatedAt: time("When it was last changed."),
  ...baseFields,
};

export const productOutput = out.object(productFields, "The product.");

export const productsOutput = listOf(productOutput, "The products.");

const priceFields = {
  id: text("The ID of the price.", "price_1MoBy5LkdIwHu7ixZhnattbh"),
  productId: text("The ID of the product.", "prod_NWjs8kKbJWmuuc"),
  isActive: out.boolean("Whether the price can be used."),
  currency,
  unitAmount: amount("The price of one unit."),
  type: text("one_time or recurring.", "recurring"),
  interval: text("day, week, month or year, for a recurring price.", "month"),
  intervalCount: out.nullable(out.number("How many intervals pass between payments.", 1)),
  nickname: text("The internal name of the price."),
  lookupKey: text("The lookup key of the price."),
  ...baseFields,
};

export const priceOutput = out.object(priceFields, "The price.");

export const pricesOutput = listOf(priceOutput, "The prices.");

export const paymentLinkOutput = out.object(
  {
    id: text("The ID of the payment link.", "plink_1MoC3ULkdIwHu7ixZjtGpVl2"),
    url: text(
      "The link to share with customers.",
      "https://buy.stripe.com/test_cN25nr0iZ7bUa7meUY",
    ),
    isActive: out.boolean("Whether the link can be used."),
    metadata: out.record("The metadata saved with it, as names and values."),
    livemode: out.boolean("Whether it is live rather than test data."),
  },
  "The payment link.",
);

const funds = out.object(
  {
    amount: out.number("The amount, in the smallest unit of the currency.", 125000),
    currency,
  },
  "The funds in one currency.",
);

export const balanceOutput = out.object(
  {
    available: out.list(funds, "What can be paid out now, for each currency."),
    pending: out.list(funds, "What is not yet available, for each currency."),
    livemode: out.boolean("Whether it is live rather than test data."),
  },
  "The balance of the account.",
);

export const deletedOutput = out.object(
  {
    id: text("The ID of what was deleted.", customerIdExample),
    deleted: out.boolean("Whether it was deleted."),
  },
  "What was deleted.",
);

export const requestOutput = out.record("The answer of the Stripe API, as Stripe returned it.");

export const eventOutput = out.object(
  {
    id: text("The ID of the event. Use it to skip repeats.", "evt_1NG8Du2eZvKYlo2CUI79vXWy"),
    event: text("The type of the event.", "payment_intent.succeeded"),
    kind: text(
      "What the event is about, such as payment_intent, invoice, subscription, checkout.session or customer.",
      "payment_intent",
    ),
    createdAt: time("When the event happened."),
    livemode: out.boolean("Whether it is a live rather than a test event."),
    apiVersion: text("The API version the event is written in."),
    customerId: text("The ID of the customer the event is about.", customerIdExample),
    customerEmail: text("The email address of the customer, when the event carries one."),
    customer: out.nullable(out.object(customerFields, "The customer, for customer events.")),
    paymentIntent: out.nullable(
      out.object(paymentIntentFields, "The payment intent, for payment events."),
    ),
    checkoutSession: out.nullable(
      out.object(checkoutSessionFields, "The Checkout Session, for checkout events."),
    ),
    invoice: out.nullable(out.object(invoiceFields, "The invoice, for invoice events.")),
    subscription: out.nullable(
      out.object(subscriptionFields, "The subscription, for subscription events."),
    ),
    refund: out.nullable(out.object(refundFields, "The refund, for refund events.")),
    object: out.record("What the event is about, as Stripe sent it."),
    changed: out.list(out.string(undefined, "status"), "The fields an update changed."),
    previous: out.nullable(out.record("The old values of the fields an update changed.")),
    payload: out.record("The full Stripe event."),
  },
  "The Stripe event.",
);
