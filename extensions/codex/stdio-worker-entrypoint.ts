import { createPluginRuntimeProcessEntrypoint } from "noxil/plugin-sdk/process-runtime";

export const codexStdioWorkerEntrypoint = createPluginRuntimeProcessEntrypoint(
  "codexStdio",
  import.meta.url,
);
