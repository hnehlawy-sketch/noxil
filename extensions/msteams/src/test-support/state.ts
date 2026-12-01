import { resetPluginStateStoreForTests } from "noxil/plugin-sdk/plugin-state-test-runtime";
import { closeNoxilStateDatabaseAsync } from "noxil/plugin-sdk/sqlite-runtime-testing";
import { useAutoCleanupTempDirTracker } from "noxil/plugin-sdk/test-env";
import { afterAll } from "vitest";

export function useMSTeamsStateTempDirs() {
  return useAutoCleanupTempDirTracker((cleanup) =>
    afterAll(async () => {
      await closeNoxilStateDatabaseAsync();
      resetPluginStateStoreForTests();
      cleanup();
    }),
  );
}
