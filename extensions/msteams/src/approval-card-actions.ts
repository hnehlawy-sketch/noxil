import type { ChannelApprovalKind } from "noxil/plugin-sdk/approval-handler-runtime";
import {
  createNativeApprovalControlRegistry,
  type ExecApprovalDecision,
} from "noxil/plugin-sdk/approval-runtime";
import {
  isRecord,
  normalizeOptionalLowercaseString,
  normalizeOptionalString,
} from "noxil/plugin-sdk/string-coerce-runtime";

export type MSTeamsApprovalCardBinding = {
  token: string;
  accountId: string;
  approvalId: string;
  approvalKind: ChannelApprovalKind;
  decision: ExecApprovalDecision;
  allowedDecisions: readonly ExecApprovalDecision[];
  conversationId: string;
  activityId: string;
  expiresAtMs: number;
};

export const msTeamsApprovalControls =
  createNativeApprovalControlRegistry<MSTeamsApprovalCardBinding>({
    releaseClaimOnLookupExpiry: true,
  });

export function readMSTeamsApprovalActionToken(value: unknown): string | null {
  if (!isRecord(value)) {
    return null;
  }
  const action = isRecord(value.action) ? value.action : undefined;
  const submitted =
    action &&
    normalizeOptionalLowercaseString(action.type) === "action.submit" &&
    isRecord(action.data)
      ? action.data
      : value;
  if (submitted.noxilAction !== "approval") {
    return null;
  }
  return normalizeOptionalString(submitted.token) ?? null;
}
