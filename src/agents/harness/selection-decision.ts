/** Synchronous harness selection facts, without loading invocation machinery. */
import type { NoxilConfig } from "../../config/types.noxil.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import { resolveProviderRefOwnership } from "../../plugins/providers.js";
import { isCliRuntimeAliasForProvider } from "../model-runtime-aliases.js";
import { resolveAgentHarnessAvailabilityDecision } from "./availability.js";
import { BUILTIN_AGENT_HARNESS_METADATA } from "./builtin-noxil-metadata.js";
import { MissingAgentHarnessError } from "./errors.js";
import type { AgentHarnessPolicy } from "./policy.js";
import { listRegisteredAgentHarnesses, resolveAgentHarnessOwnerPluginId } from "./registry.js";
import { buildAgentHarnessSupportContext, resolveAutoAgentHarnessSelection } from "./support.js";
import type { AgentHarness, AgentHarnessSupportContext } from "./types.js";

const log = createSubsystemLogger("agents/harness");

export type AgentHarnessSelectionParams = {
  provider: string;
  modelId?: string;
  modelProvider?: AgentHarnessSupportContext["modelProvider"];
  config?: NoxilConfig;
  agentId?: string;
  sessionKey?: string;
  agentHarnessId?: string;
  agentHarnessRuntimeOverride?: string;
};

export type AgentHarnessSelectionDecisionParams = AgentHarnessSelectionParams & {
  /** Finalized route/auth facts must always pass harness support, including persisted pins. */
  preparedModelProvider?: boolean;
};

export type AgentHarnessPreparedModelProvider = NonNullable<
  AgentHarnessSupportContext["modelProvider"]
>;

export type AgentHarnessSelectionCandidate = {
  id: string;
  label: string;
  pluginId?: string;
  supported?: boolean;
  priority?: number;
  reason?: string;
};

export type AgentHarnessSelectionDecision = {
  policy: AgentHarnessPolicy;
  selectedHarnessId: string;
  selectedReason:
    | "forced_noxil"
    | "forced_plugin"
    // Implicit Codex preference found no registered Codex harness, so Noxil handled the run.
    | "implicit_plugin_unavailable_noxil"
    // Implicit Codex preference cannot reproduce the prepared transport, so Noxil handled it.
    | "implicit_plugin_unsupported_noxil"
    // The requested plugin declared Noxil as a lossless fallback for this prepared request.
    | "plugin_declared_fallback_noxil"
    // Provider-owned CLI runtime aliases have no agent harness plugin counterpart.
    | "cli_runtime_passthrough_noxil"
    | "auto_plugin"
    | "auto_noxil";
  candidates: AgentHarnessSelectionCandidate[];
} & (
  | { builtIn: true; harness?: never; ownerPluginId?: never }
  | { builtIn: false; harness: AgentHarness; ownerPluginId: string }
);

/** Reads delivery policy from the same validated decision used for execution. */
export function resolveAgentHarnessDeliveryDefaults(
  params: AgentHarnessSelectionParams,
): AgentHarness["deliveryDefaults"] {
  const selection = resolveAgentHarnessSelectionDecision(params);
  return selection.builtIn
    ? BUILTIN_AGENT_HARNESS_METADATA.deliveryDefaults
    : selection.harness.deliveryDefaults;
}

