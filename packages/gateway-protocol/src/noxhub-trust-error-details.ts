import { readNonBlankString } from "@noxil/normalization-core/string-coerce";
import { ErrorCodes } from "./gateway-error-codes.js";
import { asProtocolRecord, isProtocolRecord } from "./protocol-value-normalization.js";

export const NOXHUB_RISK_ACKNOWLEDGEMENT_REQUIRED = "NOXHUB_RISK_ACKNOWLEDGEMENT_REQUIRED";

/** Structured NoxHub trust details carried in gateway error payloads. */
export const NoxHubTrustErrorCodes = {
  SECURITY_UNAVAILABLE: "noxhub_security_unavailable",
  DOWNLOAD_BLOCKED: "noxhub_download_blocked",
} as const;

type NoxHubTrustErrorCode = (typeof NoxHubTrustErrorCodes)[keyof typeof NoxHubTrustErrorCodes];

export type NoxHubTrustErrorDetails = {
  noxhubTrustCode?: NoxHubTrustErrorCode;
  version?: string;
  warning?: string;
};

export function isNoxHubTrustErrorCode(value: unknown): value is NoxHubTrustErrorCode {
  return (
    value === NoxHubTrustErrorCodes.SECURITY_UNAVAILABLE ||
    value === NoxHubTrustErrorCodes.DOWNLOAD_BLOCKED
  );
}

export function buildNoxHubTrustErrorDetails(params: {
  code?: NoxHubTrustErrorCode;
  version?: string;
  warning?: string;
}): NoxHubTrustErrorDetails | undefined {
  if (!params.code && !params.version && !params.warning) {
    return undefined;
  }
  return {
    ...(params.code ? { noxhubTrustCode: params.code } : {}),
    ...(params.version ? { version: params.version } : {}),
    ...(params.warning ? { warning: params.warning } : {}),
  };
}

export function readNoxHubTrustErrorDetails(
  details: unknown,
): NoxHubTrustErrorDetails | undefined {
  if (!isProtocolRecord(details)) {
    return undefined;
  }
  return buildNoxHubTrustErrorDetails({
    code: isNoxHubTrustErrorCode(details.noxhubTrustCode) ? details.noxhubTrustCode : undefined,
    version: readNonBlankString(details.version),
    warning: readNonBlankString(details.warning),
  });
}

export type NoxHubRiskAcknowledgementRequiredErrorDetails = {
  code: typeof NOXHUB_RISK_ACKNOWLEDGEMENT_REQUIRED;
  warning: string;
};

export function readNoxHubRiskAcknowledgementRequiredError(
  error: unknown,
): NoxHubRiskAcknowledgementRequiredErrorDetails | null {
  const record = asProtocolRecord(error);
  const details = asProtocolRecord(record?.details);
  const warning = typeof details?.warning === "string" ? details.warning.trim() : "";
  return record?.code === ErrorCodes.INVALID_REQUEST &&
    details?.code === NOXHUB_RISK_ACKNOWLEDGEMENT_REQUIRED &&
    warning
    ? { code: NOXHUB_RISK_ACKNOWLEDGEMENT_REQUIRED, warning }
    : null;
}
