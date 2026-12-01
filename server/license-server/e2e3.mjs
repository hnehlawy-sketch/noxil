// Sync server + client crypto. Run: node --experimental-strip-types server/license-server/e2e3.mjs
import assert from "node:assert/strict";
process.env.NOXIL_DEV_CODES = "1";
process.env.NOXIL_FEATURE_GATING = "1"; // this test covers the gated (paid) path
const { createLicenseServer, setPlan, _syncData } = await import("./server.mjs");
const { encryptSyncBlob, decryptSyncBlob } = await import(process.env.NOXIL_SYNC_TS ?? "../../src/noxil/sync/crypto.ts");
const srv = createLicenseServer().listen(0, "127.0.0.1"); await new Promise((r) => srv.once("listening", r));
const base = `http://127.0.0.1:${srv.address().port}`;
const call = async (method, p, body, h = {}) => { const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...h }, body: body === undefined ? undefined : JSON.stringify(body) }); return { s: r.status, j: await r.json() }; };
const login = (await call("POST", "/v1/auth/login", { email: "s@y.co" })).j;
const { session } = (await call("POST", "/v1/auth/verify", { email: "s@y.co", code: login.devCode })).j;
const auth = { authorization: `Bearer ${session}` };
assert.equal((await call("GET", "/v1/sync")).s, 401);
assert.equal((await call("PUT", "/v1/sync/memory", { blob: "QQ==" }, { ...auth, "if-match": "0" })).s, 402); // free plan
setPlan("s@y.co", "pro", Math.floor(Date.now() / 1000) + 86400);
const secret = Buffer.from('{"memory":["super private note"]}');
const b1 = await encryptSyncBlob(secret, "pw", "memory", 1);
assert.equal((await call("PUT", "/v1/sync/memory", { blob: b1 }, auth)).s, 428);
assert.deepEqual((await call("PUT", "/v1/sync/memory", { blob: b1 }, { ...auth, "if-match": "0" })).j, { version: 1 });
const stale = await call("PUT", "/v1/sync/memory", { blob: b1 }, { ...auth, "if-match": "0" });
assert.equal(stale.s, 409); assert.equal(stale.j.version, 1);
const got = (await call("GET", "/v1/sync/memory", undefined, auth)).j;
assert.equal((await decryptSyncBlob(got.blob, "pw", "memory", got.version)).toString(), secret.toString());
// server-side view contains no plaintext
assert.ok(!JSON.stringify([..._syncData.get("s@y.co")]).includes("super private"));
// second write at version 2, older blob replayed as v2 fails to decrypt
const b2 = await encryptSyncBlob(Buffer.from("{}"), "pw", "memory", 2);
assert.deepEqual((await call("PUT", "/v1/sync/memory", { blob: b2 }, { ...auth, "if-match": "1" })).j, { version: 2 });
await assert.rejects(decryptSyncBlob(b1, "pw", "memory", 2));
assert.equal((await call("PUT", "/v1/sync/Bad!", { blob: b1 }, { ...auth, "if-match": "0" })).s, 400);
assert.equal((await call("PUT", "/v1/sync/x", { blob: "not base64!" }, { ...auth, "if-match": "0" })).s, 400);
assert.equal((await call("GET", "/v1/sync", undefined, auth)).j.collections[0].version, 2);
// another account cannot see it
const l2 = (await call("POST", "/v1/auth/login", { email: "o@t.co" })).j; const s2 = (await call("POST", "/v1/auth/verify", { email: "o@t.co", code: l2.devCode })).j.session;
setPlan("o@t.co", "pro", Math.floor(Date.now() / 1000) + 86400);
assert.equal((await call("GET", "/v1/sync/memory", undefined, { authorization: `Bearer ${s2}` })).s, 404);
assert.equal((await call("DELETE", "/v1/sync/memory", undefined, auth)).s, 200);
srv.close(); console.log("e2e3 ok");
