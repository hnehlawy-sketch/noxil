import type {
  AgentDatabaseExecutionScope,
  NoxilAgentDatabaseExecution,
} from "../../state/noxil-agent-execution-contract.js";

type ExecutionModule = typeof import("../../state/noxil-agent-execution.js");

/** Keep native execution real while each fixture owns its delivery hooks. */
export function decorateSessionExecutionCaptures(
  actual: ExecutionModule,
  decorateWorker: (worker: AgentDatabaseExecutionScope) => AgentDatabaseExecutionScope,
  release?: (owner: NoxilAgentDatabaseExecution) => Promise<void>,
): Pick<
  ExecutionModule,
  "captureNoxilAgentDatabaseExecution" | "captureNoxilAgentDatabaseExecutionAsync"
> {
  const decorate = <Execution extends NoxilAgentDatabaseExecution>(
    owner: Execution,
  ): Execution => ({
    ...owner,
    get fileIdentity() {
      return owner.fileIdentity;
    },
    runExisting: (source, operation, options) =>
      owner.runExisting(source, (worker) => operation(decorateWorker(worker)), options),
    ...(release ? { release: () => release(owner) } : {}),
  });
  return {
    captureNoxilAgentDatabaseExecution: (
      ...args: Parameters<typeof actual.captureNoxilAgentDatabaseExecution>
    ) => decorate(actual.captureNoxilAgentDatabaseExecution(...args)),
    captureNoxilAgentDatabaseExecutionAsync: async (
      ...args: Parameters<typeof actual.captureNoxilAgentDatabaseExecutionAsync>
    ) => decorate(await actual.captureNoxilAgentDatabaseExecutionAsync(...args)),
  };
}
