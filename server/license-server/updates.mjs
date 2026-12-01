// Update channels. A release manifest is signed offline with a separate Ed25519 RELEASE key (never the license key).
// Manifest: { channel, version, url, sha256, notes, publishedAt, minVersion? }. The client must verify the signature
// with the pinned release public key AND the sha256 of the downloaded artifact before installing.
import { sign, verify, createPublicKey } from "node:crypto";

export const CHANNELS = ["stable", "beta"];

/** SemVer ordering incl. prerelease: 1.3.0-beta.1 < 1.3.0. Build metadata (+x) is ignored. */
export function compareVersions(a, b) {
  const split = (v) => { const [core, pre] = String(v).split("+")[0].split(/-(.+)/); return { n: core.split(".").map((x) => Number.parseInt(x, 10) || 0), pre: pre ? pre.split(".") : [] }; };
  const x = split(a), y = split(b);
  for (let i = 0; i < 3; i++) if ((x.n[i] ?? 0) !== (y.n[i] ?? 0)) return (x.n[i] ?? 0) < (y.n[i] ?? 0) ? -1 : 1;
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i], q = y.pre[i];
    if (p === undefined) return -1; if (q === undefined) return 1;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) { if (+p !== +q) return +p < +q ? -1 : 1; } else if (pn !== qn) return pn ? -1 : 1; else if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

export function signManifest(manifest, privateKey) {
  const bytes = Buffer.from(JSON.stringify(manifest));
  return { manifest: bytes.toString("base64url"), signature: sign(null, bytes, privateKey).toString("base64url") };
}
export function verifyManifest(signed, publicKeyPem) {
  const bytes = Buffer.from(signed.manifest, "base64url");
  if (!verify(null, bytes, createPublicKey(publicKeyPem), Buffer.from(signed.signature, "base64url"))) return null;
  return JSON.parse(bytes.toString());
}

/** releases: signed manifests (as stored). Beta users also see stable releases. Returns the newest newer one or null. */
export function checkForUpdate({ releases, channel, version, publicKeyPem }) {
  const allowed = channel === "beta" ? ["beta", "stable"] : ["stable"];
  let best = null;
  for (const signed of releases) {
    let m; try { m = verifyManifest(signed, publicKeyPem); } catch { m = null; }
    if (!m || !allowed.includes(m.channel) || !/^https:\/\//.test(m.url) || !/^[0-9a-f]{64}$/.test(m.sha256)) continue;
    if (compareVersions(m.version, version) <= 0) continue;
    if (!best || compareVersions(m.version, best.version) > 0) best = m;
  }
  return best ? { latest: best.version, url: best.url, sha256: best.sha256, notes: best.notes ?? "", signed: releases.find((r) => verifyManifest(r, publicKeyPem)?.version === best.version && verifyManifest(r, publicKeyPem)?.channel === best.channel) } : { latest: null };
}
