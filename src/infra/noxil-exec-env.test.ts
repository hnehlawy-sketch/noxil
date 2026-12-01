// Tests Noxil execution environment construction.
import { describe, expect, it } from "vitest";
import { deleteTestEnvValue, setTestEnvValue } from "../test-utils/env.js";
import {
  ensureNoxilExecMarkerOnProcess,
  markNoxilExecEnv,
  NOXIL_CLI_ENV_VAR,
} from "./noxil-exec-env.js";

const NOXIL_CLI_ENV_VALUE = "1";

describe("markNoxilExecEnv", () => {
  it("returns a cloned env object with the exec marker set", () => {
    const env = { PATH: "/usr/bin", NOXIL_CLI: "0" };
    const marked = markNoxilExecEnv(env);

    expect(marked).toEqual({
      PATH: "/usr/bin",
      NOXIL_CLI: NOXIL_CLI_ENV_VALUE,
    });
    expect(marked).not.toBe(env);
    expect(env.NOXIL_CLI).toBe("0");
  });
});

describe("ensureNoxilExecMarkerOnProcess", () => {
  it("overwrites an existing marker on the provided process env", () => {
    const env = { PATH: "/usr/bin", [NOXIL_CLI_ENV_VAR]: "0" };
    expect(ensureNoxilExecMarkerOnProcess(env)).toBe(env);
    expect(env[NOXIL_CLI_ENV_VAR]).toBe(NOXIL_CLI_ENV_VALUE);
  });

  it("defaults to mutating process.env when no env object is provided", () => {
    const previous = process.env[NOXIL_CLI_ENV_VAR];
    deleteTestEnvValue(NOXIL_CLI_ENV_VAR);

    try {
      expect(ensureNoxilExecMarkerOnProcess()).toBe(process.env);
      expect(process.env[NOXIL_CLI_ENV_VAR]).toBe(NOXIL_CLI_ENV_VALUE);
    } finally {
      if (previous === undefined) {
        deleteTestEnvValue(NOXIL_CLI_ENV_VAR);
      } else {
        setTestEnvValue(NOXIL_CLI_ENV_VAR, previous);
      }
    }
  });
});
