import type { Transferable } from "node:worker_threads";
import type { SqliteTransactionOptions } from "../infra/sqlite-transaction.js";
import type { DatabasePathIdentity } from "../infra/sqlite-worker-identity.js";
import type {
  NoxilAgentDatabase,
  NoxilAgentDatabaseOptions,
} from "./noxil-agent-db-contract.js";
import type { NoxilStateDatabase } from "./noxil-state-db-contract.js";

export type AgentWorkerOperationContext = {
  open: () => NoxilAgentDatabase;
  options: NoxilAgentDatabaseOptions & { path: string };
  admit: (
    stage: "prepare" | "transaction" | "commit",
    publication?: unknown,
    transferList?: Transferable[],
  ) => void;
  writeTransaction: <T>(
    operationLabel: string,
    owner: string,
    write: (current: NoxilAgentDatabase) => T,
    diagnosticContext?: SqliteTransactionOptions["diagnosticContext"],
    /** The owner prepared its receipt and final admission before one terminal statement. */
    singleStatement?: boolean,
  ) => T;
  /** Durable executors lend their exact admitted shared owner to native binding settlement. */
  writeSharedTransaction?: <T>(
    source: DatabasePathIdentity,
    write: (current: NoxilStateDatabase) => T,
  ) => T;
};
