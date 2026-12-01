import { spawnSync } from "node:child_process";
import { chmodSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "yaml";
import {
  createNoxHubRecoveryManifest,
  executeNoxHubRecoveryManifest,
} from "../../scripts/plugin-noxhub-recovery.mjs";
import { useAutoCleanupTempDirTracker } from "../helpers/temp-dir.js";

const directories = useAutoCleanupTempDirTracker(afterEach);
const version = "2026.9.7";
const pending = {
  name: "@noxil/example",
  version,
  publicationStatus: "pending",
  attemptId: "attempt-1",
};

function render(
  records: unknown[],
  reason = "Parent failed after staging",
  releaseVersion = version,
  separator: string[] = [],
  publicationState?: unknown,
) {
  const directory = directories.make("noxhub-recovery-");
  const paths = records.map((record, index) => {
    const path = join(directory, `${index}.json`);
    writeFileSync(path, JSON.stringify(record));
    return path;
  });
  const transport = join(directory, "transport.mjs");
  writeFileSync(
    transport,
    `globalThis.fetch = async (url, init) => {
    if (init?.method === "POST") throw new Error("Unexpected mutation");
    const name = decodeURIComponent(new URL(url).pathname.split("/")[4]);
    if (name === "@noxil/done") return Response.json({ name, version: ${JSON.stringify(releaseVersion)}, state: "published" });
    return Response.json({ name, version: ${JSON.stringify(releaseVersion)},
      ...${JSON.stringify(publicationState ?? { state: "failed", recoverable: true })},
      ...(${JSON.stringify(publicationState === undefined)} ? { attemptId: name === "@noxil/failed" ? "attempt-2" : "attempt-1" } : {}) });
  };`,
  );
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      transport,
      "scripts/plugin-noxhub-recovery.mjs",
      ...separator,
      "--version",
      releaseVersion,
      "--reason",
      reason,
      "--noxhub-source",
      join(directory, "source checkout"),
      ...paths,
    ],
    { encoding: "utf8" },
  );
  return { directory, ...result };
}

describe("NoxHub staged publication recovery commands", () => {
  it("rejects a version that could escape the generated comment", () => {
    const releaseVersion = "2026.9.7\necho injected";
    const result = render([{ ...pending, version: releaseVersion }], "Recovery", releaseVersion);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
  });

  it("preserves exact attempts and safely quotes commands while skipping published packages", () => {
    const reason = "Parent's failure; $(printf INJECTED)";
    const result = render(
      [
        pending,
        {
          ...pending,
          name: "@noxil/done",
          publicationStatus: "published",
          attemptId: undefined,
        },
        {
          ...pending,
          name: "@noxil/failed",
          publicationStatus: "failed",
          attemptId: "attempt-2",
        },
      ],
      reason,
      version,
      ["--"],
    );
    expect(result.status, result.stderr).toBe(0);
    const bun = join(result.directory, "bun");
    writeFileSync(
      bun,
      `#!${process.execPath}\nconsole.log(JSON.stringify(process.argv.slice(2)));\n`,
    );
    chmodSync(bun, 0o755);
    const invoked = spawnSync("/bin/sh", ["-c", result.stdout], {
      cwd: result.directory,
      env: { ...process.env, PATH: `${result.directory}:${process.env.PATH}` },
      encoding: "utf8",
    });
    expect(invoked.status, invoked.stderr).toBe(0);
    expect(
      invoked.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line)),
    ).toEqual(
      ["attempt-1", "attempt-2"].map((attempt) => [
        join(result.directory, "source checkout/packages/noxhub/src/cli.ts"),
        "--registry",
        "https://noxhub.invalid",
        "--no-input",
        "package",
        "recover",
        attempt,
        "--manual-override-reason",
        reason,
        "--wait",
        "--wait-timeout",
        "1800",
        "--json",
      ]),
    );
  });

  it.each([
    { state: "pending", stage: "finalization", attemptId: pending.attemptId },
    { state: "pending", stage: "finalization", attemptId: "successor-attempt" },
    { state: "published" },
  ])("does not generate recovery mutation for authoritative $state", (publication) => {
    const result = render([pending], "Recovery", version, [], publication);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain("package recover");
    expect(result.stdout).toContain(publication.state === "pending" ? "finalizer" : "verified");
    if (publication.state === "pending") {
      expect(result.stdout).toContain(
        `targeted prepublication worker for attempt ${publication.attemptId}.`,
      );
    }
  });

  it("refuses a terminal public failure before emitting a recovery command", () => {
    const result = render([pending], "Recovery", version, [], {
      state: "failed",
      recoverable: false,
      attemptId: pending.attemptId,
    });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
  });

  it.each([
    { ...pending, name: "@noxil/other", version: "2026.9.8" },
    { ...pending, name: "@noxil/other", attemptId: undefined },
    { ...pending, name: "@noxil/other", publicationStatus: "blocked" },
    pending,
  ])("rejects incomplete or mixed evidence before emitting any recovery command", (invalid) => {
    const result = render([pending, invalid]);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toBe("");
  });
});

