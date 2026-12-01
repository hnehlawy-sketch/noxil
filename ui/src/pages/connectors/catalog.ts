// Built-in catalogs. Provider ids follow the gateway's provider ids; align with the
// backend registry (docs/noxil-api.md) when it lands. Ids are never typed by the user.
export type ProviderEntry = {
  id: string;
  label: string;
  /** "cloud" needs an API key; "local" runs on this machine and needs no key. */
  kind: "cloud" | "local";
  keyUrl?: string;
  setup?: string;
};

export const AI_PROVIDERS: readonly ProviderEntry[] = [
  { id: "openai", label: "OpenAI", kind: "cloud", keyUrl: "https://platform.openai.com/api-keys" },
  { id: "anthropic", label: "Anthropic", kind: "cloud", keyUrl: "https://console.anthropic.com/settings/keys" },
  { id: "google", label: "Google Gemini", kind: "cloud", keyUrl: "https://aistudio.google.com/apikey" },
  { id: "xai", label: "xAI", kind: "cloud", keyUrl: "https://console.x.ai" },
  { id: "mistral", label: "Mistral", kind: "cloud", keyUrl: "https://console.mistral.ai/api-keys" },
  { id: "groq", label: "Groq", kind: "cloud", keyUrl: "https://console.groq.com/keys" },
  { id: "openrouter", label: "OpenRouter", kind: "cloud", keyUrl: "https://openrouter.ai/keys" },
  { id: "deepseek", label: "DeepSeek", kind: "cloud", keyUrl: "https://platform.deepseek.com/api_keys" },
  { id: "together", label: "Together AI", kind: "cloud", keyUrl: "https://api.together.ai/settings/api-keys" },
  { id: "ollama", label: "Ollama", kind: "local", setup: "Install Ollama, run it, then pull a model with ollama pull. Noxil finds it on this device." },
  { id: "lmstudio", label: "LM Studio", kind: "local", setup: "Open LM Studio, load a model and start the local server." },
  { id: "llamacpp", label: "llama.cpp", kind: "local", setup: "Start llama-server with your model. Noxil finds it on this device." },
];

export type ConnectorEntry = {
  id: string;
  label: string;
  what: string;
  icon: string;
  color: string;
  /** "token": paste a token. "oauth": browser sign-in, needs backend. "cli": local command-line login. */
  auth: "token" | "oauth" | "cli";
  experimental?: boolean;
  steps: string[];
  tokenUrl?: string;
};

export const CONNECTORS: readonly ConnectorEntry[] = [
  { id: "telegram", label: "Telegram", what: "Chat with Noxil through a Telegram bot.", icon: "telegram", color: "#26A5E4", auth: "token", tokenUrl: "https://t.me/BotFather",
    steps: ["Open @BotFather in Telegram and send /newbot.", "Copy the bot token it gives you.", "Paste the token here and save."] },
  { id: "github", label: "GitHub", what: "Repos, issues and pull requests for your agent.", icon: "github", color: "#181717", auth: "cli", tokenUrl: "https://github.com/settings/tokens",
    steps: ["Install the GitHub CLI (gh).", "Run gh auth login in a terminal.", "Press Recheck. Or paste a personal access token instead."] },
  { id: "googledrive", label: "Google Drive", what: "Read and write files in your Drive.", icon: "googledrive", color: "#1A73E8", auth: "oauth",
    steps: ["Sign in with Google in your browser.", "Allow Noxil to access Drive files.", "This sign-in flow needs backend support and is not available yet."] },
  { id: "firebase", label: "Firebase", what: "Deploy and manage Firebase projects.", icon: "firebase", color: "#F57C00", auth: "cli",
    steps: ["Install the Firebase CLI (npm i -g firebase-tools).", "Run firebase login in a terminal.", "Press Recheck."] },
  { id: "cloudflare", label: "Cloudflare", what: "Workers, Pages and DNS.", icon: "cloudflare", color: "#F38020", auth: "token", tokenUrl: "https://dash.cloudflare.com/profile/api-tokens",
    steps: ["Create an API token in the Cloudflare dashboard.", "Give it only the permissions you need.", "Paste the token here and save."] },
  { id: "supabase", label: "Supabase", what: "Databases and auth for your apps.", icon: "supabase", color: "#3FCF8E", auth: "token", tokenUrl: "https://supabase.com/dashboard/account/tokens",
    steps: ["Create an access token in your Supabase account.", "Paste the token here and save."] },
  { id: "linear", label: "Linear", what: "Issues and projects.", icon: "linear", color: "#5E6AD2", auth: "token", tokenUrl: "https://linear.app/settings/account/security",
    steps: ["Create a personal API key in Linear settings.", "Paste the key here and save."] },
  { id: "vercel", label: "Vercel", what: "Deploy and manage Vercel projects.", icon: "vercel", color: "#000000", auth: "token", tokenUrl: "https://vercel.com/account/tokens",
    steps: ["Create an access token in your Vercel account settings.", "Paste the token here and save."] },
  { id: "higgsfield", label: "Higgsfield", what: "Generate images and video with Higgsfield.", icon: "", color: "#6D4AFF", auth: "token",
    steps: ["Create an API key in your Higgsfield account.", "Paste the key here and save."] },
];
