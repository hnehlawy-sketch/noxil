import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";
import {
  createNoxHubError,
  isNoxHubTelemetryDisabled,
  resolveNoxHubAuthToken,
  withNoxHubResponse,
  type NoxHubFetchOptions,
} from "./noxhub-client.js";

export async function reportNoxHubInstallTelemetry(
  params: NoxHubFetchOptions,
  buildEvent: () => Record<string, unknown> | undefined,
): Promise<void> {
  const token = normalizeOptionalString(params.token) ?? (await resolveNoxHubAuthToken());
  if (!token || isNoxHubTelemetryDisabled()) {
    return;
  }
  const json = buildEvent();
  if (!json) {
    return;
  }
  await withNoxHubResponse(
    {
      ...params,
      path: "/api/cli/telemetry/install",
      method: "POST",
      token,
      json,
    },
    async ({ response, url, hasToken }) => {
      if (!response.ok) {
        throw await createNoxHubError(response, url, hasToken, params.timeoutMs);
      }
    },
  );
}
