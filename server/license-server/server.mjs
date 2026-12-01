// Noxil license server (reference implementation, dependency-free). No AI traffic passes through it.
// Dev mode: in-memory accounts, login codes are returned in the response when NOXIL_DEV_CODES=1.
// Production needs: real mail delivery, a database, a payment adapter webhook that sets plan/expiry.
import { createServer } from "node:http";
import { generateKeyPairSync, sign, randomInt, randomBytes } from "node:crypto";
import { createMockAdapter, createStripeAdapter } from "./payments.mjs";
import { checkForUpdate } from "./updates.mjs";
import { createSyncStore } from "./sync.mjs";

const PORT = Number(process.env.PORT ?? 8787);
const DEV_CODES = process.env.NOXIL_DEV_CODES === "1";
const TOKEN_DAYS = 30;
const KID = process.env.NOXIL_KID ?? "k1";
const FEATURES = ["always-on-agent","scheduled-tasks","encrypted-sync","browser-agents","workflow-builder","multi-agent-teams","voice-packs","research-suite","connector-pack","priority-updates"];

let keys;
if (process.env.NOXIL_SIGNING_KEY_PEM) {
  const { createPrivateKey, createPublicKey } = await import("node:crypto");
  const priv = createPrivateKey(process.env.NOXIL_SIGNING_KEY_PEM);
  keys = { privateKey: priv, publicKey: createPublicKey(priv) };
} else {
  keys = generateKeyPairSync("ed25519");
}
export const publicKeyPem = keys.publicKey.export({ type: "spki", format: "pem" }).toString();

// Fixed-window limiter (bot lock for the signup/login door). Production: back with Redis/DB and a CAPTCHA.
const hits = new Map();
export function rateLimited(key, max, windowMs, now = Date.now()) {
  const h = hits.get(key);
  if (!h || now - h.start >= windowMs) { hits.set(key, { start: now, n: 1 }); return false; }
  return ++h.n > max;
}
const clientIp = (req) => req.socket.remoteAddress ?? "unknown"; // behind a proxy, use the trusted forwarded header instead
const accounts = new Map(); // email -> { plan, periodEnd }
const codes = new Map(); // email -> { code, exp }
const sessions = new Map(); // session -> email

export function mintToken({ sub, plan, features, exp, deviceId, now = Math.floor(Date.now() / 1000) }) {
  const bytes = Buffer.from(JSON.stringify({ v: 1, kid: KID, sub, plan, features, iat: now, exp, ...(deviceId ? { deviceId } : {}) }));
  return `nx1.${bytes.toString("base64url")}.${sign(null, bytes, keys.privateKey).toString("base64url")}`;
}

const adapters = new Map();
export function registerAdapter(a) { adapters.set(a.id, a); }
if (process.env.STRIPE_SECRET_KEY && process.env.STRIPE_PRICE_ID && process.env.STRIPE_WEBHOOK_SECRET) {
  registerAdapter(createStripeAdapter({ secretKey: process.env.STRIPE_SECRET_KEY, priceId: process.env.STRIPE_PRICE_ID, webhookSecret: process.env.STRIPE_WEBHOOK_SECRET }));
}
if (process.env.NOXIL_DEV_CODES === "1") registerAdapter(createMockAdapter());
const defaultAdapter = () => adapters.get(process.env.NOXIL_PAYMENT_ADAPTER ?? "stripe") ?? adapters.get("mock") ?? [...adapters.values()][0];
export const releases = []; // signed manifests; production loads from storage
export let releasePublicKeyPem = process.env.NOXIL_RELEASE_PUBLIC_KEY_PEM ?? "";
export function setReleasePublicKey(pem) { releasePublicKeyPem = pem; }
const sessionEmail = (req) => sessions.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
async function readRaw(req) {
  let n = 0; const chunks = [];
  for await (const c of req) { n += c.length; if (n > 65_536) throw new Error("too large"); chunks.push(c); }
  return Buffer.concat(chunks);
}

const seenEvents = new Set();
const lastEventAt = new Map();
const syncStore = createSyncStore();
export const _syncData = syncStore._data;
// Single switch NOXIL_FEATURE_GATING: unset/not "1" = everything unlocked for any signed-in account.
const isPro = (email) => { if (process.env.NOXIL_FEATURE_GATING !== "1") return true; const a = accounts.get(email); return !!a && a.plan === "pro" && a.periodEnd > Math.floor(Date.now() / 1000); };
const readText = async (req, max) => { let n = 0; const ch = []; for await (const c of req) { n += c.length; if (n > max) throw new Error("too large"); ch.push(c); } return Buffer.concat(ch).toString(); };

export function setPlan(email, plan, periodEnd) { accounts.set(email, { plan, periodEnd }); } // called by the payment webhook

