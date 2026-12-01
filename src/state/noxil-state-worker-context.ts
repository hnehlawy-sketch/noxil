import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";
import { cloneEnvWithPlatformSemantics } from "../config/config-env-vars.js";
import { resolveStateDir } from "../config/state-dir.js";
import type { DatabasePathIdentity } from "../infra/sqlite-worker-identity.js";
import { isStateDatabaseReadAdmissionInvalidatedError } from "./noxil-state-db-async-lifecycle.js";
import {
  captureNoxilStateDatabaseReadAdmission,
  noxilStateDatabaseCache,
} from "./noxil-state-db-cache.js";
import { resolveNoxilStateSqlitePath } from "./noxil-state-db.paths.js";
import {
  captureNoxilStateReadContextWithAdmission,
  captureNoxilStateReadWorkerContextWithAdmission,
  captureNoxilStateWorkerContextWithAdmission,
} from "./noxil-state-worker-context.capture.js";
import type { NoxilStateWorkerContext } from "./noxil-state-worker-context.types.js";

export type NoxilStateReadContext = ReturnType<
  typeof captureNoxilStateReadContextWithAdmission
>;

/** Capture read authority without constructing a worker environment. */
export function captureNoxilStateReadContext(
  pathname = resolveNoxilStateSqlitePath(),
  preparedIdentity?: DatabasePathIdentity,
): NoxilStateReadContext {
  return captureNoxilStateReadContextWithAdmission(
    pathname,
    captureNoxilStateDatabaseReadAdmission,
    noxilStateDatabaseCache.getKnownNoxilStateDatabaseIdentity,
    preparedIdentity,
  );
}

/** Read-only workers need resolved runtime facts, not the initialization environment. */
export function captureNoxilStateReadWorkerContext(
  options: { path?: string; env?: NodeJS.ProcessEnv } = {},
): NoxilStateWorkerContext {
  return captureNoxilStateReadWorkerContextWithAdmission(
    options,
    captureNoxilStateDatabaseReadAdmission,
    noxilStateDatabaseCache.getKnownNoxilStateDatabaseIdentity,
  );
}

/** Resident readers retain their source and schema policy without re-admitting each publication. */
export function prepareNoxilStateReadSource(input: { path: string; env?: NodeJS.ProcessEnv }) {
  const env = cloneEnvWithPlatformSemantics(input.env ?? process.env);
  env.NOXIL_STATE_DIR = resolveStateDir(env);
  const options = { path: path.resolve(input.path), env };
  const inSourceContext = AsyncLocalStorage.snapshot();
  const original = captureNoxilStateReadContext(options.path);
  let context = original;
  let worker: NoxilStateWorkerContext | undefined;

  const refresh = () => {
    original.maintenanceScope?.assertAdmission();
    if (!original.admission.identity.key.startsWith("file:")) {
      original.admission.assertCurrent();
    }
    const next = captureNoxilStateReadContext(options.path);
    const source = original.admission.identity;
    if (
      next.admission.identity.key !== source.key ||
      next.admission.identity.birthtime !== source.birthtime ||
      next.maintenanceScope !== original.maintenanceScope ||
      next.existingSchemaPath !== original.existingSchemaPath ||
      next.gatewayServiceInstallation !== original.gatewayServiceInstallation
    ) {
      throw new Error("Prepared state read source changed before read admission");
    }
    return (context = next);
  };
  const current = () => {
    context.maintenanceScope?.assertAdmission();
    try {
      context.admission.assertCurrent();
      if (context.admission.identity.key.startsWith("file:")) {
        return context;
      }
    } catch (error) {
      if (!isStateDatabaseReadAdmissionInvalidatedError(error)) {
        throw error;
      }
    }
    return inSourceContext(refresh);
  };
  const prepareWorker = () => {
    const next = refresh();
    worker ??= captureNoxilStateWorkerContext(options);
    if (worker.admission !== next.admission) {
      worker = { ...worker, ...next };
    }
    return worker;
  };
  return {
    current,
    workerContext: () => inSourceContext(prepareWorker),
    withCurrent<T>(consume: (context: NoxilStateWorkerContext) => T): T {
      return inSourceContext(() => consume(prepareWorker()));
    },
  };
}

export function captureNoxilStateWorkerContext(
  options: Parameters<typeof captureNoxilStateWorkerContextWithAdmission>[0] = {},
): NoxilStateWorkerContext {
  return captureNoxilStateWorkerContextWithAdmission(
    options,
    captureNoxilStateDatabaseReadAdmission,
    noxilStateDatabaseCache.getKnownNoxilStateDatabaseIdentity,
  );
}
