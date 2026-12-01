import "../../styles/exec-approval-card.css";
// "Move to new keys" from the account menu, on the computer that runs the claw: the recovery
// code typed here signs the new binding in this browser (lib/noxil-id/rebind.ts), the
// owner confirms the key fingerprints, and the Gateway stores it and publishes the new keys.
import { createSignal, Match, onSettled, Show, Switch } from "solid-js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import {
  guardNoxilIdAccount,
  subscribeNoxilIdAccount,
} from "../../lib/noxil-id/account.ts";
import { noxilIdFeatureSignal } from "../../lib/noxil-id/feature-lifetime.ts";
import {
  cancelRebind,
  commitRebind,
  prepareRebind,
  type RebindCommitResult,
  type RebindPlan,
  type RebindRefusal,
} from "../../lib/noxil-id/rebind.ts";
import type { NoxilIdSignedIn } from "../../lib/noxil-id/types.ts";
import { noxilIdUiError, type NoxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { listen } from "../../lib/reactive/listener.ts";
import { showToast } from "../../lib/toast.ts";
import { withPromiseModalHost } from "../promise-modal-host.ts";
import { NoxilIdErrorMessage } from "./error-message.tsx";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);
registerEnglishCatalog(registerNoxilIdEnglish);

/** Plain copy for a signing refusal; nothing was signed. */
export function rebindRefusalMessage(refusal: RebindRefusal, hostname: string): string {
  switch (refusal.code) {
    case "bad_kit":
      return t("noxilId.moveKeysBadKit");
    case "wrong_kit":
      return t("noxilId.moveKeysWrongKit", { fp: refusal.kitRoot, host: hostname });
    case "published_unverifiable":
      return t("noxilId.moveKeysUnverifiable");
    case "published_unavailable":
    case "binding_seq_too_low":
      return t("noxilId.moveKeysUnavailable");
    default:
      return refusal satisfies never;
  }
}

function KeyRow(props: { label: string; from: string; to: string }) {
  return (
    <div class="noxil-id-move-keys__row exec-approval-meta-row">
      <span>{props.label}</span>
      <span>
        <span class="noxil-id-move-keys__fp mono">{props.from}</span> →{" "}
        <span class="noxil-id-move-keys__fp mono">{props.to}</span>
      </span>
    </div>
  );
}

