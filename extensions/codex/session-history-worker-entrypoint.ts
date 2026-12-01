import { createPluginRuntimeProcessEntrypoint } from "noxil/plugin-sdk/process-runtime";

export const codexHistoryWorkerEntrypoint = createPluginRuntimeProcessEntrypoint(
  "codexSessionHistory",
  import.meta.url,
);
