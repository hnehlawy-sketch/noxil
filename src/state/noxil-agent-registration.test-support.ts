import { afterEach, expect, vi } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../test/helpers/temp-dir.js";
import { isSessionStoreTopologyChange, sessionChanges } from "../sessions/session-row-changes.js";
import type { NoxilAgentDatabaseRegistrationCommit } from "./noxil-agent-db-contract.js";
import * as registryListing from "./noxil-agent-db-registry-listing.js";
import {
  closeNoxilAgentDatabasesAsync,
  closeNoxilAgentDatabasesForTest,
  resolveNoxilAgentSqlitePath,
} from "./noxil-agent-db.js";
import {
  captureNoxilStateDatabaseReadAdmission,
  closeNoxilStateDatabaseAsync,
} from "./noxil-state-db-cache.js";
import {
  closeNoxilStateDatabaseForTest,
  openNoxilStateDatabase,
} from "./noxil-state-db.js";

export function useRegistrationFixture(beforeCleanup = () => {}) {
  const subscriptions = new Set<() => void>();
  const tempDirs = useAutoCleanupTempDirTracker((cleanup) =>
    afterEach(async () => {
      beforeCleanup();
      for (const stop of subscriptions) {
        stop();
      }
      subscriptions.clear();
      vi.restoreAllMocks();
      await closeNoxilAgentDatabasesAsync();
      await closeNoxilStateDatabaseAsync();
      closeNoxilAgentDatabasesForTest();
      closeNoxilStateDatabaseForTest();
      cleanup();
    }),
  );
  function createFixture(
    env = { NOXIL_STATE_DIR: tempDirs.make("noxil-registration-commit-") },
  ) {
    const shared = openNoxilStateDatabase({ env });
    const options = { agentId: "registration-commit", env };
    const target = { ...options, path: resolveNoxilAgentSqlitePath(options) };
    const admission = captureNoxilStateDatabaseReadAdmission(shared.path);
    const receipt: NoxilAgentDatabaseRegistrationCommit = {
      agentId: target.agentId,
      agentPath: target.path,
      stateDatabasePath: shared.path,
      stateDatabaseIdentity: admission.identity.key,
    };
    const registrations = () => registryListing.readRegisteredAgentDatabases({ env }, false);
    const capture = (
      overrides: Partial<
        Parameters<typeof registryListing.captureNoxilAgentDatabaseRegistration>[0]
      > = {},
    ) =>
      registryListing.captureNoxilAgentDatabaseRegistration({
        agentId: target.agentId,
        agentPath: target.path,
        admission,
        ...overrides,
      });
    const entries = [expect.objectContaining({ agentId: target.agentId, path: target.path })];
    return { env, shared, target, admission, receipt, registrations, capture, entries };
  }
  function observeStores(database: ReturnType<typeof openNoxilStateDatabase>) {
    const trace: Array<{ kind: "commit" | "stores"; inTransaction: boolean }> = [];
    const facts: boolean[] = [];
    subscriptions.add(
      sessionChanges.subscribeFacts((change) => {
        if (isSessionStoreTopologyChange(change)) {
          facts.push(registryListing.isNoxilAgentDatabaseRegistryChange(change));
        }
      }),
    );
    const stop = sessionChanges.subscribe((change) => {
      if (isSessionStoreTopologyChange(change)) {
        trace.push({ kind: "stores", inTransaction: database.db.isTransaction });
      }
    });
    subscriptions.add(stop);
    return { trace, stop, facts };
  }
  return { createFixture, observeStores };
}
