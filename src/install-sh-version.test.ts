// Tests install shell script version references stay aligned with package metadata.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cleanupTempDirs, makeTempDir } from "../test/helpers/temp-dir.js";

const tempRoots: string[] = [];
const installerPath = path.join(process.cwd(), "scripts", "install.sh");
// The stdin installer cannot re-exec before its invoking shell materializes the heredoc.
const installerBash = process.platform === "darwin" ? "/bin/bash" : "bash";
const installerSource = fs.readFileSync(installerPath, "utf-8");
const versionHelperStart = installerSource.indexOf("load_install_version_helpers() {");
const versionHelperEnd = installerSource.indexOf("\nis_gateway_daemon_loaded() {");

if (versionHelperStart < 0 || versionHelperEnd < 0) {
  throw new Error("install.sh version helper block not found");
}

const versionHelperSource = installerSource.slice(versionHelperStart, versionHelperEnd);

function resolveInstallerVersionCases(params: { stdinCwd: string }): string[] {
  const output = execFileSync(
    installerBash,
    [
      "-c",
      `${versionHelperSource}
fake_noxil_decorated() { printf '%s\\n' 'Noxil 2026.3.10 (abcdef0)'; }
fake_noxil_raw() { printf '%s\\n' "Noxil dev's build"; }
NOXIL_BIN=fake_noxil_decorated resolve_noxil_version
NOXIL_BIN=fake_noxil_raw resolve_noxil_version
(
  cd "$1"
  source /dev/stdin <<'NOXIL_STDIN_INSTALLER'
${versionHelperSource}
fake_noxil_stdin() { printf '%s\\n' 'Noxil 2026.3.10 (abcdef0)'; }
NOXIL_BIN=fake_noxil_stdin
resolve_noxil_version
NOXIL_STDIN_INSTALLER
)`,
      "noxil-version-test",
      params.stdinCwd,
    ],
    {
      cwd: process.cwd(),
      encoding: "utf-8",
      env: {
        ...process.env,
        NOXIL_INSTALL_SH_NO_RUN: "1",
      },
    },
  );
  return output.trimEnd().split("\n");
}

describe("install.sh version resolution", () => {
  afterEach(() => {
    cleanupTempDirs(tempRoots);
  });

  it.runIf(process.platform !== "win32")(
    "parses CLI versions and keeps stdin helpers isolated from cwd",
    () => {
      const hostileCwd = makeTempDir(tempRoots, "noxil-install-stdin-");
      const hostileHelper = path.join(
        hostileCwd,
        "docker",
        "install-sh-common",
        "version-parse.sh",
      );
      fs.mkdirSync(path.dirname(hostileHelper), { recursive: true });
      fs.writeFileSync(
        hostileHelper,
        `#!/usr/bin/env bash
extract_noxil_semver() {
  printf '%s' 'poisoned'
}
`,
        "utf-8",
      );

      expect(
        resolveInstallerVersionCases({
          stdinCwd: hostileCwd,
        }),
      ).toEqual(["2026.3.10", "Noxil dev's build", "2026.3.10"]);
    },
  );
});
