// "Your devices" from the account menu (OCF-280): the claw's active owner
// devices, who approved each one, which one is this browser, and Revoke for the
// others. Revoking also removes the devices the revoked one approved; the dialog
// names them first. Device keys are per claw, so a removal applies to this claw.
import "./owner-devices-dialog.css";
import { createMemo, createSignal, createUniqueId, For, onSettled, Show } from "solid-js";
import {
  displayFingerprint,
  fingerprint,
} from "../../../../packages/noxil-id-protocol/src/index.ts";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import { noxilIdFeatureSignal } from "../../lib/noxil-id/feature-lifetime.ts";
import {
  approverOf,
  devicesApprovedBy,
  signOwnerDeviceRevocation,
  thisOwnerDevice,
} from "../../lib/noxil-id/owner-devices.ts";
import type {
  NoxilIdStatusResult,
  NoxilIdOwnerDevice,
  NoxilIdPeopleLink,
} from "../../lib/noxil-id/types.ts";
import { noxilIdUiError, type NoxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { getLocale, registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { withPromiseModalHost } from "../promise-modal-host.ts";
import { IconButton } from "../solid/icon-button.tsx";
import { Icon } from "../solid/icon.tsx";
import { NoxilIdErrorMessage } from "./error-message.tsx";
import { showOwnerApprovalDialog } from "./owner-approval-dialog.tsx";
import { createOwnerDialogMotion } from "./owner-dialog-motion.ts";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);
registerEnglishCatalog(registerNoxilIdEnglish);

type Link = NoxilIdPeopleLink;

// Reads the owner-only link state (devices change after every revocation).
async function readLink(client: GatewayBrowserClient): Promise<Link> {
  return (await client.request<{ link: Link }>("noxilId.people", {})).link;
}

// The owner key's display fingerprint, as printed on the recovery kit.
async function ownerFingerprint(link: Link): Promise<string | null> {
  try {
    // SAFETY: fingerprint rejects a malformed key, which the catch below turns into null.
    return link.rootPub ? displayFingerprint(await fingerprint(link.rootPub as never)) : null;
  } catch {
    return null;
  }
}

/** One device row with an inline, explained Revoke. */
function DeviceRow(props: {
  device: NoxilIdOwnerDevice;
  isThisBrowser: boolean;
  approver: ReturnType<typeof approverOf>;
  approved: NoxilIdOwnerDevice[];
  canRevoke: boolean;
  busy: boolean;
  confirming: boolean;
  morph: (element: HTMLElement) => void;
  registerElement: (element: HTMLDivElement) => () => void;
  onConfirm: (confirming: boolean) => void;
  onRevoke: () => void;
}) {
  let rowElement: HTMLDivElement | undefined;
  onSettled(() => props.registerElement(rowElement!));
  const explanation = createMemo(() => {
    const message =
      props.approved.length > 0
        ? t("noxilId.revokeCascade", {
            device: props.device.label,
            devices: props.approved.map((device) => device.label).join(", "),
          })
        : t("noxilId.revokeOne", { device: props.device.label });
    // Separate the final recovery sentence without rewriting localized copy or device names.
    const sentences = [
      ...new Intl.Segmenter(getLocale(), { granularity: "sentence" }).segment(message),
    ];
    const recoveryStart = sentences.at(-1)?.index ?? 0;
    const node = props.device.nodePeerKey
      ? [t("noxilId.revokeNode", { device: props.device.label })]
      : [];
    return recoveryStart
      ? [message.slice(0, recoveryStart), ...node, message.slice(recoveryStart)]
      : [message, ...node];
  });
  return (
    <div
      ref={(element) => {
        rowElement = element;
        props.morph(element);
      }}
      role="listitem"
      class={[
        "row noxil-id-devices__row",
        { "noxil-id-devices__row--confirming": props.confirming },
      ]}
    >
      <div class="stack noxil-id-devices__text">
        <strong class="noxil-id-devices__label">
          <span class="noxil-id-devices__name" title={props.device.label}>
            {props.device.label}
          </span>
        </strong>
        <div class="muted noxil-id-devices__hint">
          {props.device.peerKeys.length > 0
            ? t("noxilId.deviceRemote")
            : t("noxilId.deviceLocal")}
          {" · "}
          {props.approver.kind === "kit"
            ? t("noxilId.approvedByKit")
            : props.approver.kind === "device"
              ? t("noxilId.approvedByDevice", { device: props.approver.label })
              : t("noxilId.approvedByRemoved")}
        </div>
      </div>
      <Show when={props.device.nodePeerKey}>
        <span class="chip">{t("noxilId.runsTools")}</span>
      </Show>
      <Show when={props.isThisBrowser}>
        <span class="chip">{t("noxilId.thisBrowser")}</span>
      </Show>
      <Show when={props.canRevoke && !props.isThisBrowser}>
        <Show
          when={props.confirming}
          fallback={
            <button
              type="button"
              class="noxil-id-devices__revoke"
              disabled={props.busy}
              onClick={() => props.onConfirm(true)}
            >
              {t("noxilId.revoke")}
            </button>
          }
        >
          <div class="noxil-id-devices__confirmation noxil-id-owner-enter">
            <div role="note">
              <For each={explanation()}>{(sentence) => <p>{sentence}</p>}</For>
            </div>
            <noxil-modal-actions>
              <button
                type="button"
                class="btn btn--sm"
                disabled={props.busy}
                onClick={() => props.onConfirm(false)}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                class="btn btn--sm danger noxil-id-devices__confirm-revoke"
                disabled={props.busy}
                onClick={() => props.onRevoke()}
              >
                {t("noxilId.revokeConfirm", { device: props.device.label })}
              </button>
            </noxil-modal-actions>
          </div>
        </Show>
      </Show>
    </div>
  );
}

/**
 * Shows the claw's owner devices. Only an owner device (a browser holding its
 * key) can revoke; this browser can't revoke itself. Resolves when closed.
 */
export function showOwnerDevicesDialog(params: { client: GatewayBrowserClient }): Promise<void> {
  // Closes when the feature turns off.
  const lifetime = { signal: noxilIdFeatureSignal(), value: undefined };
  return withPromiseModalHost<void>(lifetime, (modal) => {
    modal.render(() => {
      const [link, setLink] = createSignal<Link | null>(null);
      const [ownPub, setOwnPub] = createSignal<string | null>(null);
      const [ownerFp, setOwnerFp] = createSignal<string | null>(null);
      const [localOperator, setLocalOperator] = createSignal(false);
      const [remoteOwner, setRemoteOwner] = createSignal(false);
      const [busy, setBusy] = createSignal(false);
      const [confirming, setConfirming] = createSignal<string | null>(null);
      const [securityOpen, setSecurityOpen] = createSignal(false);
      const securityId = createUniqueId();
      const [error, setError] = createSignal<NoxilIdUiError | null>(null);
      const motion = createOwnerDialogMotion();
      const rowElements = new Map<string, HTMLDivElement>();
      let revocationPending = false;
      const refresh = async () => {
        try {
          const [next, status] = await Promise.all([
            readLink(params.client),
            params.client.request<NoxilIdStatusResult>("noxilId.status", {}),
          ]);
          setLocalOperator(status.channel === "local_operator" && next.linked);
          setRemoteOwner(status.channel === "tunnel" && status.owner === true && next.linked);
          setOwnPub((await thisOwnerDevice(next).catch(() => undefined))?.devicePub ?? null);
          setOwnerFp(await ownerFingerprint(next));
          // Only a fresh Gateway listing can start removal, including cascade removals.
          if (revocationPending && !modal.settled) {
            const remaining = new Set(next.ownerDevices?.map((device) => device.devicePub));
            await motion.collapse(
              [...rowElements].filter(([key]) => !remaining.has(key)).map(([, row]) => row),
            );
          }
          setLink(next);
          if (!next.ownerDevices?.some((device) => device.devicePub === confirming())) {
            setConfirming(null);
          }
        } catch (failure) {
          setError(noxilIdUiError(failure, "devices"));
        }
      };
      const revoke = async (device: NoxilIdOwnerDevice) => {
        const current = link();
        if (!current || revocationPending) {
          return;
        }
        revocationPending = true;
        setBusy(true);
        setError(null);
        try {
          const statement = await signOwnerDeviceRevocation(current, device);
          await params.client.request("noxilId.authority", { action: "submit", statement });
        } catch (failure) {
          setError(noxilIdUiError(failure, "remove"));
        } finally {
          await refresh();
          revocationPending = false;
          setBusy(false);
        }
      };
      onSettled(() => {
        void refresh();
      });
      const devices = createMemo(() => {
        const current = ownPub();
        return (link()?.ownerDevices ?? []).toSorted(
          (a, b) => Number(b.devicePub === current) - Number(a.devicePub === current),
        );
      });
      return (
        <noxil-modal-dialog
          class="noxil-id-owner-dialog noxil-id-owner-dialog--devices"
          label={t("noxilId.yourDevices")}
          description={t("noxilId.yourDevicesBody")}
          onModal-cancel={() => modal.finish(undefined)}
        >
          <div ref={motion.card} class="exec-approval-card noxil-id-devices">
            <h2 class="exec-approval-title noxil-id-devices__title">
              {t("noxilId.yourDevices")}
            </h2>
            <IconButton
              class="noxil-id-devices__close"
              icon="x"
              label={t("common.close")}
              tooltip={false}
              onClick={() => modal.finish(undefined)}
            />
            <p class="noxil-id-devices__description">{t("noxilId.yourDevicesBody")}</p>
            <Show when={error()}>
              {(message) => (
                <div class="noxil-id-devices__error noxil-id-owner-enter" role="alert">
                  <NoxilIdErrorMessage error={message()} />
                </div>
              )}
            </Show>
            <div
              class={[
                "list noxil-id-devices__list",
                { "noxil-id-owner-enter": devices().length > 0 },
              ]}
              role="list"
              tabindex={0}
              aria-label={t("noxilId.yourDevices")}
            >
              <For each={devices()} keyed={(device) => device.devicePub}>
                {(device) => (
                  <DeviceRow
                    device={device()}
                    isThisBrowser={device().devicePub === ownPub()}
                    approver={approverOf(devices(), device())}
                    approved={
                      confirming() === device().devicePub
                        ? devicesApprovedBy(devices(), device())
                        : []
                    }
                    canRevoke={Boolean(ownPub())}
                    busy={busy()}
                    confirming={confirming() === device().devicePub}
                    morph={motion.section}
                    registerElement={(element) => {
                      // The keyed row owns this registration until it unmounts.
                      const initialDevicePub = device().devicePub;
                      rowElements.set(initialDevicePub, element);
                      return () => {
                        rowElements.delete(initialDevicePub);
                      };
                    }}
                    onConfirm={(value) => setConfirming(value ? device().devicePub : null)}
                    onRevoke={() => void revoke(device())}
                  />
                )}
              </For>
            </div>
            <div
              ref={motion.section}
              id={securityId}
              class={["noxil-id-devices__kit", { "noxil-id-owner-enter": securityOpen() }]}
              hidden={!securityOpen()}
            >
              <Show when={ownerFp()}>
                {(fp) => (
                  <>
                    <dl>
                      <dt>{t("noxilId.kitOwnerFingerprint")}</dt>
                      <dd>{fp()}</dd>
                    </dl>
                    <p>{t("noxilId.recoveryKitLine")}</p>
                  </>
                )}
              </Show>
            </div>
            <div class="noxil-id-devices__footer noxil-id-owner-enter">
              <Show when={ownerFp()}>
                <button
                  type="button"
                  class="noxil-id-devices__security"
                  aria-expanded={securityOpen() ? "true" : "false"}
                  aria-controls={securityId}
                  onClick={() => setSecurityOpen((open) => !open)}
                >
                  {t("noxilId.securityDetails")}
                  <Icon name="chevronDown" />
                </button>
              </Show>
              <Show when={remoteOwner()}>
                <noxil-modal-actions>
                  <a class="btn primary" href="/_loader/?stay=1&view=approve">
                    {t("noxilId.approveNewDevice")}
                  </a>
                </noxil-modal-actions>
              </Show>
              <Show when={localOperator() && ownPub()}>
                <noxil-modal-actions>
                  <button
                    type="button"
                    class="btn primary"
                    onClick={() => {
                      modal.finish(undefined);
                      void showOwnerApprovalDialog({
                        client: params.client,
                        onDevices: () => void showOwnerDevicesDialog(params),
                      });
                    }}
                  >
                    {t("noxilId.approveNewDevice")}
                  </button>
                </noxil-modal-actions>
              </Show>
            </div>
          </div>
        </noxil-modal-dialog>
      );
    });
  });
}
