import type { NoxilApiConnector } from "./registry.js";

export type ConnectorVerifyResult = { ok: boolean; detail: string };

export class NoxilConnectorError extends Error {
  readonly code: "invalid_params" | "not_found" | "auth" | "network" | "unsupported";
  constructor(code: NoxilConnectorError["code"], message: string) {
    super(message);
    this.name = "NoxilConnectorError";
    this.code = code;
  }
}

const TIMEOUT_MS = 10_000;

async function probe(url: string, init: RequestInit): Promise<{ status: number; body: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    return { status: res.status, body: (await res.text()).slice(0, 500) };
  } finally {
    clearTimeout(timer);
  }
}

const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

/** One cheap live call per connector. Never logs or returns the token. */
export async function verifyConnector(
  connector: NoxilApiConnector,
  token: string,
  extra?: Record<string, string>,
): Promise<ConnectorVerifyResult> {
  try {
    switch (connector.id) {
      case "telegram": {
        const r = await probe(`https://api.telegram.org/bot${token}/getMe`, {});
        if (r.status === 200) {
          const name = /"username"\s*:\s*"([^"]+)"/.exec(r.body)?.[1];
          return { ok: true, detail: name ? `bot @${name}` : "bot token valid" };
        }
        return { ok: false, detail: `Telegram rejected the token (HTTP ${r.status})` };
      }
      case "github": {
        const r = await probe("https://api.github.com/user", bearer(token));
        return r.status === 200
          ? { ok: true, detail: `user ${/"login"\s*:\s*"([^"]+)"/.exec(r.body)?.[1] ?? "verified"}` }
          : { ok: false, detail: `GitHub rejected the token (HTTP ${r.status})` };
      }
      case "google-drive": {
        const r = await probe("https://www.googleapis.com/drive/v3/about?fields=user", bearer(token));
        return r.status === 200
          ? { ok: true, detail: "Drive access token valid" }
          : { ok: false, detail: `Drive rejected the token (HTTP ${r.status})` };
      }
      case "cloudflare": {
        const r = await probe("https://api.cloudflare.com/client/v4/user/tokens/verify", bearer(token));
        return r.status === 200 && /"success"\s*:\s*true/.test(r.body)
          ? { ok: true, detail: "API token active" }
          : { ok: false, detail: `Cloudflare token verify failed (HTTP ${r.status})` };
      }
      case "supabase": {
        const projectUrl = extra?.projectUrl?.replace(/\/+$/, "");
        if (!projectUrl || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(projectUrl)) {
          throw new NoxilConnectorError("invalid_params", "projectUrl like https://<ref>.supabase.co required");
        }
        const r = await probe(`${projectUrl}/auth/v1/health`, { headers: { apikey: token } });
        return r.status === 200
          ? { ok: true, detail: "project reachable, key accepted" }
          : { ok: false, detail: `Supabase project check failed (HTTP ${r.status})` };
      }
      case "linear": {
        const r = await probe("https://api.linear.app/graphql", {
          method: "POST",
          headers: { "content-type": "application/json", authorization: token },
          body: JSON.stringify({ query: "{ viewer { id } }" }),
        });
        return r.status === 200 && /"viewer"/.test(r.body) && !/"errors"/.test(r.body)
          ? { ok: true, detail: "viewer query succeeded" }
          : { ok: false, detail: `Linear rejected the key (HTTP ${r.status})` };
      }
      case "vercel": {
        const r = await probe("https://api.vercel.com/v2/user", bearer(token));
        return r.status === 200
          ? { ok: true, detail: `user ${/"username"\s*:\s*"([^"]+)"/.exec(r.body)?.[1] ?? "verified"}` }
          : { ok: false, detail: `Vercel rejected the token (HTTP ${r.status})` };
      }
      case "huggingface": {
        const r = await probe("https://huggingface.co/api/whoami-v2", bearer(token));
        return r.status === 200
          ? { ok: true, detail: `user ${/"name"\s*:\s*"([^"]+)"/.exec(r.body)?.[1] ?? "verified"}` }
          : { ok: false, detail: `Hugging Face rejected the token (HTTP ${r.status})` };
      }
      case "firebase":
        // No single product-neutral verify endpoint; check the stored value looks like a service account JSON.
        try {
          const j = JSON.parse(token) as Record<string, unknown>;
          if (j.type === "service_account" && typeof j.project_id === "string") {
            return { ok: true, detail: `service account for project ${j.project_id} (product access not verified)` };
          }
        } catch { /* fall through */ }
        return { ok: false, detail: "expected a service-account JSON key" };
      case "higgsfield":
        throw new NoxilConnectorError("unsupported", "no public verify endpoint documented; connect stores the key and marks it unverified");
      case "whatsapp":
        throw new NoxilConnectorError("unsupported", "experimental: QR device-link flow, no token verify");
      default:
        throw new NoxilConnectorError("not_found", `unknown connector "${connector.id}"`);
    }
  } catch (e) {
    if (e instanceof NoxilConnectorError) throw e;
    return { ok: false, detail: `network error: ${(e as Error).message.slice(0, 200)}` };
  }
}
