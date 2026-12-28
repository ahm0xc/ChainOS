import type { JsonValue } from "../../graph.ts";
import { isRecord, listOf, numberOf, recordOf, stringOf } from "./api.ts";
import type { JsonRecord } from "./api.ts";

const dashboardBase = "https://dashboard.stripe.com";

function dashboardUrlOf(record: JsonRecord, section: string) {
  const id = stringOf(record.id);
  if (!id) return null;
  return `${dashboardBase}/${record.livemode === false ? "test/" : ""}${section}/${id}`;
}

// A linked object is its ID, or the whole object when the request asked to expand it.
export function refOf(value: JsonValue | undefined) {
  return stringOf(value) ?? (isRecord(value) ? stringOf(value.id) : null);
}

export function timeOf(value: JsonValue | undefined) {
  const seconds = numberOf(value);
  return seconds === null ? null : new Date(seconds * 1000).toISOString();
}

function metadataOf(value: JsonValue | undefined): JsonRecord {
  return recordOf(value);
}

function baseOf(record: JsonRecord) {
  return {
    metadata: metadataOf(record.metadata),
    livemode: record.livemode === true,
    createdAt: timeOf(record.created),
  };
}

function addressOf(value: JsonValue | undefined): JsonValue {
  if (!isRecord(value)) return null;
  return {
    line1: stringOf(value.line1),
    line2: stringOf(value.line2),
    city: stringOf(value.city),
    state: stringOf(value.state),
    postalCode: stringOf(value.postal_code),
    country: stringOf(value.country),
  };
}

export function shapeCustomer(value: JsonValue | undefined): JsonRecord {
  const customer = recordOf(value);
  return {
    id: stringOf(customer.id),
    email: stringOf(customer.email),
    name: stringOf(customer.name),
    phone: stringOf(customer.phone),
    description: stringOf(customer.description),
    currency: stringOf(customer.currency),
    balance: numberOf(customer.balance) ?? 0,
    isDelinquent: customer.delinquent === true,
    isDeleted: customer.deleted === true,
    address: addressOf(customer.address),
    url: dashboardUrlOf(customer, "customers"),
    ...baseOf(customer),
  };
}

export function shapePaymentIntent(value: JsonValue | undefined): JsonRecord {
  const intent = recordOf(value);
  const failure = recordOf(intent.last_payment_error);
  return {
    id: stringOf(intent.id),
    status: stringOf(intent.status),
    amount: numberOf(intent.amount),
    amountReceived: numberOf(intent.amount_received) ?? 0,
    currency: stringOf(intent.currency),
    customerId: refOf(intent.customer),
    description: stringOf(intent.description),
    receiptEmail: stringOf(intent.receipt_email),
    paymentMethodId: refOf(intent.payment_method),
    latestChargeId: refOf(intent.latest_charge),
    clientSecret: stringOf(intent.client_secret),
    captureMethod: stringOf(intent.capture_method),
    cancellationReason: stringOf(intent.cancellation_reason),
    failureCode: stringOf(failure.decline_code) ?? stringOf(failure.code),
    failureMessage: stringOf(failure.message),
    url: dashboardUrlOf(intent, "payments"),
    ...baseOf(intent),
  };
}

// Newer API versions keep the subscription of an invoice under parent.
function invoiceSubscriptionOf(invoice: JsonRecord) {
  const details = recordOf(recordOf(invoice.parent).subscription_details);
  return refOf(invoice.subscription) ?? refOf(details.subscription);
}

export function shapeInvoice(value: JsonValue | undefined): JsonRecord {
  const invoice = recordOf(value);
  return {
    id: stringOf(invoice.id),
    number: stringOf(invoice.number),
    status: stringOf(invoice.status),
    customerId: refOf(invoice.customer),
    customerEmail: stringOf(invoice.customer_email),
    customerName: stringOf(invoice.customer_name),
    subscriptionId: invoiceSubscriptionOf(invoice),
    currency: stringOf(invoice.currency),
    amountDue: numberOf(invoice.amount_due),
    amountPaid: numberOf(invoice.amount_paid),
    amountRemaining: numberOf(invoice.amount_remaining),
    subtotal: numberOf(invoice.subtotal),
    total: numberOf(invoice.total),
    description: stringOf(invoice.description),
    collectionMethod: stringOf(invoice.collection_method),
    billingReason: stringOf(invoice.billing_reason),
    hostedInvoiceUrl: stringOf(invoice.hosted_invoice_url),
    invoicePdf: stringOf(invoice.invoice_pdf),
    attemptCount: numberOf(invoice.attempt_count) ?? 0,
    dueDate: timeOf(invoice.due_date),
    periodStart: timeOf(invoice.period_start),
    periodEnd: timeOf(invoice.period_end),
    paidAt: timeOf(recordOf(invoice.status_transitions).paid_at),
    url: dashboardUrlOf(invoice, "invoices"),
    ...baseOf(invoice),
  };
}

export function shapeInvoiceItem(value: JsonValue | undefined): JsonRecord {
  const item = recordOf(value);
  return {
    id: stringOf(item.id),
    invoiceId: refOf(item.invoice),
    customerId: refOf(item.customer),
    amount: numberOf(item.amount),
    currency: stringOf(item.currency),
    description: stringOf(item.description),
    quantity: numberOf(item.quantity),
    ...baseOf(item),
  };
}

function subscriptionItemOf(value: JsonValue): JsonRecord {
  const item = recordOf(value);
  const price = recordOf(item.price);
  return {
    id: stringOf(item.id),
    priceId: stringOf(price.id),
    productId: refOf(price.product),
    quantity: numberOf(item.quantity),
    unitAmount: numberOf(price.unit_amount),
    currency: stringOf(price.currency),
    interval: stringOf(recordOf(price.recurring).interval),
  };
}

