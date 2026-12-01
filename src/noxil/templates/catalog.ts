/**
 * Workflow templates. Each one turns into a `cron.add` request (an agent turn on a schedule).
 * Pure data + a pure mapper, so the UI can preview, edit variables, then call cron.add itself.
 * Prompts are English; the agent answers in the user's language.
 */
export type NoxilTemplateVar = { key: string; label: string; default: string };
export type NoxilWorkflowTemplate = {
  id: string;
  title: string;
  description: string;
  category: "daily" | "work" | "research" | "home" | "dev";
  /** Standard 5-field cron expression. */
  cron: string;
  vars: NoxilTemplateVar[];
  /** `{{key}}` placeholders are replaced by var values. */
  prompt: string;
};

export const NOXIL_TEMPLATES: readonly NoxilWorkflowTemplate[] = [
  {
    id: "morning-brief", title: "Morning brief", category: "daily", cron: "0 8 * * *",
    description: "A short summary of what matters today: calendar, unread mail, tasks.",
    vars: [{ key: "focus", label: "Focus areas", default: "calendar, mail, tasks" }],
    prompt: "Prepare my morning brief. Cover: {{focus}}. Keep it under 150 words, most important first.",
  },
  {
    id: "weekly-review", title: "Weekly review", category: "work", cron: "0 17 * * 5",
    description: "Friday recap of what got done and what is still open.",
    vars: [{ key: "scope", label: "What to review", default: "my projects and notes" }],
    prompt: "Write my weekly review of {{scope}}: done, still open, risks, and three priorities for next week.",
  },
  {
    id: "news-watch", title: "Topic watch", category: "research", cron: "0 9 * * 1-5",
    description: "Weekday digest of new developments on a topic, with sources.",
    vars: [{ key: "topic", label: "Topic", default: "AI tools" }],
    prompt: "Search the web for new developments on {{topic}} from the last day. List at most 5 items, each with one sentence and its source link. Say so if nothing important happened.",
  },
  {
    id: "inbox-triage", title: "Inbox triage", category: "work", cron: "0 */3 * * 1-5",
    description: "Every 3 hours on weekdays: flag mail that needs a reply today.",
    vars: [{ key: "vip", label: "People or topics to always flag", default: "none" }],
    prompt: "Check my inbox. List messages that need a reply today. Always flag: {{vip}}. Do not send anything.",
  },
  {
    id: "repo-health", title: "Repo health check", category: "dev", cron: "0 10 * * 1",
    description: "Monday check of open issues, failing checks and stale branches.",
    vars: [{ key: "repo", label: "Repository", default: "owner/name" }],
    prompt: "Review {{repo}}: new issues, failing CI, stale pull requests. Give me a short prioritized list.",
  },
  {
    id: "daily-journal", title: "Evening journal prompt", category: "daily", cron: "0 21 * * *",
    description: "An evening reflection prompt based on the day's notes.",
    vars: [],
    prompt: "Ask me three short reflection questions about today, using what you know from my notes and calendar.",
  },
  {
    id: "price-watch", title: "Price watch", category: "home", cron: "0 12 * * *",
    description: "Daily check of a product page price.",
    vars: [{ key: "url", label: "Product URL", default: "" }, { key: "target", label: "Alert at or below", default: "" }],
    prompt: "Open {{url}} and read the current price. Tell me only if it is at or below {{target}}; otherwise reply with one short line.",
  },
  {
    id: "deep-research-weekly", title: "Weekly deep research", category: "research", cron: "0 7 * * 6",
    description: "A sourced mini-report on a question you care about.",
    vars: [{ key: "question", label: "Research question", default: "" }],
    prompt: "Research this question in depth and write a sourced brief with links, uncertainty and what changed since last week: {{question}}",
  },
];

export function findTemplate(id: string): NoxilWorkflowTemplate | undefined {
  return NOXIL_TEMPLATES.find((t) => t.id === id);
}

const CRON_5 = /^(\S+\s+){4}\S+$/;

export type NoxilCronAddRequest = {
  name: string;
  schedule: { kind: "cron"; expr: string; tz?: string };
  sessionTarget: "isolated";
  wakeMode: "now";
  payload: { kind: "agentTurn"; message: string };
};

/** Fill variables and build the cron.add params. Throws on unknown template or a bad schedule override. */
export function instantiateTemplate(
  id: string,
  opts: { vars?: Record<string, string>; tz?: string; cron?: string } = {},
): NoxilCronAddRequest {
  const t = findTemplate(id);
  if (!t) throw new Error(`unknown template: ${id}`);
  const expr = (opts.cron ?? t.cron).trim();
  if (!CRON_5.test(expr)) throw new Error("invalid cron expression");
  const values = new Map(t.vars.map((v) => [v.key, v.default]));
  for (const [k, v] of Object.entries(opts.vars ?? {})) {
    if (values.has(k)) values.set(k, String(v).slice(0, 500));
  }
  const message = t.prompt.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => values.get(k) ?? "");
  return {
    name: t.title,
    schedule: { kind: "cron", expr, ...(opts.tz ? { tz: opts.tz } : {}) },
    sessionTarget: "isolated",
    wakeMode: "now",
    payload: { kind: "agentTurn", message },
  };
}
