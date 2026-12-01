import type { NoxilDatabaseMaintenanceScope } from "../state/noxil-state-db-async-lifecycle.js";
import {
  joinNoxilStateDatabaseBorrowers,
  releaseNoxilStateDatabaseCustody,
} from "../state/noxil-state-db-cache.js";
import type { GatewayLockRole } from "./gateway-lock-payload.js";
import type { GatewayOwnerLease } from "./gateway-owner-lease.js";

/** Keep physical custody until the final lease write and native consumers settle. */
export async function drainGatewayLockResources(
  lease: GatewayOwnerLease | undefined,
  maintenance: Pick<NoxilDatabaseMaintenanceScope, "close"> | undefined,
  role: GatewayLockRole,
): Promise<void> {
  await lease?.release();
  if (role === "gateway") {
    await joinNoxilStateDatabaseBorrowers();
  }
  await maintenance?.close();
  if (role === "gateway") {
    await releaseNoxilStateDatabaseCustody();
  }
}
