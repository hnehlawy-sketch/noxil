import {
  createAliasOnlyPresetAppliers,
  type NoxilConfig,
} from "noxil/plugin-sdk/provider-onboard";
import { DEEPINFRA_DEFAULT_MODEL_REF } from "./provider-static-catalog.js";

export function applyDeepInfraConfig(
  cfg: NoxilConfig,
  modelRef: string = DEEPINFRA_DEFAULT_MODEL_REF,
): NoxilConfig {
  return createAliasOnlyPresetAppliers({ modelRef, alias: "DeepInfra" }).applyConfig(cfg);
}
