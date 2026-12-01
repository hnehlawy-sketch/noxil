import { redactSensitiveText } from "../../src/logging/redact.js";
import { NoxilStateLeaseAcquisitionError } from "../../src/state/noxil-state-lease-error.js";
import {
  encodeNoxilStateWorkerError,
  hydrateNoxilStateWorkerError,
  retainNoxilStateWorkerErrorPayload,
} from "../../src/state/noxil-state-worker-error.js";

/** Render the closed error contract, never arbitrary thrown-object properties. */
export function formatProvisionError(error: unknown): string {
  const unavailable = "Provisioning failed; diagnostic unavailable.";
  try {
    const graph = encodeNoxilStateWorkerError(error, { includeOrdinary: true });
    if (!graph) {
      return typeof error === "string"
        ? redactSensitiveText(error, { mode: "tools" })
        : unavailable;
    }
    // Error fields can be replaced at runtime. The wire owner validates all
    // graph fields before JSON can invoke a hostile field's toJSON hook.
    const carrier = new Error();
    retainNoxilStateWorkerErrorPayload(carrier, graph);
    const validated = hydrateNoxilStateWorkerError(carrier, { includeOrdinary: true });
    if (validated === carrier) {
      return unavailable;
    }
    let outcome;
    if (error instanceof NoxilStateLeaseAcquisitionError) {
      const value = error.outcome;
      const { kind } = value;
      if (kind === "store-unavailable") {
        const { reason } = value;
        if (!["sqlite-busy", "lifecycle-busy", "storage-error"].includes(reason)) {
          return unavailable;
        }
        outcome = { kind, reason };
      } else if (kind === "held") {
        const { owner, epoch } = value.holder;
        if (typeof owner !== "string" || !Number.isSafeInteger(epoch)) {
          return unavailable;
        }
        outcome = { kind, holder: { owner, epoch } };
      } else if (kind === "aborted") {
        const { reason, elapsedMs } = value;
        if (reason !== "caller-signal" || !Number.isFinite(elapsedMs)) {
          return unavailable;
        }
        outcome = { kind, reason, elapsedMs };
      } else {
        return unavailable;
      }
    }
    return JSON.stringify(
      {
        error: encodeNoxilStateWorkerError(validated, { includeOrdinary: true }),
        ...(outcome === undefined ? {} : { outcome }),
      },
      (_key, value: unknown) =>
        typeof value === "string" ? redactSensitiveText(value, { mode: "tools" }) : value,
    );
  } catch {
    // Reporting failures must not replace the provisioning failure or invoke coercion.
    return unavailable;
  }
}
