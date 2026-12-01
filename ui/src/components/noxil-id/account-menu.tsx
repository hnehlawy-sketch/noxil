// Connection-aware Noxil ID account menu. Gateway-verified identity owns the
// header; local browser sign-in controls only the loopback onboarding actions.
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import { copyToClipboard } from "../../lib/clipboard.ts";
import {
  noxilIdAccount,
  signInWithNoxilId,
  signOutOfNoxilId,
} from "../../lib/noxil-id/account.ts";
import { signOutOfRemoteNoxilId } from "../../lib/noxil-id/remote-sign-out.ts";
import type {
  NoxilIdPublication,
  NoxilIdSignedIn,
  NoxilIdStatusResult,
} from "../../lib/noxil-id/types.ts";
import {
  noxilIdErrorToast,
  type NoxilIdErrorContext,
} from "../../lib/noxil-id/ui-error.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { showToast } from "../../lib/toast.ts";
import { renderSidebarMenuAction } from "../app-sidebar-dropdown.tsx";
import { showConfirmDialog } from "../confirm-dialog.ts";
import { Icon, type IconName } from "../solid/icon.tsx";
import type { MenuEntry } from "../solid/menu.tsx";
import { StrokeIcon } from "../solid/stroke-icon.tsx";
import { clawNameFromHostname } from "./claw-name.ts";

registerEnglishCatalog(registerNoxilIdEnglish);
const VALUE_PREFIX = "noxil-id:";
const SIGN_IN = `${VALUE_PREFIX}sign-in`;
const MAKE_REACHABLE = `${VALUE_PREFIX}make-reachable`;
const APPROVE_DEVICE = `${VALUE_PREFIX}approve-device`;
const DEVICES = `${VALUE_PREFIX}devices`;
const SIGN_OUT = `${VALUE_PREFIX}sign-out`;
const COPY_LINK = `${VALUE_PREFIX}copy-link`;
const MOVE_KEYS = `${VALUE_PREFIX}move-keys`;
const PUBLISH_KEYS = `${VALUE_PREFIX}publish-keys`;
const UNLINK = `${VALUE_PREFIX}unlink`;

/** Derives the compact account header without ever displaying an account ID. */
export function noxilIdMenuIdentity(status: NoxilIdStatusResult) {
  const identity = status.connection;
  if (status.channel === "tunnel") {
    if (identity?.kind === "member") {
      const role =
        identity.role === "operator"
          ? t("noxilId.roleOperator")
          : identity.role === "viewer"
            ? t("noxilId.roleViewer")
            : identity.role;
      return {
        name: identity.email || t("noxilId.accountFallback"),
        detail: t("noxilId.memberRoleOnClaw", {
          role,
          claw: status.link.hostname
            ? clawNameFromHostname(status.link.hostname)
            : t("noxilId.thisClaw"),
        }),
      };
    }
    if (identity?.kind !== "owner") {
      return { name: t("noxilId.accountFallback"), detail: t("noxilId.encryptedConnection") };
    }
    const email = identity.accountEmail;
    const name = identity.accountName;
    return {
      name: name || email || t("noxilId.accountFallback"),
      detail: email ? `${email} · ${t("noxilId.ownerRole")}` : t("noxilId.ownerRole"),
    };
  }
  const account = noxilIdAccount();
  if (status.accountSignIn === "device") {
    // A personal sign-in already names the person; this browser's Noxil ID (verified by
    // the Gateway when it was issued) is shown beside it and grants nothing here.
    return account
      ? {
          name: account.name || account.email || t("noxilId.accountFallback"),
          detail: account.email
            ? `${account.email} · ${t("noxilId.menuTitle")}`
            : t("noxilId.menuTitle"),
        }
      : null;
  }
  if (account) {
    // Browser storage never supplies the displayed profile; only this RPC does.
    const email = identity?.kind === "local" ? identity.accountEmail : null;
    const name = identity?.kind === "local" ? identity.accountName : null;
    return {
      name: name || email || t("noxilId.accountFallback"),
      detail: email ? `${email} · ${t("noxilId.localOperator")}` : t("noxilId.localOperator"),
    };
  }
  return { name: t("noxilId.localOperator"), detail: t("noxilId.thisComputer") };
}

