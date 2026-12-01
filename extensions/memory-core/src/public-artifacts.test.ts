import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import type { NoxilPluginApi } from "noxil/plugin-sdk/plugin-entry";
import { resetPluginStateStoreForTests } from "noxil/plugin-sdk/plugin-state-test-runtime";
import { createTestPluginApi } from "noxil/plugin-sdk/plugin-test-api";
import { useAutoCleanupTempDirTracker } from "noxil/plugin-sdk/test-env";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import plugin from "../index.js";

const tempDirs = useAutoCleanupTempDirTracker(afterAll);
afterEach(() => {
  resetPluginStateStoreForTests();
  vi.unstubAllEnvs();
});
const registerMemoryCapability = vi.fn<NoxilPluginApi["registerMemoryCapability"]>();
plugin.register(createTestPluginApi({ registerMemoryCapability }));
const publicArtifacts = registerMemoryCapability.mock.calls[0]?.[0].publicArtifacts;
assert(publicArtifacts, "expected memory-core to register public artifacts");

it("lists the canonical memory root through the plugin, not the lowercase legacy root", async () => {
  const workspaceDir = tempDirs.make("memory-core-public-artifacts-");
  vi.stubEnv("NOXIL_STATE_DIR", workspaceDir);
  const cfg = { agents: { entries: { main: { workspace: workspaceDir } } } };
  await fs.writeFile(path.join(workspaceDir, "memory.md"), "# Legacy memory\n");
  await expect(publicArtifacts.listArtifacts({ cfg })).resolves.toEqual([]);
  await fs.unlink(path.join(workspaceDir, "memory.md"));
  await fs.writeFile(path.join(workspaceDir, "MEMORY.md"), "# Canonical memory\n");
  await expect(publicArtifacts.listArtifacts({ cfg })).resolves.toEqual([
    {
      kind: "memory-root",
      workspaceDir,
      relativePath: "MEMORY.md",
      absolutePath: path.join(workspaceDir, "MEMORY.md"),
      agentIds: ["main"],
      contentType: "markdown",
    },
  ]);
});