/** Resolves true once the claw moved to new keys, false when closed without moving. */
export function showMoveKeysDialog(params: {
  client: GatewayBrowserClient;
  signedIn: NoxilIdSignedIn;
  hostname: string;
}): Promise<boolean> {
  const assertAccount = guardNoxilIdAccount(params.signedIn);
  const feature = noxilIdFeatureSignal();
  if (feature.aborted) {
    return Promise.resolve(false);
  }
  return withPromiseModalHost<boolean>(undefined, (modal) => {
    modal.render(() => {
      const [kit, setKit] = createSignal("");
      const [plan, setPlan] = createSignal<RebindPlan | null>(null);
      const [busy, setBusy] = createSignal(false);
      const [refused, setRefused] = createSignal<string | null>(null);
      const [error, setError] = createSignal<NoxilIdUiError | null>(null);
      const fail = (cause: unknown) => setError(noxilIdUiError(cause, "setup"));
      // Plain, not a signal: dismissal must see an operation the moment it starts. While one
      // runs the dialog stays open, so a commit's outcome is always shown, never dropped.
      let inFlight = false;
      let committing = false;
      let retired = false;
      // Byte secrets are zeroed where they are made: signRebind zeroes the kit secret S and the
      // derived seed, and R stays a non-extractable CryptoKey that is dropped. The typed code and
      // the signed binding are JS strings, which cannot be overwritten: on close they are
      // released here and scrubbed from the field, so nothing keeps them reachable.
      let input: HTMLInputElement | undefined;
      const retire = () => {
        retired = true;
        setPlan(null);
        setKit("");
        if (input) {
          input.value = "";
          input.defaultValue = "";
        }
        // Once dispatched, a commit owns settlement even after Labs or account retirement.
        if (!committing) {
          modal.finish(false);
        }
      };
      onSettled(() => {
        const unsubscribe = subscribeNoxilIdAccount(() => {
          try {
            assertAccount();
          } catch {
            retire();
          }
        });
        const stopFeature = listen(feature, "abort", retire, { once: true });
        if (feature.aborted) {
          retire();
        }
        return () => {
          unsubscribe();
          stopFeature();
          if (input) {
            input.value = "";
            input.defaultValue = "";
          }
          setKit("");
          setPlan(null);
        };
      });
      const run = async (operation: () => Promise<void>) => {
        inFlight = true;
        setBusy(true);
        try {
          await operation();
        } finally {
          inFlight = false;
          setBusy(false);
        }
      };

      const check = (kitText: string) =>
        run(async () => {
          setRefused(null);
          setError(null);
          try {
            const result = await prepareRebind({
              client: params.client,
              signedIn: params.signedIn,
              kitText,
            });
            if (retired || modal.settled) {
              return;
            }
            if (result.ok) {
              setKit("");
              setPlan(result.plan);
            } else {
              setRefused(rebindRefusalMessage(result, params.hostname));
            }
          } catch (cause) {
            if (retired || modal.settled) {
              return;
            }
            fail(cause);
          }
        });

      const move = (current: RebindPlan) =>
        run(async () => {
          setError(null);
          let result: RebindCommitResult;
          try {
            if (retired || feature.aborted) {
              retire();
              return;
            }
            committing = true;
            result = await commitRebind(params.client, current);
          } catch (cause) {
            if (retired) {
              showToast({ severity: "error", message: noxilIdUiError(cause, "setup").message });
              modal.finish(false);
            } else {
              fail(cause);
            }
            return;
          } finally {
            committing = false;
          }
          setPlan(null);
          showToast(
            result.followUpError === undefined
              ? { severity: "success", message: t("noxilId.moveKeysDone") }
              : {
                  severity: "warning",
                  message: t("noxilId.moveKeysDone"),
                  description: t("noxilId.moveKeysFollowUpFailed", { command: result.nextStep }),
                  detail: result.followUpError,
                },
          );
          modal.finish(true);
        });

      const close = (event?: Event) => {
        if (inFlight) {
          event?.preventDefault();
          return;
        }
        if (plan()) {
          void cancelRebind(params.client).catch(() => undefined);
        }
        setPlan(null);
        setKit("");
        modal.finish(false);
      };

      return (
        <noxil-modal-dialog label={t("noxilId.moveToNewKeys")} onModal-cancel={close}>
          <div class="exec-approval-card noxil-id-move-keys">
            <h2>{t("noxilId.moveToNewKeys")}</h2>
            <p>{t("noxilId.moveKeysBody", { host: params.hostname })}</p>
            <Switch>
              <Match when={plan()}>
                {(current) => (
                  <>
                    <h3>{t("noxilId.moveKeysConfirm")}</h3>
                    <div class="noxil-id-move-keys__keys exec-approval-meta">
                      <div class="noxil-id-move-keys__row exec-approval-meta-row">
                        <span>{t("noxilId.moveKeysRoot")}</span>
                        <span>
                          <span class="noxil-id-move-keys__fp mono">{current().root}</span>{" "}
                          <span class="muted">{t("noxilId.moveKeysRootMatches")}</span>
                        </span>
                      </div>
                      <KeyRow
                        label={t("noxilId.moveKeysBinding")}
                        from={String(current().bindingSeq.from)}
                        to={String(current().bindingSeq.to)}
                      />
                      <KeyRow
                        label={t("noxilId.moveKeysEndpoint")}
                        from={current().endpoint.from}
                        to={current().endpoint.to}
                      />
                      <KeyRow
                        label={t("noxilId.moveKeysGateway")}
                        from={current().gateway.from}
                        to={current().gateway.to}
                      />
                    </div>
                  </>
                )}
              </Match>
              <Match when={!plan()}>
                <form
                  id="noxil-id-move-keys-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void check(kit());
                  }}
                >
                  <label class="field">
                    <span>{t("noxilId.moveKeysKit")}</span>
                    <input
                      ref={(element) => (input = element)}
                      type="password"
                      name="recovery-code"
                      autocomplete="off"
                      spellcheck="false"
                      class="mono"
                      value={kit()}
                      disabled={busy()}
                      onInput={(event) => setKit(event.currentTarget.value)}
                    />
                    <small>{t("noxilId.moveKeysKitHint")}</small>
                  </label>
                </form>
              </Match>
            </Switch>
            <Show when={refused()}>
              {(message) => (
                <p class="callout danger" role="alert">
                  {message()}
                </p>
              )}
            </Show>
            <Show when={error()}>
              {(current) => (
                <div class="callout danger" role="alert">
                  <NoxilIdErrorMessage error={current()} />
                </div>
              )}
            </Show>
            <noxil-modal-actions class="exec-approval-actions">
              <button type="button" class="btn" disabled={busy()} onClick={close}>
                {t("common.cancel")}
              </button>
              <Show
                when={plan()}
                fallback={
                  <button
                    type="submit"
                    form="noxil-id-move-keys-form"
                    class="btn primary"
                    disabled={busy() || !kit().trim()}
                  >
                    {t("noxilId.moveKeysCheck")}
                  </button>
                }
              >
                {(current) => (
                  <button
                    type="button"
                    class="btn primary"
                    disabled={busy()}
                    onClick={() => void move(current())}
                  >
                    {t("noxilId.moveKeysMove")}
                  </button>
                )}
              </Show>
            </noxil-modal-actions>
          </div>
        </noxil-modal-dialog>
      );
    });
  });
}
