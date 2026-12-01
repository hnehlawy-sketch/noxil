import type { SqliteWorkerStateContext } from "../infra/sqlite-worker-state-context.js";
import type {
  NoxilDatabaseMaintenanceScope,
  NoxilStateDatabaseReadAdmission,
} from "./noxil-state-db-async-lifecycle.js";

export type NoxilStateWorkerContext = Omit<SqliteWorkerStateContext, "environment"> & {
  environment: {
    NOXIL_STATE_DIR: string;
    NOXIL_SUPERVISOR_MODE?: "external";
  };
  admission: NoxilStateDatabaseReadAdmission;
  /** Committed facts outlive a caller's schema borrow, but never the captured database generation. */
  assertPublicationCurrent?: () => void;
  /** Host-only captured scope; reentry never extends the original admission lifetime. */
  runInCapturedSchemaScope?: <T>(operation: () => T) => T;
  /** Host-only ownership; workers request live schema grants through their job admission. */
  maintenanceScope?: NoxilDatabaseMaintenanceScope;
};
