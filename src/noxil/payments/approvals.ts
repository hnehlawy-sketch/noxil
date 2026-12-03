import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { PaymentSignal } from "./detect.js";

export type PaymentApproval = {
  id: string;
  fingerprint: string;
  status: "pending" | "approved" | "denied";
  signal: PaymentSignal["kind"];
  sample: string;
  createdAt: number;
  decidedAt?: number;
};

export const PAYMENT_APPROVAL_TTL_MS = 10 * 60_000;

/** Same action = same fingerprint, so the agent's retry after approval matches. Volatile fields are excluded. */
export function fingerprintAction(command: string, params: Record<string, unknown>): string {
  const stable = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(stable)
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, stable(x)]))
    : v;
  return crypto.createHash("sha256").update(JSON.stringify([command, stable(params)])).digest("hex");
}

export type PaymentGuardDecision =
  | { allow: true }
  | { allow: false; reason: "approval_required" | "denied"; approvalId: string };

export function openPaymentApprovals(dir: string, now: () => number = Date.now) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "approvals.json");
  const load = (): PaymentApproval[] => {
    try { return JSON.parse(fs.readFileSync(file, "utf8")) as PaymentApproval[]; } catch { return []; }
  };
  const save = (list: PaymentApproval[]) => {
    const t = now();
    const keep = list.filter((a) => t - a.createdAt < PAYMENT_APPROVAL_TTL_MS * 6).slice(-200);
    fs.writeFileSync(`${file}.tmp`, JSON.stringify(keep));
    fs.renameSync(`${file}.tmp`, file);
  };
  return {
    /** Decide one attempted payment action. Approval is single-use: it is consumed on the retry that uses it. */
    check(fingerprint: string, signal: PaymentSignal): PaymentGuardDecision {
      const t = now();
      const list = load();
      const live = list.filter((a) => a.fingerprint === fingerprint && t - a.createdAt < PAYMENT_APPROVAL_TTL_MS);
      const approved = live.find((a) => a.status === "approved");
      if (approved) {
        save(list.filter((a) => a.id !== approved.id));
        return { allow: true };
      }
      const denied = live.find((a) => a.status === "denied");
      if (denied) return { allow: false, reason: "denied", approvalId: denied.id };
      const pending = live.find((a) => a.status === "pending");
      if (pending) return { allow: false, reason: "approval_required", approvalId: pending.id };
      const rec: PaymentApproval = { id: crypto.randomUUID(), fingerprint, status: "pending", signal: signal.kind, sample: signal.sample, createdAt: t };
      save([...list, rec]);
      return { allow: false, reason: "approval_required", approvalId: rec.id };
    },
    pending(): PaymentApproval[] {
      const t = now();
      return load().filter((a) => a.status === "pending" && t - a.createdAt < PAYMENT_APPROVAL_TTL_MS);
    },
    decide(id: string, status: "approved" | "denied"): PaymentApproval | null {
      const t = now();
      const list = load();
      const rec = list.find((a) => a.id === id && a.status === "pending" && t - a.createdAt < PAYMENT_APPROVAL_TTL_MS);
      if (!rec) return null;
      rec.status = status;
      rec.decidedAt = t;
      save(list);
      return rec;
    },
  };
}

export type NoxilPaymentApprovals = ReturnType<typeof openPaymentApprovals>;
