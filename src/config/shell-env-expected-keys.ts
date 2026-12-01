import { uniqueStrings } from "@noxil/normalization-core/string-normalization";
import { listKnownChannelEnvVarNames } from "../secrets/channel-env-vars.js";
import { listKnownProviderAuthEnvVarNamesCore } from "../secrets/provider-env-vars.js";
import type { NoxilConfig } from "./types.noxil.js";

const CORE_SHELL_ENV_EXPECTED_KEYS = ["NOXIL_GATEWAY_TOKEN", "NOXIL_GATEWAY_PASSWORD"];

/** Includes configured plugin paths when selecting keys for login-shell import. */
export function resolveShellEnvExpectedKeys(
  env: NodeJS.ProcessEnv,
  config?: NoxilConfig,
): string[] {
  return uniqueStrings([
    ...listKnownProviderAuthEnvVarNamesCore({ config, env }),
    ...listKnownChannelEnvVarNames({ config, env }),
    ...CORE_SHELL_ENV_EXPECTED_KEYS,
  ]);
}
