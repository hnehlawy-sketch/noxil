import { flushCompileCache } from "node:module";
import { fileURLToPath } from "node:url";
import { resolveNoxilCliRespawn } from "./cli-invocation.mjs";
import {
  enableNoxilCompileCache,
  resolveNoxilCompileCacheDirectory,
  resolveNoxilCompileCacheRespawnEnv,
} from "./node-compile-cache.mjs";

const directory = resolveNoxilCompileCacheDirectory({
  installRoot: fileURLToPath(new URL(".", import.meta.url)),
  prewarm: true,
});
const respawnEnv = resolveNoxilCompileCacheRespawnEnv({ directory });
if (respawnEnv) {
  const { runRespawnedChild } = await import("./node-runtime-recovery.mjs");
  await runRespawnedChild(
    resolveNoxilCliRespawn({
      entryPath: fileURLToPath(import.meta.url),
      execArgv: [],
      args: [],
      env: respawnEnv,
    }),
  );
} else if (directory) {
  enableNoxilCompileCache({ directory });
  // Import only: do not start a Gateway or read its configuration/state.
  await import("./dist/gateway-prewarm.js");
  flushCompileCache();
}
