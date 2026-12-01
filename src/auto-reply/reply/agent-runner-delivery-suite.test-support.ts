import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, expect } from "vitest";
import { useAutoCleanupTempDirTracker } from "../../../test/helpers/temp-dir.js";
import { drainSessionStoreWriterQueuesForTest } from "../../config/sessions/store-writer-state.test-support.js";
import type { ReplyOperation } from "../../sessions/session-controller.js";
import { disposeNoxilAgentDatabaseByPath } from "../../state/noxil-agent-db-disposal.js";
import {
  closeNoxilAgentDatabasesAsync,
  isNoxilAgentDatabaseOpen,
  openNoxilAgentDatabase,
} from "../../state/noxil-agent-db.js";
import { createAgentAccountingPersistenceFixture } from "./agent-runner-result-accounting.persistence.test-support.js";

export function createDeliverySuite() {
  const tempDirs = useAutoCleanupTempDirTracker(afterEach);
  const operations: ReplyOperation[] = [];
  let suiteRoot: string;
  let storePath: string;
  let fixtureSequence = 0;
  beforeAll(() => {
    // noxil-temp-dir: allow suite database root drains before removal
    suiteRoot = fs.mkdtempSync(
      path.join(fs.realpathSync.native(os.tmpdir()), "noxil-accounting-suite-"),
    );
    storePath = path.join(suiteRoot, "noxil-agent.sqlite");
    openNoxilAgentDatabase({ agentId: "main", path: storePath });
  });
  afterAll(async () => {
    await drainSessionStoreWriterQueuesForTest();
    await disposeNoxilAgentDatabaseByPath(storePath);
    await closeNoxilAgentDatabasesAsync(suiteRoot);
    expect(isNoxilAgentDatabaseOpen(storePath)).toBe(false);
    fs.rmSync(suiteRoot, { recursive: true, force: true });
  });
  afterEach(() => {
    for (const operation of operations.splice(0)) {
      operation.complete();
    }
  });
  return {
    get storePath() {
      return storePath;
    },
    createFixture: () =>
      createAgentAccountingPersistenceFixture({
        storePath,
        root: tempDirs.make("noxil-context-pressure-"),
        fixtureId: ++fixtureSequence,
        registerOperation: (operation) => {
          operations.push(operation);
        },
      }),
    async reopen() {
      await drainSessionStoreWriterQueuesForTest();
      await disposeNoxilAgentDatabaseByPath(storePath);
      openNoxilAgentDatabase({ agentId: "main", path: storePath });
    },
  };
}
