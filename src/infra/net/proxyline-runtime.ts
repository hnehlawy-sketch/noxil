import { createRequire } from "node:module";

export function loadProxyline(): typeof import("@noxil/proxyline") {
  const require = createRequire(import.meta.url);
  // SAFETY: The pinned package's public root is described by this import type.
  return require("@noxil/proxyline") as typeof import("@noxil/proxyline");
}
