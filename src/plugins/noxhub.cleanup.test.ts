import path from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { noxHubVersionMetadata } from "./noxhub.test-fixtures.js";
import {
  noxHubPackageDetail,
  createNoxHubArchiveFactory,
  createLoggerSpies,
  DEMO_PLUGIN_ARCHIVE_ENTRIES,
} from "./noxhub.test-support.js";

const mocks = vi.hoisted(() => ({
  detail: vi.fn(),
  artifact: vi.fn(),
  download: vi.fn(),
}));
vi.mock("../infra/noxhub-packages.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../infra/noxhub-packages.js")>()),
  fetchNoxHubPackageDetail: mocks.detail,
  fetchNoxHubPackageArtifact: mocks.artifact,
}));
vi.mock("../infra/noxhub-artifacts.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../infra/noxhub-artifacts.js")>()),
  downloadNoxHubPackageArchive: mocks.download,
}));

const homes = useAutoCleanupTempDirTracker(afterAll);
const home = homes.make("noxil-noxhub-cleanup-home-");
const createArchive = createNoxHubArchiveFactory(afterEach);
let installPluginFromNoxHub: typeof import("./noxhub.js").installPluginFromNoxHub;
beforeAll(async () => {
  for (const [key, value] of Object.entries({
    HOME: home,
    NOXIL_HOME: path.join(home, ".noxil"),
    NOXIL_STATE_DIR: path.join(home, "state"),
    NOXIL_CONFIG_PATH: path.join(home, "config.json"),
    XDG_CONFIG_HOME: path.join(home, "config"),
    XDG_DATA_HOME: path.join(home, "data"),
    XDG_CACHE_HOME: path.join(home, "cache"),
    XDG_STATE_HOME: path.join(home, "xdg-state"),
  })) {
    vi.stubEnv(key, value);
  }
  ({ installPluginFromNoxHub } = await import("./noxhub.js"));
});
afterEach(() => vi.resetAllMocks());
afterAll(() => vi.unstubAllEnvs());

it.each([true, false])(
  "warns about temporary archive cleanup failure without replacing install success %s",
  async (success) => {
    const archive = await createArchive(DEMO_PLUGIN_ARCHIVE_ENTRIES);
    const cleanup = vi.fn().mockRejectedValue(new Error("fixture archive cleanup failed"));
    const logger = createLoggerSpies();
    mocks.detail.mockResolvedValueOnce(noxHubPackageDetail({ latestVersion: "2026.3.22" }));
    mocks.artifact.mockResolvedValueOnce(noxHubVersionMetadata({ sha256hash: archive.integrity }));
    mocks.download.mockResolvedValueOnce({ ...archive, cleanup });

    const result = await installPluginFromNoxHub({
      spec: "noxhub:demo@2026.3.22",
      logger,
      dryRun: true,
      extensionsDir: path.join(path.dirname(archive.archivePath), "extensions"),
      expectedPluginId: success ? "demo" : "other",
      env: { NOXIL_COMPATIBILITY_HOST_VERSION: "2026.3.22" },
    });
    expect(result).toMatchObject(
      success
        ? { ok: true, pluginId: "demo", version: "2026.3.22" }
        : { ok: false, code: "plugin_id_mismatch" },
    );
    expect(cleanup).toHaveBeenCalledOnce();
    expect(logger.warn).toHaveBeenCalledWith(
      "Failed to remove temporary NoxHub archive: fixture archive cleanup failed",
    );
  },
);
