import { existsSync } from "node:fs";
import {
  withStateDatabaseSchemaMaintenance,
  withStateDatabaseSchemaMaintenanceAsync,
} from "../infra/state-database-maintenance.js";
import { noxilStateDatabaseCache } from "./noxil-state-db-cache.js";
import type { NoxilStateDatabaseOptions } from "./noxil-state-db-contract.js";
import { repairStateSchema, repairStateSchemaAsync } from "./noxil-state-db-repair.js";
import { assertNoxilStateSchemaRepairAllowed } from "./noxil-state-db-schema-policy.js";
import { resolveDatabasePath } from "./noxil-state-db.paths.js";

type DoctorRepairScope = "doctor" | "indexes" | "readability" | "version";
type DoctorRepairOptions = NoxilStateDatabaseOptions & { integrityCheck?: "quick" | "full" };

function resolveDoctorRepairTarget(options: DoctorRepairOptions, scope: DoctorRepairScope) {
  const env = options.env ?? process.env;
  const pathname = resolveDatabasePath(options);
  assertNoxilStateSchemaRepairAllowed(pathname);
  if (!existsSync(pathname)) {
    return undefined;
  }
  if (scope === "readability") {
    // A writer close may checkpoint WAL and invalidate a recorded corruption refusal.
    noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(pathname, env);
  }
  return { pathname, env };
}

export function repairDoctorStateSchema(options: DoctorRepairOptions, scope: DoctorRepairScope) {
  const target = resolveDoctorRepairTarget(options, scope);
  return target
    ? withStateDatabaseSchemaMaintenance({ databasePath: target.pathname }, () =>
        repairStateSchema(target.pathname, target.env, scope, options.integrityCheck),
      )
    : { changes: [], warnings: [] };
}

export async function repairDoctorStateSchemaAsync(
  options: DoctorRepairOptions,
  scope: DoctorRepairScope,
): Promise<{ changes: string[]; warnings: string[]; failure?: unknown }> {
  const target = resolveDoctorRepairTarget(options, scope);
  return target
    ? withStateDatabaseSchemaMaintenanceAsync({ databasePath: target.pathname }, () =>
        repairStateSchemaAsync(target.pathname, target.env, scope, options.integrityCheck),
      )
    : { changes: [], warnings: [] };
}
