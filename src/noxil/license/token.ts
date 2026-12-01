import { createPublicKey, verify, type KeyObject } from "node:crypto";
import { isNoxilProFeature, type NoxilPlan, type NoxilProFeature } from "./features.js";

/**
 * License token: `nx1.<base64url(payload json)>.<base64url(ed25519 signature over the payload bytes)>`.
 * Signed by the Noxil license server. The app only holds PUBLIC keys, so a token cannot be forged
 * by editing local files. Several public keys (by `kid`) allow key rotation.
 */
export type NoxilLicensePayload = {
  v: 1;
  kid: string;
  sub: string; // account id
  plan: NoxilPlan;
  features: string[];
  iat: number; // seconds since epoch
  exp: number; // seconds since epoch, end of paid period
  graceDays?: number; // offline grace after exp; default 5, max 14
  deviceId?: string; // optional device binding
};

export type NoxilTokenError =
  | "malformed"
  | "unknown-key"
  | "bad-signature"
  | "bad-payload"
  | "device-mismatch";

export type NoxilTokenResult =
  | { ok: true; payload: NoxilLicensePayload }
  | { ok: false; error: NoxilTokenError };

export type NoxilPublicKeys = Record<string, string>; // kid -> PEM (SPKI) public key

const DEFAULT_GRACE_DAYS = 5;
const MAX_GRACE_DAYS = 14;

function b64urlDecode(value: string): Buffer | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    return null;
  }
  return Buffer.from(value, "base64url");
}

function parsePayload(bytes: Buffer): NoxilLicensePayload | null {
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString("utf8"));
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) {
    return null;
  }
  const p = raw as Record<string, unknown>;
  const plan = p.plan;
  if (
    p.v !== 1 ||
    typeof p.kid !== "string" ||
    typeof p.sub !== "string" ||
    (plan !== "free" && plan !== "pro") ||
    !Array.isArray(p.features) ||
    !p.features.every((f) => typeof f === "string") ||
    typeof p.iat !== "number" ||
    typeof p.exp !== "number" ||
    !Number.isFinite(p.iat) ||
    !Number.isFinite(p.exp)
  ) {
    return null;
  }
  if (p.graceDays !== undefined && (typeof p.graceDays !== "number" || p.graceDays < 0)) {
    return null;
  }
  if (p.deviceId !== undefined && typeof p.deviceId !== "string") {
    return null;
  }
  return p as unknown as NoxilLicensePayload;
}

export function verifyNoxilToken(
  token: string,
  keys: NoxilPublicKeys,
  opts: { deviceId?: string } = {},
): NoxilTokenResult {
  const parts = token.trim().split(".");
  if (parts.length !== 3 || parts[0] !== "nx1") {
    return { ok: false, error: "malformed" };
  }
  const payloadBytes = b64urlDecode(parts[1] ?? "");
  const sig = b64urlDecode(parts[2] ?? "");
  if (!payloadBytes || !sig) {
    return { ok: false, error: "malformed" };
  }
  const payload = parsePayload(payloadBytes);
  if (!payload) {
    return { ok: false, error: "bad-payload" };
  }
  const pem = keys[payload.kid];
  if (!pem) {
    return { ok: false, error: "unknown-key" };
  }
  let key: KeyObject;
  try {
    key = createPublicKey(pem);
  } catch {
    return { ok: false, error: "unknown-key" };
  }
  if (!verify(null, payloadBytes, key, sig)) {
    return { ok: false, error: "bad-signature" };
  }
  if (payload.deviceId && opts.deviceId && payload.deviceId !== opts.deviceId) {
    return { ok: false, error: "device-mismatch" };
  }
  return { ok: true, payload };
}

export type NoxilEntitlement = {
  plan: NoxilPlan;
  status: "active" | "grace" | "expired" | "none";
  features: ReadonlySet<NoxilProFeature>;
  /** Seconds since epoch when grace ends (or exp for active tokens); undefined when no token. */
  validUntil?: number;
};

export const NOXIL_FREE_ENTITLEMENT: NoxilEntitlement = {
  plan: "free",
  status: "none",
  features: new Set(),
};

/**
 * Turn a verified payload into an entitlement.
 * `nowSec` is the current clock. `lastSeenSec` is the highest clock value ever recorded by the app;
 * if the clock moved back before it, the token is treated as expired (simple rollback guard).
 */
export function resolveNoxilEntitlement(
  payload: NoxilLicensePayload,
  nowSec: number,
  lastSeenSec = 0,
): NoxilEntitlement {
  const effectiveNow = Math.max(nowSec, lastSeenSec);
  const grace =
    Math.min(Math.max(payload.graceDays ?? DEFAULT_GRACE_DAYS, 0), MAX_GRACE_DAYS) * 86_400;
  const features = new Set<NoxilProFeature>(
    payload.plan === "pro" ? payload.features.filter(isNoxilProFeature) : [],
  );
  if (effectiveNow <= payload.exp) {
    return { plan: payload.plan, status: "active", features, validUntil: payload.exp };
  }
  if (effectiveNow <= payload.exp + grace) {
    return { plan: payload.plan, status: "grace", features, validUntil: payload.exp + grace };
  }
  return { plan: "free", status: "expired", features: new Set(), validUntil: payload.exp + grace };
}

export function hasNoxilFeature(ent: NoxilEntitlement, feature: NoxilProFeature): boolean {
  return ent.features.has(feature);
}
