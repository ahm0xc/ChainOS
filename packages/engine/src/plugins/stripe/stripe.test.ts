import { describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";

import type { JsonValue } from "../../graph.ts";
import type { HttpBytesResponse, HttpResponseOutput } from "../../http.ts";
import { defaultLimits } from "../../types.ts";
import type { HttpFileResponse, InstallValues, PluginHttpRequest } from "../contract.ts";
import { installOf, nodeOf, plugins } from "../registry.ts";
import { formOf, modeOf } from "./api.ts";
import { amountOf, apiPathOf, idOf, paymentRefOf, secondsOf } from "./input.ts";
import { shapeInvoice, shapeSubscription } from "./shape.ts";
import { eventTypesOf, rejectionOf, signatureOf } from "./webhook.ts";

type Reply = Partial<HttpResponseOutput>;

function fakeHttp(replies: Reply[]) {
  const requests: PluginHttpRequest[] = [];
  const queue = [...replies];
  function next(input: PluginHttpRequest) {
    requests.push(input);
    const reply = queue.shift() ?? {};
    return { status: reply.status ?? 200, headers: reply.headers ?? {}, body: reply.body ?? {} };
  }
  return {
    requests,
    http: {
      request: async (input: PluginHttpRequest): Promise<HttpResponseOutput> => next(input),
      downloadFile: async (input: PluginHttpRequest): Promise<HttpFileResponse> => ({
        ...next(input),
        file: null,
      }),
      download: async (): Promise<HttpBytesResponse> => ({
        status: 200,
        headers: {},
        body: "",
        bytes: null,
      }),
    },
  };
}

const install: InstallValues = { apiKey: "sk_test_abc" };

const secret = "whsec_test_secret";

const created = 1796117400;

function formOfRequest(request: PluginHttpRequest | undefined) {
  return Object.fromEntries(new URLSearchParams(request?.body ?? ""));
}

function failure(status: number, error: Record<string, JsonValue>, headers = {}): Reply {
  return { status, headers, body: { error } };
}

async function runAction(
  type: string,
  config: Record<string, JsonValue>,
  replies: Reply[] = [],
  installed: InstallValues = install,
) {
  const definition = nodeOf(type);
  if (!definition?.run) throw new Error(`${type} is not registered.`);
  const { http, requests } = fakeHttp(replies);
  const result = await definition.run({
    config: definition.config.parse(config),
    installed,
    http,
    limits: defaultLimits,
  } as never);
  return { output: result.output as Record<string, JsonValue>, requests };
}

function webhookOf() {
  const definition = nodeOf("stripe.event");
  const webhook = definition?.trigger?.webhook;
  if (!definition || !webhook) throw new Error("The trigger is not registered.");
  return { definition, webhook };
}

const rawIntent = {
  id: "pi_1",
  object: "payment_intent",
  status: "succeeded",
  amount: 1999,
  amount_received: 1999,
  currency: "usd",
  customer: "cus_1",
  metadata: { orderId: "6735" },
  livemode: false,
  created,
};

const paymentEvent = {
  id: "evt_1",
  object: "event",
  api_version: "2026-12-16.endive",
  created,
  livemode: false,
  type: "payment_intent.succeeded",
  data: { object: rawIntent },
};

describe("stripe plugin", () => {
  test("it is registered with its trigger and nodes", () => {
    expect(plugins.some((plugin) => plugin.id === "stripe")).toBe(true);
    expect(nodeOf("stripe.event")?.isTrigger).toBe(true);
    for (const name of ["create_customer", "create_refund", "create_checkout_session"]) {
      expect(nodeOf(`stripe.${name}`)?.install?.name).toBe("key");
    }
  });

  test("the connection test names the account and the mode", async () => {
    const { http, requests } = fakeHttp([
      { body: { settings: { dashboard: { display_name: "Acme" } } } },
    ]);
    const message = await installOf("stripe", "key")?.test?.({ values: install, http } as never);
    expect(message).toBe("Connected to Stripe as Acme in test mode.");
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/account");
    expect(requests[0]?.headers?.Authorization).toBe("Bearer sk_test_abc");
  });

  test("a restricted key that cannot read the account still connects", async () => {
    const { http } = fakeHttp([failure(403, { message: "No permission." })]);
    const message = await installOf("stripe", "key")?.test?.({
      values: { apiKey: "rk_live_abc" },
      http,
    } as never);
    expect(message).toBe("Connected to Stripe in live mode.");
  });

  test("a key Stripe does not accept fails the connection test", async () => {
    const { http } = fakeHttp([failure(401, { message: "Invalid API Key provided." })]);
    const check = installOf("stripe", "key")?.test?.({ values: install, http } as never);
    await expect(check).rejects.toThrow("Stripe did not accept the API key.");
  });
});

describe("stripe requests", () => {
  test("nested values are written with brackets", () => {
    const form = formOf({
      customer: "cus_1",
      items: [{ price: "price_1", quantity: 2 }],
      metadata: { plan: "pro" },
      confirm: true,
      description: null,
    });
    expect(Object.fromEntries(new URLSearchParams(form))).toEqual({
      customer: "cus_1",
      "items[0][price]": "price_1",
      "items[0][quantity]": "2",
      "metadata[plan]": "pro",
      confirm: "true",
      description: "",
    });
  });

  test("the mode comes from the key", () => {
    expect(modeOf("sk_test_abc")).toBe("test");
    expect(modeOf("rk_test_abc")).toBe("test");
    expect(modeOf("sk_live_abc")).toBe("live");
  });

  test("a customer is created with a form body and an idempotency key", async () => {
    const { output, requests } = await runAction(
      "stripe.create_customer",
      {
        email: "jane@example.com",
        name: "Jane Doe",
        metadata: [{ key: "plan", value: "pro" }],
        extra: '{ "preferred_locales": ["en"] }',
      },
      [{ body: { id: "cus_1", email: "jane@example.com", livemode: false, created } }],
    );
    const request = requests[0];
    expect(request?.method).toBe("POST");
    expect(request?.url).toBe("https://api.stripe.com/v1/customers");
    expect(request?.headers?.["Content-Type"]).toBe("application/x-www-form-urlencoded");
    expect(request?.headers?.["Idempotency-Key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(formOfRequest(request)).toEqual({
      email: "jane@example.com",
      name: "Jane Doe",
      "metadata[plan]": "pro",
      "preferred_locales[0]": "en",
    });
    expect(output).toMatchObject({
      id: "cus_1",
      email: "jane@example.com",
      url: "https://dashboard.stripe.com/test/customers/cus_1",
      createdAt: "2026-12-01T09:30:00.000Z",
    });
  });

  test("a customer needs an email address or a name", async () => {
    expect(nodeOf("stripe.create_customer")?.validate({})).toBe(
      "Enter an email address or a name.",
    );
    await expect(runAction("stripe.create_customer", {})).rejects.toThrow(
      "Enter an email address or a name.",
    );
  });

  test("an update with nothing to change is refused before any request", async () => {
    const run = runAction("stripe.update_customer", { customer: "cus_1" });
    await expect(run).rejects.toThrow("Fill in at least one field to change.");
  });

  test("an ID of the wrong kind is refused", () => {
    expect(() => idOf("sub_1", "customer")).toThrow("sub_1 is not a Stripe customer.");
    expect(() => idOf("cus_1/../x", "customer")).toThrow("is not a Stripe customer");
    expect(idOf(" cus_1 ", "customer")).toBe("cus_1");
    expect(idOf("my-custom-product", "product")).toBe("my-custom-product");
    expect(() => idOf("", "invoice")).toThrow("Enter the ID of the invoice.");
  });

  test("customers are found by email, and a list pages from the last ID", async () => {
    const { output, requests } = await runAction(
      "stripe.find_customers",
      { email: "jane@example.com", limit: "150", createdAfter: "2026-12-01T09:30:00Z" },
      [
        {
          body: {
            has_more: true,
            data: Array.from({ length: 100 }, (_, i) => ({ id: `cus_${i}` })),
          },
        },
        {
          body: {
            has_more: true,
            data: Array.from({ length: 50 }, (_, i) => ({ id: `cus_b${i}` })),
          },
        },
      ],
    );
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/customers");
    expect(requests[0]?.query).toEqual({
      email: "jane@example.com",
      "created[gte]": String(created),
      limit: "100",
    });
    expect(requests[1]?.query).toMatchObject({ limit: "50", starting_after: "cus_99" });
    expect(output).toMatchObject({ count: 150, hasMore: true });
  });

  test("a search query uses the search endpoint and its page token", async () => {
    const { output, requests } = await runAction(
      "stripe.find_customers",
      { query: 'name~"jane"', email: "ignored@example.com", limit: 2 },
      [
        { body: { has_more: true, next_page: "tok_2", data: [{ id: "cus_1" }] } },
        { body: { has_more: false, data: [{ id: "cus_2" }] } },
      ],
    );
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/customers/search");
    expect(requests[0]?.query).toEqual({ query: 'name~"jane"', limit: "2" });
    expect(requests[1]?.query).toEqual({ query: 'name~"jane"', limit: "1", page: "tok_2" });
    expect(output).toMatchObject({ count: 2, hasMore: false });
  });

  test("a saved payment method is charged off session", async () => {
    const { output, requests } = await runAction(
      "stripe.create_payment_intent",
      {
        amount: "1999",
        currency: "USD",
        customer: "cus_1",
        paymentMethod: "pm_1",
        confirm: "yes",
        capture: "manual",
      },
      [{ body: rawIntent }],
    );
    expect(formOfRequest(requests[0])).toEqual({
      amount: "1999",
      currency: "usd",
      customer: "cus_1",
      payment_method: "pm_1",
      confirm: "true",
      off_session: "true",
      capture_method: "manual",
    });
    expect(output).toMatchObject({ id: "pi_1", status: "succeeded", amount: 1999 });
  });

  test("amounts must be whole numbers in the smallest unit", async () => {
    expect(amountOf("1999")).toBe(1999);
    expect(amountOf(0)).toBe(0);
    expect(amountOf("")).toBeNull();
    expect(() => amountOf("19.99")).toThrow("Amount is not an amount.");
    expect(() => amountOf(-5)).toThrow("Amount is not an amount.");
    await expect(
      runAction("stripe.create_payment_intent", { amount: "", currency: "usd" }),
    ).rejects.toThrow("Enter an amount.");
    await expect(
      runAction("stripe.create_payment_intent", { amount: 5, currency: "dollars" }),
    ).rejects.toThrow("dollars is not a currency.");
  });

  test("charging now needs a customer and a payment method", () => {
    expect(
      nodeOf("stripe.create_payment_intent")?.validate({
        amount: "100",
        currency: "usd",
        confirm: "yes",
      }),
    ).toBe("Enter a customer and a payment method to charge now.");
  });

  test("a refund goes against a payment intent or a charge", async () => {
    expect(paymentRefOf("pi_1")).toEqual({ payment_intent: "pi_1" });
    expect(paymentRefOf("ch_1")).toEqual({ charge: "ch_1" });
    expect(() => paymentRefOf("cus_1")).toThrow("cus_1 is not a Stripe payment.");
    const { output, requests } = await runAction(
      "stripe.create_refund",
      { payment: "pi_1", amount: 500, reason: "duplicate" },
      [{ body: { id: "re_1", amount: 500, currency: "usd", status: "succeeded", created } }],
    );
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/refunds");
    expect(formOfRequest(requests[0])).toEqual({
      payment_intent: "pi_1",
      amount: "500",
      reason: "duplicate",
    });
    expect(output).toMatchObject({ id: "re_1", amount: 500, status: "succeeded" });
  });

  test("an invoice is created as a draft that waits to be finalized", async () => {
    const { requests } = await runAction("stripe.create_invoice", { customer: "cus_1" }, [
      { body: { id: "in_1", status: "draft" } },
    ]);
    expect(formOfRequest(requests[0])).toEqual({
      customer: "cus_1",
      collection_method: "send_invoice",
      pending_invoice_items_behavior: "exclude",
      auto_advance: "false",
      days_until_due: "30",
    });
  });

  test("finalizing an invoice also emails it unless told not to", async () => {
    const sent = await runAction("stripe.finalize_invoice", { invoice: "in_1" }, [
      { body: { id: "in_1", status: "open" } },
      {
        body: { id: "in_1", status: "open", hosted_invoice_url: "https://invoice.stripe.com/i/1" },
      },
    ]);
    expect(sent.requests.map((request) => request.url)).toEqual([
      "https://api.stripe.com/v1/invoices/in_1/finalize",
      "https://api.stripe.com/v1/invoices/in_1/send",
    ]);
    expect(sent.output.hostedInvoiceUrl).toBe("https://invoice.stripe.com/i/1");
    const kept = await runAction("stripe.finalize_invoice", { invoice: "in_1", send: "no" }, [
      { body: { id: "in_1", status: "open" } },
    ]);
    expect(kept.requests).toHaveLength(1);
  });

  test("an invoice item carries the invoice it is for", async () => {
    const { requests } = await runAction(
      "stripe.add_invoice_item",
      { customer: "cus_1", invoice: "in_1", amount: 5000, currency: "eur", description: "Setup" },
      [{ body: { id: "ii_1", invoice: "in_1", amount: 5000 } }],
    );
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/invoiceitems");
    expect(formOfRequest(requests[0])).toEqual({
      customer: "cus_1",
      invoice: "in_1",
      amount: "5000",
      currency: "eur",
      description: "Setup",
    });
  });

  test("a subscription is created with its price, trial and coupon", async () => {
    const { requests } = await runAction(
      "stripe.create_subscription",
      { customer: "cus_1", price: "price_1", quantity: "3", trialDays: 14, coupon: "SUMMER25" },
      [{ body: { id: "sub_1", status: "trialing" } }],
    );
    expect(formOfRequest(requests[0])).toEqual({
      customer: "cus_1",
      "items[0][price]": "price_1",
      "items[0][quantity]": "3",
      trial_period_days: "14",
      "discounts[0][coupon]": "SUMMER25",
    });
  });

  test("moving a subscription to another price changes its one item", async () => {
    const { requests } = await runAction(
      "stripe.update_subscription",
      { subscription: "sub_1", price: "price_2", proration: "none" },
      [
        { body: { id: "sub_1", items: { data: [{ id: "si_1", price: { id: "price_1" } }] } } },
        { body: { id: "sub_1", items: { data: [{ id: "si_1", price: { id: "price_2" } }] } } },
      ],
    );
    expect(requests[0]?.method).toBe("GET");
    expect(formOfRequest(requests[1])).toEqual({
      "items[0][id]": "si_1",
      "items[0][price]": "price_2",
      proration_behavior: "none",
    });
  });

  test("a subscription with several prices is not guessed at", async () => {
    const run = runAction("stripe.update_subscription", { subscription: "sub_1", quantity: 2 }, [
      { body: { id: "sub_1", items: { data: [{ id: "si_1" }, { id: "si_2" }] } } },
    ]);
    await expect(run).rejects.toThrow("The subscription has 2 prices");
  });

  test("a subscription ends right away or at the period end", async () => {
    const later = await runAction("stripe.cancel_subscription", { subscription: "sub_1" }, [
      { body: { id: "sub_1", status: "active", cancel_at_period_end: true } },
    ]);
    expect(later.requests[0]?.method).toBe("POST");
    expect(formOfRequest(later.requests[0])).toEqual({ cancel_at_period_end: "true" });
    expect(later.output.cancelAtPeriodEnd).toBe(true);
    const now = await runAction(
      "stripe.cancel_subscription",
      { subscription: "sub_1", when: "now" },
      [{ body: { id: "sub_1", status: "canceled" } }],
    );
    expect(now.requests[0]?.method).toBe("DELETE");
    expect(now.requests[0]?.url).toBe("https://api.stripe.com/v1/subscriptions/sub_1");
    expect(now.output.status).toBe("canceled");
  });

  test("subscriptions of every status are listed by default", async () => {
    const { requests } = await runAction("stripe.list_subscriptions", { customer: "cus_1" }, [
      { body: { has_more: false, data: [] } },
    ]);
    expect(requests[0]?.query).toEqual({ status: "all", customer: "cus_1", limit: "50" });
  });

  test("a checkout session is created for a price", async () => {
    const { output, requests } = await runAction(
      "stripe.create_checkout_session",
      {
        mode: "subscription",
        price: "price_1",
        successUrl: "https://example.com/thanks",
        customerEmail: "jane@example.com",
        reference: "order_1",
        promotionCodes: "yes",
      },
      [{ body: { id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" } }],
    );
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(formOfRequest(requests[0])).toEqual({
      mode: "subscription",
      success_url: "https://example.com/thanks",
      "line_items[0][price]": "price_1",
      "line_items[0][quantity]": "1",
      customer_email: "jane@example.com",
      client_reference_id: "order_1",
      allow_promotion_codes: "true",
    });
    expect(output.url).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
  });

  test("a checkout session takes a customer or an email, and a real address", async () => {
    const validate = nodeOf("stripe.create_checkout_session")?.validate;
    expect(validate?.({ successUrl: "https://example.com" })).toBe("Enter a price.");
    expect(validate?.({ mode: "setup" })).toBe("Enter a success URL.");
    expect(
      validate?.({
        price: "price_1",
        successUrl: "https://example.com",
        customer: "cus_1",
        customerEmail: "jane@example.com",
      }),
    ).toBe("Enter a customer or a customer email, not both.");
    await expect(
      runAction("stripe.create_checkout_session", { price: "price_1", successUrl: "example.com" }),
    ).rejects.toThrow("Success URL is not a web address.");
  });

  test("reading a checkout session also reads what was bought", async () => {
    const { output, requests } = await runAction(
      "stripe.get_checkout_session",
      { session: "cs_test_1" },
      [
        { body: { id: "cs_test_1", status: "complete", customer_details: { email: "j@x.co" } } },
        {
          body: {
            data: [
              {
                id: "li_1",
                description: "Pro plan",
                quantity: 2,
                amount_total: 3998,
                currency: "usd",
                price: { id: "price_1", product: "prod_1" },
              },
            ],
          },
        },
      ],
    );
    expect(requests[1]?.url).toBe(
      "https://api.stripe.com/v1/checkout/sessions/cs_test_1/line_items",
    );
    expect(output.customerEmail).toBe("j@x.co");
    expect(output.lineItems).toEqual([
      {
        id: "li_1",
        description: "Pro plan",
        quantity: 2,
        amountTotal: 3998,
        currency: "usd",
        priceId: "price_1",
        productId: "prod_1",
      },
    ]);
  });

  test("a payment link can send the customer on after paying", async () => {
    const { requests } = await runAction(
      "stripe.create_payment_link",
      { price: "price_1", quantity: 2, redirectUrl: "https://example.com/thanks" },
      [{ body: { id: "plink_1", url: "https://buy.stripe.com/1", active: true } }],
    );
    expect(formOfRequest(requests[0])).toEqual({
      "line_items[0][price]": "price_1",
      "line_items[0][quantity]": "2",
      "after_completion[type]": "redirect",
      "after_completion[redirect][url]": "https://example.com/thanks",
    });
  });

  test("a product can get a recurring price in the same step", async () => {
    const { output, requests } = await runAction(
      "stripe.create_product",
      { name: "Pro plan", amount: 1999, currency: "usd", interval: "month" },
      [{ body: { id: "prod_1", name: "Pro plan", active: true, default_price: "price_1" } }],
    );
    expect(formOfRequest(requests[0])).toEqual({
      name: "Pro plan",
      "default_price_data[unit_amount]": "1999",
      "default_price_data[currency]": "usd",
      "default_price_data[recurring][interval]": "month",
    });
    expect(output).toMatchObject({ id: "prod_1", isActive: true, defaultPriceId: "price_1" });
  });

  test("prices are listed for a product, active ones by default", async () => {
    const { requests } = await runAction("stripe.list_prices", { product: "prod_1" }, [
      { body: { has_more: false, data: [] } },
    ]);
    expect(requests[0]?.query).toEqual({ product: "prod_1", active: "true", limit: "50" });
  });

  test("an API request sends its parameters in the query or the body", async () => {
    expect(apiPathOf("coupons")).toBe("/v1/coupons");
    expect(apiPathOf("https://api.stripe.com/v1/payouts/po_1")).toBe("/v1/payouts/po_1");
    expect(() => apiPathOf("/v1/coupons?limit=1")).toThrow("is not a Stripe API path");
    expect(() => apiPathOf("/v1/../v2/x")).toThrow("is not a Stripe API path");
    const read = await runAction(
      "stripe.api_request",
      { path: "/v1/coupons", params: { limit: 3, created: { gte: 5 } } },
      [{ body: { object: "list", data: [] } }],
    );
    expect(read.requests[0]?.query).toEqual({ limit: "3", "created[gte]": "5" });
    expect(read.requests[0]?.body).toBeUndefined();
    expect(read.output).toEqual({ object: "list", data: [] });
    const written = await runAction(
      "stripe.api_request",
      { method: "POST", path: "coupons", params: '{ "percent_off": 25, "duration": "once" }' },
      [{ body: { id: "co_1" } }],
    );
    expect(written.requests[0]?.url).toBe("https://api.stripe.com/v1/coupons");
    expect(formOfRequest(written.requests[0])).toEqual({ percent_off: "25", duration: "once" });
  });

  test("dates become Unix seconds", () => {
    expect(secondsOf("2026-12-01T09:30:00Z", "Created after")).toBe(created);
    expect(secondsOf(String(created), "Created after")).toBe(created);
    expect(secondsOf("", "Created after")).toBeNull();
    expect(() => secondsOf("soon", "Created after")).toThrow("Created after is not a date.");
  });
});

describe("stripe failures", () => {
  test("a missing item, a refused key and a declined card each say what happened", async () => {
    await expect(
      runAction("stripe.get_customer", { customer: "cus_1" }, [
        failure(404, { message: "No such customer: 'cus_1'" }),
      ]),
    ).rejects.toThrow("Stripe could not find that customer.");
    await expect(
      runAction("stripe.get_customer", { customer: "cus_1" }, [failure(401, { message: "Bad" })]),
    ).rejects.toThrow("Stripe did not accept the API key.");
    await expect(
      runAction("stripe.get_balance", {}, [
        failure(403, { message: "The provided key does not have the required permissions." }),
      ]),
    ).rejects.toThrow("A restricted key needs permission for this");
    await expect(
      runAction("stripe.capture_payment_intent", { paymentIntent: "pi_1" }, [
        failure(402, { type: "card_error", message: "Your card was declined." }),
      ]),
    ).rejects.toThrow("Stripe declined the payment: Your card was declined.");
    await expect(
      runAction("stripe.create_price", { product: "prod_1", amount: 1, currency: "usd" }, [
        failure(400, { message: "Invalid currency.", param: "currency" }),
      ]),
    ).rejects.toThrow("Stripe rejected the request: Invalid currency (status 400).");
  });

  test("a rate limited request is sent again with the same idempotency key", async () => {
    const { output, requests } = await runAction("stripe.void_invoice", { invoice: "in_1" }, [
      failure(429, { message: "Too many requests." }, { "retry-after": "0.01" }),
      { body: { id: "in_1", status: "void" } },
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[1]?.headers?.["Idempotency-Key"]).toBe(
      requests[0]?.headers?.["Idempotency-Key"] ?? "",
    );
    expect(output.status).toBe("void");
  });

  test("a plugin without a key fails before any request", async () => {
    const run = runAction("stripe.get_balance", {}, [], { apiKey: " " });
    await expect(run).rejects.toThrow("The plugin has no API key.");
  });
});

describe("stripe shapes", () => {
  test("the subscription of an invoice is read from old and new API versions", () => {
    expect(shapeInvoice({ id: "in_1", subscription: "sub_old" }).subscriptionId).toBe("sub_old");
    expect(
      shapeInvoice({
        id: "in_1",
        parent: { subscription_details: { subscription: "sub_new" } },
      }).subscriptionId,
    ).toBe("sub_new");
    expect(shapeInvoice({ id: "in_1", livemode: true }).url).toBe(
      "https://dashboard.stripe.com/invoices/in_1",
    );
  });

  test("the billing period is read from the subscription or its first item", () => {
    const item = { id: "si_1", quantity: 2, price: { id: "price_1", product: { id: "prod_1" } } };
    const older = shapeSubscription({
      id: "sub_1",
      current_period_end: created,
      items: { data: [item] },
    });
    const newer = shapeSubscription({
      id: "sub_1",
      items: { data: [{ ...item, current_period_end: created }] },
    });
    expect(older.currentPeriodEnd).toBe("2026-12-01T09:30:00.000Z");
    expect(newer.currentPeriodEnd).toBe("2026-12-01T09:30:00.000Z");
    expect(newer).toMatchObject({ priceId: "price_1", productId: "prod_1", quantity: 2 });
  });
});

describe("stripe event trigger", () => {
  const now = created * 1000;

  async function headerOf(text: string, timestamp = created, key = secret) {
    return `t=${timestamp},v1=${await signatureOf(key, String(timestamp), text)},v0=ignored`;
  }

  async function parse(
    config: Record<string, JsonValue>,
    body: JsonValue,
    header?: string | null,
    state: JsonValue = { webhookId: "we_1", secret },
  ) {
    const { definition, webhook } = webhookOf();
    const text = JSON.stringify(body);
    const signature =
      header === undefined ? await headerOf(text, Math.floor(Date.now() / 1000)) : header;
    return webhook.parse({
      request: {
        method: "POST",
        headers: signature === null ? {} : { "stripe-signature": signature },
        query: {},
        body,
        text,
      },
      config: definition.config.parse(config),
      installed: install,
      state,
    });
  }

  test("the signature is a hex HMAC of the timestamp and the body", async () => {
    const expected = createHmac("sha256", secret).update(`${created}.{"id":"evt_1"}`).digest("hex");
    expect(await signatureOf(secret, String(created), '{"id":"evt_1"}')).toBe(expected);
  });

  test("a signed request is accepted and others are refused", async () => {
    const text = JSON.stringify(paymentEvent);
    const request = (header?: string) => {
      const headers: Record<string, string> = header ? { "stripe-signature": header } : {};
      return { headers, text };
    };
    expect(await rejectionOf(request(await headerOf(text)), secret, now)).toBeNull();
    expect(await rejectionOf(request(), secret, now)).toBe("The request has no Stripe signature.");
    expect(await rejectionOf(request("v1=abc"), secret, now)).toBe(
      "The Stripe signature cannot be read.",
    );
    expect(
      await rejectionOf(request(await headerOf(text, created, "whsec_other")), secret, now),
    ).toBe("The signature does not match the webhook this workflow set up.");
    expect(await rejectionOf(request(await headerOf(`${text} `)), secret, now)).toBe(
      "The signature does not match the webhook this workflow set up.",
    );
    expect(await rejectionOf(request(await headerOf(text, created - 301)), secret, now)).toBe(
      "The Stripe request is too old or from the future.",
    );
    expect(await rejectionOf(request(await headerOf(text)), null, now)).toBe(
      "The workflow has no signing secret. Turn it off and on again.",
    );
  });

  test("an event of the chosen kind starts a run and is deduplicated by its ID", async () => {
    const result = await parse({}, paymentEvent);
    expect(result).toMatchObject({
      dedupeKey: "evt_1",
      payload: {
        id: "evt_1",
        event: "payment_intent.succeeded",
        kind: "payment_intent",
        createdAt: "2026-12-01T09:30:00.000Z",
        livemode: false,
        customerId: "cus_1",
        paymentIntent: { id: "pi_1", amount: 1999, currency: "usd", metadata: { orderId: "6735" } },
        invoice: null,
        subscription: null,
        changed: [],
        previous: null,
      },
    });
  });

  test("an update lists what changed", async () => {
    const result = await parse(
      { events: "subscription_updated" },
      {
        ...paymentEvent,
        type: "customer.subscription.updated",
        data: {
          object: { id: "sub_1", object: "subscription", status: "past_due", customer: "cus_1" },
          previous_attributes: { status: "active" },
        },
      },
    );
    expect(result).toMatchObject({
      payload: {
        kind: "subscription",
        subscription: { id: "sub_1", status: "past_due" },
        changed: ["status"],
        previous: { status: "active" },
      },
    });
  });

  test("other events and unsigned requests do not start a run", async () => {
    const skipped = { response: { status: 200, body: { skipped: true } } };
    expect(await parse({ events: "invoice_paid" }, paymentEvent)).toMatchObject(skipped);
    expect(
      await parse({ events: "custom", customEvents: "invoice.paid" }, paymentEvent),
    ).toMatchObject(skipped);
    expect(await parse({ events: "custom", customEvents: "*" }, paymentEvent)).toHaveProperty(
      "payload",
    );
    expect(await parse({}, paymentEvent, null)).toMatchObject({ response: { status: 401 } });
    expect(await parse({}, paymentEvent, "t=1,v1=00")).toMatchObject({ response: { status: 401 } });
    expect(await parse({}, paymentEvent, undefined, null)).toMatchObject({
      response: { status: 401 },
    });
  });

  test("event types are checked", () => {
    expect(eventTypesOf("checkout_completed", "")).toEqual([
      "checkout.session.completed",
      "checkout.session.async_payment_succeeded",
    ]);
    expect(eventTypesOf("custom", "Invoice.Paid, customer.updated\ninvoice.paid")).toEqual([
      "invoice.paid",
      "customer.updated",
    ]);
    expect(eventTypesOf("custom", "invoice.paid\n*")).toEqual(["*"]);
    expect(() => eventTypesOf("custom", "invoice paid")).toThrow("is not a Stripe event type");
    expect(() => eventTypesOf("custom", " ")).toThrow("Enter at least one event type.");
  });

  test("turning the workflow on adds a webhook endpoint and keeps its secret", async () => {
    const { webhook, definition } = webhookOf();
    const { http, requests } = fakeHttp([{ body: { id: "we_1", secret } }]);
    const state = await webhook.enable?.({
      config: definition.config.parse({ events: "subscription_any" }),
      installed: install,
      http,
      webhookUrl: "https://chainos.example.com/hooks/abc",
    } as never);
    expect(state).toEqual({ webhookId: "we_1", secret });
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/webhook_endpoints");
    expect(formOfRequest(requests[0])).toEqual({
      url: "https://chainos.example.com/hooks/abc",
      "enabled_events[0]": "customer.subscription.created",
      "enabled_events[1]": "customer.subscription.updated",
      "enabled_events[2]": "customer.subscription.deleted",
      description: "ChainOS",
    });
  });

  test("turning the workflow off removes the endpoint, even one already gone", async () => {
    const { webhook, definition } = webhookOf();
    const { http, requests } = fakeHttp([failure(404, { message: "No such webhook endpoint" })]);
    await webhook.disable?.({
      config: definition.config.parse({}),
      installed: install,
      http,
      webhookUrl: "https://chainos.example.com/hooks/abc",
      state: { webhookId: "we_1", secret },
    } as never);
    expect(requests[0]?.method).toBe("DELETE");
    expect(requests[0]?.url).toBe("https://api.stripe.com/v1/webhook_endpoints/we_1");
  });
});
