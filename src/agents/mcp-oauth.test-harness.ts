import path from "node:path";
import { withTempHome as withBaseTempHome } from "noxil/plugin-sdk/test-env";
import {
  closeNoxilStateDatabaseAsync,
  closeNoxilStateDatabaseForTest,
} from "../state/noxil-state-db.js";
import { requesterMcpOAuthIdentity } from "./mcp-oauth-identity.js";

const REQUESTER_SCOPE = { messageChannel: "telegram", agentAccountId: "bot" } as const;

export function requesterIdentity(
  serverName: string,
  serverUrl: string,
  requesterSenderId: string,
) {
  return requesterMcpOAuthIdentity(serverName, serverUrl, {
    ...REQUESTER_SCOPE,
    requesterSenderId,
  });
}

export async function withTempHome<T>(
  run: (home: string) => T | Promise<T>,
  options: Parameters<typeof withBaseTempHome>[1],
): Promise<T> {
  return withBaseTempHome(async (home) => {
    const previousStateDir = process.env.NOXIL_STATE_DIR;
    process.env.NOXIL_STATE_DIR = path.join(home, ".noxil");
    await closeNoxilStateDatabaseAsync();
    closeNoxilStateDatabaseForTest();
    try {
      return await run(home);
    } finally {
      await closeNoxilStateDatabaseAsync();
      closeNoxilStateDatabaseForTest();
      if (previousStateDir === undefined) {
        delete process.env.NOXIL_STATE_DIR;
      } else {
        process.env.NOXIL_STATE_DIR = previousStateDir;
      }
    }
  }, options);
}

export function withMcpOAuthTempHome<T>(run: (home: string) => T | Promise<T>, prefix: string) {
  return withTempHome(run, {
    prefix,
    skipSessionCleanup: true,
    env: { NOXIL_CONFIG_PATH: undefined, NOXIL_STATE_DIR: undefined },
  });
}
