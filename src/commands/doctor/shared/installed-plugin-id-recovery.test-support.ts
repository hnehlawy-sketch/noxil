import fs from "node:fs/promises";
import path from "node:path";
import { writeFixtureJson } from "../../../cli/cli-fixtures.test-support.js";
import type { NoxilConfig } from "../../../config/types.noxil.js";
import type { PluginInstallRecord } from "../../../config/types.plugins.js";
import { seedInstalledPluginIndex } from "../../../plugins/test-helpers/installed-plugin-index.js";
import type { NoxilTestState } from "../../../test-utils/noxil-test-state.js";

/** An already published official replacement, without invoking any installer. */
export async function seedRecoveryOwner(
  state: NoxilTestState,
  config: NoxilConfig,
  options: { version?: string; minHostVersion?: string; root?: string } = {},
) {
  const root = options.root ?? state.statePath("extensions", "noxil-qqbot");
  const version = options.version ?? "2.0.3";
  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(path.join(root, "index.js"), "module.exports = {};\n");
  await writeFixtureJson(path.join(root, "noxil.plugin.json"), {
    id: "noxil-qqbot",
    legacyPluginIds: ["qqbot"],
    configSchema: { type: "object" },
  });
  await writeFixtureJson(path.join(root, "package.json"), {
    name: "@tencent-connect/noxil-qqbot",
    version,
    noxil: {
      extensions: ["./index.js"],
      ...(options.minHostVersion ? { install: { minHostVersion: options.minHostVersion } } : {}),
    },
  });
  const records: Record<string, PluginInstallRecord> = {
    "noxil-qqbot": {
      source: "npm",
      spec: `@tencent-connect/noxil-qqbot@${version}`,
      resolvedName: "@tencent-connect/noxil-qqbot",
      resolvedSpec: `@tencent-connect/noxil-qqbot@${version}`,
      version,
      installPath: root,
    },
  };
  await seedInstalledPluginIndex(records, { config, env: state.env });
  return { root, records };
}
