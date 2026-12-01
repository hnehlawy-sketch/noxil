// Runs the real sync client against the real server. Run (from /tmp/noxil/run): node --experimental-strip-types client.e2e.mjs
import assert from "node:assert/strict";
process.env.NOXIL_DEV_CODES = "1";
const { createLicenseServer } = await import(process.env.SERVER ?? "../../../server/license-server/server.mjs");
const { createSyncClient, NoxilSyncError } = await import(process.env.CLIENT ?? "./client.ts");
const srv = createLicenseServer().listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
const baseUrl = `http://127.0.0.1:${srv.address().port}`;
const mem = () => { const m = new Map(); return { get: async (k) => m.get(k) ?? null, set: async (k, v) => void m.set(k, v), clear: async (k) => void m.delete(k) }; };
const a = mem(), A = createSyncClient({ baseUrl, secrets: a }), B = createSyncClient({ baseUrl, secrets: mem() });
assert.equal((await A.status()).signedIn, false);
// dev code is returned by login in dev mode; fetch it directly
const login = async (c, email) => { const r = await (await fetch(baseUrl + "/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) })).json(); await c.verifyCode(email, r.devCode); };
await login(A, "x@y.co");
await assert.rejects(A.push("notes", { a: 1 }, 0), (e) => e.code === "no_passphrase");
await A.setPassphrase("correct horse battery");
assert.equal(await A.push("notes", { a: 1 }, 0), 1);
assert.deepEqual(await A.pull("notes"), { version: 1, data: { a: 1 } });
await assert.rejects(A.push("notes", { a: 2 }, 0), (e) => e instanceof NoxilSyncError && e.code === "version_conflict" && e.serverVersion === 1);
// second device, same account, same passphrase
await login(B, "x@y.co"); await B.setPassphrase("correct horse battery");
assert.deepEqual((await B.pull("notes")).data, { a: 1 });
// wrong passphrase
await B.setPassphrase("another passphrase!"); await assert.rejects(B.pull("notes"), (e) => e.code === "wrong_passphrase_or_tampered");
assert.equal((await A.status()).collections[0].name, "notes");
assert.equal(await A.pull("missing"), null);
assert.throws(() => createSyncClient({ baseUrl: "http://evil.example", secrets: mem() }));
await A.signOut(); assert.equal((await A.status()).signedIn, false);
srv.close(); console.log("client e2e ok");
