import {
  NOXHUB_SKILLS_SH_TRUST_LABEL,
  type NoxHubSkillVerificationResponse,
} from "../infra/noxhub-skills.js";
import {
  readVerifiedNoxHubSkillSourceUrl,
  type resolveNoxHubSkillVerificationTarget,
} from "../skills/lifecycle/noxhub.js";

export function buildSkillVerificationOutput(
  result: NoxHubSkillVerificationResponse,
  target: Extract<Awaited<ReturnType<typeof resolveNoxHubSkillVerificationTarget>>, { ok: true }>,
): Record<string, unknown> {
  const verifiedSourceUrl = readVerifiedNoxHubSkillSourceUrl(result.provenance);
  return {
    ...result,
    noxil: {
      resolution: {
        source: target.resolution.source,
        selector: target.resolution.selector,
        registry: target.resolution.registry,
        installedVersion: target.resolution.installedVersion,
        ...(target.requestedReference ? { reference: target.requestedReference } : {}),
      },
      ...(target.trustState
        ? {
            trust: {
              state: target.trustState,
              label: NOXHUB_SKILLS_SH_TRUST_LABEL,
            },
          }
        : {}),
      ...(verifiedSourceUrl ? { verifiedSourceUrl } : {}),
    },
  };
}
