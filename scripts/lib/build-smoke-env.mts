import path from "node:path";

/** Keep built runtime imports and their children away from operator state. */
export function createBuildSmokeEnv(home: string, env: NodeJS.ProcessEnv = process.env) {
  const stateDir = path.join(home, ".noxil");
  return {
    ...env,
    HOME: home,
    USERPROFILE: home,
    NOXIL_HOME: home,
    NOXIL_STATE_DIR: stateDir,
    NOXIL_CONFIG_PATH: path.join(stateDir, "noxil.json"),
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    XDG_RUNTIME_DIR: path.join(home, ".run"),
  };
}
