// E2E-encrypted sync store (Pro). The server stores opaque blobs and versions only; it cannot read content.
// Routes (Bearer session, Pro required): GET/PUT/DELETE /v1/sync/{collection}, GET /v1/sync (list).
// PUT needs header If-Match: <current version> (0 to create). Mismatch -> 409 {version}. Success -> {version: n+1}.
const COLLECTION = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const MAX_BLOB = 1_000_000; // bytes of base64 text
const MAX_COLLECTIONS = 50;
const MAX_ACCOUNT_BYTES = 20_000_000;

export function createSyncStore() {
  const data = new Map(); // email -> Map(collection -> { version, blob, updatedAt })
  const acct = (email) => data.get(email) ?? data.set(email, new Map()).get(email);
  const bytes = (m) => [...m.values()].reduce((n, v) => n + v.blob.length, 0);

  async function handle({ req, res, url, email, isPro, json, readText }) {
    const parts = url.pathname.split("/").filter(Boolean); // v1 sync [collection]
    if (!isPro) return json(res, 402, { error: "pro_required", feature: "encrypted-sync" });
    const m = acct(email);
    if (parts.length === 2 && req.method === "GET") {
      return json(res, 200, { collections: [...m].map(([name, v]) => ({ name, version: v.version, updatedAt: v.updatedAt })) });
    }
    const name = parts[2];
    if (!name || !COLLECTION.test(name)) return json(res, 400, { error: "invalid_collection" });
    const cur = m.get(name);
    if (req.method === "GET") return cur ? json(res, 200, { version: cur.version, blob: cur.blob, updatedAt: cur.updatedAt }) : json(res, 404, { error: "not_found" });
    if (req.method === "DELETE") { m.delete(name); return json(res, 200, { ok: true }); }
    if (req.method === "PUT") {
      const ifMatch = Number(req.headers["if-match"]);
      if (!Number.isInteger(ifMatch) || ifMatch < 0) return json(res, 428, { error: "if_match_required" });
      if ((cur?.version ?? 0) !== ifMatch) return json(res, 409, { error: "version_conflict", version: cur?.version ?? 0 });
      let blob; try { blob = JSON.parse(await readText(req, MAX_BLOB + 1024)).blob; } catch { return json(res, 400, { error: "bad_request" }); }
      if (typeof blob !== "string" || blob.length === 0 || blob.length > MAX_BLOB || !/^[A-Za-z0-9+/=]+$/.test(blob)) return json(res, 400, { error: "invalid_blob" });
      if (!cur && m.size >= MAX_COLLECTIONS) return json(res, 413, { error: "too_many_collections" });
      if (bytes(m) - (cur?.blob.length ?? 0) + blob.length > MAX_ACCOUNT_BYTES) return json(res, 413, { error: "quota_exceeded" });
      const version = ifMatch + 1;
      m.set(name, { version, blob, updatedAt: Math.floor(Date.now() / 1000) });
      return json(res, 200, { version });
    }
    return json(res, 405, { error: "method_not_allowed" });
  }
  return { handle, _data: data };
}
