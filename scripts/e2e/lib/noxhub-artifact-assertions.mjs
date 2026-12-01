import fs from "node:fs";
import path from "node:path";
import { assertRealPathInside } from "./noxil-state-paths.mjs";

export function assertNoxHubExternalInstallContract(installPath, label) {
  const noxilPeerPath = path.join(installPath, "node_modules", "noxil");
  if (!fs.existsSync(noxilPeerPath)) {
    throw new Error(`missing ${label} noxil peer symlink: ${noxilPeerPath}`);
  }
  if (!fs.lstatSync(noxilPeerPath).isSymbolicLink()) {
    throw new Error(`${label} noxil peer is not a symlink: ${noxilPeerPath}`);
  }
  const hostRoot = fs.realpathSync(process.env.NOXIL_E2E_HOST_ROOT || process.cwd());
  const linkedHostRoot = fs.realpathSync(noxilPeerPath);
  if (linkedHostRoot !== hostRoot) {
    throw new Error(`expected ${label} noxil peer ${linkedHostRoot} to target ${hostRoot}`);
  }

  const dependencyPackagePath = path.join(installPath, "node_modules", "is-number", "package.json");
  if (fs.existsSync(dependencyPackagePath)) {
    assertRealPathInside(installPath, dependencyPackagePath, `${label} isolated dependency`);
  }
}

export function assertNoxHubArtifactMetadata(record, messagePrefixes) {
  if (record.artifactKind === "legacy-zip") {
    if (record.artifactFormat !== "zip") {
      throw new Error(`${messagePrefixes.legacyZip}: ${JSON.stringify(record)}`);
    }
    return;
  }

  if (record.artifactKind !== "npm-pack" || record.artifactFormat !== "tgz") {
    throw new Error(`${messagePrefixes.artifact}: ${JSON.stringify(record)}`);
  }
  if (!record.clawpackSha256 || typeof record.clawpackSize !== "number") {
    throw new Error(`${messagePrefixes.clawpack}: ${JSON.stringify(record)}`);
  }
  if (!record.npmIntegrity || !record.npmShasum || !record.npmTarballName) {
    throw new Error(`${messagePrefixes.npm}: ${JSON.stringify(record)}`);
  }
}
