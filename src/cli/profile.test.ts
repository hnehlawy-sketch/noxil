import path from "node:path";
import { describe, expect, it } from "vitest";
import { formatCliCommand } from "./command-format.js";
import { applyCliProfileEnv, parseCliProfileArgs } from "./profile.js";

function inheritedEnv(profile = "main", overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const stateDir = `/home/peter/.noxil${profile === "default" ? "" : `-${profile}`}`;
  return {
    NOXIL_PROFILE: profile,
    NOXIL_STATE_DIR: stateDir,
    NOXIL_CONFIG_PATH: path.join(stateDir, "noxil.json"),
    ...overrides,
  };
}

function selectProfile(env: NodeJS.ProcessEnv, profile = "work") {
  applyCliProfileEnv({ profile, env, homedir: () => "/home/peter" });
}

const selectorKeys = [
  "NOXIL_LAUNCHD_LABEL",
  "NOXIL_SYSTEMD_UNIT",
  "NOXIL_WINDOWS_TASK_NAME",
];
const gatewaySelectors = ["ai.noxil.main", "noxil-gateway-main", "Noxil Gateway (main)"];
const nodeSelectors = ["ai.noxil.node", "noxil-node.service", "Noxil Node"];

function serviceEnv(selectors: string[], kind?: string, port?: string) {
  return inheritedEnv("main", {
    ...Object.fromEntries(selectorKeys.map((key, i) => [key, selectors[i]])),
    ...(kind ? { NOXIL_SERVICE_MARKER: "noxil", NOXIL_SERVICE_KIND: kind } : {}),
    ...(port ? { NOXIL_GATEWAY_PORT: port } : {}),
  });
}

describe("parseCliProfileArgs", () => {
  const argv = (args: string) => ["node", "noxil", ...args.split(" ")];
  it.each<[string, string | null, string?]>([
    ["--no-color gateway --dev --allow-unconfigured", null],
    ["qa matrix --profile fast --fail-fast", null],
    ["qa run --profile=release --output qa-report.md", "release", "qa run --output qa-report.md"],
  ])(
    "selects the root profile without consuming command-local flags: %j",
    (args, profile, remaining = args) => {
      expect(parseCliProfileArgs(argv(args))).toEqual({
        ok: true,
        profile,
        argv: argv(remaining),
      });
    },
  );

  it.each<[string, string | null]>([
    ["pair work:ABCD-EFGH", "work"],
    ["pair --yes work:abcdefgh", "work"],
    ["--profile work pair work:ABCD-EFGH", "work"],
    ["pair -- work:ABCD-EFGH", "work"],
    ["pair --timeout 5000 work:ABCD-EFGH", "work"],
    ["pair ABCD-EFGH", null],
    ["status work:ABCD-EFGH", null],
    // The CLI inside the container receives the code and routes it there.
    ["--container demo pair work:ABCD-EFGH", null],
  ])("routes a pairing code to the profile it names: %s", (args, profile) => {
    expect(parseCliProfileArgs(argv(args))).toMatchObject({ ok: true, profile });
  });

  it("leaves a pairing code to the container a caller already selected", () => {
    expect(parseCliProfileArgs(argv("pair work:ABCD-EFGH"), "demo")).toMatchObject({
      ok: true,
      profile: null,
    });
  });

  it.each([
    "pair ../x:ABCD-EFGH",
    "pair :ABCD-EFGH",
    "--profile home pair work:ABCD-EFGH",
    "--profile home pair -- work:ABCD-EFGH",
  ])("rejects a pairing code whose profile is invalid or contradicts --profile: %s", (args) => {
    expect(parseCliProfileArgs(argv(args)).ok).toBe(false);
  });

  it.each(["--profile", "--dev --profile work status", "--profile work --dev status"])(
    "rejects invalid profile options: %s",
    (args) => {
      expect(parseCliProfileArgs(argv(args)).ok).toBe(false);
    },
  );
});

