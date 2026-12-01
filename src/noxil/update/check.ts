import { artifactMatches, verifySignedManifest, type NoxilSignedManifest } from "./verify.js";

export type NoxilUpdateResult =
  | { status: "up-to-date" }
  | { status: "available"; version: string; url: string; sha256: string; notes: string }
  | { status: "unverified"; reason: "no_pinned_key" | "bad_signature" | "version_not_newer" | "server_error" };

function cmp(a: string, b: string): number {
  const p = (v: string) => v.split("-")[0]!.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** Asks the server, then trusts ONLY what verifies against the pinned release key (NOXIL_RELEASE_PUBLIC_KEY_PEM). */
export async function checkForNoxilUpdate(opts: {
  baseUrl: string;
  currentVersion: string;
  channel: "stable" | "beta";
  pinnedPublicKeyPem: string | undefined;
  fetchFn?: typeof fetch;
}): Promise<NoxilUpdateResult> {
  if (!opts.pinnedPublicKeyPem) return { status: "unverified", reason: "no_pinned_key" };
  const f = opts.fetchFn ?? fetch;
  let j: { latest?: string | null; signed?: NoxilSignedManifest };
  try {
    const r = await f(`${opts.baseUrl.replace(/\/+$/, "")}/v1/update/check?channel=${opts.channel}&version=${encodeURIComponent(opts.currentVersion)}`);
    if (!r.ok) return { status: "unverified", reason: "server_error" };
    j = (await r.json()) as typeof j;
  } catch {
    return { status: "unverified", reason: "server_error" };
  }
  if (!j.latest) return { status: "up-to-date" };
  if (!j.signed) return { status: "unverified", reason: "bad_signature" };
  const m = verifySignedManifest(j.signed, opts.pinnedPublicKeyPem);
  if (!m) return { status: "unverified", reason: "bad_signature" };
  if (cmp(m.version, opts.currentVersion) <= 0) return { status: "unverified", reason: "version_not_newer" }; // downgrade guard
  return { status: "available", version: m.version, url: m.url, sha256: m.sha256, notes: m.notes ?? "" };
}

export { artifactMatches };
