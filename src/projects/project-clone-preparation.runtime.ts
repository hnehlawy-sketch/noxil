import path from "node:path";
import { statIfExists } from "../infra/path-existence.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import type { NoxilStateDatabaseOptions } from "../state/noxil-state-db.js";
import { captureNoxilStateWorkerContext } from "../state/noxil-state-worker-context.js";
import type { ProjectRegistryIdentity } from "./project-registry.types.js";

const log = createSubsystemLogger("projects/clone-history");

/** History recovery is operator-owned: an unshallow can occupy the checkout lease for minutes. */
export async function warnIfProjectCloneShallow(
  repoRoot: string,
  options: Pick<NoxilStateDatabaseOptions, "path" | "env"> & {
    commonDir?: string;
    source?: ProjectRegistryIdentity["source"];
  },
): Promise<void> {
  if (options.source && options.source !== "cloned") {
    return;
  }
  try {
    if (
      !(await statIfExists(path.join(options.commonDir ?? path.join(repoRoot, ".git"), "shallow")))
    ) {
      return;
    }
    if (!options.source) {
      const context = captureNoxilStateWorkerContext(options);
      const { executeNoxilStateWorker } =
        await import("../state/noxil-state-worker-store.js");
      if (
        !(await executeNoxilStateWorker(context, {
          type: "projects.findByRoot",
          input: { repoRoot, source: "cloned" },
        }))
      ) {
        return;
      }
    }
    log.warn(
      `Managed project clone ${repoRoot} has shallow history; continuing without repair. Run noxil doctor --fix during a maintenance window to restore full history while retaining blob:none.`,
    );
  } catch (error) {
    // A diagnostic must not turn an otherwise usable checkout into a failed user turn.
    log.warn(
      `Could not inspect clone history at ${repoRoot}; continuing. Run noxil doctor to diagnose.`,
      { error: String(error) },
    );
  }
}
