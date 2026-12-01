// SAS confirmation from the original local browser. The domain owner keeps signatures and ordering.
import "./owner-devices-dialog.css";
import { createMemo, createSignal, For, Show } from "solid-js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { pathForRoute } from "../../app-route-paths.ts";
import { resolveControlUiPaths } from "../../app/browser.ts";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import { noxilIdFeatureSignal } from "../../lib/noxil-id/feature-lifetime.ts";
import { ownerApprovalFor } from "../../lib/noxil-id/owner-approval-lifetime.ts";
import type { OwnerApproval, OwnerApprovalRequest } from "../../lib/noxil-id/owner-approval.ts";
import { noxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { projectOwner } from "../../lib/reactive/projection.ts";
import { withPromiseModalHost } from "../promise-modal-host.ts";
import { IconButton } from "../solid/icon-button.tsx";
import { clawNameFromHostname } from "./claw-name.ts";
import { NoxilIdErrorMessage } from "./error-message.tsx";
import { createOwnerDialogMotion } from "./owner-dialog-motion.ts";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);
registerEnglishCatalog(registerNoxilIdEnglish);

// Each request owns its optional expiry input, not the cryptographic attempt state.
function ApprovalRow(props: {
  request: OwnerApprovalRequest;
  claw: string;
  owner: OwnerApproval;
  onDevices: () => void;
  onClose: () => void;
}) {
  const [days, setDays] = createSignal("");
  const [comparedCode, setComparedCode] = createSignal("");
  const expiry = () => (days().trim() ? Number(days()) : null);
  const valid = () =>
    expiry() === null || (Number.isSafeInteger(expiry()) && expiry()! > 0 && expiry()! <= 3650);
  const inactive = () => props.request.expired || props.request.uncertain;
  const error = createMemo(() =>
    props.request.error ? noxilIdUiError(props.request.error, "approval") : null,
  );
  return (
    <section class="noxil-id-approval__request">
      <strong class="noxil-id-approval__browser noxil-id-owner-enter">
        {props.request.label}
      </strong>
      <Show when={props.request.member}>
        {(member) => (
          <p class="noxil-id-devices__description">
            {t("noxilId.approvalMemberClaim", { member: member().name })}
            <br />
            {t("noxilId.approvalMemberRequest")}
            <Show when={member().email && member().email !== member().name}>
              <br />
              {member().email}
            </Show>
            <Show when={member().location}>
              <br />
              {t("noxilId.approvalReportedLocation", { location: member().location! })}
            </Show>
          </p>
        )}
      </Show>
      <Show when={!props.request.error && !props.request.expired}>
        <p class="noxil-id-devices__description noxil-id-owner-enter">
          {props.request.member
            ? t("noxilId.approvalMemberCompare", { member: props.request.member.name })
            : t("noxilId.approvalCompare")}
        </p>
      </Show>
      <Show when={!props.request.error && !props.request.expired && props.request.tools}>
        {(tools) => (
          <p class="noxil-id-devices__description noxil-id-owner-enter">
            {t("noxilId.approvalRunsTools", {
              device: props.request.label,
              claw: props.claw,
              surface:
                [...new Set([...tools().caps, ...tools().commands])].join(", ") ||
                t("noxilId.approvalNoTools"),
            })}
          </p>
        )}
      </Show>
      <Show when={error()}>
        {(message) => (
          <div class="noxil-id-devices__error noxil-id-owner-enter" role="alert">
            {props.request.uncertain && props.request.member
              ? t("noxilId.approvalMemberUncertain", { member: props.request.member.name })
              : message().message}
          </div>
        )}
      </Show>
      <Show when={!props.request.member && (props.request.code || !inactive())}>
        <div
          class={[
            "noxil-id-approval__number",
            { "noxil-id-approval__number--inactive": inactive() },
          ]}
          aria-live="polite"
        >
          <Show
            when={props.request.code}
            fallback={
              <span class="noxil-id-approval__waiting noxil-id-owner-enter">
                <span class="btn__spinner" aria-hidden="true" />
                {t("noxilId.approvalWaiting")}
              </span>
            }
          >
            {(code) => (
              <span class="noxil-id-owner-enter">
                {code().replace(/^(\d{3})(\d{3})$/, "$1 $2")}
              </span>
            )}
          </Show>
        </div>
      </Show>
      <Show when={error()?.detail}>
        {(detail) => (
          <details class="noxil-id-approval__details noxil-id-owner-enter">
            <summary>{t("noxilId.technicalDetails")}</summary>
            <div>{detail()}</div>
          </details>
        )}
      </Show>
      <Show when={!inactive()}>
        <Show when={props.request.member}>
          <label class="field">
            <span>{t("noxilId.approvalMemberCode")}</span>
            <input
              type="text"
              inputmode="numeric"
              maxlength="6"
              autocomplete="off"
              value={comparedCode()}
              onInput={(event) => setComparedCode(event.currentTarget.value)}
              disabled={props.request.busy}
            />
          </label>
        </Show>
        <Show when={!props.request.member}>
          <label class="noxil-id-approval__expiry noxil-id-owner-enter">
            <span>
              {t("noxilId.regenExpiry")}
              <small>{t("noxilId.regenExpiryHint")}</small>
            </span>
            <input
              type="number"
              min="1"
              max="3650"
              inputmode="numeric"
              value={days()}
              onInput={(event) => setDays(event.currentTarget.value)}
              disabled={props.request.busy}
            />
          </label>
        </Show>
        <noxil-modal-actions class="exec-approval-actions noxil-id-owner-enter">
          <button
            type="button"
            class="btn"
            disabled={props.request.busy}
            onClick={() => void props.owner.decide(props.request.id, false)}
          >
            {t(props.request.member ? "noxilId.approvalMemberDeny" : "noxilId.approvalDeny")}
          </button>
          <button
            type="button"
            class="btn primary"
            disabled={
              props.request.busy ||
              !props.request.code ||
              !valid() ||
              (Boolean(props.request.member) && comparedCode() !== props.request.code)
            }
            onClick={() => {
              const duration = expiry();
              void props.owner.decide(
                props.request.id,
                true,
                duration === null ? null : Math.floor(Date.now() / 1000) + duration * 86400,
                comparedCode(),
              );
            }}
          >
            {t(
              props.request.member
                ? "noxilId.approvalMemberApprove"
                : "noxilId.approvalApprove",
            )}
          </button>
        </noxil-modal-actions>
      </Show>
      <Show when={props.request.uncertain}>
        <noxil-modal-actions class="exec-approval-actions noxil-id-owner-enter">
          <Show
            when={props.request.member}
            fallback={
              <button type="button" class="btn primary" onClick={() => props.onDevices()}>
                {t("noxilId.yourDevices")}
              </button>
            }
          >
            <a
              class="btn primary"
              href={`${pathForRoute("plugin", resolveControlUiPaths(window.location.pathname)[0])}?plugin=noxil-id-access&id=access`}
              onClick={() => props.onClose()}
            >
              {t("noxilId.approvalMemberDevices")}
            </a>
          </Show>
        </noxil-modal-actions>
      </Show>
    </section>
  );
}