// One noninteractive status row, aligned with the sidebar's existing icon column.
function statusRow(
  id: string,
  label: string,
  icon: IconName,
  detail?: string | null,
  online?: boolean,
  attention?: boolean,
): MenuEntry {
  return {
    kind: "content",
    id: `noxil-id-${id}`,
    content: (
      <div
        class="sidebar-noxil-id__status"
        data-attention={attention ? "true" : undefined}
        role={attention ? "status" : undefined}
      >
        <span
          class="nav-item__icon"
          aria-hidden="true"
          style={{ color: attention ? "var(--warn)" : undefined }}
        >
          <Icon name={icon} />
        </span>
        <span class="sidebar-noxil-id__lines">
          <span>{label}</span>
          {detail ? <span class="sidebar-noxil-id__detail">{detail}</span> : undefined}
        </span>
        {online !== undefined ? (
          <span class="sidebar-noxil-id__pill" data-online={online ? "true" : "false"}>
            {t(online ? "noxilId.online" : "noxilId.offline")}
          </span>
        ) : undefined}
      </div>
    ),
  };
}

// Make reachable is offered after sign-in to the loopback operator or an admin with a
// verified personal identity; another person on a personal sign-in is told it needs an admin.
function makeReachableBlocker(status: NoxilIdStatusResult): string | undefined {
  if (!status.remoteAccessSetup) {
    return t(
      status.accountSignIn === "device"
        ? "noxilId.makeReachableAdminOnly"
        : "noxilId.makeReachableLocalOnly",
    );
  }
  return status.services.loaderDomain ? undefined : t("noxilId.needsLoaderDomain");
}

// Keys this computer cannot use, or newer published keys, each with its fix (local only).
function keyAttentionEntries(
  status: NoxilIdStatusResult,
  publication: NoxilIdPublication | null | undefined,
): MenuEntry[] {
  const failed = publication?.state === "failed" ? publication.code : undefined;
  const refused = status.status.state === "keys_refused";
  const warning = refused
    ? "keys-refused"
    : failed === "binding_superseded"
      ? "binding-superseded"
      : failed === "needs_link_code"
        ? "needs-link-code"
        : null;
  if (!warning) {
    return [];
  }
  const label = refused
    ? status.status.reason === "key_mismatch"
      ? "keysMismatch"
      : "keysMissing"
    : failed === "binding_superseded"
      ? "bindingSuperseded"
      : "needsLinkCode";
  const detail = refused ? "keysRefusedDetail" : `${label}Detail`;
  const entries = [
    statusRow(
      warning,
      t(`noxilId.${label}`),
      "alertTriangle",
      t(`noxilId.${detail}`),
      undefined,
      true,
    ),
  ];
  if (warning === "needs-link-code") {
    entries.push(renderSidebarMenuAction(PUBLISH_KEYS, t("noxilId.publishNewKeys"), "radio"));
  }
  return entries;
}

// Unlinking signs with this computer's Gateway key over direct loopback; it needs no Noxil ID
// sign-in, so it stays reachable when the account session expired, and when only the endpoint key
// is refused. Hidden when the Gateway key is refused. Never offered over the tunnel.
function unlinkEntries(status: NoxilIdStatusResult): MenuEntry[] {
  const gatewayKeyRefused =
    status.status.state === "keys_refused" && status.status.key !== "endpoint";
  return status.channel === "local_operator" && status.link.linked && !gatewayKeyRefused
    ? [renderSidebarMenuAction(UNLINK, t("noxilId.unlinkFromNoxilId"), "circleX")]
    : [];
}

function isTunnelMember(status: NoxilIdStatusResult): boolean {
  return status.channel === "tunnel" && status.connection?.kind === "member" && !status.owner;
}

/**
 * One claw card, followed by its account actions. `publication` is the owner-only
 * publication state (`noxilId.people`), read on this computer; a personal admin's comes
 * with its status.
 */
