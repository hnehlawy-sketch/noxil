// Sign in with Noxil ID over a personal sign-in (Tailscale, a trusted proxy), where the
// issuer cannot redirect back to this origin: the Gateway starts a device sign-in, this
// dialog shows its code and a link to the issuer, and the Gateway polls until the user
// confirms. The account only proves which Noxil ID this browser holds.
import "./owner-devices-dialog.css";
import { createSignal, onSettled, Show } from "solid-js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import {
  beginNoxilIdDeviceSignIn,
  finishNoxilIdDeviceSignIn,
  type NoxilIdDeviceSignIn,
  type NoxilIdLinkOutcome,
} from "../../lib/noxil-id/device-sign-in.ts";
import { noxilIdFeatureSignal } from "../../lib/noxil-id/feature-lifetime.ts";
import type { NoxilIdSignedIn } from "../../lib/noxil-id/types.ts";
import { noxilIdUiError, type NoxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { showToast } from "../../lib/toast.ts";
import { withPromiseModalHost } from "../promise-modal-host.ts";
import { IconButton } from "../solid/icon-button.tsx";
import { NoxilIdErrorMessage } from "./error-message.tsx";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);
registerEnglishCatalog(registerNoxilIdEnglish);

/**
 * Resolves with the account once confirmed, or null when closed first. Without `link` it
 * also says so; with `link` the Gateway links the account to this profile and the caller
 * reports the outcome.
 */
export function showDeviceSignInDialog(params: {
  client: GatewayBrowserClient;
  basePath: string;
  link?: boolean;
}): Promise<{ signedIn: NoxilIdSignedIn; link?: NoxilIdLinkOutcome } | null> {
  // Closes when the feature turns off.
  const lifetime = { signal: noxilIdFeatureSignal(), value: null };
  return withPromiseModalHost<{
    signedIn: NoxilIdSignedIn;
    link?: NoxilIdLinkOutcome;
  } | null>(lifetime, (modal) => {
    modal.render(() => {
      const [started, setStarted] = createSignal<NoxilIdDeviceSignIn | null>(null);
      const [error, setError] = createSignal<NoxilIdUiError | null>(null);
      onSettled(() => {
        // Closing the dialog stops polling; the Gateway forgets the code when it expires.
        const stop = new AbortController();
        void (async () => {
          try {
            const code = await beginNoxilIdDeviceSignIn(params.client);
            stop.signal.throwIfAborted();
            setStarted(code);
            const done = await finishNoxilIdDeviceSignIn({
              client: params.client,
              started: code,
              basePath: params.basePath,
              signal: stop.signal,
              link: params.link,
            });
            if (!params.link) {
              showToast({
                severity: "success",
                message: t("noxilId.signedIn", {
                  account: done.signedIn.email ?? t("noxilId.accountFallback"),
                }),
              });
            }
            modal.finish(done);
          } catch (cause) {
            if (!stop.signal.aborted && !modal.settled) {
              setError(noxilIdUiError(cause, "signIn"));
            }
          }
        })();
        return () => stop.abort();
      });
      return (
        <noxil-modal-dialog
          class="noxil-id-owner-dialog noxil-id-owner-dialog--approval"
          label={t("noxilId.deviceSignInTitle")}
          onModal-cancel={() => modal.finish(null)}
        >
          <div class="exec-approval-card noxil-id-devices">
            <h2 class="noxil-id-devices__title">{t("noxilId.deviceSignInTitle")}</h2>
            <IconButton
              class="noxil-id-devices__close"
              icon="x"
              label={t("common.close")}
              tooltip={false}
              onClick={() => modal.finish(null)}
            />
            <Show
              when={error()}
              fallback={
                <>
                  <p class="noxil-id-devices__description">{t("noxilId.deviceSignInBody")}</p>
                  <div class="noxil-id-approval__number" aria-live="polite">
                    <Show
                      when={started()}
                      fallback={
                        <span class="noxil-id-approval__waiting">
                          <span class="btn__spinner" aria-hidden="true" />
                        </span>
                      }
                    >
                      {(code) => <span class="mono">{code().userCode}</span>}
                    </Show>
                  </div>
                  <Show when={started()}>
                    {(code) => (
                      <>
                        <span class="noxil-id-approval__waiting">
                          <span class="btn__spinner" aria-hidden="true" />
                          {t("noxilId.deviceSignInWaiting")}
                        </span>
                        <noxil-modal-actions class="exec-approval-actions">
                          <button type="button" class="btn" onClick={() => modal.finish(null)}>
                            {t("common.cancel")}
                          </button>
                          <a
                            class="btn primary"
                            data-link-reader-external
                            href={code().verificationUriComplete ?? code().verificationUri}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {t("noxilId.deviceSignInOpen")}
                          </a>
                        </noxil-modal-actions>
                      </>
                    )}
                  </Show>
                </>
              }
            >
              {(message) => (
                <div class="noxil-id-devices__error" role="alert">
                  <NoxilIdErrorMessage error={message()} />
                </div>
              )}
            </Show>
          </div>
        </noxil-modal-dialog>
      );
    });
  });
}
