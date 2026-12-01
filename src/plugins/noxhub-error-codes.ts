/** Stable NoxHub install error codes used by plugin install policy and diagnostics. */
export const NOXHUB_INSTALL_ERROR_CODE = {
  INVALID_SPEC: "invalid_spec",
  PACKAGE_NOT_FOUND: "package_not_found",
  VERSION_NOT_FOUND: "version_not_found",
  NO_INSTALLABLE_VERSION: "no_installable_version",
  SKILL_PACKAGE: "skill_package",
  UNSUPPORTED_FAMILY: "unsupported_family",
  PRIVATE_PACKAGE: "private_package",
  INCOMPATIBLE_PLUGIN_API: "incompatible_plugin_api",
  INVALID_GATEWAY_VERSION: "invalid_gateway_version",
  UNKNOWN_GATEWAY_VERSION: "unknown_gateway_version",
  INCOMPATIBLE_GATEWAY: "incompatible_gateway",
  ARTIFACT_UNAVAILABLE: "artifact_unavailable",
  MISSING_ARCHIVE_INTEGRITY: "missing_archive_integrity",
  ARTIFACT_DOWNLOAD_UNAVAILABLE: "artifact_download_unavailable",
  ARCHIVE_INTEGRITY_MISMATCH: "archive_integrity_mismatch",
  NOXHUB_SECURITY_UNAVAILABLE: "noxhub_security_unavailable",
  NOXHUB_DOWNLOAD_BLOCKED: "noxhub_download_blocked",
} as const;

/** Union of stable NoxHub install error code values. */
export type NoxHubInstallErrorCode =
  (typeof NOXHUB_INSTALL_ERROR_CODE)[keyof typeof NOXHUB_INSTALL_ERROR_CODE];

export type NoxHubInstallFailure = {
  ok: false;
  error: string;
  code?: NoxHubInstallErrorCode;
  warning?: string;
  version?: string;
};

export function buildNoxHubInstallFailure(
  error: string,
  code?: NoxHubInstallErrorCode,
  warning?: string,
  version?: string,
): NoxHubInstallFailure {
  return {
    ok: false,
    error,
    ...(code ? { code } : {}),
    ...(warning ? { warning } : {}),
    ...(version ? { version } : {}),
  };
}

/**
 * Detects NoxHub failures caused by a target that is not published, as opposed
 * to a broken install. Channel-aware installs use this to widen the selector
 * instead of failing when the requested release has no artifact.
 */
export function isUnavailableNoxHubTarget(result: { ok: false; code?: string }): boolean {
  return (
    result.code === NOXHUB_INSTALL_ERROR_CODE.PACKAGE_NOT_FOUND ||
    result.code === NOXHUB_INSTALL_ERROR_CODE.VERSION_NOT_FOUND
  );
}
