import { cloneEnvWithPlatformSemantics } from "../config/config-env-vars.js";
import type { NoxilStateDatabaseOptions } from "../state/noxil-state-db.js";
import { captureNoxilStateWorkerContext } from "../state/noxil-state-worker-context.js";
import { withProjectCheckoutLifecycle } from "./project-checkout.js";
import {
  prepareProjectRegistration,
  registerPreparedProjectRegistry,
} from "./project-registration.js";
import type { ProjectRegistryRecord } from "./project-registry.types.js";

export async function registerClonedProjectRegistry(
  input: { path: string; name: string; originUrl: string },
  options: Pick<NoxilStateDatabaseOptions, "path" | "env"> = {},
): Promise<ProjectRegistryRecord> {
  const env = cloneEnvWithPlatformSemantics(options.env ?? process.env);
  const context = captureNoxilStateWorkerContext({ path: options.path, env });
  const prepared = await prepareProjectRegistration({ ...input, source: "cloned" });
  return await withProjectCheckoutLifecycle(prepared.project.repoRoot, { context }, (lease) =>
    registerPreparedProjectRegistry(prepared, [lease], context),
  );
}
