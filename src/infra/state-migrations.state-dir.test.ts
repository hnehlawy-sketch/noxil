import fs from "node:fs";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { withTestDir } from "../test-helpers/temp-dir.js";
let { autoMigrateLegacyStateDir } = await import("./state-migrations.state-dir.js");

function stateDirFixture(root: string) {
  return {
    root,
    legacyDir: path.join(root, ".openclaw"),
    targetDir: path.join(root, ".noxil"),
    read: (file: string) => fs.readFileSync(file, "utf8"),
    write: (file: string, bytes: string | Buffer) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes);
    },
    migrate: (env: NodeJS.ProcessEnv = {}) =>
      autoMigrateLegacyStateDir({ env, homedir: () => root }),
  };
}

async function withStateDirFixture(
  run: (fixture: ReturnType<typeof stateDirFixture>) => Promise<void>,
) {
  vi.resetModules();
  ({ autoMigrateLegacyStateDir } = await import("./state-migrations.state-dir.js"));
  await withTestDir({ prefix: "noxil-state-dir-" }, async (root) => {
    await run(stateDirFixture(root));
  });
}

it.each(["config", "environment"])(
  "preserves retired OAuth sidecars selected by %s and reports their relocated recovery path",
  (selection) =>
    withStateDirFixture(async ({ root, legacyDir, targetDir, write, read, migrate }) => {
      const oauthDir = path.join(legacyDir, "oauth$old");
      const sidecarPath = path.join(oauthDir, "auth-profiles", `${"a".repeat(32)}.json`);
      const sidecarBytes = Buffer.from("retired encrypted bytes\u0000not parsed\n");
      const env: NodeJS.ProcessEnv = {
        HOME: root,
        ...(selection === "environment" ? { NOXIL_OAUTH_DIR: oauthDir } : {}),
      };
      write(sidecarPath, sidecarBytes);
      const oauthRef = {
        source: "noxil-credentials",
        provider: "openai-codex",
        id: "a".repeat(32),
      };
      write(
        path.join(legacyDir, "agents/main/agent/auth-profiles.json"),
        JSON.stringify({
          profiles: {
            "openai-codex:default": { type: "oauth", provider: "openai-codex", oauthRef },
          },
        }),
      );
      const configPath = path.join(legacyDir, "noxil.json");
      const configBytes = JSON.stringify(
        selection === "config"
          ? { env: { vars: { NOXIL_OAUTH_DIR: "~/.openclaw/oauth$old" } } }
          : {},
      );
      write(configPath, configBytes);
      const envBefore = { ...env };

      const result = await migrate(env);
      const movedOAuthDir = path.join(targetDir, "oauth$old");
      expect(result).toMatchObject({ migrated: true, skipped: false });
      expect(result.warnings).toEqual([
        expect.stringContaining(`NOXIL_OAUTH_DIR='${movedOAuthDir}' noxil doctor --fix`),
      ]);
      expect(result.warnings[0]).toContain(oauthDir);
      expect(result.warnings[0]).toContain("update the configured NOXIL_OAUTH_DIR");
      expect(fs.existsSync(legacyDir)).toBe(true);
      expect(fs.readFileSync(path.join(oauthDir, "auth-profiles", `${"a".repeat(32)}.json`))).toEqual(
        sidecarBytes,
      );
      expect(
        fs.readFileSync(path.join(movedOAuthDir, "auth-profiles", `${"a".repeat(32)}.json`)),
      ).toEqual(sidecarBytes);
      expect(read(path.join(targetDir, "noxil.json"))).toBe(configBytes);
      expect(env).toEqual(envBefore);
    }),
);

it("skips a legacy symlinked state dir when it points outside supported legacy roots", () =>
  withStateDirFixture(async ({ root, legacyDir: legacySymlink, write, read, migrate }) => {
    const legacyDir = path.join(root, "legacy-state-source");
    write(path.join(legacyDir, "marker.txt"), "ok");
    const dirLinkType = process.platform === "win32" ? "junction" : "dir";
    fs.symlinkSync(legacyDir, legacySymlink, dirLinkType);

    const result = await migrate();

    expect(result.migrated).toBe(false);
    expect(result.warnings).toEqual([
      `Legacy state path is not a directory: ${legacySymlink}; move it manually before rerunning Doctor.`,
    ]);
    expect(read(path.join(legacyDir, "marker.txt"))).toBe("ok");
    expect(read(path.join(legacySymlink, "marker.txt"))).toBe("ok");
  }));

