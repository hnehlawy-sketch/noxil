import assert from "node:assert/strict";
import { AsyncLocalStorage } from "node:async_hooks";
import type { NoxilConfig } from "noxil/plugin-sdk/memory-core-host-runtime-core";
import { setRuntimeConfigSnapshot } from "noxil/plugin-sdk/runtime-config-snapshot";
import { createNoxilTestState } from "noxil/plugin-sdk/test-state";
import { afterAll, beforeAll } from "vitest";
import { postgresProductScope } from "../postgres-product.test-support.js";
import {
  configureMemoryCoreDreamingStateForTests,
  resetMemoryCoreDreamingStateForTests,
} from "../test-helpers.js";
import { closeAllMemorySearchManagers } from "./index.js";

export function createPostgresIndexFixture(
  name: string,
  engine: "sqlite" | "postgres",
  configure: (workspace: string) => NoxilConfig,
) {
  const database = postgresProductScope(name);
  const unavailable = engine === "postgres" && !database.connection;
  let state: Awaited<ReturnType<typeof createNoxilTestState>> | undefined;
  let config: NoxilConfig;
  let run = AsyncLocalStorage.snapshot();
  let connected = false;
  beforeAll(async () => {
    if (unavailable) {
      return;
    }
    state = await createNoxilTestState({ label: `${name}-${engine}`, layout: "state-only" });
    await configureMemoryCoreDreamingStateForTests();
    if (engine === "postgres") {
      await database.connect();
      connected = true;
    }
    config = configure(state.workspaceDir);
    setRuntimeConfigSnapshot(config);
    run = database.select(() => AsyncLocalStorage.snapshot(), config);
  });
  afterAll(async () => {
    try {
      await run(async () => {
        await closeAllMemorySearchManagers();
        resetMemoryCoreDreamingStateForTests();
        await state?.cleanup();
      });
    } finally {
      if (connected) {
        await database.close();
      }
    }
  });
  return {
    unavailable,
    get config() {
      return config;
    },
    get workspace() {
      assert(state);
      return state.workspaceDir;
    },
    run: <T>(callback: () => T) => run(callback),
  };
}
