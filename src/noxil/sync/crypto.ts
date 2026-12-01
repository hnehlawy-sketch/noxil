import { createCipheriv, createDecipheriv, randomBytes, scrypt } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

/**
 * End-to-end encryption for Noxil sync. The server only ever sees this opaque envelope.
 * Key = scrypt(passphrase, random per-blob salt). Cipher = AES-256-GCM.
 * AAD binds the ciphertext to (collection, version), so the server cannot swap blobs between
 * collections or replay an older version in place of a newer one.
 * The passphrase never leaves the device. Lose it and the data is unrecoverable by design.
 */
export type NoxilSyncEnvelope = { v: 1; salt: string; iv: string; tag: string; ct: string };

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function aad(collection: string, version: number): Buffer {
  return Buffer.from(`noxil-sync|${collection}|${version}`);
}

export async function encryptSyncBlob(
  plaintext: Uint8Array,
  passphrase: string,
  collection: string,
  version: number,
): Promise<string> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await scryptAsync(passphrase, salt, 32, SCRYPT);
  const c = createCipheriv("aes-256-gcm", key, iv);
  c.setAAD(aad(collection, version));
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  const env: NoxilSyncEnvelope = {
    v: 1,
    salt: salt.toString("base64"),
    iv: iv.toString("base64"),
    tag: c.getAuthTag().toString("base64"),
    ct: ct.toString("base64"),
  };
  return Buffer.from(JSON.stringify(env)).toString("base64");
}

/** Throws on wrong passphrase, tampering, or a blob presented for another collection/version. */
export async function decryptSyncBlob(
  blob: string,
  passphrase: string,
  collection: string,
  version: number,
): Promise<Buffer> {
  const env = JSON.parse(Buffer.from(blob, "base64").toString("utf8")) as NoxilSyncEnvelope;
  if (env.v !== 1) throw new Error("unsupported envelope");
  const key = await scryptAsync(passphrase, Buffer.from(env.salt, "base64"), 32, SCRYPT);
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(env.iv, "base64"));
  d.setAAD(aad(collection, version));
  d.setAuthTag(Buffer.from(env.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(env.ct, "base64")), d.final()]);
}
