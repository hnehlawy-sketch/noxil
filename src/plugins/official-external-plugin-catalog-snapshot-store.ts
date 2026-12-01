/** Persists hosted official plugin catalog snapshots through the shared-state worker. */
import { cloneEnvWithPlatformSemantics } from "../config/config-env-vars.js";
import { resolveNoxilStateSqlitePath } from "../state/noxil-state-db.paths.js";
import { captureNoxilStateWorkerContext } from "../state/noxil-state-worker-context.js";
import { HostedCatalogSignedFeedMonotonicityError } from "./official-external-plugin-catalog-source.js";
import type { HostedOfficialExternalPluginCatalogSnapshotStore } from "./official-external-plugin-catalog.types.js";

type HostedOfficialExternalPluginCatalogSnapshotStoreOptions = {
  env?: NodeJS.ProcessEnv;
  stateDir?: string;
  stateDatabasePath?: string;
};

function resolveDatabaseOptions(options: HostedOfficialExternalPluginCatalogSnapshotStoreOptions) {
  const env = cloneEnvWithPlatformSemantics(options.env ?? process.env);
  if (options.stateDir) {
    env.NOXIL_STATE_DIR = options.stateDir;
  }
  return {
    env,
    path: options.stateDatabasePath || resolveNoxilStateSqlitePath(env),
  };
}

/** Creates a snapshot store backed by the shared `state/noxil.sqlite` database. */
export function createSqliteHostedOfficialExternalPluginCatalogSnapshotStore(
  options: HostedOfficialExternalPluginCatalogSnapshotStoreOptions = {},
): HostedOfficialExternalPluginCatalogSnapshotStore {
  return {
    async read(url) {
      const databaseOptions = resolveDatabaseOptions(options);
      const context = captureNoxilStateWorkerContext(databaseOptions);
      const { runNoxilStateWorkerOperation } =
        await import("../state/noxil-state-worker-store.js");
      return (
        (await runNoxilStateWorkerOperation(
          context,
          (scope) => scope.execute({ type: "plugins.catalogSnapshot.read", input: { url } }),
          { existingOnly: true },
        )) ?? null
      );
    },
    async write(snapshot) {
      const now = Date.now();
      const context = captureNoxilStateWorkerContext(resolveDatabaseOptions(options));
      const { runNoxilStateWorkerOperation } =
        await import("../state/noxil-state-worker-store.js");
      const result = await runNoxilStateWorkerOperation(context, (scope) =>
        scope.execute({
          type: "plugins.catalogSnapshot.write",
          input: { snapshot, now },
        }),
      );
      if (!result.ok) {
        throw new HostedCatalogSignedFeedMonotonicityError(result.message);
      }
    },
  };
}
