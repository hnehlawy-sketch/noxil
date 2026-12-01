import { buildManifestModelProviderConfig } from "noxil/plugin-sdk/provider-catalog-shared";
import type { ModelProviderConfig } from "noxil/plugin-sdk/provider-model-shared";
import manifest from "./noxil.plugin.json" with { type: "json" };

export function buildMistralProvider(): ModelProviderConfig {
  return buildManifestModelProviderConfig({
    providerId: "mistral",
    catalog: manifest.modelCatalog.providers.mistral,
  });
}
