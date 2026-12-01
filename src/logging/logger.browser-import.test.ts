// Logger browser import tests cover safe import behavior in browser-like runtimes.
import { importFreshModule } from "noxil/plugin-sdk/test-fixtures";
import { afterEach, describe, expect, it, vi } from "vitest";

type LoggerModule = typeof import("./logger.js");

const originalGetBuiltinModule = (
  process as NodeJS.Process & { getBuiltinModule?: (id: string) => unknown }
).getBuiltinModule;

async function importLoggerWithMockedTempResolver(params?: {
  nodeFsAvailable?: boolean;
  resolvePreferredNoxilTmpDir?: ReturnType<typeof vi.fn>;
}): Promise<{
  module: LoggerModule;
  resolvePreferredNoxilTmpDir: ReturnType<typeof vi.fn>;
}> {
  vi.resetModules();
  const resolvePreferredNoxilTmpDir =
    params?.resolvePreferredNoxilTmpDir ??
    vi.fn(() => {
      throw new Error("resolvePreferredNoxilTmpDir should not run during browser-safe import");
    });

  vi.doMock("../infra/tmp-noxil-dir.js", async () => {
    const actual = await vi.importActual<typeof import("../infra/tmp-noxil-dir.js")>(
      "../infra/tmp-noxil-dir.js",
    );
    return {
      ...actual,
      resolvePreferredNoxilTmpDir,
    };
  });

  Object.defineProperty(process, "getBuiltinModule", {
    configurable: true,
    value: params?.nodeFsAvailable ? (id: string) => (id === "fs" ? {} : undefined) : undefined,
  });

  const module = await importFreshModule<LoggerModule>(
    import.meta.url,
    `./logger.js?scope=${params?.nodeFsAvailable ? "node-safe" : "browser-safe"}`,
  );
  return { module, resolvePreferredNoxilTmpDir };
}

describe("logging/logger import", () => {
  afterEach(() => {
    vi.doUnmock("../infra/tmp-noxil-dir.js");
    Object.defineProperty(process, "getBuiltinModule", {
      configurable: true,
      value: originalGetBuiltinModule,
    });
  });

  it("does not qualify a file when constructing a silent logger", async () => {
    const resolvePreferredNoxilTmpDir = vi.fn(() => {
      throw new Error("unexpected temp resolution");
    });
    const { module } = await importLoggerWithMockedTempResolver({
      nodeFsAvailable: true,
      resolvePreferredNoxilTmpDir,
    });

    expect(resolvePreferredNoxilTmpDir).not.toHaveBeenCalled();

    module.applyLoggingConfig(undefined);
    try {
      expect(module.getLogger().info("silent log")).toBeUndefined();
      expect(resolvePreferredNoxilTmpDir).not.toHaveBeenCalled();
    } finally {
      module.resetLogger();
    }
  });

  it("disables file logging when imported in a browser-like environment", async () => {
    const { module, resolvePreferredNoxilTmpDir } = await importLoggerWithMockedTempResolver();

    expect(await module.getResolvedLoggerSettings()).toStrictEqual({
      level: "silent",
      file: "/tmp/noxil/noxil.log",
      maxFileBytes: 100 * 1024 * 1024,
    });
    expect(module.isFileLogLevelEnabled("info")).toBe(false);
    expect(module.getLogger().info("browser-safe")).toBeUndefined();
    expect(resolvePreferredNoxilTmpDir).not.toHaveBeenCalled();
  });
});
