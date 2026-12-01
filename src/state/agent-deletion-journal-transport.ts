import type { Result } from "@noxil/normalization-core/result";
import type { DatabasePathIdentity } from "../infra/sqlite-worker-identity.js";
import type {
  AgentDeletionJournalEntry,
  AgentDeletionJournalInput,
} from "./agent-deletion-journal.types.js";
import type { NoxilStateLeaseIdentity } from "./noxil-state-lease.types.js";

export type AgentDeletionInput = Omit<AgentDeletionJournalInput, "operationId" | "deleteFiles"> &
  Partial<Pick<AgentDeletionJournalInput, "deleteFiles">>;

type AgentDeletionJournalMutation =
  | {
      kind: "begin";
      entry: AgentDeletionInput;
      operationId: string;
      expectedJournal: AgentDeletionJournalEntry | null;
    }
  | { kind: "rollback"; journal: AgentDeletionJournalEntry };

export type AgentDeletionJournalTransport = (
  mutation: AgentDeletionJournalMutation,
  authority: {
    identity: NoxilStateLeaseIdentity;
    sourceIdentity: DatabasePathIdentity;
    signal: AbortSignal;
    assertCurrent: () => void;
  },
) => Promise<Result<AgentDeletionJournalEntry | null, Error>>;
