import { getSqliteWorkerStateContext } from "../../infra/sqlite-worker-state-context.js";
import type { NoxilStateDatabase } from "../../state/noxil-state-db-contract.js";
import { runNoxilStateWriteTransaction } from "../../state/noxil-state-db.js";
import { captureCronJobConfigRevision } from "../config-revision.js";
import { serializeCronLoadError } from "./load-error.js";
import type { CronStoreWorkerOperations } from "./load-worker.types.js";
import { loadCronStoreFromDatabase } from "./load.kernel.js";
import { requireCronStoreSelection, resolveCronStoreSelectionInDatabase } from "./paths.js";

function resolveDefaultCronStoreKey(
  database: NoxilStateDatabase,
  defaultStorePath?: string,
): string {
  return requireCronStoreSelection(
    resolveCronStoreSelectionInDatabase(
      database.db,
      undefined,
      getSqliteWorkerStateContext().environment,
      defaultStorePath,
    ),
  ).storeKey;
}

export function loadMutableCronStoreInWorker(
  database: NoxilStateDatabase,
  selectedStoreKey: string | undefined,
  defaultStorePath?: string,
  includeConfigRevisions?: boolean,
): CronStoreWorkerOperations["cron.loadMutable"]["output"] {
  const storeKey = selectedStoreKey ?? resolveDefaultCronStoreKey(database, defaultStorePath);
  let repairCommits = 0;
  try {
    const loaded = loadCronStoreFromDatabase(database.db, storeKey, {
      write: (operation, operationLabel) =>
        runNoxilStateWriteTransaction(
          ({ db }) => operation(db),
          { database, env: getSqliteWorkerStateContext().environment },
          { operationLabel },
        ),
      committed: () => {
        repairCommits += 1;
      },
    });
    return {
      ok: true,
      storeKey,
      loaded: {
        ...loaded,
        configRevisions: new Map(
          includeConfigRevisions
            ? loaded.store.jobs.map((job) => [job.id, captureCronJobConfigRevision(job)])
            : [],
        ),
      },
      repairCommits,
    };
  } catch (error) {
    // Earlier repair transactions remain committed if a later load stage fails.
    return { ok: false, storeKey, error: serializeCronLoadError(error), repairCommits };
  }
}
