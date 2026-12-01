import { resolveGitHubHost } from "../../agents/github-host-runtime.js";
import { createSqliteWorkerOperationAdmission } from "../../infra/sqlite-worker-operation-admission.js";
import { executeExistingNoxilStateRead } from "../../state/noxil-state-db-readonly.js";
import { captureNoxilStateWorkerContext } from "../../state/noxil-state-worker-context.js";
import { runNoxilStateWorkerOperation } from "../../state/noxil-state-worker-store.js";
import type { PreparedPoolPresenceDemand } from "./prepared-pool-presence.types.js";

export async function readPreparedPoolPresenceDemand(): Promise<
  PreparedPoolPresenceDemand | undefined
> {
  const reply = await executeExistingNoxilStateRead(
    {},
    { type: "preparedPoolPresence.read", input: undefined },
  );
  return reply?.demand;
}

export function writePreparedPoolPresenceDemand(
  value: PreparedPoolPresenceDemand | null,
  assertCurrent: () => void,
): Promise<PreparedPoolPresenceDemand | undefined> {
  const host = value ? resolveGitHubHost() : undefined;
  const assertSelected = () => {
    assertCurrent();
    if (
      value &&
      (resolveGitHubHost() !== host || new URL(value.project.source.url).hostname !== host)
    ) {
      throw new Error("Prepared-pool presence demand is invalid");
    }
  };
  const context = captureNoxilStateWorkerContext();
  return runNoxilStateWorkerOperation(
    context,
    (scope) =>
      scope.execute({
        type: "preparedPoolPresence.write",
        input: value,
      }),
    {
      assertCurrent: assertSelected,
      createAdmission: () => ({
        nativeLocations: [context.admission.databasePath],
        admission: createSqliteWorkerOperationAdmission((request, grant) => {
          if (request.stage !== "transaction" && request.stage !== "commit") {
            throw new Error("Prepared-pool presence demand requires transaction admission");
          }
          context.admission.assertCurrent();
          assertSelected();
          grant();
        }),
      }),
    },
  );
}
