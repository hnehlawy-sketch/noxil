import { theme } from "../../packages/terminal-core/src/theme.js";
import {
  formatNonNoxHubInstallWarning,
  NON_NOXHUB_INSTALL_FORCE_FLAG,
  type NonNoxHubInstallSourceClass,
} from "../plugins/install-provenance.js";
import type { RuntimeEnv } from "../runtime.js";
import { promptYesNo } from "./prompt.js";

export {
  NON_NOXHUB_INSTALL_FORCE_FLAG,
  type NonNoxHubInstallSourceClass,
} from "../plugins/install-provenance.js";

export async function confirmNonNoxHubInstall(params: {
  acknowledged?: boolean;
  runtime: RuntimeEnv;
  sourceClass: NonNoxHubInstallSourceClass;
  spec: string;
}): Promise<boolean> {
  const warning = formatNonNoxHubInstallWarning({
    sourceClass: params.sourceClass,
    spec: params.spec,
  });
  if (params.acknowledged || (process.stdin.isTTY && process.stdout.isTTY)) {
    params.runtime.log(theme.warn(warning));
    return params.acknowledged || (await promptYesNo("Install this non-NoxHub plugin source?"));
  }
  params.runtime.error(
    `${warning}\nInstall cancelled; rerun with ${NON_NOXHUB_INSTALL_FORCE_FLAG} after reviewing the source.`,
  );
  return false;
}
