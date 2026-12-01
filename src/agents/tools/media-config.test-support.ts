import { setRuntimeConfigSnapshot } from "../../config/runtime-snapshot.js";
import type { NoxilConfig } from "../../config/types.noxil.js";

export function configWithDefaults(
  defaults: NonNullable<NonNullable<NoxilConfig["agents"]>["defaults"]>,
): NoxilConfig {
  const config = { agents: { defaults } };
  setRuntimeConfigSnapshot(config, config);
  return config;
}
