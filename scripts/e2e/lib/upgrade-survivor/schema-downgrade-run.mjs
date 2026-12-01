// Install genuine T; its updater prepares T+1 and its resident owns rollback.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runSchemaDowngrade } from "./schema-downgrade.mjs";

assert(
  fs.existsSync("/.dockerenv") || fs.existsSync("/run/.containerenv"),
  "requires an isolated container",
);
const sourceRoot = "/tmp/noxil-release-fixtures";
const source = JSON.parse(fs.readFileSync(path.join(sourceRoot, "downgrade-source.json"), "utf8"));
assert(source.selected, "downgrade was not selected by the schema/migration diff");
const artifacts = process.env.NOXIL_UPGRADE_SURVIVOR_ARTIFACT_ROOT;
assert(artifacts && process.env.NOXIL_CURRENT_PACKAGE_TGZ, "missing release artifacts");
// noxil-temp-dir: allow isolated container owns the complete fixture until removal.
const root = fs.mkdtempSync(path.join(os.tmpdir(), "noxil-schema-downgrade-"));
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([key]) =>
      !key.startsWith("NOXIL_") &&
      !/^npm_config_/iu.test(key) &&
      !["NODE_OPTIONS", "DBUS_SESSION_BUS_ADDRESS", "XDG_RUNTIME_DIR"].includes(key),
  ),
);
Object.assign(env, {
  HOME: path.join(root, "install-home"),
  CI: "true",
  NOXIL_NO_PROMPT: "1",
  NOXIL_NO_ONBOARD: "1",
  NOXIL_DISABLE_BONJOUR: "1",
});
fs.mkdirSync(env.HOME, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });
fs.copyFileSync(
  path.join(sourceRoot, "downgrade-source.json"),
  path.join(artifacts, "downgrade-source.json"),
);
const previousPrefix = path.join(root, "previous");
const npmCache = path.join(root, "npm-cache");
execFileSync(
  "npm",
  [
    "install",
    "--global",
    "--prefix",
    previousPrefix,
    "--cache",
    npmCache,
    path.join(sourceRoot, "previous.tgz"),
    "--no-audit",
    "--no-fund",
  ],
  { env, stdio: "inherit", timeout: 300_000 },
);
await runSchemaDowngrade({
  previousRoot: path.join(previousPrefix, "lib", "node_modules", "noxil"),
  previousPrefix,
  candidateTarball: process.env.NOXIL_CURRENT_PACKAGE_TGZ,
  previousBuild: source.previousBuild,
  candidateBuild: source.candidateBuild,
  npmCache,
  root: path.join(root, "fixture"),
  artifacts,
  env,
});