describe("applyCliProfileEnv", () => {
  const workStateDir = path.join(path.resolve("/home/peter"), ".noxil-work");
  it.each<[string, NodeJS.ProcessEnv, string, NodeJS.ProcessEnv]>([
    [
      "explicit paths",
      { NOXIL_PROFILE: "prod", NOXIL_STATE_DIR: "/custom", NOXIL_GATEWAY_PORT: "19099" },
      "dev",
      {
        NOXIL_PROFILE: "dev",
        NOXIL_STATE_DIR: "/custom",
        NOXIL_GATEWAY_PORT: "19099",
        NOXIL_CONFIG_PATH: path.join("/custom", "noxil.json"),
      },
    ],
    [
      "unmarked default profile",
      inheritedEnv("default", { NOXIL_PROFILE: undefined }),
      "work",
      inheritedEnv("work", {
        NOXIL_STATE_DIR: workStateDir,
        NOXIL_CONFIG_PATH: path.join(workStateDir, "noxil.json"),
      }),
    ],
    ["case-distinct profile", inheritedEnv("Main"), "main", inheritedEnv("main")],
  ])("switches %s without leaking another profile's paths", (_name, env, profile, expected) => {
    selectProfile(env, profile);
    expect(env).toEqual(expected);
  });

  it.each([
    ["gateway", "dev", "19001", undefined],
    ["node", "work", "19999", nodeSelectors],
    [undefined, "work", undefined, undefined],
  ] as const)("isolates profiles from %s service selectors", (kind, profile, port, selectors) => {
    const env = serviceEnv(
      kind === "node" ? nodeSelectors : gatewaySelectors,
      kind,
      kind === "node" ? "19999" : kind === "gateway" ? "18789" : undefined,
    );
    if (kind === "gateway") {
      env.NOXIL_SYSTEMD_UNIT += ".service";
    }
    selectProfile(env, profile);
    expect(selectorKeys.map((key) => env[key])).toEqual(
      selectors ?? [undefined, undefined, undefined],
    );
    expect(env.NOXIL_GATEWAY_PORT).toBe(port);
    if (kind === "gateway") {
      expect(env).toMatchObject({
        NOXIL_PROFILE: "dev",
        NOXIL_STATE_DIR: "/home/peter/.noxil-dev",
      });
      expect(env.NOXIL_CONFIG_PATH).toBeUndefined();
    }
  });
});

describe("formatCliCommand", () => {
  it.each<[string, NodeJS.ProcessEnv, string?]>([
    ["noxil doctor --fix", { NOXIL_PROFILE: "Default" }],
    ["noxil doctor --fix", { NOXIL_PROFILE: "bad profile" }],
    ["noxil --dev doctor", { NOXIL_PROFILE: "dev" }],
    [
      "noxil doctor --fix",
      { NOXIL_PROFILE: "  jbnoxil  " },
      "noxil --profile jbnoxil doctor --fix",
    ],
    ["noxil gateway status --deep", { NOXIL_CONTAINER_HINT: "demo; rm -rf /" }],
    ["npx noxil@2026.10.1 gateway status", { NOXIL_CONTAINER_HINT: "demo" }],
    ["noxil@2026.10.1 doctor --fix", { NOXIL_PROFILE: "work" }],
    ["noxil-2026.10.1 status", { NOXIL_CONTAINER_HINT: "demo" }],
    ["noxil-update --help", { NOXIL_PROFILE: "work" }],
    ["bunx noxil@latest doctor", { NOXIL_CONTAINER_HINT: "demo" }],
    ["pnpm noxil@latest doctor", { NOXIL_PROFILE: "work" }],
    [
      "pnpm noxil plugins update telegram",
      { NOXIL_CONTAINER_HINT: "demo", NOXIL_PROFILE: "work" },
      "pnpm noxil --container demo plugins update telegram",
    ],
  ])("formats %s with %j", (cmd, env, expected = cmd) => {
    expect(formatCliCommand(cmd, env)).toBe(expected);
  });
});