const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
async function readBody(req) {
  let n = 0; const chunks = [];
  for await (const c of req) { n += c.length; if (n > 16_384) throw new Error("too large"); chunks.push(c); }
  try { return JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { return {}; }
}

export function createLicenseServer() {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    try {
      if (req.method === "GET" && url.pathname === "/v1/public-key") return json(res, 200, { kid: KID, pem: publicKeyPem });
      if (req.method === "POST" && url.pathname === "/v1/auth/login") {
        const { email } = await readBody(req);
        if (typeof email !== "string" || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: "invalid_email" });
        if (rateLimited(`login-email:${email.toLowerCase()}`, 3, 3_600_000) || rateLimited(`login-ip:${clientIp(req)}`, 20, 3_600_000)) return json(res, 429, { error: "rate_limited" });
        const code = String(randomInt(100000, 1000000));
        codes.set(email.toLowerCase(), { code, exp: Date.now() + 10 * 60_000, tries: 0 });
        return json(res, 200, { ok: true, ...(DEV_CODES ? { devCode: code } : {}) }); // production: email the code, return only {ok:true}
      }
      if (req.method === "POST" && url.pathname === "/v1/auth/verify") {
        const { email, code } = await readBody(req);
        const e = String(email ?? "").toLowerCase(); const c = codes.get(e);
        if (!c || c.exp < Date.now() || ++c.tries > 5 || c.code !== String(code)) return json(res, 401, { error: "invalid_code" });
        codes.delete(e);
        const session = randomBytes(24).toString("base64url"); sessions.set(session, e);
        if (!accounts.has(e)) accounts.set(e, { plan: "free", periodEnd: 0 });
        return json(res, 200, { session });
      }
      if (req.method === "POST" && url.pathname === "/v1/license/refresh") {
        const email = sessions.get((req.headers.authorization ?? "").replace(/^Bearer /, ""));
        if (!email) return json(res, 401, { error: "unauthorized" });
        const { deviceId } = await readBody(req);
        const acct = accounts.get(email) ?? { plan: "free", periodEnd: 0 };
        const now = Math.floor(Date.now() / 1000);
        const paid = acct.plan === "pro" && acct.periodEnd > now;
        const exp = paid ? Math.min(acct.periodEnd, now + TOKEN_DAYS * 86400) : now + 86400;
        return json(res, 200, { token: mintToken({ sub: email, plan: paid ? "pro" : "free", features: paid ? FEATURES : [], exp, deviceId: typeof deviceId === "string" ? deviceId : undefined }) });
      }
      if (url.pathname === "/v1/sync" || url.pathname.startsWith("/v1/sync/")) {
        const email = sessionEmail(req); if (!email) return json(res, 401, { error: "unauthorized" });
        return syncStore.handle({ req, res, url, email, isPro: isPro(email), json, readText });
      }
      if (req.method === "GET" && url.pathname === "/v1/update/check") {
        if (!releasePublicKeyPem) return json(res, 200, { latest: null });
        return json(res, 200, checkForUpdate({ releases, channel: url.searchParams.get("channel") === "beta" ? "beta" : "stable", version: url.searchParams.get("version") ?? "0.0.0", publicKeyPem: releasePublicKeyPem }));
      }
      if (req.method === "POST" && (url.pathname === "/v1/billing/portal" || url.pathname === "/v1/billing/checkout")) {
        const email = sessionEmail(req); if (!email) return json(res, 401, { error: "unauthorized" });
        const a = defaultAdapter(); if (!a) return json(res, 501, { error: "payment_adapter_not_configured" });
        const b = await readBody(req);
        const safe = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : "https://app.noxil.invalid/billing");
        try {
          return json(res, 200, url.pathname.endsWith("portal") ? await a.portalUrl({ email, returnUrl: safe(b.returnUrl) }) : await a.createCheckout({ email, plan: "pro", successUrl: safe(b.successUrl), cancelUrl: safe(b.cancelUrl) }));
        } catch { return json(res, 502, { error: "payment_provider_error" }); }
      }
      if (req.method === "POST" && url.pathname.startsWith("/v1/billing/webhook/")) {
        const a = adapters.get(url.pathname.split("/").pop()); if (!a) return json(res, 404, { error: "not_found" });
        let ev; try { ev = await a.handleWebhook(await readRaw(req), req.headers); } catch { return json(res, 400, { error: "bad_webhook" }); }
        if (ev) {
          // Replay/idempotency: ignore an event id we already applied; ignore events older than the last applied one for that account.
          const key = `${a.id}:${ev.eventId ?? ""}`;
          if (ev.eventId && seenEvents.has(key)) return json(res, 200, { received: true, duplicate: true });
          const last = lastEventAt.get(ev.email) ?? 0;
          if (ev.eventAt && ev.eventAt < last) return json(res, 200, { received: true, stale: true });
          if (ev.eventId) { seenEvents.add(key); if (seenEvents.size > 10_000) seenEvents.delete(seenEvents.values().next().value); }
          if (ev.eventAt) lastEventAt.set(ev.email, ev.eventAt);
          setPlan(ev.email, ev.plan, ev.periodEnd);
        }
        return json(res, 200, { received: true });
      }
      return json(res, 404, { error: "not_found" });
    } catch { return json(res, 400, { error: "bad_request" }); }
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createLicenseServer().listen(PORT, "127.0.0.1", () => console.log(`noxil license server on 127.0.0.1:${PORT}`));
}
