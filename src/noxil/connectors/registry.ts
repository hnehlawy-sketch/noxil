/** API-key service connectors (user spec 46578589/46605062/46635463/46636170): Telegram is the only chat channel. Generation providers (Higgsfield) live on the providers side. */
export type NoxilApiConnector = {
  id: string;
  title: string;
  services: string[];
  /** Key manager id holding the token (noxil.keys.save). */
  keyProvider: string;
  experimental?: boolean;
  /** Extra params the connect call needs beyond the token. */
  extraFields?: { key: string; label: string; required: boolean }[];
  supports: string[];
  notes?: string;
};

export const NOXIL_API_CONNECTORS: readonly NoxilApiConnector[] = [
  { id: "telegram", title: "Telegram", services: ["Bot messages"], keyProvider: "telegram",
    supports: ["bot token auth", "send/receive messages via channel plugin"], notes: "First-class channel. Bot token from BotFather." },
  { id: "github", title: "GitHub", services: ["Issues", "Pull requests", "Repos", "CI"], keyProvider: "github",
    supports: ["REST API", "repo/issue/PR read+write scopes per token"] },
  { id: "google-drive", title: "Google Drive", services: ["Files", "Folders"], keyProvider: "google-drive",
    supports: ["OAuth access token", "file list/read/upload via Drive v3"] },
  { id: "firebase", title: "Firebase", services: ["Auth", "Firestore", "Storage"], keyProvider: "firebase",
    supports: ["partial: service-account JSON stored as key; product-level checks are manual"],
    notes: "Many products; live verification only checks credential shape, not product access." },
  { id: "cloudflare", title: "Cloudflare", services: ["DNS", "Workers", "Pages", "R2"], keyProvider: "cloudflare",
    supports: ["API token verify", "account-scoped REST v4"] },
  { id: "supabase", title: "Supabase", services: ["Database", "Auth", "Storage"], keyProvider: "supabase",
    extraFields: [{ key: "projectUrl", label: "Project URL (https://<ref>.supabase.co)", required: true }],
    supports: ["REST/PostgREST with anon or service key", "project health check"] },
  { id: "linear", title: "Linear", services: ["Issues", "Projects", "Cycles"], keyProvider: "linear",
    supports: ["GraphQL API", "viewer/team queries, issue mutations"] },
  { id: "vercel", title: "Vercel", services: ["Projects", "Deployments", "Env vars", "Domains"], keyProvider: "vercel",
    supports: ["REST API v2+", "scoped access tokens"] },
  { id: "huggingface", title: "Hugging Face", services: ["Model hub", "Model downloads"], keyProvider: "huggingface",
    supports: ["model search/list", "public model downloads without a token", "gated models with token"] },
];

export function getApiConnector(id: string): NoxilApiConnector | null {
  return NOXIL_API_CONNECTORS.find((c) => c.id === id) ?? null;
}
