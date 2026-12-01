import { stableStringify } from "@noxil/normalization-core";
import { redactConfigObject } from "../../config/redact-snapshot.js";
import type { NoxilConfig } from "../../config/types.noxil.js";
import { sha256Hex } from "../../infra/crypto-digest.js";

let configFingerprints = new WeakMap<NoxilConfig, string>();

export function fingerprintSkillSnapshotConfig(config: NoxilConfig): string {
  const cached = configFingerprints.get(config);
  if (cached) {
    return cached;
  }
  const fingerprint = sha256Hex(stableStringify(redactConfigObject(config)));
  configFingerprints.set(config, fingerprint);
  return fingerprint;
}

export function resetSkillSnapshotConfigFingerprintCache(): void {
  configFingerprints = new WeakMap();
}
