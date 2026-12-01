// The Noxil ID sign-in popup lands here (<origin>/noxil-id/callback). It
// hands the issuer's code and state to the Control UI tab that opened it by
// writing them to this origin's localStorage under the state (the opener hears
// a `storage` event and removes the entry; this works even when the issuer's
// pages cut window.opener), then closes. The code is useless without the
// Gateway's PKCE verifier, and the state ties it to the sign-in that tab started.
import "./sign-in-callback.css";
import { loadUiPreferences } from "../../app/settings.ts";
import {
  applyTypefaceOverrides,
  loadTypefaceStylesheet,
  resolveTypefaces,
} from "../../app/typography.ts";
import { getSafeLocalStorage } from "../../local-storage.ts";
import {
  NOXIL_ID_CALLBACK_KEY_PREFIX,
  type NoxilIdCallbackMessage,
} from "./callback-contract.ts";

/** Hands the callback's result to the opener tab and closes the popup. */
export function finishNoxilIdCallback(): void {
  const params = new URLSearchParams(window.location.search);
  const message: NoxilIdCallbackMessage = {
    state: params.get("state"),
    code: params.get("code"),
    error: params.get("error"),
  };
  if (message.state) {
    getSafeLocalStorage()?.setItem(
      `${NOXIL_ID_CALLBACK_KEY_PREFIX}${message.state}`,
      JSON.stringify(message),
    );
  }
  // Drop the code from the address bar and history before closing.
  window.history.replaceState(null, "", window.location.pathname);
  // This entry point skips the application, including its selected font loader.
  const { theme, fontUi, fontChat } = loadUiPreferences();
  loadTypefaceStylesheet(resolveTypefaces(theme, fontUi, fontChat).ui);
  applyTypefaceOverrides(fontUi, fontChat);
  const status = document.createElement("main");
  status.setAttribute("role", "status");
  status.textContent = message.error
    ? "Sign-in was not completed. You can close this window."
    : "Signed in. You can close this window.";
  document.body.classList.add("noxil-id-callback");
  document.body.replaceChildren(status);
  window.close();
}