// Newer API versions keep the billing period on each item instead of on the subscription.
export function shapeSubscription(value: JsonValue | undefined): JsonRecord {
  const subscription = recordOf(value);
  const rawItems = listOf(recordOf(subscription.items).data);
  const items = rawItems.map(subscriptionItemOf);
  const first = items[0];
  const firstRaw = recordOf(rawItems[0]);
  return {
    id: stringOf(subscription.id),
    status: stringOf(subscription.status),
    customerId: refOf(subscription.customer),
    priceId: first?.priceId ?? null,
    productId: first?.productId ?? null,
    quantity: first?.quantity ?? null,
    currency: stringOf(subscription.currency) ?? first?.currency ?? null,
    items,
    currentPeriodStart: timeOf(subscription.current_period_start ?? firstRaw.current_period_start),
    currentPeriodEnd: timeOf(subscription.current_period_end ?? firstRaw.current_period_end),
    cancelAtPeriodEnd: subscription.cancel_at_period_end === true,
    cancelAt: timeOf(subscription.cancel_at),
    canceledAt: timeOf(subscription.canceled_at),
    endedAt: timeOf(subscription.ended_at),
    startedAt: timeOf(subscription.start_date),
    trialStart: timeOf(subscription.trial_start),
    trialEnd: timeOf(subscription.trial_end),
    latestInvoiceId: refOf(subscription.latest_invoice),
    defaultPaymentMethodId: refOf(subscription.default_payment_method),
    collectionMethod: stringOf(subscription.collection_method),
    url: dashboardUrlOf(subscription, "subscriptions"),
    ...baseOf(subscription),
  };
}

export function shapeRefund(value: JsonValue | undefined): JsonRecord {
  const refund = recordOf(value);
  return {
    id: stringOf(refund.id),
    status: stringOf(refund.status),
    amount: numberOf(refund.amount),
    currency: stringOf(refund.currency),
    reason: stringOf(refund.reason),
    chargeId: refOf(refund.charge),
    paymentIntentId: refOf(refund.payment_intent),
    failureReason: stringOf(refund.failure_reason),
    metadata: metadataOf(refund.metadata),
    createdAt: timeOf(refund.created),
  };
}

function lineItemOf(value: JsonValue): JsonRecord {
  const item = recordOf(value);
  const price = recordOf(item.price);
  return {
    id: stringOf(item.id),
    description: stringOf(item.description),
    quantity: numberOf(item.quantity),
    amountTotal: numberOf(item.amount_total),
    currency: stringOf(item.currency),
    priceId: stringOf(price.id),
    productId: refOf(price.product),
  };
}

export function shapeCheckoutSession(value: JsonValue | undefined): JsonRecord {
  const session = recordOf(value);
  const details = recordOf(session.customer_details);
  return {
    id: stringOf(session.id),
    url: stringOf(session.url),
    mode: stringOf(session.mode),
    status: stringOf(session.status),
    paymentStatus: stringOf(session.payment_status),
    customerId: refOf(session.customer),
    customerEmail: stringOf(details.email) ?? stringOf(session.customer_email),
    customerName: stringOf(details.name),
    clientReferenceId: stringOf(session.client_reference_id),
    amountSubtotal: numberOf(session.amount_subtotal),
    amountTotal: numberOf(session.amount_total),
    currency: stringOf(session.currency),
    paymentIntentId: refOf(session.payment_intent),
    subscriptionId: refOf(session.subscription),
    invoiceId: refOf(session.invoice),
    paymentLinkId: refOf(session.payment_link),
    lineItems: listOf(recordOf(session.line_items).data).map(lineItemOf),
    successUrl: stringOf(session.success_url),
    cancelUrl: stringOf(session.cancel_url),
    expiresAt: timeOf(session.expires_at),
    ...baseOf(session),
  };
}

export function shapeProduct(value: JsonValue | undefined): JsonRecord {
  const product = recordOf(value);
  return {
    id: stringOf(product.id),
    name: stringOf(product.name),
    description: stringOf(product.description),
    isActive: product.active === true,
    defaultPriceId: refOf(product.default_price),
    images: listOf(product.images).filter((image) => typeof image === "string"),
    url: stringOf(product.url),
    updatedAt: timeOf(product.updated),
    ...baseOf(product),
  };
}

export function shapePrice(value: JsonValue | undefined): JsonRecord {
  const price = recordOf(value);
  const recurring = recordOf(price.recurring);
  return {
    id: stringOf(price.id),
    productId: refOf(price.product),
    isActive: price.active === true,
    currency: stringOf(price.currency),
    unitAmount: numberOf(price.unit_amount),
    type: stringOf(price.type),
    interval: stringOf(recurring.interval),
    intervalCount: numberOf(recurring.interval_count),
    nickname: stringOf(price.nickname),
    lookupKey: stringOf(price.lookup_key),
    ...baseOf(price),
  };
}

export function shapePaymentLink(value: JsonValue | undefined): JsonRecord {
  const link = recordOf(value);
  return {
    id: stringOf(link.id),
    url: stringOf(link.url),
    isActive: link.active === true,
    metadata: metadataOf(link.metadata),
    livemode: link.livemode === true,
  };
}

function fundsOf(value: JsonValue | undefined) {
  return listOf(value).map((entry) => {
    const funds = recordOf(entry);
    return { amount: numberOf(funds.amount) ?? 0, currency: stringOf(funds.currency) };
  });
}

export function shapeBalance(value: JsonValue | undefined): JsonRecord {
  const balance = recordOf(value);
  return {
    available: fundsOf(balance.available),
    pending: fundsOf(balance.pending),
    livemode: balance.livemode === true,
  };
}
