import "../../styles/exec-approval-card.css";
// "Unlink from Noxil ID" from the account menu, on the computer that runs the claw. The
// warning shows the Gateway's live counts of the people and devices that lose access, that the
// address stops working at once and that the name is retired for good, before anything happens.
import { createSignal, onSettled, Show } from "solid-js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import { noxilIdFeatureSignal } from "../../lib/noxil-id/feature-lifetime.ts";
import { noxilIdUiError, type NoxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { listen } from "../../lib/reactive/listener.ts";
import { showToast } from "../../lib/toast.ts";
import { withPromiseModalHost } from "../promise-modal-host.ts";
import { clawNameFromHostname } from "./claw-name.ts";
import { NoxilIdErrorMessage } from "./error-message.tsx";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);
registerEnglishCatalog(registerNoxilIdEnglish);

/** The Gateway's `unlink_preview` answer: who and what loses access. */
export type UnlinkPreview = {
  claw_id: string;
  hostname: string;
  people: number;
  devices: number;
  ownerDevices: number;
  memberDevices: number;
  nodes: number;
};

/** The Gateway's `unlink` answer. */
type UnlinkResult = {
  hostname: string;
  discovery: "confirmed" | "local_only" | "pending" | "refused" | "unconfigured";
  discoveryCode?: string;
  followUpError?: string;
};

/** "N people and M devices lose access now…", from the live counts. */
export function unlinkLosesAccess(preview: Pick<UnlinkPreview, "people" | "devices">): string {
  return t("noxilId.unlinkLosesAccess", {
    people:
      preview.people === 1
        ? t("noxilId.unlinkPeopleOne")
        : t("noxilId.unlinkPeopleMany", { count: String(preview.people) }),
    devices:
      preview.devices === 1
        ? t("noxilId.unlinkDevicesOne")
        : t("noxilId.unlinkDevicesMany", { count: String(preview.devices) }),
  });
}

/** Resolves true once the claw is unlinked, false when closed without unlinking. */
export function showUnlinkDialog(params: {
  client: GatewayBrowserClient;
  hostname: string;
}): Promise<boolean> {
  const feature = noxilIdFeatureSignal();
  if (feature.aborted) {
    return Promise.resolve(false);
  }
  return withPromiseModalHost<boolean>(undefined, (modal) => {
    modal.render(() => {
      const [preview, setPreview] = createSignal<UnlinkPreview | null>(null);
      const [busy, setBusy] = createSignal(true);
      const [error, setError] = createSignal<NoxilIdUiError | null>(null);
      // Plain, not a signal: dismissal must see an unlink the moment it starts. While it runs
      // the dialog stays open, so its outcome is always shown.
      let unlinking = false;
      onSettled(() => {
        const stopFeature = listen(
          feature,
          "abort",
          () => {
            if (!unlinking) {
              modal.finish(false);
            }
          },
          { once: true },
        );
        params.client
          .request<UnlinkPreview>("noxilId.authority", { action: "unlink_preview" })
          .then(
            (result) => {
              if (!modal.settled) {
                setPreview(result);
              }
            },
            (cause: unknown) => {
              if (!modal.settled) {
                setError(noxilIdUiError(cause, "setup"));
              }
            },
          )
          .finally(() => setBusy(false));
        return stopFeature;
      });

      const unlink = async (clawId: string) => {
        unlinking = true;
        setBusy(true);
        setError(null);
        let result: UnlinkResult;
        try {
          result = await params.client.request<UnlinkResult>("noxilId.authority", {
            action: "unlink",
            clawId,
          });
        } catch (cause) {
          setError(noxilIdUiError(cause, "setup"));
          return;
        } finally {
          unlinking = false;
          setBusy(false);
        }
        const done = t("noxilId.unlinkDone", { host: result.hostname });
        const description =
          result.followUpError !== undefined
            ? t("noxilId.unlinkFollowUpFailed")
            : result.discovery === "pending"
              ? t("noxilId.unlinkPending")
              : result.discovery === "refused"
                ? t("noxilId.unlinkRefused")
                : undefined;
        showToast(
          description === undefined
            ? {
                severity: "success",
                message: done,
                ...(result.discovery === "local_only"
                  ? { description: t("noxilId.unlinkLocalOnly") }
                  : {}),
              }
            : {
                severity: "warning",
                message: done,
                description,
                ...(result.followUpError === undefined ? {} : { detail: result.followUpError }),
              },
        );
        modal.finish(true);
      };

      const close = (event?: Event) => {
        if (unlinking) {
          event?.preventDefault();
          return;
        }
        modal.finish(false);
      };

      const host = () => preview()?.hostname ?? params.hostname;
      return (
        <noxil-modal-dialog label={t("noxilId.unlinkFromNoxilId")} onModal-cancel={close}>
          <div class="exec-approval-card noxil-id-unlink">
            <h2>{t("noxilId.unlinkTitle", { host: host() })}</h2>
            <Show
              when={preview()}
              fallback={
                <Show when={!error()}>
                  <p class="muted" role="status">
                    {t("noxilId.unlinkLoading")}
                  </p>
                </Show>
              }
            >
              {(current) => (
                <ul class="noxil-id-unlink__warning" data-testid="noxil-id-unlink-warning">
                  <li>{unlinkLosesAccess(current())}</li>
                  <li>{t("noxilId.unlinkAddressStops", { host: current().hostname })}</li>
                  <li>
                    {t("noxilId.unlinkNameRetired", {
                      name: clawNameFromHostname(current().hostname),
                    })}
                  </li>
                  <li>{t("noxilId.unlinkLocalStays")}</li>
                </ul>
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
              <button type="button" class="btn" disabled={busy() && unlinking} onClick={close}>
                {t("common.cancel")}
              </button>
              <button
                type="button"
                class="btn danger"
                disabled={busy() || !preview()}
                onClick={() => {
                  const current = preview();
                  if (current) {
                    void unlink(current.claw_id);
                  }
                }}
              >
                {t("noxilId.unlinkConfirm")}
              </button>
            </noxil-modal-actions>
          </div>
        </noxil-modal-dialog>
      );
    });
  });
}