it("preserves both directories when the canonical root already exists", () =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, read, migrate }) => {
    fs.mkdirSync(legacyDir, { recursive: true });
    write(path.join(targetDir, "noxil.json"), "{}");
    const result = await migrate();

    expect(result).toMatchObject({ migrated: false, skipped: false, changes: [] });
    expect(result.warnings).toEqual([]);
    expect(result.notices).toBeUndefined();
    expect(fs.lstatSync(legacyDir).isDirectory()).toBe(true);
    expect(fs.readdirSync(legacyDir)).toEqual([]);
    expect(read(path.join(targetDir, "noxil.json"))).toBe("{}");
  }));

it.each(["NOXIL_STATE_DIR", "NOXIL_HOME", "NOXIL_CONFIG_PATH"])(
  "skips state-dir migration when %s is explicitly set",
  (selector) =>
    withStateDirFixture(async ({ root, legacyDir, migrate }) => {
      fs.mkdirSync(legacyDir, { recursive: true });
      const result = await migrate({ [selector]: path.join(root, "custom-state") });
      expect(result).toEqual({ migrated: false, skipped: true, changes: [], warnings: [] });
      expect(fs.existsSync(legacyDir)).toBe(true);
    }),
);

it.each([
  ["plugins/installs.json", '{"records":{"demo":{"source":"npm","spec":"demo@1.0.0"}}}'],
  ["session-delivery-queue/pending.json", '{"id":"retired","payloads":[{"text":"preserve"}]}\n'],
])("relocates %s unchanged for Doctor repair", (relative, source) =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, migrate }) => {
    const sourcePath = path.join(legacyDir, relative);
    write(path.join(legacyDir, "marker.txt"), "ok");
    write(sourcePath, source);
    expect(await migrate()).toMatchObject({ migrated: true, skipped: false, warnings: [] });
    expect(fs.readFileSync(sourcePath)).toEqual(Buffer.from(source));
    expect(fs.readFileSync(path.join(targetDir, relative))).toEqual(Buffer.from(source));
    expect(fs.readFileSync(path.join(targetDir, "marker.txt"), "utf8")).toBe("ok");
    expect(fs.existsSync(`${sourcePath}.migrated`)).toBe(false);
    expect(fs.existsSync(path.join(targetDir, "state", "noxil.sqlite"))).toBe(false);
  }),
);

it("copies an old-only state dir, keeps the original, and reports one plain notice", () =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, read, migrate }) => {
    write(path.join(legacyDir, "marker.txt"), "old");
    const result = await migrate();
    expect(result).toMatchObject({
      migrated: true,
      skipped: false,
      warnings: [],
      notices: ["We copied your old OpenClaw data. The original is still there."],
    });
    expect(read(path.join(legacyDir, "marker.txt"))).toBe("old");
    expect(read(path.join(targetDir, "marker.txt"))).toBe("old");
    expect(fs.readdirSync(path.dirname(targetDir)).filter((n) => n.includes(".copying-"))).toEqual(
      [],
    );
  }));

it("does nothing when only the new state dir exists", () =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, read, migrate }) => {
    write(path.join(targetDir, "marker.txt"), "new");
    const result = await migrate();
    expect(result).toMatchObject({ migrated: false, changes: [], warnings: [] });
    expect(result.notices).toBeUndefined();
    expect(fs.existsSync(legacyDir)).toBe(false);
    expect(read(path.join(targetDir, "marker.txt"))).toBe("new");
  }));

it("does nothing when both state dirs exist", () =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, read, migrate }) => {
    write(path.join(legacyDir, "marker.txt"), "old");
    write(path.join(targetDir, "marker.txt"), "new");
    const result = await migrate();
    expect(result).toMatchObject({ migrated: false, changes: [], warnings: [] });
    expect(result.notices).toBeUndefined();
    expect(read(path.join(legacyDir, "marker.txt"))).toBe("old");
    expect(read(path.join(targetDir, "marker.txt"))).toBe("new");
  }));

it("saves a one-time notice in the new state dir only when a copy happened", () =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, migrate }) => {
    write(path.join(legacyDir, "marker.txt"), "old");
    await migrate();
    const { openNoxilNotices } = await import("../noxil/notices/notices.js");
    const notices = openNoxilNotices(targetDir);
    expect(notices.list()).toEqual([
      {
        id: "legacy-state-copy",
        text: "We copied your old OpenClaw data. The original is still there.",
      },
    ]);
    notices.dismiss("legacy-state-copy");
    expect(openNoxilNotices(targetDir).list()).toEqual([]);
  }));

it("saves no notice when both state dirs exist", () =>
  withStateDirFixture(async ({ legacyDir, targetDir, write, migrate }) => {
    write(path.join(legacyDir, "marker.txt"), "old");
    write(path.join(targetDir, "marker.txt"), "new");
    await migrate();
    expect(fs.existsSync(path.join(targetDir, "notices.json"))).toBe(false);
  }));
