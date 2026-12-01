import { once } from "node:events";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import {
  StateDatabaseAdmissionPendingError,
  StateDatabaseOfflineMaintenanceError,
} from "../infra/gateway-state-owner-errors.js";
import { isStateDatabaseMaintenanceContention } from "../infra/gateway-state-owner-record.js";
import { resolveRuntimeWorkerUrl } from "../infra/runtime-worker-url.js";
import { captureRetainedNativeWorkerSource } from "../infra/worker-native-lifecycle.js";
import { closeNoxilStateDatabaseAsync } from "./noxil-state-db-cache.js";
import { openNoxilStateDatabase } from "./noxil-state-db.js";
import { captureNoxilStateReadSource } from "./noxil-state-read-worker.js";
import { captureNoxilStateWorkerContext } from "./noxil-state-worker-context.js";

const directories = useAutoCleanupTempDirTracker((cleanup) =>
  afterEach(async () => {
    await closeNoxilStateDatabaseAsync();
    cleanup();
  }),
);

it.each([
  ["schema", StateDatabaseAdmissionPendingError],
  ["offline", StateDatabaseOfflineMaintenanceError],
] as const)(
  "preserves %s maintenance contention from the real read worker",
  async (kind, ErrorType) => {
    const root = directories.make("state-read-maintenance-");
    const databasePath = path.join(root, "state", "noxil.sqlite");
    const options = { path: databasePath, env: { ...process.env, NOXIL_STATE_DIR: root } };
    openNoxilStateDatabase(options);
    await closeNoxilStateDatabaseAsync();
    const context = captureNoxilStateWorkerContext(options);
    const source = captureRetainedNativeWorkerSource({ runtimeGeneration: undefined });
    const owner = await source.captureIndependentResource(
      resolveRuntimeWorkerUrl({
        currentModuleUrl: import.meta.url,
        sourceWorkerName: "noxil-state-read-maintenance.test-support",
        distWorkerPath: "state/noxil-state-read-maintenance.test-support.js",
      }),
      { databasePath, kind },
    );
    const transport = captureNoxilStateReadSource().createTransport({ type: "nodeHost.config" });
    try {
      const holder = once(owner.port, "message");
      owner.port.postMessage("pid", []);
      expect((await holder)[0]).not.toBe(process.pid);
      const outcome = await transport.startRead(
        { context, location: databasePath, checkFreshAdmission: false },
        { signal: new AbortController().signal, assertCurrent: context.admission.assertCurrent },
      );
      expect(outcome).toHaveProperty("error");
      if (!("error" in outcome)) {
        throw new Error("Expected the foreign maintenance owner to refuse the worker read");
      }
      expect(outcome.error).toBeInstanceOf(ErrorType);
      expect(outcome.error).toMatchObject({ databasePath });
      expect(isStateDatabaseMaintenanceContention(outcome.error)).toBe(true);
    } finally {
      await owner.close();
      await transport.startClose();
    }
  },
);
