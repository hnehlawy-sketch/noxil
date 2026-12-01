import { expect, it } from "vitest";
import {
  agentHarnessBuildsNoxilTools,
  agentHarnessExposesNoxilTools,
} from "./tool-surface.js";

it.each([
  { harness: "noxil", builds: false, exposes: true },
  { harness: "codex", builds: true, exposes: true },
  { harness: "copilot", builds: true, exposes: true },
  { harness: "custom", builds: false, exposes: false },
])("identifies the $harness tool surface", ({ harness, builds, exposes }) => {
  expect(agentHarnessBuildsNoxilTools(harness)).toBe(builds);
  expect(agentHarnessExposesNoxilTools(harness)).toBe(exposes);
});
