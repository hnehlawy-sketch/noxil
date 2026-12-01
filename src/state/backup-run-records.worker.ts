import {
  recordBackupRunInDatabase,
  type PreparedBackupRunRecord,
} from "./backup-run-records.kernel.js";
import { assertNoxilStateDatabaseOwner } from "./noxil-state-db-maintenance.js";
import { withExistingNoxilStateDatabaseArtifactPreservingReadOnly } from "./noxil-state-db-readonly.js";
import { isNoxilStateDatabaseOpen } from "./noxil-state-db.js";
import type { WorkerWriteOperationContext } from "./worker-operation-registry.js";

export const backupRunOperations = {
  "backup.recordOutcome": (
    input: PreparedBackupRunRecord,
    context: WorkerWriteOperationContext,
  ) => {
    const options = context.stateOptions();
    // A best-effort ledger must not initialize or change a refused backup source.
    // An already-admitted writer carries ownership; cold admission stays read-only.
    if (!isNoxilStateDatabaseOpen(options.path)) {
      const existing = withExistingNoxilStateDatabaseArtifactPreservingReadOnly(({ db }) => {
        assertNoxilStateDatabaseOwner(db, { pathname: options.path });
        return true;
      }, options);
      if (!existing) {
        return undefined;
      }
    }
    return context.write(({ db }) => recordBackupRunInDatabase(db, input));
  },
};
