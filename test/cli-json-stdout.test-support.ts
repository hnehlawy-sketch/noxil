import { spawnSync } from "node:child_process";
import path from "node:path";
import { resolveNodeCompilerArgs } from "../scripts/lib/vitest-node-args.mts";

export function runBuiltCli(
  tempHome: string,
  args: string[],
  envOverrides: NodeJS.ProcessEnv = {},
  options: { inheritEnvironment?: boolean; execArgv?: string[] } = {},
) {
  const env: NodeJS.ProcessEnv = {
    ...(options.inheritEnvironment === false ? { PATH: process.env.PATH } : process.env),
    HOME: tempHome,
    USERPROFILE: tempHome,
    NOXIL_TEST_FAST: "1",
  };
  delete env.NOXIL_HOME;
  delete env.NOXIL_STATE_DIR;
  delete env.NOXIL_CONFIG_PATH;
  delete env.VITEST;
  Object.assign(env, envOverrides);

  const entry = path.resolve(process.cwd(), "noxil.mjs");
  // Without the runner's V8 policy, process.exit can deadlock joining a background
  // compiler that waits for main-thread GC; spawnSync then reports status null.
  const nodeArgs = process.versions.bun ? [] : resolveNodeCompilerArgs(env);
  return spawnSync(process.execPath, [...nodeArgs, ...(options.execArgv ?? []), entry, ...args], {
    cwd: process.cwd(),
    env,
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
    timeout: 60_000,
  });
}
