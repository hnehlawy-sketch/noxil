import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";

const resolvePreferredNoxilTmpDirMock = vi.hoisted(() => vi.fn());

vi.mock("./tmp-noxil-dir.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./tmp-noxil-dir.js")>();
  return {
    ...actual,
    resolvePreferredNoxilTmpDir: resolvePreferredNoxilTmpDirMock,
  };
});

import { withInstallWorkspace } from "./install-source-utils.js";

describe("withInstallWorkspace private root", () => {
  const tempDirs = useAutoCleanupTempDirTracker(afterEach);

  it.runIf(process.platform !== "win32").each(["missing", "writable"] as const)(
    "preserves parent temp root permissions when securing a %s Noxil temp root",
    async (state) => {
      const mockParentRoot = tempDirs.make("noxil-chmod-test-");
      const mockNoxilDir = path.join(mockParentRoot, "noxil");

      if (state === "writable") {
        await fs.mkdir(mockNoxilDir);
        await fs.chmod(mockNoxilDir, 0o777);
      }
      await fs.chmod(mockParentRoot, 0o1777);
      const canonicalNoxilDir = path.join(await fs.realpath(mockParentRoot), "noxil");

      const { resolvePreferredNoxilTmpDir } =
        await vi.importActual<typeof import("./tmp-noxil-dir.js")>("./tmp-noxil-dir.js");
      resolvePreferredNoxilTmpDirMock.mockImplementation(() =>
        resolvePreferredNoxilTmpDir({
          preferredDir: mockNoxilDir,
          tmpdir: () => mockParentRoot,
          warn: vi.fn(),
        }),
      );

      let observedDir = "";
      const value = await withInstallWorkspace("noxil-test-", async (tmpDir) => {
        observedDir = tmpDir;
        expect(path.dirname(tmpDir)).toBe(canonicalNoxilDir);
        expect((await fs.stat(mockNoxilDir)).mode & 0o7777).toBe(0o700);
        expect((await fs.stat(tmpDir)).mode & 0o7777).toBe(0o700);
        await fs.writeFile(path.join(tmpDir, "marker.txt"), "ok");
        return "done";
      });

      expect(value).toBe("done");

      await expect(
        fs.stat(observedDir).then(
          () => true,
          () => false,
        ),
      ).resolves.toBe(false);

      const privateRootStat = await fs.stat(mockNoxilDir);
      expect(privateRootStat.mode & 0o7777).toBe(0o700);

      const parentStat = await fs.stat(mockParentRoot);
      expect(parentStat.mode & 0o7777).toBe(0o1777);
    },
  );
});
