import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import { withNoxilTestState } from "../test-utils/noxil-test-state.js";
import type {
  NoxilAgentDatabase,
  NoxilAgentDatabaseOptions,
} from "./noxil-agent-db-contract.js";
import {
  getNoxilAgentDatabaseValidation,
  invalidateNoxilAgentDatabaseValidation,
} from "./noxil-agent-db-validation-cache.js";
import {
  closeNoxilAgentDatabaseByPath,
  openNoxilAgentDatabase,
} from "./noxil-agent-db.js";

type NativeAgentDatabase = NoxilAgentDatabase & { db: DatabaseSync };

function assertNativeAgentDatabase(
  database: NoxilAgentDatabase,
): asserts database is NativeAgentDatabase {
  if (isPostgresSqlConnection(database.db)) {
    throw new Error("Native validation fixture requires SQLite");
  }
}

export async function withReceiptFixture(
  populated: boolean,
  run: (
    database: NativeAgentDatabase,
    options: NoxilAgentDatabaseOptions,
  ) => void | Promise<void>,
) {
  await withNoxilTestState({ scenario: "minimal" }, async ({ env }) => {
    const options = { agentId: "main", env };
    let database = openNoxilAgentDatabase(options);
    assertNativeAgentDatabase(database);
    if (populated) {
      database.db.exec(`INSERT INTO session_nodes
        (session_key, current_session_id, entry_json, updated_at)
        VALUES ('agent:main:existing', 'existing', '{"sessionId":"existing","updatedAt":1}', 1);
        UPDATE session_nodes SET entry_valid = 1;
        DELETE FROM session_canonical_validation_pending;`);
      invalidateNoxilAgentDatabaseValidation(database.path, "a maintenance write");
      closeNoxilAgentDatabaseByPath(database.path);
      database = openNoxilAgentDatabase(options);
      assertNativeAgentDatabase(database);
    }
    await run(database, options);
  });
}

export function independentWorkerReceipt(database: NoxilAgentDatabase) {
  const receipt = getNoxilAgentDatabaseValidation(database);
  if (!receipt) {
    throw new Error("Expected physical validation receipt");
  }
  // A native first opener can establish proof before the host has any receipt.
  return {
    ...receipt,
    receiptId: randomUUID(),
    valid: receipt.valid.slice(0),
    revokedBy: receipt.revokedBy.slice(0),
    canonicalReady: receipt.canonicalReady.slice(0),
  };
}
