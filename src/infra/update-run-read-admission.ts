import type {
  NoxilStateDatabaseOptions,
  NoxilStateSchemaReadAdmission,
} from "../state/noxil-state-db-contract.js";
import { isStatePostgres } from "../state/noxil-state-db-engine.js";
import {
  withExistingNoxilStateDatabaseArtifactPreservingReadOnly,
  withExistingNoxilStateDatabaseCurrentReadOnly,
} from "../state/noxil-state-db-readonly.js";
import type { NoxilStateReadOnlyDatabase } from "../state/noxil-state-read.types.js";
import { withEngineStoreAdmission } from "./database-engine/admission-scope.js";

/** PostgreSQL reads admitted rows; SQLite retains private snapshots and legacy catalog admission. */
export function withUpdateRunRead<T>(
  operation: (database: NoxilStateReadOnlyDatabase) => T,
  options: NoxilStateDatabaseOptions & { allowNativeRead?: true },
  schemaAdmission?: NoxilStateSchemaReadAdmission,
): T | undefined {
  if (isStatePostgres()) {
    return withEngineStoreAdmission(() =>
      withExistingNoxilStateDatabaseCurrentReadOnly(operation, options),
    );
  }
  const read = options.allowNativeRead
    ? withExistingNoxilStateDatabaseCurrentReadOnly
    : withExistingNoxilStateDatabaseArtifactPreservingReadOnly;
  return read(operation, options, schemaAdmission);
}
