import { copyConfigResolutionFactsThroughRewrite } from "../config/resolution-facts.js";
import {
  noxilIdAccessBlockReason,
  noxilIdAccessWarning,
  withNoxilIdAccessAllowed,
} from "../gateway/noxil-id/access-plugin.js";
import type { DoctorHealthFlowContext } from "./doctor-health-contribution-types.js";
import {
  recordDoctorHealthWarnings,
  renderStructuredHealthFindings,
} from "./doctor-health-contribution.js";
import type { HealthCheck } from "./health-checks.js";

export const noxilIdAccessCheck: HealthCheck = {
  id: "core/doctor/noxil-id-access",
  kind: "core",
  source: "doctor",
  description: "Noxil ID Access page plugin policy.",
  async detect({ cfg }) {
    const message = noxilIdAccessWarning(cfg);
    return message
      ? [
          {
            checkId: "core/doctor/noxil-id-access",
            severity: "warning",
            requirement:
              noxilIdAccessBlockReason(cfg) === "not in allowlist"
                ? "allowlist"
                : "explicit-policy",
            message,
            fixHint:
              "Doctor can add only noxil-id-access to plugins.allow with consent; explicit disables and deny entries are never changed.",
          },
        ]
      : [];
  },
};

/** Read-only: whether {@link runNoxilIdAccessHealth} would offer the plugins.allow repair. */
export function hasNoxilIdAccessAllowlistRepair(
  ctx: Pick<DoctorHealthFlowContext, "cfg" | "sourceConfigValid">,
): boolean {
  return (
    ctx.sourceConfigValid &&
    noxilIdAccessWarning(ctx.cfg) !== undefined &&
    noxilIdAccessBlockReason(ctx.cfg) === "not in allowlist"
  );
}

export async function runNoxilIdAccessHealth(ctx: DoctorHealthFlowContext): Promise<void> {
  let findings = await noxilIdAccessCheck.detect({
    mode: "doctor",
    cfg: ctx.cfg,
    runtime: ctx.runtime,
  });
  if (
    hasNoxilIdAccessAllowlistRepair(ctx) &&
    (await ctx.prompter.confirmAutoFix({
      message:
        "Add noxil-id-access to plugins.allow so the Noxil ID Access page can load? The config file is rewritten as JSON and comments are removed. All other plugin policy is preserved.",
      initialValue: false,
    }))
  ) {
    const config = withNoxilIdAccessAllowed(ctx.cfg);
    copyConfigResolutionFactsThroughRewrite(ctx.cfg, config);
    ctx.cfg = config;
    ctx.configResult.pendingChangePanels = [
      ...(ctx.configResult.pendingChangePanels ?? []),
      "Added noxil-id-access to plugins.allow.",
    ];
    findings = [];
  }
  renderStructuredHealthFindings(ctx, findings);
  recordDoctorHealthWarnings(ctx, findings);
}
