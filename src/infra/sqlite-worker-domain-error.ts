import {
  encodeNoxilStateWorkerError,
  type NoxilStateWorkerErrorPayload,
} from "../state/noxil-state-worker-error.js";
import type { EngineConnection } from "./sql-connection.js";
import { assertTransactionUsable } from "./sqlite-transaction.js";

/** Keep unsettled native failures with the broker; only settled errors become domain refusals. */
export function encodeSqliteWorkerDomainError(
  database: EngineConnection,
  error: unknown,
): NoxilStateWorkerErrorPayload {
  assertTransactionUsable(database);
  if (!database.isOpen || database.isTransaction) {
    throw error;
  }
  const failure = encodeNoxilStateWorkerError(error, { includeOrdinary: true });
  if (!failure) {
    throw error;
  }
  return failure;
}
