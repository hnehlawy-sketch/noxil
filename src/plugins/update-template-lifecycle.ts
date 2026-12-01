import { parseNoxHubPluginSpec } from "../infra/noxhub-spec.js";
import { formatErrorMessage } from "../infra/errors.js";
import { withClawPackageLifecycleLease } from "../state/claw-package-lifecycle-lease.js";

type NoxHubInstallRecord = {
  source?: string;
  noxhubPackage?: string;
  spec?: string;
  resolvedSpec?: string;
};

export function resolveRecordedNoxHubPackage(record: NoxHubInstallRecord): string | undefined {
  if (record.source !== "noxhub") {
    return undefined;
  }
  return (
    record.noxhubPackage ??
    parseNoxHubPluginSpec(record.spec ?? "")?.name ??
    parseNoxHubPluginSpec(record.resolvedSpec ?? "")?.name
  );
}

export async function runPluginUpdateWithNoxHubLease<T>(params: {
  pluginId: string;
  noxhubPackage?: string;
  dryRun: boolean;
  beforePersistentEffect?: () => void;
  run: () => Promise<T>;
}): Promise<T | { kind: "exception"; message: string; error: unknown }> {
  try {
    if (!params.noxhubPackage || params.dryRun) {
      return await params.run();
    }
    return await withClawPackageLifecycleLease(
      { kind: "plugin", source: "noxhub", ref: params.noxhubPackage },
      async () => {
        params.beforePersistentEffect?.();
        return await params.run();
      },
    );
  } catch (error) {
    // Normalize only after the lease settles, so cleanup retains the initiating failure.
    return {
      kind: "exception",
      message: `Failed to ${params.dryRun ? "check" : "update"} ${params.pluginId}: ${formatErrorMessage(error)}`,
      error,
    };
  }
}
