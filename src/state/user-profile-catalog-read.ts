import { getNoxilDatabaseMaintenanceScope } from "./noxil-state-db-async-lifecycle.js";
import {
  executeExistingNoxilStateRead,
  getActiveNoxilStateDatabaseReadSnapshot,
} from "./noxil-state-db-readonly.js";
import { getExistingNoxilStateSchemaPath } from "./noxil-state-db-schema-policy.js";
import type { NoxilStateDatabaseOptions } from "./noxil-state-db.js";

const pendingReads = new Map<
  string,
  ReturnType<typeof executeExistingNoxilStateRead<{ type: "userProfiles.catalog" }>>
>();

/** Share only hydration; catalog consumers keep independent admission, authority, and leases. */
export function readUserProfileCatalogSnapshot(
  options: NoxilStateDatabaseOptions,
  revision: { identityKey: string; profileRevision: number; bindingRevision: number },
) {
  const key =
    options.env ||
    options.database ||
    getNoxilDatabaseMaintenanceScope() ||
    getExistingNoxilStateSchemaPath() ||
    getActiveNoxilStateDatabaseReadSnapshot(options)
      ? undefined
      : JSON.stringify([revision.identityKey, revision.profileRevision, revision.bindingRevision]);
  let pending = key && pendingReads.get(key);
  if (!pending) {
    pending = executeExistingNoxilStateRead(
      options,
      { type: "userProfiles.catalog" },
      { current: true },
    ).finally(() => {
      if (key) {
        pendingReads.delete(key);
      }
    });
    if (key) {
      pendingReads.set(key, pending);
    }
  }
  return pending;
}
