import { createHash, createPublicKey, verify } from "node:crypto";

/** Client-side check of a signed release manifest. The caller pins the release public key. */
export type NoxilReleaseManifest = { channel: string; version: string; url: string; sha256: string; notes?: string };
export type NoxilSignedManifest = { manifest: string; signature: string };

export function verifySignedManifest(signed: NoxilSignedManifest, pinnedPublicKeyPem: string): NoxilReleaseManifest | null {
  try {
    const bytes = Buffer.from(signed.manifest, "base64url");
    if (!verify(null, bytes, createPublicKey(pinnedPublicKeyPem), Buffer.from(signed.signature, "base64url"))) return null;
    const m = JSON.parse(bytes.toString("utf8")) as NoxilReleaseManifest;
    if (typeof m.version !== "string" || typeof m.url !== "string" || !m.url.startsWith("https://") || !/^[0-9a-f]{64}$/.test(m.sha256 ?? "")) return null;
    return m;
  } catch {
    return null;
  }
}

export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

/** True only if the downloaded bytes match the signed manifest's hash. */
export function artifactMatches(manifest: NoxilReleaseManifest, data: Uint8Array): boolean {
  return sha256Hex(data) === manifest.sha256;
}
