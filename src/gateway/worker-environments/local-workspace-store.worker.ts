import { deserialize } from "node:v8";
import { inflateRawSync } from "node:zlib";
import { assertSandboxStateOwnerPathCurrent } from "../../agents/sandbox/state-owner-path.js";
import { assertWorkspaceFilesystemEvidence } from "../../agents/workspace-state-guard.js";
import { assertWorktreeRegistryPredicates } from "../../agents/worktrees/registry-run-end.worker.js";
import type {
  WorktreeRegistryPredicate,
  WorktreeWorkerAuthority,
} from "../../agents/worktrees/types.js";
import { deferSqliteWorkerCommitReceipt } from "../../infra/sqlite-worker-operation-admission.js";
import { resolveZstdCodec } from "../../infra/zstd-codec.js";
import { runNoxilStateWriteTransaction } from "../../state/noxil-state-db.js";
import { assertNoxilStateLeasesWorkerOwnedInTransaction } from "../../state/noxil-state-lease-worker.js";
import type { NoxilStateLeaseIdentity } from "../../state/noxil-state-lease.types.js";
import type { WorkerOperationContext } from "../../state/worker-operation-registry.js";
import type { LocalWorkspacePreparation } from "./local-workspace-cas.js";
import {
  beginLocalWorkspaceSweepInDatabase,
  deleteLocalWorkspaceSweepBatchInDatabase,
  finishLocalWorkspaceSweepInDatabase,
  prepareLocalWorkspaceContentInDatabase,
  requestLocalWorkspaceSweepInDatabase,
  pruneLocalWorkspaceLegacyBatchInDatabase,
  type LocalWorkspaceSweepCandidates,
} from "./local-workspace-cas.kernel.js";
import { warnOversizedMutation } from "./local-workspace-mutation-diagnostics.js";
import { mutateLocalWorkspaceProjection } from "./local-workspace-store.kernel.js";
import type { LocalWorkspaceMutation } from "./local-workspace-store.types.js";

export const localWorkspaceOperations = {
  "localWorkspace.prepare": (
    input: { preparation: Uint8Array },
    { open }: WorkerOperationContext,
  ) => {
    // SAFETY: Only the workspace read/scan owner produces these bounded preparation batches.
    const preparation = deserialize(inflateRawSync(input.preparation)) as LocalWorkspacePreparation;
    return runNoxilStateWriteTransaction(
      ({ db }) => {
        const epoch = prepareLocalWorkspaceContentInDatabase(db, preparation);
        requestLocalWorkspaceSweepInDatabase(db, epoch);
        return epoch;
      },
      { database: open() },
    );
  },
  "localWorkspace.pruneLegacy": (input: { id: string }, { open }: WorkerOperationContext) =>
    runNoxilStateWriteTransaction(
      ({ db }) => pruneLocalWorkspaceLegacyBatchInDatabase(db, input.id),
      { database: open() },
    ),
  "localWorkspace.beginSweep": (_input: Record<string, never>, { open }: WorkerOperationContext) =>
    runNoxilStateWriteTransaction(({ db }) => beginLocalWorkspaceSweepInDatabase(db), {
      database: open(),
    }),
  "localWorkspace.finishSweep": (input: { epoch: number }, { open }: WorkerOperationContext) =>
    runNoxilStateWriteTransaction(
      ({ db }) => finishLocalWorkspaceSweepInDatabase(db, input.epoch),
      {
        database: open(),
      },
    ),
  "localWorkspace.sweepBatch": (
    input: { epoch: number; batch: LocalWorkspaceSweepCandidates },
    { open }: WorkerOperationContext,
  ) =>
    runNoxilStateWriteTransaction(
      ({ db }) => deleteLocalWorkspaceSweepBatchInDatabase(db, input.epoch, input.batch),
      { database: open() },
    ),
  "localWorkspace.mutate": (
    input: Pick<WorktreeWorkerAuthority, "workspaceEvidence" | "stateOwnerPath"> & {
      id: string;
      mutation: LocalWorkspaceMutation | Uint8Array;
      journalPack?: Uint8Array;
      diagnostic?: {
        serializedBytes: number;
        wireBytes: number;
        correlation: Record<string, string>;
      };
      preparationEpoch: number | undefined;
      leases: readonly NoxilStateLeaseIdentity[];
      predicates?: readonly WorktreeRegistryPredicate[];
    },
    { open }: WorkerOperationContext,
  ) => {
    if (
      !input.leases.some(
        (lease) => lease.scope === "workspace.local-reconciliation" && lease.key === input.id,
      )
    ) {
      throw new Error("Local workspace mutation requires reconciliation custody");
    }
    // The workspace owner prepares this wire shape. Decode before entering the transaction;
    // current leases and registry predicates still gate the actual commit below.
    const mutation: LocalWorkspaceMutation =
      input.mutation instanceof Uint8Array
        ? (deserialize(resolveZstdCodec().decompress(input.mutation)) as LocalWorkspaceMutation) // SAFETY: The workspace owner serialized a LocalWorkspaceMutation.
        : input.mutation;
    if (input.journalPack && mutation.kind === "update") {
      mutation.patch.journal_pack = input.journalPack;
    }
    if (input.diagnostic) {
      warnOversizedMutation(
        mutation,
        input.diagnostic.serializedBytes,
        input.diagnostic.wireBytes,
        input.diagnostic.correlation,
      );
    }
    return runNoxilStateWriteTransaction(
      ({ db }) => {
        const committed =
          mutateLocalWorkspaceProjection(db, input.id, mutation, input.preparationEpoch) ?? null;
        for (const evidence of input.workspaceEvidence ?? []) {
          assertWorkspaceFilesystemEvidence(evidence);
        }
        if (input.stateOwnerPath) {
          assertSandboxStateOwnerPathCurrent(input.stateOwnerPath);
        }
        assertNoxilStateLeasesWorkerOwnedInTransaction(db, input.leases, "commit");
        assertWorktreeRegistryPredicates(db, input.predicates);
        if (
          mutation.kind === "delete" ||
          (mutation.kind === "update" &&
            (mutation.manifest ||
              mutation.rejectedResult ||
              "tree_root_digest" in mutation.patch ||
              "source_paths_digest" in mutation.patch ||
              "checkpoint_json" in mutation.patch))
        ) {
          requestLocalWorkspaceSweepInDatabase(db);
        }
        deferSqliteWorkerCommitReceipt(db, committed);
        return committed;
      },
      { database: open() },
    );
  },
};
