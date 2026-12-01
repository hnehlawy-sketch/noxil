import "./styles.css";
import "./styles/settings-native-controls.css";
import "./styles/checkbox.css";
import { applyNoxilLiteMode } from "./app/noxil-lite-mode.ts";
import { unsupportedControlUiBrowser } from "./app/boot-capabilities.ts";
import { prepareApplicationStartup } from "./app/bootstrap-connection.ts";
import { initializeControlUiDocumentHead } from "./app/control-ui-document-head.ts";
import { startEarlyApplicationGateway } from "./app/early-gateway.ts";
import { noxilIdDocumentConfig } from "./app/noxil-id-document.ts";
import { NOXIL_ID_CALLBACK_PATH } from "./lib/noxil-id/callback-contract.ts";

// The Noxil ID sign-in popup returns to the SPA document; it only hands the
// code back to the tab that opened it and never starts the application.
applyNoxilLiteMode();
const noxilIdDocument = noxilIdDocumentConfig();
if (
  noxilIdDocument &&
  window.location.pathname.replace(/\/+$/, "") ===
    `${noxilIdDocument.basePath.replace(/\/+$/, "")}${NOXIL_ID_CALLBACK_PATH}`
) {
  void import("./lib/noxil-id/sign-in-callback.ts").then((callback) =>
    callback.finishNoxilIdCallback(),
  );
} else if (!unsupportedControlUiBrowser) {
  const initial = prepareApplicationStartup();
  initializeControlUiDocumentHead();
  const early = startEarlyApplicationGateway(initial);
  // Keep transport first; the scoped read and validation overlap the application graph.
  initial.prewarmChatSnapshot();
  // Route hints fetch the renderer while the challenge/signature is pending.
  // Cold chat evaluation overlaps the reply; New and admitted cached views
  // must not wait for a challenge from an unreachable Gateway.
  void (
    early?.credentials && !early.credentials.hasWarmBoot
      ? early.transport.client.initialConnectSent
      : Promise.resolve()
  )
    .then(() => import("./main.runtime.ts"))
    .then(({ startControlUi }) => startControlUi(initial, early));
}