/** Shows owner-device codes or a member-read code input; never offers an unsigned approval. */
export function showOwnerApprovalDialog(params: {
  client: GatewayBrowserClient;
  onDevices: () => void;
}): Promise<void> {
  const owner = ownerApprovalFor(params.client);
  // Closes when the feature turns off.
  const lifetime = { signal: noxilIdFeatureSignal(), value: undefined };
  return withPromiseModalHost<void>(lifetime, (modal) => {
    modal.render(() => {
      const motion = createOwnerDialogMotion();
      const projection = owner ? projectOwner(owner, (value) => value.read()) : null;
      return (
        <noxil-modal-dialog
          class="noxil-id-owner-dialog noxil-id-owner-dialog--approval"
          label={t("noxilId.approveNewDevice")}
          onModal-cancel={() => modal.finish(undefined)}
        >
          <div ref={motion.card} class="exec-approval-card noxil-id-devices">
            <h2 class="noxil-id-devices__title">
              <Show when={projection?.read().hostname} fallback={t("noxilId.approveNewDevice")}>
                {(hostname) =>
                  t("noxilId.approveNewDeviceFor", { claw: clawNameFromHostname(hostname()) })
                }
              </Show>
            </h2>
            <IconButton
              class="noxil-id-devices__close"
              icon="x"
              label={t("common.close")}
              tooltip={false}
              onClick={() => modal.finish(undefined)}
            />
            <Show when={!owner}>
              <p class="callout info noxil-id-owner-enter">
                {t("noxilId.approvalRequiresKey")}
              </p>
            </Show>
            <Show when={projection?.read().error}>
              {(message) => (
                <div class="noxil-id-devices__error noxil-id-owner-enter" role="alert">
                  <NoxilIdErrorMessage error={noxilIdUiError(message(), "approval")} />
                  <Show when={!projection?.read().requests.some((request) => request.uncertain)}>
                    <noxil-modal-actions class="exec-approval-actions">
                      <button type="button" class="btn primary" onClick={() => owner?.retry()}>
                        {t("common.retry")}
                      </button>
                    </noxil-modal-actions>
                  </Show>
                </div>
              )}
            </Show>
            <Show
              when={owner && !projection?.read().error && projection?.read().requests.length === 0}
            >
              <p class="noxil-id-devices__description noxil-id-approval__empty noxil-id-owner-enter">
                {t("noxilId.approvalEmpty")}
              </p>
            </Show>
            <For each={projection?.read().requests ?? []} keyed={(request) => request.id}>
              {(request) => (
                <ApprovalRow
                  request={request()}
                  claw={
                    clawNameFromHostname(projection?.read().hostname ?? "") ||
                    t("noxilId.yourClaw")
                  }
                  owner={owner!}
                  onClose={() => modal.finish(undefined)}
                  onDevices={() => {
                    modal.finish(undefined);
                    params.onDevices();
                  }}
                />
              )}
            </For>
          </div>
        </noxil-modal-dialog>
      );
    });
  });
}
