import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { withNoxilAgentDatabaseReadOnly } from "./noxil-agent-db-readonly.js";
import {
  isIncognitoNoxilAgentSqlitePath,
  openNoxilAgentDatabase,
  resolveIncognitoNoxilAgentSqlitePath,
  withNoxilAgentDatabaseAsync,
} from "./noxil-agent-db.js";

const tempDirs = useAutoCleanupTempDirTracker(afterEach);

describe("incognito sentinel database refusal", () => {
  it.runIf(process.platform === "win32")(
    "matches mixed separators on drive and UNC roots without folding filename case",
    () => {
      for (const stateDir of ["C:\\incognito-state", "\\\\server\\share\\incognito-state"]) {
        const options = { agentId: "worker", env: { NOXIL_STATE_DIR: stateDir } };
        const sentinel = resolveIncognitoNoxilAgentSqlitePath(options);
        expect(isIncognitoNoxilAgentSqlitePath(sentinel.replaceAll("\\", "/"), options)).toBe(
          true,
        );
        expect(
          isIncognitoNoxilAgentSqlitePath(
            path.join(path.dirname(sentinel), path.basename(sentinel).toUpperCase()),
            options,
          ),
        ).toBe(false);
      }
    },
  );

  it("matches only the normalized sentinel for the current owner and state root", () => {
    const env = { NOXIL_STATE_DIR: path.join(os.tmpdir(), "incognito-path-root") };
    const options = { agentId: "worker", env };
    const sentinel = resolveIncognitoNoxilAgentSqlitePath(options);
    const basename = path.basename(sentinel);
    for (const pathname of [
      sentinel,
      path.relative(process.cwd(), sentinel),
      `${sentinel}${path.sep}`,
      `${sentinel}${path.sep}.`,
      `${sentinel}${path.sep}..${path.sep}${basename}`,
    ]) {
      expect(isIncognitoNoxilAgentSqlitePath(pathname, options), pathname).toBe(true);
    }
    for (const pathname of [
      path.join(path.dirname(sentinel), "noxil-agent.sqlite"),
      path.join(env.NOXIL_STATE_DIR, basename),
      `${sentinel}-wal`,
      `${sentinel} `,
      path.join(path.dirname(sentinel), basename.toUpperCase()),
    ]) {
      expect(isIncognitoNoxilAgentSqlitePath(pathname, options), pathname).toBe(false);
    }
    expect(isIncognitoNoxilAgentSqlitePath(sentinel, { ...options, agentId: "other" })).toBe(
      false,
    );
    env.NOXIL_STATE_DIR = path.join(env.NOXIL_STATE_DIR, "changed");
    expect(isIncognitoNoxilAgentSqlitePath(sentinel, options)).toBe(false);
    expect(
      isIncognitoNoxilAgentSqlitePath(resolveIncognitoNoxilAgentSqlitePath(options), options),
    ).toBe(true);
  });

  it.each([false, true])(
    "refuses SQLite opens without altering the sentinel (exists=%s)",
    async (exists) => {
      const stateDir = tempDirs.make("noxil-incognito-refusal-");
      const env = { NOXIL_STATE_DIR: stateDir };
      const sentinel = resolveIncognitoNoxilAgentSqlitePath({ agentId: "main", env });
      const options = { agentId: "main", env, path: sentinel };
      if (exists) {
        fs.mkdirSync(path.dirname(sentinel), { recursive: true });
        fs.writeFileSync(sentinel, "operator data", "utf8");
      }
      const run = vi.fn();
      expect(() => openNoxilAgentDatabase(options)).toThrow("memory session actor");
      await expect(withNoxilAgentDatabaseAsync(options, run)).rejects.toThrow(
        "memory session actor",
      );
      expect(withNoxilAgentDatabaseReadOnly(run, options)).toEqual({
        found: false,
        reason: "database-missing",
      });
      expect(run).not.toHaveBeenCalled();
      if (exists) {
        expect(fs.readFileSync(sentinel, "utf8")).toBe("operator data");
        expect(fs.readdirSync(path.dirname(sentinel))).toEqual([path.basename(sentinel)]);
      } else {
        expect(fs.readdirSync(stateDir)).toEqual([]);
      }
    },
  );
});
