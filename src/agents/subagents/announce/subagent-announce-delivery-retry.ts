import { collectErrorGraphCandidates } from "@noxil/normalization-core/error-coercion";
import { clampTimerTimeoutMs } from "@noxil/normalization-core/number-coercion";
import { asOptionalObjectRecord } from "@noxil/normalization-core/record-coerce";
import type { NoxilConfig } from "../../../config/types.noxil.js";

const DEFAULT_SUBAGENT_ANNOUNCE_TIMEOUT_MS = 120_000;

export class SourceOwnerChangedError extends Error {
  constructor() {
    super("subagent source lifecycle changed before completion delivery");
    this.name = "SourceOwnerChangedError";
  }
}

export function resolveSubagentAnnounceTimeoutMs(cfg: NoxilConfig): number {
  const configured = cfg.agents?.defaults?.subagents?.announceTimeoutMs;
  return clampTimerTimeoutMs(configured) ?? DEFAULT_SUBAGENT_ANNOUNCE_TIMEOUT_MS;
}

export function summarizeDeliveryError(error: unknown): string {
  if (error instanceof Error) {
    return error.message || "error";
  }
  if (typeof error === "string") {
    return error;
  }
  if (error === undefined || error === null) {
    return "unknown error";
  }
  try {
    return JSON.stringify(error);
  } catch {
    return "error";
  }
}

/**
 * The failed requester turn produced no reply: it never started, or the model ended without a
 * usable terminal response.
 */
export function failedBeforeVisibleReply(error: unknown): boolean {
  return collectErrorGraphCandidates(error, (candidate) => [
    candidate.cause,
    candidate.error,
    candidate.reason,
  ]).some((candidate) => {
    const record = asOptionalObjectRecord(candidate);
    return record?.providerStarted === false || record?.code === "incomplete_result";
  });
}

/** A partly sent reply must not fall back to a second text send. */
export function hasAnnounceSendEvidence(error: unknown): boolean {
  return collectErrorGraphCandidates(error, (candidate) => [
    candidate.cause,
    candidate.error,
    candidate.reason,
  ]).some((candidate) => {
    const record = asOptionalObjectRecord(candidate);
    return record?.sentBeforeError === true || record?.visibleReplySent === true;
  });
}