export function noxilIdMenuEntries(
  status: NoxilIdStatusResult | null,
  publication?: NoxilIdPublication | null,
  copied: () => boolean = () => false,
): MenuEntry[] {
  if (!status || status.status.state === "off") {
    return [];
  }
  if (status.channel !== "tunnel" && !noxilIdAccount()) {
    const blocker = !status.accountSignIn
      ? t("noxilId.signInLocalOnly")
      : !status.services.clientId
        ? t("noxilId.signInUnconfigured")
        : undefined;
    return [
      {
        id: SIGN_IN,
        label: t("noxilId.signIn"),
        disabled: Boolean(blocker),
        // Preserve menu-owned selection and keyboard registration, with native button semantics.
        render: (attributes) => (
          <button
            {...attributes}
            type="button"
            role="button"
            class="oc-menu-item sidebar-noxil-id__card sidebar-noxil-id__status sidebar-noxil-id__sign-in"
            aria-description={blocker}
            disabled={attributes["aria-disabled"] === "true"}
          >
            <span class="nav-item__icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="m10 17 5-5-5-5M15 12H3M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
              </svg>
            </span>
            <span class="sidebar-noxil-id__lines">
              <span>{t("noxilId.signIn")}</span>
              {blocker ? <span class="sidebar-noxil-id__detail">{blocker}</span> : undefined}
            </span>
            {!blocker ? (
              <span class="oc-menu-item__details">
                <Icon name="arrowRight" />
              </span>
            ) : undefined}
          </button>
        ),
      },
      ...unlinkEntries(status),
    ];
  }
  const card: MenuEntry[] = [];
  if (status.channel === "tunnel") {
    const connection = status.connection;
    const detail =
      connection?.kind === "owner"
        ? t("noxilId.thisDevice", {
            label: connection.deviceLabel || t("noxilId.unnamedDevice"),
          })
        : connection?.kind === "member" && connection.invitedBy
          ? t("noxilId.invitedBy", {
              owner:
                connection.invitedBy.name ||
                connection.invitedBy.email ||
                t("noxilId.accountFallback"),
            })
          : null;
    card.push(statusRow("encrypted", t("noxilId.encryptedConnection"), "lock", detail));
  } else if (status.link.linked && status.link.hostname && noxilIdAccount()) {
    const local = status.channel === "local_operator";
    if (local && status.status.state !== "keys_refused") {
      card.push({
        id: COPY_LINK,
        label: t("noxilId.copyRemoteLink"),
        closeOnSelect: false,
        class: "sidebar-noxil-id__card sidebar-noxil-id__linked",
        attributes: {
          "aria-description": status.link.hostname,
          get "data-copied"() {
            return copied() ? "true" : undefined;
          },
        },
        content: (
          <span class="sidebar-noxil-id__linked-content">
            <span class="nav-item__icon" aria-hidden="true">
              <Icon name="radio" />
            </span>
            <span class="sidebar-noxil-id__label">{t("noxilId.remoteAccessOn")}</span>
            <span class="sidebar-noxil-id__trailing">
              <span
                class="sidebar-noxil-id__pill"
                data-online={status.status.tunnel?.relayOnline === true ? "true" : "false"}
              >
                {t(
                  status.status.tunnel?.relayOnline === true
                    ? "noxilId.online"
                    : "noxilId.offline",
                )}
              </span>
              <span class="sidebar-noxil-id__copy" aria-hidden="true">
                <span class="sidebar-noxil-id__copy-a">
                  <Icon name="copy" />
                </span>
                <span class="sidebar-noxil-id__copy-b">
                  <Icon name="check" />
                </span>
              </span>
            </span>
            <span class="sidebar-noxil-id__detail">{status.link.hostname}</span>
          </span>
        ),
      });
    } else {
      if (status.status.state !== "keys_refused") {
        card.push(
          statusRow(
            "reachable",
            t("noxilId.remoteAccessOn"),
            "radio",
            status.link.hostname,
            status.status.tunnel?.relayOnline === true,
          ),
        );
      }
      if (local) {
        card.push(renderSidebarMenuAction(COPY_LINK, t("noxilId.copyRemoteLink"), "link"));
      }
    }
  } else {
    const blocker = makeReachableBlocker(status);
    card.push(
      renderSidebarMenuAction(MAKE_REACHABLE, t("noxilId.makeReachable"), "radio", {
        disabled: Boolean(blocker),
        title: blocker,
        details: <Icon name="arrowRight" />,
      }),
    );
  }
  const entries: MenuEntry[] = [
    {
      kind: "group",
      id: "noxil-id-card",
      class:
        status.channel === "local_operator" &&
        status.link.linked &&
        status.status.state !== "keys_refused"
          ? undefined
          : "sidebar-noxil-id__card",
      items: card,
    },
  ];
  if (status.channel === "local_operator" && status.link.linked && noxilIdAccount()) {
    entries.push(...keyAttentionEntries(status, publication));
    entries.push(renderSidebarMenuAction(MOVE_KEYS, t("noxilId.moveToNewKeys"), "key"));
    entries.push(...unlinkEntries(status));
  } else if (
    status.remoteAccessSetup === "personal_admin" &&
    status.link.linked &&
    noxilIdAccount()
  ) {
    // Moving to new keys stays on the computer that runs this claw; publishing them does not.
    entries.push(...keyAttentionEntries(status, publication ?? status.publication));
  }
  if (isTunnelMember(status)) {
    entries.push(
      renderSidebarMenuAction(APPROVE_DEVICE, t("noxilId.approveNewDevice"), "plus"),
      renderSidebarMenuAction(DEVICES, t("noxilId.yourDevices"), "monitor"),
    );
  } else if (
    status.owner &&
    status.link.linked &&
    (status.channel === "tunnel" || noxilIdAccount())
  ) {
    entries.push(renderSidebarMenuAction(DEVICES, t("noxilId.yourDevices"), "monitor"));
  }
  return entries;
}

