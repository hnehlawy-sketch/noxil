import { buildManifestModelProviderConfig } from "noxil/plugin-sdk/provider-catalog-shared";
import type { ModelProviderConfig } from "noxil/plugin-sdk/provider-model-shared";
import manifest from "./noxil.plugin.json" with { type: "json" };

export function buildTogetherProvider(): ModelProviderConfig {
  return buildManifestModelProviderConfig({
    providerId: "together",
    catalog: manifest.modelCatalog.providers.together,
  });
}
