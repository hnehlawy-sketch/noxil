import { buildManifestModelProviderConfig } from "noxil/plugin-sdk/provider-catalog-shared";
import type { ModelProviderConfig } from "noxil/plugin-sdk/provider-model-shared";
import manifest from "./noxil.plugin.json" with { type: "json" };

export function buildLongCatProvider(): ModelProviderConfig {
  return buildManifestModelProviderConfig({
    providerId: "longcat",
    catalog: manifest.modelCatalog.providers.longcat,
  });
}
