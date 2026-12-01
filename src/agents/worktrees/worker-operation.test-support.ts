import { vi } from "vitest";
import * as stateWorker from "../../state/noxil-state-worker-store.js";
import type { DomainScope } from "../../state/noxil-state-worker-store.types.js";

type OperationOptions = Parameters<typeof stateWorker.runNoxilStateWorkerOperation>[2];

export function interceptWorktreeWorkerOperation(
  intercept: (execute: DomainScope["execute"]) => DomainScope["execute"],
  configure?: (options: OperationOptions) => OperationOptions,
) {
  const run = stateWorker.runNoxilStateWorkerOperation;
  return vi
    .spyOn(stateWorker, "runNoxilStateWorkerOperation")
    .mockImplementation((context, operation, options) =>
      run(
        context,
        (scope) => operation({ execute: intercept(scope.execute.bind(scope)) }),
        configure ? configure(options) : options,
      ),
    );
}