/** Sign-out is the final account action; remote sessions use the loader's actual mechanism. */
export function noxilIdSignOutEntries(status: NoxilIdStatusResult | null): MenuEntry[] {
  if (!status || status.status.state === "off") {
    return [];
  }
  const available =
    status.channel === "tunnel"
      ? Boolean(navigator.serviceWorker?.controller)
      : Boolean(status.accountSignIn && noxilIdAccount());
  return available
    ? [
        {
          id: SIGN_OUT,
          label: t("noxilId.signOut"),
          class: "sidebar-customize-menu__item",
          icon: (
            <span class="nav-item__icon" aria-hidden="true">
              <StrokeIcon>
                <path d="m16 17 5-5-5-5M21 12H9M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              </StrokeIcon>
            </span>
          ),
          content: <span class="sidebar-customize-menu__text">{t("noxilId.signOut")}</span>,
        },
      ]
    : [];
}

// Runs a lazily loaded dialog; a failed load or dialog error shows one toast.
function openDialog(open: () => Promise<unknown>, context: NoxilIdErrorContext = "open") {
  open().catch((error: unknown) =>
    showToast({
      severity: "error",
      message: noxilIdErrorToast(error, context),
      durationMs: 12_000,
    }),
  );
}

// Opens Make reachable, with the link code taken from the account when signed in. A personal
// admin's setup also links that account to their profile.
function startMakeReachable(
  client: GatewayBrowserClient,
  loaderDomain: string,
  status: NoxilIdStatusResult,
) {
  openDialog(async () =>
    (await import("./make-reachable-dialog.tsx")).showMakeReachableDialog({
      client,
      loaderDomain,
      signedIn: noxilIdAccount(),
      linkProfile: status.remoteAccessSetup === "personal_admin",
    }),
  );
}

// After sign-in on an unlinked claw: offer Make reachable (dismissing is "Not now").
function offerMakeReachable(
  client: GatewayBrowserClient,
  status: NoxilIdStatusResult | null,
  account: string,
) {
  const loaderDomain = status?.services.loaderDomain;
  if (!status || status.link.linked || !loaderDomain || makeReachableBlocker(status)) {
    showToast({ severity: "success", message: t("noxilId.signedIn", { account }) });
    return;
  }
  showToast({
    severity: "info",
    message: t("noxilId.reachOffer", { account }),
    actionLabel: t("noxilId.makeReachable"),
    onAction: () => startMakeReachable(client, loaderDomain, status),
    durationMs: 30_000,
  });
}

// The browser's sign-in, for actions only the operator on this computer may run.
function localSignedIn(status: NoxilIdStatusResult): NoxilIdSignedIn | null {
  return status.channel === "local_operator" ? noxilIdAccount() : null;
}

// The browser's sign-in, for actions anyone who may turn on remote access may run.
function setupSignedIn(status: NoxilIdStatusResult): NoxilIdSignedIn | null {
  return status.remoteAccessSetup ? noxilIdAccount() : null;
}

