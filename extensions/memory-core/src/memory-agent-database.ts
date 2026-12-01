import { resolveNoxilAgentSqlitePath } from "noxil/plugin-sdk/sqlite-runtime";
import { resolveStateDir } from "noxil/plugin-sdk/state-paths";

export function captureMemoryAgentDatabaseOptions(agentId: string) {
  const env = { ...process.env, NOXIL_STATE_DIR: resolveStateDir() };
  return { agentId, env, path: resolveNoxilAgentSqlitePath({ agentId, env }) };
}

export function captureMemoryAgentReadTarget(
  options: Parameters<typeof resolveNoxilAgentSqlitePath>[0],
) {
  return {
    agentId: options.agentId,
    databasePath: resolveNoxilAgentSqlitePath(options),
    stateDir: resolveStateDir(options.env),
  };
}