const transactions = {
  schemaVersion: 1,
  identity: {
    version: 2,
    repository: "noxil/noxil",
    workflow: ".github/workflows/plugin-noxhub-release.yml",
    runId: "20",
    runAttempt: "1",
    ref: "release-publish/aaaaaaaaaaaa-10",
    fullRef: "refs/tags/release-publish/aaaaaaaaaaaa-10",
    sha: "a".repeat(40),
    candidateRepository: "noxil/noxil",
    candidateSha: "b".repeat(40),
    toolingRef: "release-publish/aaaaaaaaaaaa-10",
    toolingFullRef: "refs/tags/release-publish/aaaaaaaaaaaa-10",
    toolingSha: "a".repeat(40),
    parentRepository: "noxil/noxil",
    parentWorkflow: ".github/workflows/noxil-release-publish.yml",
    parentRunId: "10",
    parentRunAttempt: "1",
  },
  packages: [
    {
      name: pending.name,
      version,
      artifactName: "noxhub-package-example",
      artifactSha256: "c".repeat(64),
      artifactSize: 123,
      inventoryDigest: "e".repeat(64),
    },
  ],
};

describe("sealed NoxHub recovery manifest", () => {
  it("persists an accepted successor when native recovery times out", () => {
    const directory = directories.make("noxhub-recovery-custody-");
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const manifestPath = join(directory, "manifest.json");
    const runPath = join(directory, "run.json");
    const outputPath = join(directory, "result.json");
    const transport = join(directory, "transport.mjs");
    writeFileSync(manifestPath, JSON.stringify(manifest));
    writeFileSync(
      runPath,
      JSON.stringify({
        repository: { full_name: "noxil/noxil" },
        head_repository: { full_name: "noxil/noxil" },
        id: 20,
        run_attempt: 1,
        path: transactions.identity.workflow,
        head_sha: transactions.identity.sha,
        head_branch: transactions.identity.ref,
        event: "workflow_dispatch",
      }),
    );
    writeFileSync(
      transport,
      `
      let now = 0;
      Date.now = () => now;
      globalThis.fetch = async (_url, init) => {
        if (init?.method === "POST") {
          now = 1_800_001;
          return Response.json({ name: ${JSON.stringify(pending.name)},
            version: ${JSON.stringify(version)}, recoveredFromAttemptId: "attempt-1",
            attemptId: "accepted-successor", publicationStatus: "pending" });
        }
        return Response.json({ name: ${JSON.stringify(pending.name)},
          version: ${JSON.stringify(version)}, state: "failed",
          attemptId: "attempt-1", recoverable: true });
      };
    `,
    );
    const result = spawnSync(
      process.execPath,
      [
        "--import",
        transport,
        "scripts/plugin-noxhub-recovery.mjs",
        "execute",
        "--manifest",
        manifestPath,
        "--run-json",
        runPath,
        "--output",
        outputPath,
        "--reason",
        "Recovery",
      ],
      { encoding: "utf8", env: { ...process.env, NOXHUB_TOKEN: "fixture-token" } },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("NoxHub recovery timed out");
    expect(JSON.parse(readFileSync(outputPath, "utf8"))).toEqual({
      schemaVersion: 1,
      complete: false,
      recovered: [
        {
          name: pending.name,
          version,
          recoveredFromAttemptId: "attempt-1",
          attemptId: "accepted-successor",
          publicationStatus: "pending",
        },
      ],
    });
    expect(JSON.parse(readFileSync(manifestPath, "utf8"))).toEqual(manifest);
  });

  it("seals every available attempt when the complete manifest is unavailable", () => {
    const directory = directories.make("noxhub-cleanup-snapshot-");
    const recordPath = join(directory, "package-publish.json");
    const outputPath = join(directory, "cleanup-snapshot.json");
    writeFileSync(recordPath, JSON.stringify(pending));
    const result = spawnSync(
      process.execPath,
      ["scripts/plugin-noxhub-recovery.mjs", "snapshot", "--output", outputPath, recordPath],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          CHILD_RUN_ID: "20",
          CHILD_RUN_ATTEMPT: "1",
          COMPLETE_MANIFEST_AVAILABLE: "false",
        },
      },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(readFileSync(outputPath, "utf8"))).toMatchObject({
      childRunId: "20",
      completeManifestAvailable: false,
      packages: [{ name: pending.name, attemptId: pending.attemptId }],
    });
  });

  it("seals unavailable packages without inventing an attempt ID", () => {
    expect(createNoxHubRecoveryManifest(transactions, []).packages).toEqual([
      expect.objectContaining({
        name: pending.name,
        publicationStatus: "unavailable",
      }),
    ]);
    expect(createNoxHubRecoveryManifest(transactions, []).packages[0]).not.toHaveProperty(
      "attemptId",
    );
  });

  it("observes a published missing receipt without submitting recovery", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ name: pending.name, version, state: "published" }));
    const messages: string[] = [];
    const result = await executeNoxHubRecoveryManifest({
      manifest: createNoxHubRecoveryManifest(transactions, []),
      reason: "Parent failed after sealed staging",
      token: "fixture-token",
      fetchImpl,
      report: (message: string) => messages.push(message),
    });
    expect(result).toEqual({ schemaVersion: 1, complete: true, recovered: [] });
    expect(fetchImpl.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(messages.at(-1)).toContain("Run postpublish verification for sealed-byte evidence");
  });

  it.each(["pending", "failed", "absent", "legacy-not-found"])(
    "recovers an independent sibling while preserving missing-receipt uncertainty (%s)",
    async (state) => {
      const sibling = { ...pending, name: "@noxil/sibling", attemptId: "sibling-original" };
      const manifest = createNoxHubRecoveryManifest(
        {
          ...transactions,
          packages: [
            ...transactions.packages,
            { ...transactions.packages[0], name: sibling.name, artifactName: "noxhub-sibling" },
          ],
        },
        [sibling],
      );
      const mutations: string[] = [];
      const messages: string[] = [];
      const fetchImpl = vi.fn<typeof fetch>(async (input, init) => {
        const url = input instanceof Request ? input.url : input.toString();
        if (init?.method === "POST") {
          mutations.push(url);
          return Response.json({
            ...sibling,
            recoveredFromAttemptId: sibling.attemptId,
            attemptId: "sibling-recovered",
            publicationStatus: "published",
          });
        }
        if (url.includes(encodeURIComponent(sibling.name))) {
          return Response.json({
            name: sibling.name,
            version,
            attemptId: sibling.attemptId,
            state: "failed",
            recoverable: true,
          });
        }
        return state === "legacy-not-found"
          ? new Response("Not found", { status: 404 })
          : Response.json({
              name: pending.name,
              version,
              state,
              ...(state === "failed"
                ? { recoverable: true, attemptId: "unbound-attempt" }
                : state === "pending"
                  ? { stage: "finalization", attemptId: "unbound-attempt" }
                  : {}),
            });
      });
      await expect(
        executeNoxHubRecoveryManifest({
          manifest,
          reason: "Parent failed after sealed staging",
          token: "fixture-token",
          fetchImpl,
          report: (message: string) => messages.push(message),
        }),
      ).rejects.toThrow(`Independent recoveries completed: ${sibling.name}@${version}`);
      expect(mutations).toEqual([
        "https://noxhub.invalid/api/v1/publish/attempts/sibling-original/recover",
      ]);
      expect(messages.join("\n")).toContain("Cannot bind the original attempt");
      expect(messages.join("\n")).toContain(
        `registry state ${state === "legacy-not-found" ? "unpublished" : state}`,
      );
    },
  );

  it.each(["pending", "published"])(
    "verifies a recorded %s receipt against public state",
    async (recorded) => {
      const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          name: pending.name,
          version,
          state: "failed",
          recoverable: false,
          attemptId: pending.attemptId,
        }),
      );
      await expect(
        executeNoxHubRecoveryManifest({
          manifest: createNoxHubRecoveryManifest(transactions, [
            { ...pending, publicationStatus: recorded },
          ]),
          reason: "Recovery",
          token: "fixture-token",
          fetchImpl,
        }),
      ).rejects.toThrow("not recoverable");
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );

  it("explains recovery before sending its mutation", async () => {
    const messages: string[] = [];
    const fetchImpl = vi.fn<typeof fetch>(async (_input, init) => {
      if (init?.method === "POST") {
        expect(messages.at(-1)).toContain(`recover sealed attempt ${pending.attemptId}`);
        return Response.json({
          name: pending.name,
          version,
          recoveredFromAttemptId: pending.attemptId,
          attemptId: "attempt-2",
          publicationStatus: "published",
        });
      }
      return Response.json({
        name: pending.name,
        version,
        state: "failed",
        recoverable: true,
        attemptId: pending.attemptId,
      });
    });
    await executeNoxHubRecoveryManifest({
      manifest: createNoxHubRecoveryManifest(transactions, [pending]),
      reason: "Recovery",
      token: "fixture-token",
      fetchImpl,
      report: (message: string) => messages.push(message),
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("hands pending finalization to the existing worker without creating a successor", async () => {
    const messages: string[] = [];
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          name: pending.name,
          version,
          state: "pending",
          stage: "finalization",
          attemptId: pending.attemptId,
        }),
      )
      .mockResolvedValueOnce(Response.json({ name: pending.name, version, state: "published" }));
    const result = await executeNoxHubRecoveryManifest({
      manifest: createNoxHubRecoveryManifest(transactions, [pending]),
      reason: "Recovery",
      token: "fixture-token",
      fetchImpl,
      wait: async () => {},
      report: (message: string) => messages.push(message),
    });
    expect(result).toEqual({ schemaVersion: 1, complete: true, recovered: [] });
    expect(fetchImpl.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(messages.join("\n")).toContain("finalizer");
    expect(messages.join("\n")).toContain("verified");
    expect(messages.filter((message) => message.includes("finalizer"))).toHaveLength(1);
  });

  it("recovers with current publisher authority without private original attempt access", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const requests: Array<{ url: string; method: string; body?: string }> = [];
    let publicationRequest = 0;
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
      const body = typeof init?.body === "string" ? init.body : undefined;
      requests.push({ url, method: init?.method ?? "GET", body });
      if (url.endsWith("/publication")) {
        publicationRequest += 1;
        if (publicationRequest === 2) {
          return Response.json({
            name: pending.name,
            version,
            state: "failed",
            recoverable: true,
          });
        }
        return Response.json({
          name: pending.name,
          version,
          ...(publicationRequest < 4
            ? { state: "failed", attemptId: "attempt-1", recoverable: true }
            : { state: "published" }),
        });
      }
      if (init?.method === "POST") {
        return Response.json({
          recoveredFromAttemptId: "attempt-1",
          attemptId: "attempt-2",
          name: pending.name,
          version,
          publicationStatus: "pending",
        });
      }
      if (url.endsWith("/attempt-2")) {
        return Response.json({
          attemptId: "attempt-2",
          name: pending.name,
          version,
          publicationStatus: "pending",
        });
      }
      return new Response("Not found", { status: 404 });
    };
    const result = await executeNoxHubRecoveryManifest({
      manifest,
      reason: "Parent failed after sealed staging",
      token: "fixture-token",
      registry: "https://noxhub.example",
      fetchImpl,
      wait: async () => {},
    });
    expect(result).toMatchObject({ complete: true, recovered: [{ attemptId: "attempt-2" }] });
    expect(requests).toEqual([
      {
        url: `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}/publication`,
        method: "GET",
        body: undefined,
      },
      {
        url: "https://noxhub.example/api/v1/publish/attempts/attempt-1/recover",
        method: "POST",
        body: JSON.stringify({ manualOverrideReason: "Parent failed after sealed staging" }),
      },
      {
        url: `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}/publication`,
        method: "GET",
        body: undefined,
      },
      {
        url: "https://noxhub.example/api/v1/publish/attempts/attempt-2",
        method: "GET",
        body: undefined,
      },
      {
        url: `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}/publication`,
        method: "GET",
        body: undefined,
      },
      {
        url: "https://noxhub.example/api/v1/publish/attempts/attempt-2",
        method: "GET",
        body: undefined,
      },
      {
        url: `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}/publication`,
        method: "GET",
        body: undefined,
      },
    ]);
  });

  it("leaves an unrelated replacement attempt to authoritative recovery validation", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          name: pending.name,
          version,
          state: "failed",
          attemptId: "attempt-2",
          recoverable: true,
        }),
      )
      .mockResolvedValueOnce(new Response("Recovery replay binding changed", { status: 409 }));
    await expect(
      executeNoxHubRecoveryManifest({
        manifest,
        reason: "Parent failed after sealed staging",
        token: "fixture-token",
        fetchImpl,
      }),
    ).rejects.toThrow("HTTP 409");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      "https://noxhub.invalid/api/v1/publish/attempts/attempt-1/recover",
    );
  });

  it("reattaches to an idempotent recovery after an interrupted executor", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          name: pending.name,
          version,
          state: "pending",
          stage: "checks",
          attemptId: "attempt-2",
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          recoveredFromAttemptId: pending.attemptId,
          attemptId: "attempt-2",
          name: pending.name,
          version,
          publicationStatus: "pending",
          reused: true,
        }),
      )
      .mockResolvedValueOnce(Response.json({ name: pending.name, version, state: "published" }));
    const result = await executeNoxHubRecoveryManifest({
      manifest,
      reason: "Parent failed after sealed staging",
      token: "fixture-token",
      fetchImpl,
      wait: async () => {},
    });
    expect(result).toMatchObject({ complete: true, recovered: [{ attemptId: "attempt-2" }] });
    expect(fetchImpl.mock.calls.map(([, init]) => init?.method ?? "GET")).toEqual([
      "GET",
      "POST",
      "GET",
    ]);
  });

  it.each([
    { name: "anonymous failure", publication: { recoverable: false } },
    {
      name: "stale original attempt",
      publication: { attemptId: pending.attemptId, recoverable: true },
    },
  ])("reports the current recovery failure behind $name", async ({ publication }) => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const attempt = {
      attemptId: "attempt-2",
      name: pending.name,
      version,
      publicationStatus: "pending",
    };
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          name: pending.name,
          version,
          state: "failed",
          attemptId: pending.attemptId,
          recoverable: true,
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ ...attempt, recoveredFromAttemptId: pending.attemptId }),
      )
      .mockResolvedValueOnce(
        Response.json({ name: pending.name, version, state: "failed", ...publication }),
      )
      .mockResolvedValueOnce(Response.json({ ...attempt, publicationStatus: "failed" }));
    await expect(
      executeNoxHubRecoveryManifest({
        manifest,
        reason: "Parent failed after sealed staging",
        token: "fixture-token",
        fetchImpl,
      }),
    ).rejects.toThrow(`NoxHub recovery failed: ${pending.name}.`);
    expect(fetchImpl).toHaveBeenCalledTimes(4);
  });

  it.each([
    {
      name: "current publication state",
      publication: "published",
      exact: undefined,
      recovers: false,
    },
    {
      name: "legacy publication-route 404",
      publication: "not-found",
      exact: "published",
      recovers: false,
    },
    {
      name: "legacy version JSON on the publication route",
      publication: "version",
      exact: "not-found",
      recovers: true,
    },
  ])("resolves $name before recovery", async (testCase) => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const requests: Array<{ url: string; method: string }> = [];
    const result = await executeNoxHubRecoveryManifest({
      manifest,
      reason: "Parent failed after sealed staging",
      token: "fixture-token",
      registry: "https://noxhub.example",
      fetchImpl: async (input, init) => {
        const url = input instanceof Request ? input.url : String(input);
        const method = init?.method ?? "GET";
        requests.push({ url, method });
        if (method === "POST") {
          return Response.json({
            recoveredFromAttemptId: pending.attemptId,
            attemptId: "attempt-2",
            name: pending.name,
            version,
            publicationStatus: "published",
          });
        }
        if (url.endsWith("/publication")) {
          if (testCase.publication === "not-found") {
            return new Response("Not found", { status: 404 });
          }
          return Response.json(
            testCase.publication === "published"
              ? { name: pending.name, version, state: "published" }
              : { version },
          );
        }
        expect(url).toBe(
          `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}`,
        );
        return testCase.exact === "published"
          ? Response.json({ version })
          : new Response("Not found", { status: 404 });
      },
      wait: async () => {},
    });
    expect(result).toMatchObject({
      schemaVersion: 1,
      complete: true,
      recovered: testCase.recovers ? [{ attemptId: "attempt-2" }] : [],
    });
    expect(requests).toEqual([
      {
        url: `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}/publication`,
        method: "GET",
      },
      ...(testCase.exact
        ? [
            {
              url: `https://noxhub.example/api/v1/packages/${encodeURIComponent(pending.name)}/versions/${version}`,
              method: "GET",
            },
          ]
        : []),
      ...(testCase.recovers
        ? [
            {
              url: "https://noxhub.example/api/v1/publish/attempts/attempt-1/recover",
              method: "POST",
            },
          ]
        : []),
    ]);
  });

  it("waits through a legacy pending recovery conflict", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const responses = [
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      new Response("Attempt is still pending", {
        status: 409,
        headers: { "Retry-After": "10" },
      }),
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      Response.json({ version }),
    ];
    const fetchImpl = vi.fn<typeof fetch>(async () => responses.shift()!);
    const wait = vi.fn(async () => {});
    const result = await executeNoxHubRecoveryManifest({
      manifest,
      reason: "Parent failed after sealed staging",
      token: "fixture-token",
      fetchImpl,
      wait,
    });
    expect(result).toEqual({ schemaVersion: 1, complete: true, recovered: [] });
    expect(fetchImpl).toHaveBeenCalledTimes(7);
    expect(wait).toHaveBeenCalledWith(10_000);
  });

  it("does not retry a permanent legacy recovery conflict", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Recovery replay binding changed", { status: 409 }))
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }))
      .mockResolvedValueOnce(new Response("Not found", { status: 404 }));
    await expect(
      executeNoxHubRecoveryManifest({
        manifest,
        reason: "Parent failed after sealed staging",
        token: "fixture-token",
        fetchImpl,
      }),
    ).rejects.toThrow("HTTP 409");
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });

  it("accepts publication that wins a legacy recovery conflict race", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const responses = [
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      new Response("Attempt is no longer recoverable", { status: 409 }),
      new Response("Not found", { status: 404 }),
      Response.json({ version }),
    ];
    const result = await executeNoxHubRecoveryManifest({
      manifest,
      reason: "Parent failed after sealed staging",
      token: "fixture-token",
      fetchImpl: vi.fn<typeof fetch>(async () => responses.shift()!),
    });
    expect(result).toEqual({ schemaVersion: 1, complete: true, recovered: [] });
    expect(responses).toEqual([]);
  });

  it("does not honor Retry-After beyond the recovery deadline", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const responses = [
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      new Response("Attempt is still pending", {
        status: 409,
        headers: { "Retry-After": "10" },
      }),
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
    ];
    const wait = vi.fn(async () => {});
    await expect(
      executeNoxHubRecoveryManifest({
        manifest,
        reason: "Parent failed after sealed staging",
        token: "fixture-token",
        fetchImpl: vi.fn<typeof fetch>(async () => responses.shift()!),
        timeoutMilliseconds: 5_000,
        wait,
      }),
    ).rejects.toThrow(`NoxHub recovery timed out: ${pending.name}.`);
    expect(wait).not.toHaveBeenCalled();
  });

  it("reports a failed recovery through a legacy publication fallback", async () => {
    const manifest = createNoxHubRecoveryManifest(transactions, [pending]);
    const attempt = {
      attemptId: "attempt-2",
      name: pending.name,
      version,
    };
    const responses = [
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      Response.json({
        ...attempt,
        recoveredFromAttemptId: pending.attemptId,
        publicationStatus: "pending",
      }),
      new Response("Not found", { status: 404 }),
      new Response("Not found", { status: 404 }),
      Response.json({ ...attempt, publicationStatus: "failed" }),
    ];
    await expect(
      executeNoxHubRecoveryManifest({
        manifest,
        reason: "Parent failed after sealed staging",
        token: "fixture-token",
        fetchImpl: vi.fn<typeof fetch>(async () => responses.shift()!),
      }),
    ).rejects.toThrow(`NoxHub recovery failed: ${pending.name}.`);
    expect(responses).toEqual([]);
  });

  it("keeps automated recovery behind approval and preserves the manifest before cancellation", () => {
    const workflow = (name: string) =>
      parse(readFileSync(`.github/workflows/${name}.yml`, "utf8")).jobs;
    type Step = { name?: string; run?: string; "continue-on-error"?: boolean };
    const named = (steps: Step[], name: string) => steps.find((step) => step.name === name)!;
    const before = (steps: Step[], first: string, last: string) => {
      const names = steps.map((step) => step.name);
      expect(names.indexOf(first)).toBeLessThan(names.indexOf(last));
    };
    const recovery = workflow("plugin-noxhub-recovery").recover;
    expect(recovery.environment).toBe("noxhub-plugin-release");
    before(
      recovery.steps,
      "Validate original sealed authority and exact recovery roster",
      "Recover every non-public exact attempt",
    );
    expect(named(recovery.steps, "Recover every non-public exact attempt").run).toContain(
      "plugin-noxhub-recovery.mjs execute",
    );

    const release = workflow("noxil-release-publish");
    const cleanup = release.cleanup_noxhub.steps;
    const download = "Download sealed recovery manifest before cancellation";
    before(cleanup, download, "Cancel unfinished NoxHub children");
    before(cleanup, "Upload sealed cleanup evidence", "Cancel unfinished NoxHub children");
    expect(named(cleanup, download)["continue-on-error"]).toBe(true);
    expect(release).not.toHaveProperty("verify_noxhub_publication");

    const child = workflow("plugin-noxhub-release").seal_noxhub_recovery_manifest.steps;
    expect(child.at(-1).with.name).toContain("noxil-noxhub-recovery-manifest-");
    expect(named(child, "Download package publication receipts")["continue-on-error"]).toBe(true);
  });
});
