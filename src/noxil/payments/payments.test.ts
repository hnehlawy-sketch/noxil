import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectPaymentAction } from "./detect.js";
import { fingerprintAction, openPaymentApprovals, PAYMENT_APPROVAL_TTL_MS } from "./approvals.js";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "noxil-pay-"));

describe("detectPaymentAction", () => {
  it("flags a Luhn-valid card number typed into a field", () => {
    expect(detectPaymentAction("computer.act", { action: "type", text: "4242 4242 4242 4242" })?.kind).toBe("card-number");
  });
  it("ignores a long number that fails Luhn", () => {
    expect(detectPaymentAction("computer.act", { action: "type", text: "1234567890123456" })).toBeNull();
  });
  it("flags card field labels and purchase buttons, English and Arabic", () => {
    expect(detectPaymentAction("computer.act", { action: "click", label: "CVV" })?.kind).toBe("card-field");
    expect(detectPaymentAction("computer.act", { action: "left_click", name: "Place order" })?.kind).toBe("purchase-button");
    expect(detectPaymentAction("computer.act", { action: "click", name: "إتمام الشراء" })?.kind).toBe("purchase-button");
  });
  it("lets ordinary actions and non-acting ones through", () => {
    expect(detectPaymentAction("computer.act", { action: "type", text: "hello world" })).toBeNull();
    expect(detectPaymentAction("computer.act", { action: "screenshot", label: "Pay now" })).toBeNull();
    expect(detectPaymentAction("screen.snapshot", { label: "Pay now" })).toBeNull();
  });
  it("finds a signal nested in params", () => {
    expect(detectPaymentAction("computer.act", { action: "click", target: { meta: { text: "Buy now" } } })).not.toBeNull();
  });
});

describe("payment approvals", () => {
  const sig = { kind: "purchase-button" as const, sample: "Pay now" };
  const fp = fingerprintAction("computer.act", { action: "click", name: "Pay now" });

  it("blocks first, reuses the pending id, allows once after approval, then blocks again", () => {
    const s = openPaymentApprovals(tmp());
    const first = s.check(fp, sig);
    expect(first).toMatchObject({ allow: false, reason: "approval_required" });
    const again = s.check(fp, sig);
    expect(again).toMatchObject({ allow: false, approvalId: (first as { approvalId: string }).approvalId });
    expect(s.pending()).toHaveLength(1);
    expect(s.decide((first as { approvalId: string }).approvalId, "approved")?.status).toBe("approved");
    expect(s.check(fp, sig)).toEqual({ allow: true });
    expect(s.check(fp, sig)).toMatchObject({ allow: false, reason: "approval_required" });
  });
  it("denial blocks the same action", () => {
    const s = openPaymentApprovals(tmp());
    const r = s.check(fp, sig) as { approvalId: string };
    s.decide(r.approvalId, "denied");
    expect(s.check(fp, sig)).toMatchObject({ allow: false, reason: "denied" });
  });
  it("an approval for one action does not cover a different one", () => {
    const s = openPaymentApprovals(tmp());
    const r = s.check(fp, sig) as { approvalId: string };
    s.decide(r.approvalId, "approved");
    const other = fingerprintAction("computer.act", { action: "click", name: "Buy now" });
    expect(s.check(other, sig)).toMatchObject({ allow: false });
  });
  it("approvals expire", () => {
    let t = 1_000;
    const s = openPaymentApprovals(tmp(), () => t);
    const r = s.check(fp, sig) as { approvalId: string };
    s.decide(r.approvalId, "approved");
    t += PAYMENT_APPROVAL_TTL_MS + 1;
    expect(s.check(fp, sig)).toMatchObject({ allow: false, reason: "approval_required" });
    expect(s.decide("nope", "approved")).toBeNull();
  });
  it("fingerprint ignores key order", () => {
    expect(fingerprintAction("c", { a: 1, b: { x: 1, y: 2 } })).toBe(fingerprintAction("c", { b: { y: 2, x: 1 }, a: 1 }));
  });
});
