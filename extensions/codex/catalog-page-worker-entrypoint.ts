import { createPluginRuntimeProcessEntrypoint } from "noxil/plugin-sdk/process-runtime";

export const codexCatalogPageWorkerEntrypoint = createPluginRuntimeProcessEntrypoint(
  "codexCatalogPage",
  import.meta.url,
);
