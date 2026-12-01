import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/**
 * Connector pack: what the agent can connect to and how. Entries point at pieces that exist in this repo
 * (bundled skills under skills/ and extensions under extensions/). `bin` is the CLI a skill needs.
 * Status is detected locally (is the CLI on PATH); it never contacts the service.
 */
export type NoxilConnector = {
  id: string;
  title: string;
  services: string[];
  kind: "skill" | "extension";
  /** Directory name under skills/ or extensions/. */
  source: string;
  bin?: string;
  setup: string;
};

export const NOXIL_CONNECTORS: readonly NoxilConnector[] = [
  { id: "google-workspace", title: "Google Workspace", services: ["Gmail", "Calendar", "Drive", "Docs", "Sheets", "Contacts"], kind: "skill", source: "gog", bin: "gog", setup: "Install the gog CLI, then run its sign-in once. The agent uses it through the bundled skill." },
  { id: "notion", title: "Notion", services: ["Pages", "Databases", "Comments", "Search"], kind: "skill", source: "notion", setup: "Create a Notion integration token and share the pages with it. Save the token in the key manager." },
  { id: "github", title: "GitHub", services: ["Issues", "Pull requests", "CI"], kind: "skill", source: "github", bin: "gh", setup: "Install the GitHub CLI and sign in with gh auth login." },
  { id: "imap-mail", title: "Any mail (IMAP)", services: ["Mail"], kind: "extension", source: "imap", setup: "Add the mailbox host and an app password in the channel settings." },
  { id: "microsoft", title: "Microsoft 365", services: ["Outlook", "Calendar", "Teams"], kind: "extension", source: "microsoft", setup: "Sign in with a Microsoft account from the connector settings." },
  { id: "slack", title: "Slack", services: ["Messages", "Channels"], kind: "extension", source: "slack", setup: "Create a Slack app and add its tokens in the channel settings." },
  { id: "telegram", title: "Telegram", services: ["Messages"], kind: "extension", source: "telegram", setup: "Create a bot with BotFather and add the bot token in the channel settings." },
  { id: "whatsapp", title: "WhatsApp", services: ["Messages"], kind: "extension", source: "whatsapp", setup: "Link a device by scanning the QR code in the channel settings." },
  { id: "obsidian", title: "Obsidian", services: ["Notes"], kind: "skill", source: "obsidian", setup: "Point the skill at your vault folder." },
];

async function onPath(bin: string): Promise<boolean> {
  const cmd = process.platform === "win32" ? "where" : "which";
  return execFileAsync(cmd, [bin]).then(() => true, () => false);
}

export type NoxilConnectorStatus = NoxilConnector & { detected: "ready" | "needs-setup" | "unknown" };

export async function listConnectors(
  exists: (kind: NoxilConnector["kind"], source: string) => Promise<boolean>,
  hasBin: (bin: string) => Promise<boolean> = onPath,
): Promise<NoxilConnectorStatus[]> {
  const out: NoxilConnectorStatus[] = [];
  for (const c of NOXIL_CONNECTORS) {
    if (!(await exists(c.kind, c.source))) continue; // not shipped in this build
    const detected = c.bin ? ((await hasBin(c.bin)) ? "ready" : "needs-setup") : "unknown";
    out.push({ ...c, detected });
  }
  return out;
}
