import { serialize } from "node:v8";
import { zstdCompressSync } from "node:zlib";
import { toStringifiedError } from "@noxil/normalization-core/error-coercion";
import type { WorkerTaskHandler } from "@noxil/worker-runtime/worker";
import { getSqliteRuntimeCapabilities } from "../infra/bun-sqlite-library.js";
import {
  getDatabaseEngineSelection,
  withDatabaseEngineSelection,
} from "../infra/database-engine/context.js";
import { withStateDatabaseColdAdmission } from "../infra/gateway-state-owner.js";
import { bunSqliteNativeCleanupPending } from "../infra/node-sqlite.js";
import { isPostgresSqlConnection } from "../infra/sql-connection.js";
import { withSqliteReaderOwner } from "../infra/sqlite-reader-lifecycle.js";
import { runWithSqliteWorkerStateContext } from "../infra/sqlite-worker-state-context.js";
import { serveOwnedWorkerTasks } from "../infra/worker-task-server.js";
import { ownedWorkerBytes } from "../infra/worker-transfer-bytes.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { pluginMetadataReadOperations } from "../plugins/plugin-metadata-state.read.worker.js";
import { noxilStateDatabaseCache } from "./noxil-state-db-cache.js";
import { NOXIL_SQLITE_BUSY_TIMEOUT_MS } from "./noxil-state-db-contract.js";
import { openDoctorStateSchemaReadAdmission } from "./noxil-state-db-doctor-schema.js";
import {
  closeRetainedNoxilStateReadConnections,
  openNoxilStateReadConnection,
  readNoxilStateReadOnlyLocation,
  withNoxilStateReadOnlyLocation,
} from "./noxil-state-db-read-connection.js";
import { resolveQuarantineStorePath } from "./noxil-state-db.paths.js";
import { postgresStateReadSnapshot } from "./noxil-state-postgres-snapshot-context.js";
import { stateReadRegistry } from "./noxil-state-read-operation-registry.js";
import { prepareStateStream } from "./noxil-state-read-stream.js";
import type {
  NoxilStateReadReply,
  NoxilStateReadRequest,
  NoxilStateReadResult,
} from "./noxil-state-read.types.js";
import { encodeNoxilStateWorkerError } from "./noxil-state-worker-error.js";

const log = createSubsystemLogger("sqlite/transaction");

