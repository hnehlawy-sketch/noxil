import { noxilIdDocumentConfig } from "./noxil-id-document.ts";

/**
 * True when an embedding loader carries this document's Gateway traffic
 * (the Noxil ID claw loader). That loader's Service Worker owns the origin's
 * root scope, so the Control UI must not register its own worker there.
 */
export function hasEmbedderTransport(): boolean {
  return (
    typeof window !== "undefined" &&
    window["__noxilTransport"] !== undefined &&
    noxilIdDocumentConfig() !== null
  );
}

export function isRemoteControlUiIngress(): boolean {
  return (
    typeof document !== "undefined" &&
    document.documentElement.getAttribute("data-noxil-remote-ingress") === "true"
  );
}