/**
 * Runs an Noxil ID menu command. Returns false for values it does not own.
 * Call synchronously from the menu selection so the sign-in popup keeps the
 * click's user activation.
 */
export function selectNoxilIdMenuValue(
  value: string,
  context: {
    status: NoxilIdStatusResult | null;
    client: GatewayBrowserClient | null | undefined;
    basePath: string;
    onKeysChanged?: () => void;
    onLinkCopied?: () => void;
  },
): boolean {
  if (!value.startsWith(VALUE_PREFIX) || !context.status || context.status.status.state === "off") {
    return false;
  }
  const { client, status } = context;
  if ((value === APPROVE_DEVICE || value === DEVICES) && isTunnelMember(status)) {
    window.location.assign(
      `/_loader/?stay=1&view=${value === APPROVE_DEVICE ? "approve" : "devices"}`,
    );
  } else if (value === DEVICES && client && status?.owner) {
    openDialog(async () =>
      (await import("./owner-devices-dialog.tsx")).showOwnerDevicesDialog({ client }),
    );
  } else if (value === COPY_LINK && status?.channel === "local_operator" && status.link.hostname) {
    void copyToClipboard(`https://${status.link.hostname}`).then((copied) => {
      if (copied) {
        context.onLinkCopied?.();
      }
      showToast({
        severity: copied ? "success" : "error",
        message: t(copied ? "noxilId.remoteLinkCopied" : "noxilId.remoteLinkCopyFailed"),
      });
    });
  } else if (value === SIGN_OUT) {
    if (status?.channel === "tunnel") {
      openDialog(signOutOfRemoteNoxilId, "signOut");
    } else {
      openDialog(async () => {
        const confirmed = await showConfirmDialog({
          title: t("noxilId.signOut"),
          message: t("noxilId.signOutReachability"),
          confirmLabel: t("noxilId.signOut"),
        });
        if (confirmed) {
          signOutOfNoxilId();
        }
      }, "signOut");
    }
  } else if (value === SIGN_IN && client && status.accountSignIn === "device") {
    openDialog(
      async () =>
        (await import("./device-sign-in-dialog.tsx")).showDeviceSignInDialog({
          client,
          basePath: context.basePath,
        }),
      "signIn",
    );
  } else if (value === SIGN_IN && client && status.accountSignIn === "popup") {
    signInWithNoxilId({ client, basePath: context.basePath }).then(
      (signedIn) =>
        offerMakeReachable(client, status, signedIn.email ?? t("noxilId.accountFallback")),
      (error: unknown) =>
        showToast({
          severity: "error",
          message: noxilIdErrorToast(error, "signIn"),
          durationMs: 12_000,
        }),
    );
  } else if (value === MAKE_REACHABLE && client && status?.services.loaderDomain) {
    startMakeReachable(client, status.services.loaderDomain, status);
  } else if (value === MOVE_KEYS && client && status.link.hostname) {
    const signedIn = localSignedIn(status);
    const hostname = status.link.hostname;
    if (signedIn) {
      openDialog(async () => {
        if (
          await (
            await import("./move-keys-dialog.tsx")
          ).showMoveKeysDialog({ client, signedIn, hostname })
        ) {
          context.onKeysChanged?.();
        }
      });
    }
  } else if (
    value === UNLINK &&
    client &&
    status.channel === "local_operator" &&
    status.link.linked &&
    status.link.hostname
  ) {
    const hostname = status.link.hostname;
    openDialog(async () => {
      if (await (await import("./unlink-dialog.tsx")).showUnlinkDialog({ client, hostname })) {
        context.onKeysChanged?.();
      }
    });
  } else if (value === PUBLISH_KEYS && client) {
    const signedIn = setupSignedIn(status);
    if (signedIn) {
      openDialog(async () => {
        const { publishWithLinkCode } = await import("../../lib/noxil-id/rebind.ts");
        const { publication } = await publishWithLinkCode(client, signedIn);
        if (publication?.state === "failed") {
          throw Object.assign(new Error("Noxil ID publication failed"), publication);
        }
        context.onKeysChanged?.();
        showToast({ severity: "success", message: t("noxilId.newKeysPublished") });
      }, "linkCode");
    }
  }
  return true;
}
