#!/usr/bin/env node
// Signs a Noxil release manifest. Usage:
//   NOXIL_RELEASE_PRIVATE_KEY_PEM=... node sign-manifest.mjs <artifact> <channel> <version> <https-url> [notes-file] > latest.json
// Private key comes from the environment only (CI secret). Output format matches
// server/license-server/updates.mjs signManifest: {manifest: b64url(bytes), signature: b64url(Ed25519 over bytes)}.
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFileSync } from "node:fs";
const [artifact, channel, version, url, notesFile] = process.argv.slice(2);
const pem = process.env.NOXIL_RELEASE_PRIVATE_KEY_PEM;
const fail = (m) => { console.error("sign-manifest: " + m); process.exit(1); };
if (!pem) fail("NOXIL_RELEASE_PRIVATE_KEY_PEM not set");
if (!artifact || !version || !url) fail("usage: <artifact> <channel> <version> <https-url> [notes-file]");
if (!["stable", "beta"].includes(channel)) fail("channel must be stable or beta");
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) fail("version must be SemVer");
if (!url.startsWith("https://")) fail("url must be https");
const manifest = {
  channel, version, url,
  sha256: createHash("sha256").update(readFileSync(artifact)).digest("hex"),
  notes: notesFile ? readFileSync(notesFile, "utf8") : "",
  publishedAt: new Date().toISOString(),
};
const bytes = Buffer.from(JSON.stringify(manifest));
const signature = sign(null, bytes, createPrivateKey(pem)).toString("base64url");
process.stdout.write(JSON.stringify({ manifest: bytes.toString("base64url"), signature }));
