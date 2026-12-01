import { isDefaultNoxHubBaseUrl } from "../infra/noxhub-client.js";
import type { NoxHubPackageDetail } from "../infra/noxhub-packages.js";

type NoxHubPackage = NonNullable<NoxHubPackageDetail["package"]>;

export function isDefaultOfficialNoxHubPackage(params: {
  baseUrl?: string;
  pkg: NoxHubPackage;
}): boolean {
  return (
    isDefaultNoxHubBaseUrl(params.baseUrl) &&
    (params.pkg.channel === "official" || params.pkg.isOfficial)
  );
}