const read: WorkerTaskHandler<NoxilStateReadReply> = async function read(
  message,
  channel,
  control,
): Promise<NoxilStateReadReply> {
  // SAFETY: Only the typed state-read pool sends requests on this private worker port.
  const input = message as NoxilStateReadRequest;
  let sourceAdmitted: true | undefined;
  let nativeCleanupFailure: NoxilStateReadReply["nativeCleanupFailure"];
  try {
    const leaseReader =
      input.command.type === "gatewayOwnerLease.read"
        ? await import("../infra/gateway-owner-lease.worker.js")
        : undefined;
    const registryReader =
      input.command.type === "agentDatabaseRegistry.read"
        ? await import("./noxil-agent-db-registry.read.js")
        : undefined;
    const deletionSnapshotReader =
      input.command.type === "agentDatabaseDeletion.snapshot"
        ? await import("./agent-deletion-journal.snapshot.worker.js")
        : undefined;
    const manifestReader =
      input.command.type === "localWorkspace.manifest"
        ? await import("../gateway/worker-environments/local-workspace-manifest-scan.js")
        : undefined;
    const sessionListReader =
      input.command.type === "subagents.sessionList"
        ? await import("../agents/subagents/registry/subagent-registry.store.sqlite.js")
        : undefined;
    // Finish the selected owner's import before fresh admission, not during stream execution.
    const readStream =
      input.command.type === "subagents.restore" ||
      input.command.type === "meetingTranscripts.export"
        ? await prepareStateStream(input, input.command, channel, () => {
            sourceAdmitted = true;
          })
        : undefined;
    const dedicatedRead =
      readStream !== undefined ||
      input.command.type === "admit" ||
      input.command.type === "plugins.metadata.read" ||
      input.command.type === "gatewayOwnerLease.read" ||
      input.command.type === "localWorkspace.manifest" ||
      input.command.type === "agentDatabaseRegistry.read" ||
      input.command.type === "agentDatabaseDeletion.snapshot" ||
      input.command.type === "subagents.sessionList";
    const prepared = dedicatedRead ? undefined : stateReadRegistry.prepare(input.command.type);
    if (prepared) {
      return prepared.then(() => read(input, channel, control));
    }
    const handlers =
      dedicatedRead || stateReadRegistry.has(input.command)
        ? undefined
        : await import("./noxil-state-read-handlers.js");
    const metadataRead =
      input.command.type === "acpSessions.metadata"
        ? (
            await import("../acp/runtime/session-meta-read.worker.js")
          ).prepareAcpSessionMetadataRead(input.command)
        : undefined;
    const preparedRead = handlers
      ? await handlers.prepareNoxilStateRead(input, input.command, metadataRead)
      : undefined;
    const executeRead = async (): Promise<NoxilStateReadReply> => {
      const quarantineStorePath = resolveQuarantineStorePath(input.context.environment);
      if (input.checkFreshAdmission) {
        // A schema owner can arrive after host dispatch. Wait before entering the read,
        // never replay a domain operation or borrow an offline maintenance owner.
        withStateDatabaseColdAdmission(
          { databasePath: input.databasePath, busyTimeoutMs: NOXIL_SQLITE_BUSY_TIMEOUT_MS },
          () =>
            noxilStateDatabaseCache.assertNoxilStateDatabaseFreshOpenAllowedAtPath(
              input.databasePath,
              input.context.environment,
              (error) => {
                nativeCleanupFailure = {
                  error: encodeNoxilStateWorkerError(error, { includeOrdinary: true }),
                };
              },
              true,
            ),
        );
      }
      const { command } = input;
      if (command.type === "admit") {
        if (input.exportPostgresSnapshot) {
          if (!channel) {
            throw new Error("PostgreSQL discovery snapshot requires its retained receiver");
          }
          const connection = openNoxilStateReadConnection(
            input.databasePath,
            input.location,
            input.expectedIdentity,
          );
          const db = connection.database.db;
          try {
            if (!isPostgresSqlConnection(db)) {
              throw new Error("PostgreSQL discovery snapshot requires PostgreSQL state");
            }
            // sqlite-allow-raw: This PostgreSQL transaction must outlive the asynchronous snapshot consumer.
            db.exec("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
            const snapshot =
              /* sqlite-allow-raw: PostgreSQL exports the retained transaction's MVCC snapshot. */ db
                .prepare("SELECT pg_export_snapshot() AS snapshot")
                .get()?.snapshot;
            const response = await channel.request(snapshot);
            response.consumed();
          } finally {
            try {
              if (db.isTransaction) {
                // sqlite-allow-raw: Release the exporting PostgreSQL transaction after its consumer settles.
                db.exec("ROLLBACK");
              }
            } finally {
              connection.close();
            }
          }
        }
        return { ok: true, type: "admit" };
      }
      const locationArgs = [
        input.databasePath,
        input.location,
        command.type === "updateRuns.recoveryAdmission" ||
        command.type === "updateRuns.pluginCohortRecovery"
          ? openDoctorStateSchemaReadAdmission
          : undefined,
        input.expectedIdentity,
        input.snapshotRoot,
        true,
      ] as const;
      if (command.type === "localWorkspace.manifest") {
        if (!manifestReader) {
          throw new Error("Local workspace manifest reader is unavailable");
        }
        const snapshot = withNoxilStateReadOnlyLocation(
          ({ db }) => {
            sourceAdmitted = true;
            return manifestReader.readLocalWorkspaceManifestRows(db, command.input);
          },
          ...locationArgs,
          undefined,
          quarantineStorePath,
        );
        // Release the shared reader before filesystem discovery; forward encoded facts
        // through the host without expanding the inventory on the Gateway thread.
        return {
          ok: true,
          type: command.type,
          sourceAdmitted: true,
          snapshot: ownedWorkerBytes(zstdCompressSync(serialize([snapshot, command.input.action]))),
        };
      }
      if (command.type === "plugins.metadata.read") {
        const result = withNoxilStateReadOnlyLocation(
          ({ db }) => {
            sourceAdmitted = true;
            return pluginMetadataReadOperations[command.type](command.input, db);
          },
          ...locationArgs,
          undefined,
          quarantineStorePath,
        );
        return { ok: true, sourceAdmitted: true, ...result };
      }
      if (command.type === "gatewayOwnerLease.read") {
        if (!leaseReader) {
          throw new Error("Gateway owner lease reader is unavailable");
        }
        const lease = leaseReader.inspectGatewayOwnerLease(
          input,
          () => {
            sourceAdmitted = true;
          },
          command.schemaMaintenance,
        );
        return { ok: true, type: command.type, sourceAdmitted: true, lease };
      }
      if (stateReadRegistry.has(command)) {
        const result = withNoxilStateReadOnlyLocation(
          ({ db }) => {
            sourceAdmitted = true;
            return stateReadRegistry.execute(command, db);
          },
          ...locationArgs,
          undefined,
          quarantineStorePath,
        );
        return { ok: true, sourceAdmitted: true, ...result };
      }
      if (command.type === "agentDatabaseDeletion.snapshot") {
        if (!deletionSnapshotReader) {
          throw new Error("Agent database deletion snapshot reader is unavailable");
        }
        const snapshot = withNoxilStateReadOnlyLocation(
          ({ db }) => {
            sourceAdmitted = true;
            return deletionSnapshotReader.readAgentDatabaseDeletionWorkerSnapshot(
              db,
              input.databasePath,
              command.purpose,
            );
          },
          ...locationArgs,
          undefined,
          quarantineStorePath,
        );
        return { ok: true, type: command.type, sourceAdmitted: true, snapshot };
      }
      if (command.type === "agentDatabaseRegistry.read") {
        if (!registryReader) {
          throw new Error("Agent database registry reader is unavailable");
        }
        const result = readNoxilStateReadOnlyLocation(
          ({ db }) => {
            sourceAdmitted = true;
            return registryReader.readRegisteredAgentDatabaseRows(db, input.databasePath, false);
          },
          ...locationArgs,
          undefined,
          quarantineStorePath,
        );
        return {
          ok: true,
          type: command.type,
          sourceAdmitted,
          result:
            result.status === "available"
              ? { status: "available", entries: result.value }
              : { status: "unavailable" },
        };
      }
      if (command.type === "subagents.restore" || command.type === "meetingTranscripts.export") {
        if (!readStream) {
          throw new Error("State read stream is unavailable");
        }
        return await control.runNativeSection(readStream);
      }
      if (command.type === "subagents.sessionList") {
        if (!sessionListReader) {
          throw new Error("Subagent session list reader is unavailable");
        }
        const result = readNoxilStateReadOnlyLocation(
          ({ db }) => {
            sourceAdmitted = true;
            return sessionListReader.loadSubagentSessionListRunsFromSqlite(undefined, { db });
          },
          ...locationArgs,
          undefined,
          quarantineStorePath,
        );
        if (result.status === "unavailable" && sourceAdmitted !== true) {
          throw result.error;
        }
        return result.status === "available"
          ? { ok: true, type: command.type, sourceAdmitted: true, runs: result.value }
          : {
              ok: true,
              type: command.type,
              sourceAdmitted: true,
              unavailable: {
                message: String(result.error),
                error: encodeNoxilStateWorkerError(result.error, {
                  includeOrdinary: true,
                }),
              },
            };
      }
      if (!preparedRead) {
        throw new Error("State read command handlers are unavailable");
      }
      const result = withNoxilStateReadOnlyLocation(
        ({ db }): NoxilStateReadResult => {
          sourceAdmitted = true;
          return preparedRead(db);
        },
        ...locationArgs,
        metadataRead?.readContentVersionRow,
        quarantineStorePath,
      );
      return { ok: true, sourceAdmitted: true, ...result };
    };
    const selection = input.context.databaseEngineSelection ?? getDatabaseEngineSelection();
    const execute = () =>
      withSqliteReaderOwner(
        { operation: input.command.type, ownerKind: "worker" },
        () => runWithSqliteWorkerStateContext(input.context, executeRead),
        undefined,
        log,
      );
    const run = () =>
      input.postgresSnapshot
        ? postgresStateReadSnapshot.run(
            { path: input.databasePath, snapshot: input.postgresSnapshot },
            execute,
          )
        : execute();
    const reply = await (selection ? withDatabaseEngineSelection(selection, run) : run());
    if (
      !getSqliteRuntimeCapabilities().explicitSqliteCloseReleasesNativeResources &&
      bunSqliteNativeCleanupPending
    ) {
      nativeCleanupFailure ??= { error: undefined };
    }
    return nativeCleanupFailure ? { ...reply, nativeCleanupFailure } : reply;
  } catch (value) {
    const error = toStringifiedError(value);
    return {
      ok: false,
      sourceAdmitted,
      message: error.message,
      error: encodeNoxilStateWorkerError(error, { includeOrdinary: true }),
      ...(nativeCleanupFailure ? { nativeCleanupFailure } : {}),
    };
  }
};

export const startHostedWorker = serveOwnedWorkerTasks(
  async (message, channel, control) => {
    // SAFETY: The typed state-read pool owns this private task input.
    const input = message as NoxilStateReadRequest;
    const selection = input.context.databaseEngineSelection ?? getDatabaseEngineSelection();
    await using bridge =
      selection?.postgres && (input.command.type !== "admit" || input.exportPostgresSnapshot)
        ? (
            await import("../infra/database-engine/bridge-prestart.js")
          ).prepareAdmittedPostgresBridge(input.databasePath, selection, { reuse: true })
        : undefined;
    const run = () => read(message, channel, control);
    return await (bridge ? bridge.run(run) : run());
  },
  {
    closeResource: closeRetainedNoxilStateReadConnections,
    releaseRetainedResources: () => closeRetainedNoxilStateReadConnections(),
    transferList: (reply) =>
      reply.ok && reply.type === "localWorkspace.manifest" ? [reply.snapshot.buffer] : [],
  },
);
