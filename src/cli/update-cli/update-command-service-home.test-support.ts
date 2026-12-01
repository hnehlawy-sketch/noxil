import fs from "node:fs/promises";
import path from "node:path";
import { expect, vi } from "vitest";
import * as noxilTmp from "../../infra/tmp-noxil-dir.js";
import { resolveManagedUpdateLeaseDatabasePath } from "../../infra/update-managed-service-handoff-lease.js";
import { withTestDir } from "../../test-helpers/temp-dir.js";
import { withEnvAsync } from "../../test-utils/env.js";

export async function withServiceHome(run: (home: string) => Promise<void>): Promise<void> {
  await withTestDir({ prefix: "noxil-update-service-" }, async (home) => {
    const temporary = vi.spyOn(noxilTmp, "resolvePreferredNoxilTmpDir").mockReturnValue(home);
    try {
      const databasePath = resolveManagedUpdateLeaseDatabasePath();
      expect(databasePath).toBe(path.join(home, "managed-update-handoffs.sqlite"));
      expect(await fs.realpath(path.dirname(databasePath))).toBe(home);
      await withEnvAsync(
        {
          HOME: home,
          USERPROFILE: home,
          APPDATA: path.join(home, "AppData"),
          NOXIL_GATEWAY_PORT: undefined,
          NOXIL_HOME: undefined,
          NOXIL_STATE_DIR: undefined,
          NOXIL_CONFIG_PATH: undefined,
          NOXIL_PROFILE: undefined,
          NOXIL_SUPERVISOR_MODE: undefined,
          NOXIL_SERVICE_MARKER: undefined,
          NOXIL_SERVICE_KIND: undefined,
        },
        () => run(home),
      );
    } finally {
      temporary.mockRestore();
    }
  });
}
