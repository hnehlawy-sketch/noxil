import { stableStringify } from "@noxil/normalization-core";
import { normalizeNoxHubSha256Integrity } from "../infra/noxhub-integrity.js";
import { PLUGIN_ARTIFACT_ADAPTER_IDENTITY } from "../plugins/install-artifact-inspection.js";
import type { PlannedTemplatePackage } from "./package-plan-action.js";
import type { probeTemplatePluginArtifact } from "./plugin-capability-probe.js";

type SuccessfulPluginProbe = Extract<
  Awaited<ReturnType<typeof probeTemplatePluginArtifact>>,
  { ok: true }
>;
type VerifiedPlannedPlugin = PlannedTemplatePackage &
  Required<
    Pick<
      PlannedTemplatePackage,
      "declaredCapabilities" | "capabilityGrants" | "capabilityGrantsByPluginId"
    >
  >;

export function matchesPlannedPluginProbe(
  pkg: PlannedTemplatePackage,
  probe: SuccessfulPluginProbe,
): pkg is VerifiedPlannedPlugin {
  const probeIntegrity = probe.noxhub.integrity
    ? normalizeNoxHubSha256Integrity(probe.noxhub.integrity)
    : null;
  const plannedExtensionInspection = pkg.extension
    ? {
        detectedFormat: pkg.extension.detectedFormat,
        mapped: pkg.extension.mapped,
        unavailable: pkg.extension.unavailable,
        adapterIdentity: pkg.extension.adapterIdentity,
      }
    : undefined;
  const probedExtensionInspection = probe.artifactInspection
    ? {
        detectedFormat: probe.artifactInspection.format,
        mapped: probe.artifactInspection.mapped,
        unavailable: probe.artifactInspection.unavailable,
        adapterIdentity: PLUGIN_ARTIFACT_ADAPTER_IDENTITY,
      }
    : undefined;
  return (
    probe.pluginId === pkg.installId &&
    probeIntegrity === normalizeNoxHubSha256Integrity(pkg.integrity) &&
    probe.warning === pkg.riskWarning &&
    Boolean(pkg.declaredCapabilities) &&
    stableStringify(probe.declaredCapabilities) === stableStringify(pkg.declaredCapabilities) &&
    Boolean(pkg.capabilityGrants) &&
    stableStringify(probe.capabilityGrants) === stableStringify(pkg.capabilityGrants) &&
    Boolean(pkg.capabilityGrantsByPluginId) &&
    stableStringify(probe.capabilityGrantsByPluginId) ===
      stableStringify(pkg.capabilityGrantsByPluginId) &&
    (!plannedExtensionInspection ||
      stableStringify(probedExtensionInspection) === stableStringify(plannedExtensionInspection))
  );
}
