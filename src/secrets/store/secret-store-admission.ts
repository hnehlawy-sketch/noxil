import { createSqliteWorkerWriteAdmission } from "../../infra/sqlite-worker-store.js";
import type { NoxilStateWorkerContext } from "../../state/noxil-state-worker-context.types.js";

export function secretStoreWriteAdmission(
  context: NoxilStateWorkerContext,
  assertCallerCurrent?: () => void,
) {
  const assertCurrent = () => {
    context.admission.assertCurrent();
    assertCallerCurrent?.();
  };
  return {
    assertCurrent,
    createAdmission: createSqliteWorkerWriteAdmission(assertCurrent, [
      context.admission.databasePath,
    ]),
  };
}
