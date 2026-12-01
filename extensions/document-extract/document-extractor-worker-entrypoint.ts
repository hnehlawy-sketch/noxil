import { createPluginRuntimeProcessEntrypoint } from "noxil/plugin-sdk/process-runtime";

export const documentExtractorWorkerEntrypoint = createPluginRuntimeProcessEntrypoint(
  "documentExtractor",
  import.meta.url,
);
