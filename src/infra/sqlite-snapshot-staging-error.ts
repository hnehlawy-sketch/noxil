import {
  hydrateNoxilStateWorkerError,
  retainNoxilStateWorkerErrorPayload,
  type NoxilStateWorkerErrorPayload,
} from "../state/noxil-state-worker-error.js";
import { SqliteSnapshotDirectoryBusyError } from "./sqlite-lifecycle-errors.js";

export function decodeSqliteSnapshotStagingError(
  payload: NoxilStateWorkerErrorPayload | undefined,
): Error {
  const remote = new Error("SQLite snapshot staging failed");
  // SAFETY: The bundled staging worker encodes this private native-resource failure.
  retainNoxilStateWorkerErrorPayload(remote, payload as NoxilStateWorkerErrorPayload);
  const error = hydrateNoxilStateWorkerError(remote, { includeOrdinary: true });
  return error.name === "SqliteSnapshotDirectoryBusyError"
    ? new SqliteSnapshotDirectoryBusyError(error.message, { cause: error.cause })
    : error;
}
