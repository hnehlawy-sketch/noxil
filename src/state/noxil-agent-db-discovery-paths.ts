import path from "node:path";
import {
  resolveIncognitoNoxilAgentSqlitePath,
  resolveNoxilAgentSqlitePath,
} from "./noxil-agent-db.paths.js";

/** Recovery also inventories disk collisions at the reserved incognito filename. */
export function resolveNoxilAgentDatabaseDiscoveryPaths(params: {
  agentDir: string;
  agentId: string;
  env: NodeJS.ProcessEnv;
}): string[] {
  return [
    resolveNoxilAgentSqlitePath(params),
    resolveIncognitoNoxilAgentSqlitePath(params),
  ].map((pathname) => path.join(params.agentDir, path.basename(pathname)));
}