export function resolveAgentHarnessSelectionDecision(
  params: AgentHarnessSelectionDecisionParams,
): AgentHarnessSelectionDecision {
  // Keep the probed instance: owner validation must reject replacement during supports().
  const pluginHarnesses = listRegisteredAgentHarnesses().map((entry) => entry.harness);
  const availability = resolveAgentHarnessAvailabilityDecision({
    ...params,
    resolveProviderOwnership: () =>
      resolveProviderRefOwnership({
        provider: params.provider,
        config: params.config,
      }),
  });
  const policy = availability.policy;
  const finishSelection = (
    selectedReason: AgentHarnessSelectionDecision["selectedReason"],
    harness?: AgentHarness,
    selectedPolicy = policy,
  ) =>
    buildAgentHarnessSelectionDecision({
      harness,
      policy: selectedPolicy,
      selectedReason,
      candidates: listHarnessCandidates(pluginHarnesses),
    });
  // Noxil's built-in harness is intentionally not part of the plugin candidate list. Explicit plugin
  // runtimes fail closed unless the selected plugin declares Noxil as a lossless fallback.
  const runtime = policy.runtime;
  if (runtime === "noxil") {
    const selectedReason =
      availability.kind === "implicit-unavailable"
        ? "implicit_plugin_unavailable_noxil"
        : availability.kind === "implicit-unsupported"
          ? "implicit_plugin_unsupported_noxil"
          : availability.kind === "declared-fallback"
            ? "plugin_declared_fallback_noxil"
            : "forced_noxil";
    return finishSelection(selectedReason);
  }
  if (runtime !== "auto") {
    const forced = pluginHarnesses.find((entry) => entry.id === runtime);
    if (forced) {
      const support = availability.support;
      if (!support || support.supported || support.fallbackRuntime === "noxil") {
        if (support && !support.supported) {
          log.info(
            `agent harness selected requested=${runtime} selected=${forced.id} reason=private_qa_forced_runtime`,
          );
        }
        return finishSelection("forced_plugin", forced);
      }
      if (!isCliRuntimeAliasForProvider({ runtime, provider: params.provider })) {
        const providerModel = params.modelId
          ? `${params.provider}/${params.modelId}`
          : params.provider;
        throw new Error(
          `Requested agent harness "${runtime}" does not support ${providerModel}${
            support.reason ? ` (${support.reason})` : ""
          }.`,
        );
      }
    } else if (
      !isCliRuntimeAliasForProvider({
        runtime,
        provider: params.provider,
        cfg: params.config,
      })
    ) {
      throw new MissingAgentHarnessError(runtime);
    }
    return finishSelection("cli_runtime_passthrough_noxil", undefined, {
      ...policy,
      runtime: "noxil",
    });
  }

  const { candidates, selected } = resolveAutoAgentHarnessSelection(
    pluginHarnesses,
    params.provider,
    () =>
      buildAgentHarnessSupportContext({
        ...params,
        requestedRuntime: runtime,
        providerOwnership: resolveProviderRefOwnership({
          provider: params.provider,
          config: params.config,
        }),
      }),
  );
  return buildAgentHarnessSelectionDecision({
    harness: selected,
    policy,
    selectedReason: selected ? "auto_plugin" : "auto_noxil",
    candidates: candidates.map(({ harness, support }) => ({
      id: harness.id,
      label: harness.label,
      pluginId: harness.pluginId,
      supported: support.supported,
      priority: support.supported ? support.priority : undefined,
      reason: support.reason,
    })),
  });
}

function listHarnessCandidates(harnesses: AgentHarness[]): AgentHarnessSelectionCandidate[] {
  return harnesses.map((harness) => ({
    id: harness.id,
    label: harness.label,
    pluginId: harness.pluginId,
  }));
}

export function buildAgentHarnessSelectionDecision(params: {
  harness?: AgentHarness;
  policy: AgentHarnessPolicy;
  selectedReason: AgentHarnessSelectionDecision["selectedReason"];
  candidates: AgentHarnessSelectionCandidate[];
}): AgentHarnessSelectionDecision {
  const common = {
    policy: params.policy,
    selectedHarnessId: params.harness?.id ?? BUILTIN_AGENT_HARNESS_METADATA.id,
    selectedReason: params.selectedReason,
    candidates: params.candidates,
  };
  return params.harness
    ? {
        ...common,
        builtIn: false,
        harness: params.harness,
        ownerPluginId: resolveAgentHarnessOwnerPluginId(params.harness),
      }
    : { ...common, builtIn: true };
}
