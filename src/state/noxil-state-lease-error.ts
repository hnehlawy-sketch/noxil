import { extractErrorCode, toErrorObject } from "@noxil/normalization-core/error-coercion";
import { formatSqliteErrorCodeSuffix } from "../infra/sqlite-error-diagnostics.js";
import { formatStateLeaseLoss } from "../shared/state-lease-loss-format.js";
import type { StateLeaseLoss } from "../shared/state-lease-loss.js";

/** Renewal diagnostics omit error prose, stacks, and database paths. */
export function formatLeaseRenewalError(error: unknown): string {
  const name = toErrorObject(error, "State lease renewal failed").name;
  const code = extractErrorCode(error);
  const safeCode = code && /^[A-Za-z0-9_-]{1,64}$/u.test(code) ? code : "unknown";
  return `errorName=${/^[A-Za-z][A-Za-z0-9_.]{0,63}$/u.test(name) ? name : "unknown"}, errorCode=${safeCode}${formatSqliteErrorCodeSuffix(error)}`;
}

export type NoxilStateLeaseErrorCode =
  | "NOXIL_STATE_LEASE_INVALID_INPUT"
  | "NOXIL_STATE_LEASE_HELD"
  | "NOXIL_STATE_LEASE_ABORTED"
  | "NOXIL_STATE_LEASE_LOST"
  | "NOXIL_STATE_LEASE_STORAGE_FAILED";

type NoxilStateLeaseAcquisitionFailure =
  | { kind: "held"; holder: { owner: string; epoch: number } }
  | { kind: "store-unavailable"; reason: "sqlite-busy" | "lifecycle-busy" | "storage-error" }
  | { kind: "aborted"; reason: "caller-signal"; elapsedMs: number };

export class NoxilStateLeaseError extends Error {
  readonly code: NoxilStateLeaseErrorCode;
  readonly loss?: StateLeaseLoss;

  constructor(
    message: string,
    options: { code: NoxilStateLeaseErrorCode; cause?: unknown; loss?: StateLeaseLoss },
  ) {
    super(message, { cause: options.cause });
    this.name = "NoxilStateLeaseError";
    this.code = options.code;
    this.loss = options.loss;
  }
}

export class NoxilStateLeaseAcquisitionError extends NoxilStateLeaseError {
  constructor(
    label: string,
    readonly outcome: NoxilStateLeaseAcquisitionFailure,
    cause?: unknown,
  ) {
    super(
      outcome.kind === "held"
        ? `${label} is held by ${outcome.holder.owner} (lease epoch ${outcome.holder.epoch})`
        : outcome.kind === "aborted"
          ? `${label} acquisition was aborted after ${outcome.elapsedMs} ms by caller signal`
          : `failed to acquire ${label}: store unavailable (${outcome.reason})`,
      {
        code:
          outcome.kind === "held"
            ? "NOXIL_STATE_LEASE_HELD"
            : outcome.kind === "aborted"
              ? "NOXIL_STATE_LEASE_ABORTED"
              : "NOXIL_STATE_LEASE_STORAGE_FAILED",
        cause,
      },
    );
  }
}

export function toNoxilStateLeaseVerificationError(
  identity: { scope: string; key: string; leaseLabel?: string },
  error: unknown,
): NoxilStateLeaseError {
  return error instanceof NoxilStateLeaseError
    ? error
    : new NoxilStateLeaseError(
        `failed to verify ${identity.leaseLabel ?? "state lease"} ${identity.scope}/${identity.key}`,
        { code: "NOXIL_STATE_LEASE_STORAGE_FAILED", cause: error },
      );
}

export function createNoxilStateLeaseError(
  code: NoxilStateLeaseErrorCode,
  message: string,
  cause?: unknown,
  loss?: StateLeaseLoss,
): NoxilStateLeaseError {
  return new NoxilStateLeaseError(message, { code, cause, loss });
}

export function createNoxilStateLeaseLostError(
  identity: {
    scope: string;
    key: string;
    leaseLabel?: string;
    renewalTimer?: { dueAt?: number; lateByMs: number };
  },
  cause?: unknown,
  loss?: StateLeaseLoss,
): NoxilStateLeaseError {
  const timer = identity.renewalTimer;
  const lateByMs = timer
    ? Math.max(timer.lateByMs, timer.dueAt === undefined ? 0 : Date.now() - timer.dueAt)
    : 0;
  const diagnostic =
    loss?.reason === "expired" && lateByMs > 0 ? { ...loss, renewalTimerLateByMs: lateByMs } : loss;
  return new NoxilStateLeaseError(
    `${identity.leaseLabel ?? "state lease"} ${identity.scope}/${identity.key} was lost${diagnostic ? ` (${formatStateLeaseLoss(diagnostic)})` : ""}; retry the operation`,
    { code: "NOXIL_STATE_LEASE_LOST", cause, loss: diagnostic },
  );
}

export function createNoxilStateLeaseAbortError(
  signal: AbortSignal,
  label: string,
  leaseLabel: string,
): NoxilStateLeaseError {
  return createNoxilStateLeaseError(
    "NOXIL_STATE_LEASE_ABORTED",
    `${leaseLabel} ${label} was aborted`,
    signal.reason,
  );
}

export function resolveNoxilStateLeaseOperationError(
  operationError: unknown,
  settledError: unknown,
  authorityError: unknown,
): unknown {
  if (!(authorityError instanceof Error)) {
    return settledError;
  }
  if (settledError !== operationError && authorityError instanceof NoxilStateLeaseError) {
    // Nested owners retain the caller's authority code and all operation/drainage causes.
    const { code, message, loss } = authorityError;
    return createNoxilStateLeaseError(code, message, settledError, loss);
  }
  return authorityError;
}
