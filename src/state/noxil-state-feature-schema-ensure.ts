import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import type { EngineConnection } from "../infra/sql-connection.js";
import { createSqliteSchemaEnsurer } from "../infra/sqlite-schema-ensure.js";
import { ensureStatePostgresFragment } from "./noxil-state-db-engine.js";
import {
  openNoxilStateDatabase,
  runNoxilStateWriteTransaction,
  type NoxilStateDatabaseOptions,
} from "./noxil-state-db.js";
import { getNoxilStateFeatureSchemaSql } from "./noxil-state-feature-schema.js";
import { withPostgresSchemaAdmissionRetry } from "./noxil-state-postgres-admission.js";

/** Prepare canonical DDL without opening a database; admission owns schema presence. */
export function createNoxilStateSchemaEnsurer(params: {
  table: string;
  additionalTables?: readonly string[];
  indexes?: readonly string[];
  endMarker?: string;
  operationLabel: string;
}): (options?: NoxilStateDatabaseOptions) => void {
  const schema = getNoxilStateFeatureSchemaSql(params.table, {
    endMarker: params.endMarker ?? "\n) STRICT;\n",
    errorMessage: `Canonical state schema markers are missing for ${params.table}`,
  });
  const ensure = createSqliteSchemaEnsurer(() => schema, {
    tables: [params.table, ...(params.additionalTables ?? [])],
    indexes: params.indexes,
  });
  return (options = {}) => {
    const { db } = openNoxilStateDatabase(options);
    const runWrite = (install: (database: EngineConnection) => void) =>
      runNoxilStateWriteTransaction(
        ({ db: txDb }) => {
          if (isPostgresSqlConnection(txDb)) {
            ensureStatePostgresFragment(txDb, params.table);
          } else {
            install(txDb);
          }
        },
        options,
        { operationLabel: params.operationLabel },
      );
    if (isPostgresSqlConnection(db)) {
      // This transaction owns only schema installation, so rollback makes replay safe.
      withPostgresSchemaAdmissionRetry(db, () => runWrite(ensure));
    } else {
      ensure(db, runWrite);
    }
  };
}
