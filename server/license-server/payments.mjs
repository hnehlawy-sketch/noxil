// Payment adapter interface. The server never talks to a payment provider directly; it talks to an adapter.
// interface PaymentAdapter {
//   id: string
//   createCheckout({ email, plan, successUrl, cancelUrl }): Promise<{ url }>
//   portalUrl({ email, returnUrl }): Promise<{ url }>
//   handleWebhook(rawBody: Buffer, headers): Promise<null | { email, plan: "pro"|"free", periodEnd: number /*epoch s*/ }>
// }
// Default methods: card (Stripe-type) and crypto. Regional methods are extra adapters registered the same way.
import { createHmac, timingSafeEqual } from "node:crypto";

/** In-memory adapter for tests and local dev. Webhook body: JSON {email, plan, periodEnd}, header x-mock-secret. */
export function createMockAdapter({ secret = "mock" } = {}) {
  return {
    id: "mock",
    async createCheckout({ email, plan }) { return { url: `https://pay.invalid/checkout?e=${encodeURIComponent(email)}&p=${plan}` }; },
    async portalUrl({ email }) { return { url: `https://pay.invalid/portal?e=${encodeURIComponent(email)}` }; },
    async handleWebhook(raw, headers) {
      if (headers["x-mock-secret"] !== secret) throw new Error("bad signature");
      const b = JSON.parse(raw.toString());
      return { email: String(b.email).toLowerCase(), plan: b.plan === "pro" ? "pro" : "free", periodEnd: Number(b.periodEnd) || 0, eventId: b.eventId, eventAt: Number(b.eventAt) || 0 };
    },
  };
}

/** Stripe signature check: header `t=<ts>,v1=<hmac sha256 of "<ts>.<raw body>">`, 5 minute tolerance. */
export function verifyStripeSignature(raw, header, secret, nowSec = Math.floor(Date.now() / 1000), toleranceSec = 300) {
  const parts = Object.fromEntries(String(header ?? "").split(",").map((p) => p.split("=")));
  const t = Number(parts.t);
  if (!parts.t || !parts.v1 || !Number.isFinite(t) || Math.abs(nowSec - t) > toleranceSec) return false;
  const expected = createHmac("sha256", secret).update(`${parts.t}.`).update(raw).digest("hex");
  const a = Buffer.from(expected), b = Buffer.from(String(parts.v1));
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Stripe-type card adapter, REST only (no SDK). Needs: STRIPE_SECRET_KEY, STRIPE_PRICE_ID ($19/month USD price), STRIPE_WEBHOOK_SECRET.
 * Not tested against live Stripe: the request shapes follow Stripe's public API docs and must be tried with a test-mode key.
 */
export function createStripeAdapter({ secretKey, priceId, webhookSecret, fetchFn = fetch }) {
  const call = async (path, form) => {
    const res = await fetchFn(`https://api.stripe.com${path}`, {
      method: "POST",
      headers: { authorization: `Bearer ${secretKey}`, "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(form).toString(),
    });
    if (!res.ok) throw new Error(`stripe ${res.status}`);
    return res.json();
  };
  const findCustomer = async (email) => {
    const res = await fetchFn(`https://api.stripe.com/v1/customers?email=${encodeURIComponent(email)}&limit=1`, { headers: { authorization: `Bearer ${secretKey}` } });
    if (!res.ok) throw new Error(`stripe ${res.status}`);
    return (await res.json()).data?.[0]?.id;
  };
  return {
    id: "stripe",
    async createCheckout({ email, successUrl, cancelUrl }) {
      const s = await call("/v1/checkout/sessions", { mode: "subscription", "line_items[0][price]": priceId, "line_items[0][quantity]": "1", customer_email: email, "subscription_data[metadata][email]": email, success_url: successUrl, cancel_url: cancelUrl });
      return { url: s.url };
    },
    async portalUrl({ email, returnUrl }) {
      const customer = await findCustomer(email);
      if (!customer) throw new Error("no customer");
      const s = await call("/v1/billing_portal/sessions", { customer, return_url: returnUrl });
      return { url: s.url };
    },
    async handleWebhook(raw, headers) {
      if (!verifyStripeSignature(raw, headers["stripe-signature"], webhookSecret)) throw new Error("bad signature");
      const ev = JSON.parse(raw.toString());
      const o = ev.data?.object;
      if (ev.type === "customer.subscription.updated" || ev.type === "customer.subscription.created" || ev.type === "customer.subscription.deleted") {
        const email = String(o?.metadata?.email ?? o?.customer_email ?? "").toLowerCase();
        if (!email) return null;
        // Access policy: a paid period stays usable until it ends, even when payment is retrying (past_due).
        // canceled / unpaid / incomplete_expired / deleted -> free immediately.
        const active = ["active", "trialing", "past_due"].includes(o.status) && ev.type !== "customer.subscription.deleted";
        return { email, plan: active ? "pro" : "free", periodEnd: Number(o.current_period_end) || 0, eventId: ev.id, eventAt: Number(ev.created) || 0 };
      }
      return null; // other events ignored
    },
  };
}
