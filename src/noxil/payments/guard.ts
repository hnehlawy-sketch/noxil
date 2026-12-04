import { detectPaymentAction } from "./detect.js";
import { fingerprintAction } from "./approvals.js";
import { getNoxilPaymentApprovals } from "./service.js";

/** Runs in the gateway dispatcher before computer.invoke. Returns an error payload when the action looks like
 *  spending and the user has not approved that exact action; null lets the call through. Always on: there is no
 *  setting that turns spending on by default. */
export function noxilPaymentGuard(
  method: string,
  rawParams: unknown,
): { message: string; details: { code: "payment_approval_required" | "payment_denied"; approvalId: string } } | null {
  if (method !== "computer.invoke" || !rawParams || typeof rawParams !== "object") return null;
  const p = rawParams as { command?: unknown; params?: unknown };
  if (typeof p.command !== "string" || !p.params || typeof p.params !== "object") return null;
  const params = p.params as Record<string, unknown>;
  const signal = detectPaymentAction(p.command, params);
  if (!signal) return null;
  const decision = getNoxilPaymentApprovals().check(fingerprintAction(p.command, params), signal);
  if (decision.allow) return null;
  return decision.reason === "denied"
    ? { message: "payment action was denied by the user", details: { code: "payment_denied", approvalId: decision.approvalId } }
    : { message: "this action looks like a payment; the user must approve it first (noxil.payments.approve)", details: { code: "payment_approval_required", approvalId: decision.approvalId } };
}
