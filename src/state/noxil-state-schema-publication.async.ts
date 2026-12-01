import { createSqliteWorkerWriteAdmission } from "../infra/sqlite-worker-store.js";
import type { StateSchemaPublicationBlocker } from "./noxil-state-schema-publication.js";
import { captureNoxilStateWorkerContext } from "./noxil-state-worker-context.js";
import { runNoxilStateWorkerOperation } from "./noxil-state-worker-store.js";

/** Publish deferred schema metadata through the existing shared-state writer. */
export function reconcileNoxilStateSchemaPublicationAsync(
  options: { path?: string; env?: NodeJS.ProcessEnv; signal?: AbortSignal } = {},
): Promise<StateSchemaPublicationBlocker | undefined> {
  const context = captureNoxilStateWorkerContext(options);
  return runNoxilStateWorkerOperation(
    context,
    (scope) => scope.execute({ type: "database.publishSchema", input: undefined }),
    {
      existingOnly: true,
      signal: options.signal,
      createAdmission: createSqliteWorkerWriteAdmission(context.admission.assertCurrent, [
        context.admission.databasePath,
      ]),
    },
  );
}
