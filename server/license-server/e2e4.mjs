// Abuse and lifecycle checks (skill: app-launch-security-audit 05-bot-locks, 08-paid-access). Run: node e2e4.mjs
import assert from "node:assert/strict";
process.env.NOXIL_DEV_CODES = "1";
const { createLicenseServer, rateLimited } = await import("./server.mjs");
const { createStripeAdapter } = await import("./payments.mjs");
const { createHmac } = await import("node:crypto");
// limiter unit
assert.equal(rateLimited("k", 2, 1000, 0), false); assert.equal(rateLimited("k", 2, 1000, 1), false); assert.equal(rateLimited("k", 2, 1000, 2), true); assert.equal(rateLimited("k", 2, 1000, 1500), false);
// stripe status mapping
const stripe = createStripeAdapter({ secretKey: "x", priceId: "p", webhookSecret: "w" });
const send = async (status, type = "customer.subscription.updated", id = "evt_" + status, created = 100) => {
  const body = Buffer.from(JSON.stringify({ id, created, type, data: { object: { status, current_period_end: 2_000_000_000, metadata: { email: "a@b.co" } } } }));
  const t = Math.floor(Date.now() / 1000);
  return stripe.handleWebhook(body, { "stripe-signature": `t=${t},v1=${createHmac("sha256", "w").update(`${t}.`).update(body).digest("hex")}` });
};
for (const [st, plan] of [["active", "pro"], ["trialing", "pro"], ["past_due", "pro"], ["canceled", "free"], ["unpaid", "free"], ["incomplete_expired", "free"]]) assert.equal((await send(st)).plan, plan, st);
assert.equal((await send("active", "customer.subscription.deleted")).plan, "free");
assert.equal(await send("active", "invoice.paid"), null);
// http: login rate limit, webhook replay and stale ordering via mock adapter
const srv = createLicenseServer().listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const post = async (p, b, h = {}) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
for (let i = 0; i < 3; i++) assert.equal((await post("/v1/auth/login", { email: "bot@x.co" })).s, 200);
assert.equal((await post("/v1/auth/login", { email: "bot@x.co" })).s, 429);
const l = (await post("/v1/auth/login", { email: "u@x.co" })).j; const { session } = (await post("/v1/auth/verify", { email: "u@x.co", code: l.devCode })).j;
const hook = (b) => post("/v1/billing/webhook/mock", b, { "x-mock-secret": "mock" });
const far = Math.floor(Date.now() / 1000) + 86400;
const refresh = async () => JSON.parse(Buffer.from((await post("/v1/license/refresh", {}, { authorization: `Bearer ${session}` })).j.token.split(".")[1], "base64url")).plan;
await hook({ email: "u@x.co", plan: "pro", periodEnd: far, eventId: "e1", eventAt: 200 }); assert.equal(await refresh(), "pro");
assert.equal((await hook({ email: "u@x.co", plan: "free", periodEnd: 0, eventId: "e1", eventAt: 200 })).j.duplicate, true); // replay ignored
assert.equal(await refresh(), "pro");
assert.equal((await hook({ email: "u@x.co", plan: "free", periodEnd: 0, eventId: "e0", eventAt: 100 })).j.stale, true); // out-of-order older event ignored
assert.equal(await refresh(), "pro");
await hook({ email: "u@x.co", plan: "free", periodEnd: 0, eventId: "e2", eventAt: 300 }); assert.equal(await refresh(), "free"); // cancel applies
srv.close(); console.log("e2e4 ok");
