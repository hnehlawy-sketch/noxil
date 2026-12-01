import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { isValidCron } from "./cron.js";

/** Permission levels (46589398): what a standing task may do without asking. */
export type AutonomyLevel = "read-only" | "act-local" | "act-external";

export type AutonomyTask = {
  id: string;
  name: string;
  /** 5-field cron, local time. */
  cron: string;
  prompt: string;
  level: AutonomyLevel;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastRunAt?: string;
  nextRunAt?: string;
  lastResult?: { ok: boolean; summary: string };
};

export type ApprovalStatus = "pending" | "approved" | "denied";

export type AutonomyApproval = {
  id: string;
  taskId: string;
  taskName: string;
  /** The off-machine/account action the task wants to take. */
  action: string;
  detail: string;
  status: ApprovalStatus;
  createdAt: string;
  resolvedAt?: string;
};

export class NoxilAutonomyError extends Error {
  readonly code: "invalid_params" | "not_found" | "too_large" | "approval_required";
  constructor(code: NoxilAutonomyError["code"], message: string) {
    super(message);
    this.name = "NoxilAutonomyError";
    this.code = code;
  }
}

export type AutonomyLimits = { maxTasks: number; maxPendingApprovals: number; auditKeep: number };

const DEFAULT_LIMITS: AutonomyLimits = { maxTasks: 50, maxPendingApprovals: 100, auditKeep: 5000 };

export function autonomyLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): AutonomyLimits {
  const raw = env.NOXIL_AUTONOMY_LIMITS;
  if (!raw) return DEFAULT_LIMITS;
  try {
    const p = JSON.parse(raw) as Partial<AutonomyLimits>;
    const pick = (v: unknown, d: number) => (Number.isInteger(v) && (v as number) > 0 ? (v as number) : d);
    return { maxTasks: pick(p.maxTasks, 50), maxPendingApprovals: pick(p.maxPendingApprovals, 100), auditKeep: pick(p.auditKeep, 5000) };
  } catch {
    return DEFAULT_LIMITS;
  }
}

const LEVELS = new Set<AutonomyLevel>(["read-only", "act-local", "act-external"]);

export function validateTaskInput(input: unknown): { name: string; cron: string; prompt: string; level: AutonomyLevel } {
  const p = input as Record<string, unknown>;
  const name = typeof p?.name === "string" ? p.name.trim() : "";
  const cron = typeof p?.cron === "string" ? p.cron.trim() : "";
  const prompt = typeof p?.prompt === "string" ? p.prompt.trim() : "";
  const level = (typeof p?.level === "string" ? p.level : "") as AutonomyLevel;
  if (!name) throw new NoxilAutonomyError("invalid_params", "name required");
  if (!isValidCron(cron)) throw new NoxilAutonomyError("invalid_params", "cron must be 5 fields: min hour day-of-month month day-of-week");
  if (!prompt) throw new NoxilAutonomyError("invalid_params", "prompt required");
  if (!LEVELS.has(level)) throw new NoxilAutonomyError("invalid_params", 'level must be "read-only", "act-local" or "act-external"');
  return { name, cron, prompt, level };
}

type TaskFile = { tasks: AutonomyTask[]; approvals: AutonomyApproval[] };

export type AuditEvent = {
  ts: string;
  actor: "task" | "user";
  taskId?: string;
  event: string;
  detail: string;
  approvalId?: string;
};

