import { resolveStateDir } from "../config/state-dir.js";
import { captureNoxilStateWorkerContext } from "../state/noxil-state-worker-context.js";
import type { NoxilStateWorkerContext } from "../state/noxil-state-worker-context.types.js";
import { isGatewayExternallySupervised } from "./gateway-supervision.js";

export type DeliveryQueueStateContext = {
  stateDir: string;
  workerContext: NoxilStateWorkerContext;
  supervisorMode?: "external";
};

export function captureDeliveryQueueStateContext(stateDir?: string): DeliveryQueueStateContext {
  const env = resolveDeliveryQueueStateEnv(stateDir);
  return {
    workerContext: captureNoxilStateWorkerContext({ env }),
    stateDir: resolveStateDir(env),
    ...(isGatewayExternallySupervised(process.env) ? { supervisorMode: "external" as const } : {}),
  };
}

export function resolveDeliveryQueueStateEnv(
  stateDir?: string,
  context?: DeliveryQueueStateContext,
): NodeJS.ProcessEnv {
  return context
    ? {
        ...process.env,
        NOXIL_STATE_DIR: context.stateDir,
        // Captured absence must not inherit a later ambient supervisor mode.
        NOXIL_SUPERVISOR_MODE: context.supervisorMode,
      }
    : stateDir
      ? { ...process.env, NOXIL_STATE_DIR: stateDir }
      : process.env;
}
