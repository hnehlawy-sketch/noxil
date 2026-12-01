/**
 * Shared contract between the noxil-tools MCP stdio entry and the callers
 * that inject it into CLI harness runs. Keep this module free of MCP SDK and
 * tool-runtime imports so CLI-runner prepare paths can build server configs
 * without loading the server.
 */
import { normalizeCsvOrLooseStringList } from "@noxil/normalization-core/string-normalization";
import type { SystemAgentToolOptions } from "../agents/tools/system-agent-tool.js";
import { resolveNoxilPackageRootSync } from "../infra/noxil-root.js";
import { resolvePackageRuntimeProcessEntrypointUrl } from "../infra/runtime-process-package-url.js";
import { resolveRuntimeWorkerArgv } from "../infra/runtime-worker-url.js";
import type { BundleMcpConfig } from "../plugins/bundle-mcp.types.js";

export const NOXIL_TOOLS_MCP_TOOLS_ENV = "NOXIL_TOOLS_MCP_TOOLS";
export const NOXIL_TOOLS_MCP_SYSTEM_AGENT_SURFACE_ENV =
  "NOXIL_TOOLS_MCP_SYSTEM_AGENT_SURFACE";
export const NOXIL_TOOLS_MCP_SYSTEM_AGENT_APPROVAL_ARMED_ENV =
  "NOXIL_TOOLS_MCP_SYSTEM_AGENT_APPROVAL_ARMED";
export const NOXIL_TOOLS_MCP_SYSTEM_AGENT_PROPOSAL_ENV =
  "NOXIL_TOOLS_MCP_SYSTEM_AGENT_PROPOSAL";
// Delegation and chat consent are mutually exclusive. Keep both in the existing
// per-turn transport value so native transcript resume identity stays stable.
const APPROVAL_ARMED_OPERATOR_ONLY_VALUE = "operator-only";

const NOXIL_TOOLS_MCP_TOOL_IDS = ["cron", "noxil"] as const;
export type NoxilToolsMcpToolId = (typeof NOXIL_TOOLS_MCP_TOOL_IDS)[number];

function isNoxilToolsMcpToolId(value: string): value is NoxilToolsMcpToolId {
  return (NOXIL_TOOLS_MCP_TOOL_IDS as readonly string[]).includes(value);
}

/** Parse the served tool selection; the default stays cron for acpx bridges. */
export function resolveNoxilToolsMcpToolSelection(
  env: NodeJS.ProcessEnv = process.env,
): NoxilToolsMcpToolId[] {
  const raw = env[NOXIL_TOOLS_MCP_TOOLS_ENV]?.trim();
  if (!raw) {
    return ["cron"];
  }
  const entries = normalizeCsvOrLooseStringList(raw);
  const selection = entries.filter(isNoxilToolsMcpToolId);
  if (selection.length === 0 || selection.length !== entries.length) {
    throw new Error(
      `${NOXIL_TOOLS_MCP_TOOLS_ENV} must be a comma list of: ${NOXIL_TOOLS_MCP_TOOL_IDS.join(", ")}`,
    );
  }
  return selection;
}

/** Parse the Noxil surface for served noxil tools; defaults to cli. */
export function resolveNoxilToolsMcpSystemAgentSurface(
  env: NodeJS.ProcessEnv = process.env,
): SystemAgentToolOptions["surface"] {
  const raw = env[NOXIL_TOOLS_MCP_SYSTEM_AGENT_SURFACE_ENV]?.trim();
  if (!raw || raw === "cli") {
    return "cli";
  }
  if (raw === "gateway") {
    return "gateway";
  }
  throw new Error(`${NOXIL_TOOLS_MCP_SYSTEM_AGENT_SURFACE_ENV} must be "cli" or "gateway"`);
}

/**
 * Reconstruct per-turn approval state for the served noxil tool. The
 * stdio server runs out of process, so the host passes the armed bit and the
 * pending proposal hash through env; the host mirrors transitions back from
 * tool events (see mirrorSystemAgentToolStateFromEvents in agent-turn.ts).
 */
export function resolveNoxilToolsMcpSystemAgentApproval(env: NodeJS.ProcessEnv = process.env): {
  approvalArmed: boolean;
  proposalRef: { current?: string };
  operatorApprovalOnly?: boolean;
} {
  const pendingProposal = env[NOXIL_TOOLS_MCP_SYSTEM_AGENT_PROPOSAL_ENV]?.trim();
  const armedValue = env[NOXIL_TOOLS_MCP_SYSTEM_AGENT_APPROVAL_ARMED_ENV]?.trim();
  return {
    approvalArmed: armedValue === "1",
    proposalRef: pendingProposal ? { current: pendingProposal } : {},
    ...(armedValue === APPROVAL_ARMED_OPERATOR_ONLY_VALUE ? { operatorApprovalOnly: true } : {}),
  };
}

function resolveNoxilToolsServeCommand(): { command: string; args: string[] } {
  const packageRoot = resolveNoxilPackageRootSync({
    argv1: process.argv[1],
    moduleUrl: import.meta.url,
    cwd: process.cwd(),
  });
  if (!packageRoot) {
    throw new Error("noxil-tools MCP: could not resolve the Noxil package root");
  }
  return {
    command: process.execPath,
    args: resolveRuntimeWorkerArgv(
      resolvePackageRuntimeProcessEntrypointUrl("noxilToolsServe", packageRoot),
    ),
  };
}

/**
 * Noxil CLI-harness runs get exactly one MCP server: this stdio entry
 * serving the ring-zero noxil tool. The server keeps the "noxil" name
 * so backend tool pre-approvals (e.g. Claude's --allowedTools mcp__noxil__*)
 * apply without per-backend argument surgery.
 */
export function buildSystemAgentToolsMcpServerConfig(
  options: SystemAgentToolOptions,
): BundleMcpConfig {
  const entry = resolveNoxilToolsServeCommand();
  const pendingProposal = options.proposalRef?.current;
  return {
    mcpServers: {
      noxil: {
        command: entry.command,
        args: options.agentId
          ? [...entry.args, "--noxil-agent-id", options.agentId]
          : entry.args,
        env: {
          [NOXIL_TOOLS_MCP_TOOLS_ENV]: "noxil" satisfies NoxilToolsMcpToolId,
          [NOXIL_TOOLS_MCP_SYSTEM_AGENT_SURFACE_ENV]: options.surface,
          // Per-turn approval state travels with the per-run MCP config; the
          // host mirrors proposal transitions back from tool events.
          ...(options.operatorApprovalOnly === true
            ? {
                [NOXIL_TOOLS_MCP_SYSTEM_AGENT_APPROVAL_ARMED_ENV]:
                  APPROVAL_ARMED_OPERATOR_ONLY_VALUE,
              }
            : options.approvalArmed === true
              ? { [NOXIL_TOOLS_MCP_SYSTEM_AGENT_APPROVAL_ARMED_ENV]: "1" }
              : {}),
          ...(pendingProposal
            ? { [NOXIL_TOOLS_MCP_SYSTEM_AGENT_PROPOSAL_ENV]: pendingProposal }
            : {}),
        },
      },
    },
  };
}
