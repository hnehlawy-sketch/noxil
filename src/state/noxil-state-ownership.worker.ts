import { routeLogsToStderr } from "../logging/console.js";
import type { NoxilStateOwnershipWorkerReply } from "./noxil-state-ownership-worker.js";
import {
  inspectNoxilStateOwnershipInProcess,
  type NoxilExternalStateOwnership,
} from "./noxil-state-ownership.js";
import { encodeNoxilStateWorkerError } from "./noxil-state-worker-error.js";

function inspect(databasePath: string | undefined): NoxilStateOwnershipWorkerReply {
  try {
    if (!databasePath) {
      throw new Error("Shared-state ownership worker requires a database path");
    }
    const ownership: NoxilExternalStateOwnership | null =
      inspectNoxilStateOwnershipInProcess(databasePath);
    return { ok: true, ownershipJson: JSON.stringify(ownership) };
  } catch (error) {
    const workerError = encodeNoxilStateWorkerError(error, { includeOrdinary: true });
    if (!workerError) {
      throw error;
    }
    return { ok: false, workerError };
  }
}

// Stdout carries only the JSON reply; raised console levels must not prefix it.
routeLogsToStderr();
process.stdout.write(JSON.stringify(inspect(process.argv[2])));