/** Per-scope autonomy storage: tasks + approvals in one JSON file, audit as append-only JSONL (bounded). */
export function openAutonomyStore(dir: string, limits: AutonomyLimits = DEFAULT_LIMITS) {
  fs.mkdirSync(dir, { recursive: true });
  const key = (scope: string) => createHash("sha256").update(scope).digest("hex").slice(0, 24);
  const fileFor = (scope: string) => path.join(dir, `${key(scope)}.json`);
  const auditFor = (scope: string) => path.join(dir, `${key(scope)}.audit.jsonl`);

  const load = (scope: string): TaskFile => {
    try {
      const p = JSON.parse(fs.readFileSync(fileFor(scope), "utf8")) as TaskFile;
      return { tasks: Array.isArray(p.tasks) ? p.tasks : [], approvals: Array.isArray(p.approvals) ? p.approvals : [] };
    } catch {
      return { tasks: [], approvals: [] };
    }
  };
  const save = (scope: string, data: TaskFile) => {
    const f = fileFor(scope);
    const tmp = `${f}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, f);
  };

  const api = {
    audit(scope: string, event: Omit<AuditEvent, "ts">): void {
      const line = JSON.stringify({ ...event, ts: new Date().toISOString() });
      fs.appendFileSync(auditFor(scope), line + "\n");
      // Bound the log: keep the newest auditKeep lines.
      const lines = fs.readFileSync(auditFor(scope), "utf8").trim().split("\n");
      if (lines.length > limits.auditKeep) fs.writeFileSync(auditFor(scope), lines.slice(-limits.auditKeep).join("\n") + "\n");
    },
    auditLog(scope: string, limit = 200): AuditEvent[] {
      try {
        const lines = fs.readFileSync(auditFor(scope), "utf8").trim().split("\n").filter(Boolean);
        return lines.slice(-Math.min(limit, 1000)).map((l) => JSON.parse(l) as AuditEvent);
      } catch {
        return [];
      }
    },
    addTask(scope: string, input: unknown): AutonomyTask {
      const data = load(scope);
      if (data.tasks.length >= limits.maxTasks) throw new NoxilAutonomyError("too_large", `max ${limits.maxTasks} tasks`);
      const parsed = validateTaskInput(input);
      const now = new Date().toISOString();
      const task: AutonomyTask = { id: randomUUID(), ...parsed, enabled: true, createdAt: now, updatedAt: now };
      data.tasks.push(task);
      save(scope, data);
      api.audit(scope, { actor: "user", taskId: task.id, event: "task.created", detail: `${task.name} (${task.level}, cron "${task.cron}")` });
      return task;
    },
    listTasks(scope: string): AutonomyTask[] {
      return load(scope).tasks;
    },
    getTask(scope: string, id: string): AutonomyTask | null {
      return load(scope).tasks.find((t) => t.id === id || t.name === id) ?? null;
    },
    updateTask(scope: string, id: string, patch: Partial<Pick<AutonomyTask, "enabled" | "level" | "cron" | "prompt" | "name">>): AutonomyTask {
      const data = load(scope);
      const task = data.tasks.find((t) => t.id === id || t.name === id);
      if (!task) throw new NoxilAutonomyError("not_found", "task not found");
      if (patch.cron !== undefined && !isValidCron(patch.cron)) throw new NoxilAutonomyError("invalid_params", "invalid cron");
      if (patch.level !== undefined && !LEVELS.has(patch.level)) throw new NoxilAutonomyError("invalid_params", "invalid level");
      if (patch.name !== undefined) task.name = patch.name;
      if (patch.cron !== undefined) task.cron = patch.cron;
      if (patch.prompt !== undefined) task.prompt = patch.prompt;
      if (patch.level !== undefined) task.level = patch.level;
      if (patch.enabled !== undefined) task.enabled = patch.enabled;
      task.updatedAt = new Date().toISOString();
      save(scope, data);
      api.audit(scope, { actor: "user", taskId: task.id, event: "task.updated", detail: JSON.stringify(patch) });
      return task;
    },
    removeTask(scope: string, id: string): boolean {
      const data = load(scope);
      const task = data.tasks.find((t) => t.id === id || t.name === id);
      if (!task) return false;
      save(scope, { tasks: data.tasks.filter((t) => t !== task), approvals: data.approvals.filter((a) => a.taskId !== task.id) });
      api.audit(scope, { actor: "user", taskId: task.id, event: "task.removed", detail: task.name });
      return true;
    },
    markRun(scope: string, taskId: string, result: { ok: boolean; summary: string }, nextRunAt?: string): void {
      const data = load(scope);
      const task = data.tasks.find((t) => t.id === taskId);
      if (!task) return;
      task.lastRunAt = new Date().toISOString();
      task.lastResult = result;
      if (nextRunAt) task.nextRunAt = nextRunAt;
      save(scope, data);
    },
    requestApproval(scope: string, taskId: string, action: string, detail: string): AutonomyApproval {
      const data = load(scope);
      const task = data.tasks.find((t) => t.id === taskId);
      if (!task) throw new NoxilAutonomyError("not_found", "task not found");
      const pending = data.approvals.filter((a) => a.status === "pending");
      if (pending.length >= limits.maxPendingApprovals) throw new NoxilAutonomyError("too_large", "too many pending approvals");
      const approval: AutonomyApproval = {
        id: randomUUID(), taskId, taskName: task.name, action, detail,
        status: "pending", createdAt: new Date().toISOString(),
      };
      data.approvals.push(approval);
      save(scope, data);
      api.audit(scope, { actor: "task", taskId, event: "approval.requested", detail: action, approvalId: approval.id });
      return approval;
    },
    resolveApproval(scope: string, approvalId: string, decision: "approved" | "denied"): AutonomyApproval {
      const data = load(scope);
      const approval = data.approvals.find((a) => a.id === approvalId);
      if (!approval) throw new NoxilAutonomyError("not_found", "approval not found");
      if (approval.status !== "pending") throw new NoxilAutonomyError("invalid_params", `already ${approval.status}`);
      approval.status = decision;
      approval.resolvedAt = new Date().toISOString();
      save(scope, data);
      api.audit(scope, { actor: "user", taskId: approval.taskId, event: `approval.${decision}`, detail: approval.action, approvalId });
      return approval;
    },
    listApprovals(scope: string, status?: ApprovalStatus): AutonomyApproval[] {
      return load(scope).approvals.filter((a) => !status || a.status === status);
    },
    /** The mandatory gate: an act-external task may only run with an approved approval for this exact run. */
    consumeApproval(scope: string, approvalId: string): AutonomyApproval {
      const data = load(scope);
      const approval = data.approvals.find((a) => a.id === approvalId);
      if (!approval) throw new NoxilAutonomyError("not_found", "approval not found");
      if (approval.status !== "approved") throw new NoxilAutonomyError("approval_required", `approval is ${approval.status}, not approved`);
      // One-shot: consuming removes it so an approval can never be replayed twice.
      save(scope, { tasks: data.tasks, approvals: data.approvals.filter((a) => a.id !== approvalId) });
      api.audit(scope, { actor: "task", taskId: approval.taskId, event: "approval.consumed", detail: approval.action, approvalId });
      return approval;
    },
  };
  return api;
}

export type NoxilAutonomyStore = ReturnType<typeof openAutonomyStore>;
