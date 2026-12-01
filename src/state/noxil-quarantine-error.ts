import { resolveGlobalSingleton } from "../shared/global-singleton.js";

export type NoxilDatabaseKind = "agent" | "state";
export type NoxilDatabaseQuarantine = {
  kind: NoxilDatabaseKind;
  quarantinedAt: number;
  reason: string;
};

export const DATABASE_QUARANTINE_READ_CLEANUP_ERROR_NAME = "NoxilQuarantineReadCleanupError";

// Source and compiled worker modules must recognize the same cleanup error identity.
export const NoxilQuarantineReadCleanupError = resolveGlobalSingleton(
  Symbol.for("noxil.quarantineReadCleanupError"),
  () =>
    class QuarantineReadCleanupError extends AggregateError {
      constructor(
        errors: unknown[],
        readonly quarantine?: NoxilDatabaseQuarantine,
      ) {
        super(errors, "Noxil quarantine reader cleanup failed.", { cause: errors[0] });
        this.name = DATABASE_QUARANTINE_READ_CLEANUP_ERROR_NAME;
      }
    },
);
export type NoxilQuarantineReadCleanupError = InstanceType<
  typeof NoxilQuarantineReadCleanupError
>;
