import type { EngineConnection } from "../infra/sql-connection.js";
import { extractSqliteTableSchema } from "../infra/sqlite-schema-sql.js";
import type { NoxilStateDatabaseOptions } from "./noxil-state-db-contract.js";
import { runExistingNoxilStateWriteTransaction } from "./noxil-state-db-existing-write.js";
import type { NoxilStateLeaseContext } from "./noxil-state-lease-context.js";
import { getNoxilDatabaseMaintenanceScope } from "./noxil-state-maintenance-context.js";
import { NOXIL_STATE_SCHEMA_SQL } from "./noxil-state-schema.js";

const existingAgentLeaseSchema = ["schema_meta", "state_leases", "agent_database_leases"]
  .map((table) =>
    extractSqliteTableSchema(NOXIL_STATE_SCHEMA_SQL, table, {
      endMarker: ") STRICT;",
      errorMessage: "Existing agent lease schema is unavailable.",
    }),
  )
  .join("\n");

export function withExistingAgentLeaseWrite<T>(
  maintenance: NoxilStateLeaseContext,
  options: NoxilStateDatabaseOptions,
  operation: (db: EngineConnection) => T,
): T {
  return runExistingNoxilStateWriteTransaction(
    ({ db }) => {
      maintenance.assertOwnedInTransaction(db);
      const result = operation(db);
      maintenance.assertOwnedInTransaction(db);
      return result;
    },
    options,
    {
      operationLabel: "agent.database.maintenance.admission",
      schemaSql: existingAgentLeaseSchema,
      integrityCheck: getNoxilDatabaseMaintenanceScope()?.sqliteIntegrityCheck,
      // Maintenance must drain published lease schemas before first-use provenance is added.
      schemaCompatibility: { allowedMissingColumns: ["agent_database_leases.provenance"] },
    },
  );
}
