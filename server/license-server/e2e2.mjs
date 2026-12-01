// Payments + updates checks. Run: node server/license-server/e2e2.mjs (no repo deps)
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync } from "node:crypto";
process.env.NOXIL_DEV_CODES = "1";
const { createLicenseServer, setReleasePublicKey, releases } = await import("./server.mjs");
const { verifyStripeSignature, createStripeAdapter } = await import("./payments.mjs");
const { signManifest, checkForUpdate, compareVersions } = await import("./updates.mjs");

// stripe signature
const raw = Buffer.from('{"id":"evt_1"}'), now = 1_800_000_000;
const sig = (t, body = raw, secret = "whsec") => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.`).update(body).digest("hex")}`;
assert.ok(verifyStripeSignature(raw, sig(now), "whsec", now));
assert.ok(!verifyStripeSignature(raw, sig(now), "other", now));
assert.ok(!verifyStripeSignature(Buffer.from("{}"), sig(now), "whsec", now));
assert.ok(!verifyStripeSignature(raw, sig(now - 1000), "whsec", now));
assert.ok(!verifyStripeSignature(raw, "garbage", "whsec", now));

// stripe adapter webhook mapping + checkout request shape (fetch mocked)
let seen;
const stripe = createStripeAdapter({ secretKey: "sk_test", priceId: "price_1", webhookSecret: "whsec", fetchFn: async (u, o) => { seen = { u, o }; return { ok: true, json: async () => ({ url: "https://checkout.stripe.invalid/x" }) }; } });
assert.equal((await stripe.createCheckout({ email: "a@b.co", successUrl: "https://s", cancelUrl: "https://c" })).url, "https://checkout.stripe.invalid/x");
assert.match(seen.o.body, /mode=subscription/); assert.match(seen.o.body, /price_1/);
const evBody = Buffer.from(JSON.stringify({ type: "customer.subscription.updated", data: { object: { status: "active", current_period_end: 1900000000, metadata: { email: "A@B.co" } } } }));
const t = Math.floor(Date.now() / 1000);
const mapped = await stripe.handleWebhook(evBody, { "stripe-signature": sig(t, evBody) });
assert.equal(mapped.email, "a@b.co"); assert.equal(mapped.plan, "pro"); assert.equal(mapped.periodEnd, 1900000000);
await assert.rejects(stripe.handleWebhook(evBody, { "stripe-signature": sig(t, evBody, "bad") }));

// updates
const { publicKey, privateKey } = generateKeyPairSync("ed25519"); const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
const h = "a".repeat(64);
const mk = (version, channel, extra = {}) => signManifest({ channel, version, url: "https://dl.noxil.invalid/x", sha256: h, ...extra }, privateKey);
const rel = [mk("1.2.0", "stable"), mk("1.3.0-beta.1", "beta"), mk("2.0.0", "stable", { url: "http://insecure" }), mk("0.9.0", "stable")];
assert.equal(compareVersions("1.10.0", "1.9.0"), 1);
assert.equal(checkForUpdate({ releases: rel, channel: "stable", version: "1.0.0", publicKeyPem: pem }).latest, "1.2.0");
assert.equal(checkForUpdate({ releases: rel, channel: "beta", version: "1.2.0", publicKeyPem: pem }).latest, "1.3.0-beta.1");
assert.equal(compareVersions("1.3.0-beta.1", "1.3.0"), -1); assert.equal(compareVersions("1.3.0-beta.2", "1.3.0-beta.10"), -1); assert.equal(compareVersions("1.3.0-alpha", "1.3.0-beta"), -1); assert.equal(compareVersions("1.3.0+b1", "1.3.0"), 0);
assert.equal(checkForUpdate({ releases: rel, channel: "stable", version: "1.2.0", publicKeyPem: pem }).latest, null);
const other = generateKeyPairSync("ed25519").publicKey.export({ type: "spki", format: "pem" }).toString();
assert.equal(checkForUpdate({ releases: rel, channel: "stable", version: "1.0.0", publicKeyPem: other }).latest, null);

// http: mock billing flow end to end
const srv = createLicenseServer().listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const post = async (p, b, h2 = {}, rawBody) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...h2 }, body: rawBody ?? JSON.stringify(b) }); return { s: r.status, j: await r.json() }; };
const login = (await post("/v1/auth/login", { email: "p@q.co" })).j;
const { session } = (await post("/v1/auth/verify", { email: "p@q.co", code: login.devCode })).j;
const auth = { authorization: `Bearer ${session}` };
assert.equal((await post("/v1/billing/checkout", {}, {})).s, 401);
assert.match((await post("/v1/billing/checkout", {}, auth)).j.url, /^https:\/\/pay\.invalid/);
assert.equal((await post("/v1/billing/webhook/mock", null, { "x-mock-secret": "wrong" }, JSON.stringify({ email: "p@q.co", plan: "pro", periodEnd: 1 }))).s, 400);
const pe = Math.floor(Date.now() / 1000) + 5 * 86400;
assert.equal((await post("/v1/billing/webhook/mock", null, { "x-mock-secret": "mock" }, JSON.stringify({ email: "p@q.co", plan: "pro", periodEnd: pe }))).s, 200);
const tok = (await post("/v1/license/refresh", { deviceId: "d" }, auth)).j.token;
assert.equal(JSON.parse(Buffer.from(tok.split(".")[1], "base64url")).plan, "pro");
setReleasePublicKey(pem); releases.push(...rel);
const upd = await (await fetch(`${base}/v1/update/check?channel=stable&version=1.0.0`)).json();
assert.equal(upd.latest, "1.2.0");
srv.close(); console.log("e2e2 ok");
