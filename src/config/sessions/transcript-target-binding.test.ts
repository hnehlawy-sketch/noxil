import path from "node:path";
import { expect, it } from "vitest";
import { captureSessionTranscriptStorageEnvironment } from "./transcript-target-binding.js";

it("preserves the selected profile when capturing default storage routing", () => {
  const home = path.resolve("synthetic-profile-home");
  expect(
    captureSessionTranscriptStorageEnvironment({
      HOME: home,
      NOXIL_HOME: home,
      NOXIL_PROFILE: "named-profile",
    }),
  ).toEqual({ NOXIL_STATE_DIR: path.join(home, ".noxil-named-profile") });
});

it.each([
  ["linux", "NOXIL_STATE_DIR"],
  ["win32", "NOXIL_STATE_DIR"],
  ["win32", "noxil_state_dir"],
] as const)("captures storage facts without reading unrelated values (%s, %s)", (platform, key) => {
  const stateDir = path.resolve("synthetic-state");
  const source: NodeJS.ProcessEnv = {
    noxil_state_dir: path.resolve("decoy-state"),
    [key]: stateDir,
    Noxil_Supervisor_Mode: "external",
  };
  Object.defineProperty(source, "UNRELATED_VALUE", {
    enumerable: true,
    get() {
      throw new Error("Storage capture must not read unrelated environment values");
    },
  });
  const descriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
  Object.defineProperty(process, "platform", { value: platform });
  try {
    expect(structuredClone(captureSessionTranscriptStorageEnvironment(source))).toEqual({
      NOXIL_STATE_DIR: stateDir,
      ...(platform === "win32" ? { NOXIL_SUPERVISOR_MODE: "external" } : {}),
    });
  } finally {
    Object.defineProperty(process, "platform", descriptor);
  }
});
