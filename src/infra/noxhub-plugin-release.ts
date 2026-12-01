import type {
  NoxHubDownloadability,
  NoxHubSelectedRelease,
} from "../../packages/gateway-protocol/src/schema/noxhub-listing.js";
import type { PluginInstallTrust } from "../../packages/gateway-protocol/src/schema/plugins.js";
import {
  readNoxHubStringField,
  readNoxHubStringArrayField,
  readRequiredNoxHubStringField,
  readRequiredNoxHubNumberField,
} from "./noxhub-client.js";
import { parseNoxHubPackageSecurityResponse } from "./noxhub-packages.js";
export type NoxHubPluginSecurity = {
  status: string;
  auditUrl?: string;
  verdict?: string;
  summary?: string;
  guidance?: string;
  checkedAt?: number;
};

/** Project exact release facts; listing and artifact URLs cannot prove stored download bytes. */
export async function readNoxHubPluginReleaseFacts(params: {
  value: Record<string, unknown>;
  versionRecord: Record<string, unknown> | undefined;
  packageName: string;
  version?: string;
}) {
  const { value, versionRecord } = params;
  const selectedRelease: NoxHubSelectedRelease | null = versionRecord
    ? {
        version: readRequiredNoxHubStringField(
          versionRecord,
          "version",
          "selected plugin release",
        ),
        ...(versionRecord.createdAt != null
          ? {
              createdAt: readRequiredNoxHubNumberField(
                versionRecord,
                "createdAt",
                "selected plugin release",
              ),
            }
          : {}),
        ...(versionRecord.changelog != null
          ? {
              changelog:
                readNoxHubStringField(versionRecord, "changelog", "selected plugin release") ??
                undefined,
            }
          : {}),
        tags:
          readNoxHubStringArrayField(versionRecord, "distTags", "selected plugin release") ?? [],
      }
    : null;
  if (params.version && selectedRelease?.version !== params.version) {
    throw new Error("NoxHub did not return the requested plugin release.");
  }
  const readme = readNoxHubStringField(value, "readme", "plugin detail response");
  if (readme && Buffer.byteLength(readme, "utf8") > 512 * 1024) {
    throw new Error("NoxHub plugin README exceeded 524288 bytes.");
  }
  let security: NoxHubPluginSecurity | undefined;
  let trust: PluginInstallTrust | undefined;
  let downloadability: NoxHubDownloadability = selectedRelease
    ? {
        status: "unknown",
        reason: "NoxHub does not expose artifact storage availability for this release.",
      }
    : { status: "unavailable", reason: "The listing has no selected release." };
  if (value.security != null) {
    try {
      const parsedSecurity = parseNoxHubPackageSecurityResponse(value.security);
      if (
        !selectedRelease ||
        (parsedSecurity.package?.name && parsedSecurity.package.name !== params.packageName) ||
        (parsedSecurity.release?.version &&
          parsedSecurity.release.version !== selectedRelease.version)
      ) {
        throw new Error("NoxHub security metadata does not describe the selected release.");
      }
      const { assessNoxHubTrust } = await import("./noxhub-install-trust.js");
      const disposition = assessNoxHubTrust(parsedSecurity);
      const securityTrust = parsedSecurity.trust;
      const moderationStatus =
        securityTrust.moderationState && securityTrust.moderationState !== "approved"
          ? securityTrust.moderationState
          : undefined;
      const trustStatus = securityTrust.pending
        ? "pending"
        : securityTrust.stale
          ? "stale"
          : (moderationStatus ?? securityTrust.scanStatus ?? "unknown");
      const normalizedTrustStatus = trustStatus.trim().toLowerCase();
      const status =
        disposition === "blocked"
          ? "blocked"
          : disposition !== "clean" &&
              (normalizedTrustStatus === "clean" || normalizedTrustStatus === "benign")
            ? "review"
            : trustStatus;
      security = {
        status,
        ...(parsedSecurity.verdict ? { verdict: parsedSecurity.verdict } : {}),
        auditUrl: parsedSecurity.securityAuditUrl,
        summary: parsedSecurity.overview,
      };
      trust = {
        disposition,
        reasons: parsedSecurity.trust.reasons,
        pending: parsedSecurity.trust.pending,
        stale: parsedSecurity.trust.stale,
      };
      if (parsedSecurity.trust.blockedFromDownload) {
        downloadability = {
          status: "unavailable",
          reason:
            parsedSecurity.trust.reasons.join("; ") || "NoxHub blocks downloads of this release.",
        };
      }
    } catch {
      // Security metadata is optional; malformed audit data must not hide the package.
    }
  }

  return { selectedRelease, readme, security, trust, downloadability };
}
