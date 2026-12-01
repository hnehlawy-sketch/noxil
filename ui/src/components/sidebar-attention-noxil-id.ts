import type { GatewayBrowserClient } from "../api/gateway.ts";
import { t } from "../i18n/index.ts";
import { registerNoxilIdEnglish } from "../i18n/locales/en-noxil-id.ts";
import { formatDurationHuman } from "../lib/format-duration.ts";
import { formatDateTimeMs } from "../lib/format.ts";
import type {
  NoxilIdPeopleLink,
  NoxilIdPublication,
  NoxilIdStatusResult,
} from "../lib/noxil-id/types.ts";
import type { SidebarAttentionItem } from "./sidebar-attention-entries.ts";

registerNoxilIdEnglish();

// Access → People, the plugin page where the owner decides join requests.
const PEOPLE_PAGE_SEARCH = `?${new URLSearchParams({ plugin: "noxil-id-access", id: "access" })}`;

function buildNoxilIdKeyAttention(
  status: NoxilIdStatusResult,
  publication?: NoxilIdPublication | null,
): SidebarAttentionItem | null {
  if (status.channel !== "local_operator" || !status.link.linked || status.status.state === "off") {
    return null;
  }
  const refused = status.status.state === "keys_refused";
  if (!refused && !(publication?.state === "failed" && publication.code === "binding_superseded")) {
    return null;
  }
  return {
    type: "attention",
    category: "system",
    kind: "noxilIdKeys",
    severity: "error",
    icon: "key",
    requiresAction: true,
    dismissal: null,
    signature: JSON.stringify([
      status.link.clawId,
      refused ? status.status.reason : "binding_superseded",
    ]),
    label: t(
      refused
        ? status.status.reason === "key_mismatch"
          ? "noxilId.keysMismatch"
          : "noxilId.keysMissing"
        : "noxilId.bindingSuperseded",
    ),
    detail: t(refused ? "noxilId.keysRefusedDetail" : "noxilId.bindingSupersededDetail"),
    action: { kind: "noxilIdRecovery", label: t("noxilId.moveToNewKeys") },
  };
}

// The members and nodes waiting for the owner to decide.
function listJoinRequests(link: NoxilIdPeopleLink) {
  return [
    ...(link.invites ?? []).map((invite) => ({
      kind: "member" as const,
      invite,
      name: invite.pending?.reported.displayName || invite.pending?.reported.email || invite.label,
    })),
    ...(link.nodeInvites ?? []).map((invite) => ({
      kind: "node" as const,
      invite,
      name: invite.label,
    })),
  ].flatMap(({ kind, invite, name }) => {
    const pending = invite.status === "pending" ? invite.pending : undefined;
    return pending
      ? [
          {
            kind,
            inviteId: invite.inviteId,
            name,
            requestedAt: pending.requestedAt,
            decideByMs: pending.decideBy * 1000,
          },
        ]
      : [];
  });
}

function joinRequestAttention(
  request: ReturnType<typeof listJoinRequests>[number],
  nowMs: number,
): SidebarAttentionItem {
  return {
    type: "attention",
    category: "system",
    kind: "noxilIdRequest",
    severity: "warning",
    icon: "users",
    requiresAction: true,
    dismissal: null,
    signature: JSON.stringify([request.kind, request.inviteId, request.requestedAt]),
    label: t(
      request.kind === "node" ? "noxilId.nodeAskedToJoin" : "noxilId.memberAskedToJoin",
      { name: request.name },
    ),
    detail: t("noxilId.joinRequestDetail"),
    meta: {
      status: t("noxilId.joinRequestTimeLeft", {
        time: formatDurationHuman(request.decideByMs - nowMs),
      }),
    },
    arrivedAtMs: request.requestedAt * 1000,
    action: { kind: "navigate", routeId: "plugin", search: PEOPLE_PAGE_SEARCH },
  };
}

function recoveryUseAttention(
  clawId: string | undefined,
  use: NonNullable<NoxilIdPeopleLink["recoveryUses"]>[number],
): SidebarAttentionItem {
  const signature = JSON.stringify([clawId, use.seq]);
  return {
    type: "attention",
    category: "system",
    kind: "noxilIdRecoveryUse",
    severity: "warning",
    icon: "key",
    requiresAction: true,
    dismissal: { kind: "noxilIdRecoveryUse", signature },
    signature,
    label: t("noxilId.memberUsedRecoveryKit", { name: use.memberName }),
    detail: t("noxilId.memberRecoveryUseDetail", { browser: use.deviceLabel }),
    meta: {
      context: use.deviceLabel,
      status: formatDateTimeMs(use.usedAt * 1000, {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
        timeZoneName: "short",
      }),
    },
    arrivedAtMs: use.usedAt * 1000,
    action: {
      kind: "navigate",
      routeId: "plugin",
      search: `${PEOPLE_PAGE_SEARCH}&${new URLSearchParams({ "p.member": use.accountId, "p.device": use.peerKey })}`,
    },
  };
}

// How often a request's time left is shown again: hourly while days remain, then each minute,
// then every few seconds in its last hour.
function timeLeftRefreshMs(remainingMs: number): number {
  return remainingMs > 86_400_000 ? 3_600_000 : remainingMs > 3_600_000 ? 60_000 : 5_000;
}

/** One read's Inbox rows; join requests count down and drop out as they expire. */
export type NoxilIdAttention = {
  items(nowMs: number): SidebarAttentionItem[];
  /** When a pending join request's time left or presence next changes. */
  nextChangeAt(nowMs: number): number | undefined;
};

export async function readNoxilIdAttention(
  client: GatewayBrowserClient,
  current: () => boolean,
): Promise<NoxilIdAttention | null> {
  const status = await client.request<NoxilIdStatusResult>("noxilId.status", {});
  if (!current()) {
    return null;
  }
  // noxilId.people answers only owners: this claw's computer or an owner device.
  const link =
    status.status.state !== "keys_refused" &&
    status.status.state !== "off" &&
    status.owner &&
    status.link.linked
      ? (await client.request<{ link: NoxilIdPeopleLink }>("noxilId.people", {})).link
      : null;
  const key = buildNoxilIdKeyAttention(status, link?.publication);
  const requests = link ? listJoinRequests(link) : [];
  const browsers = link?.browserRequests ?? [];
  const pendingBrowsers = (nowMs: number) =>
    browsers.filter((request) => request.expiresAt * 1000 > nowMs);
  const pendingAt = (nowMs: number) => requests.filter((request) => request.decideByMs > nowMs);
  return {
    items: (nowMs) => [
      ...(key ? [key] : []),
      ...pendingAt(nowMs).map((request) => joinRequestAttention(request, nowMs)),
      ...pendingBrowsers(nowMs).map((request): SidebarAttentionItem => ({
        type: "attention",
        category: "system",
        kind: "noxilIdBrowserRequest",
        severity: "warning",
        icon: "monitor",
        requiresAction: true,
        dismissal: null,
        signature: JSON.stringify(["member-browser", request.requestId, request.requestedAt]),
        label: t("noxilId.browserRequestClaim", {
          name: request.displayName || request.email || t("noxilId.browserRequestMember"),
        }),
        detail: [
          t("noxilId.browserRequestContext", {
            browser: request.label,
            time: formatDurationHuman(request.expiresAt * 1000 - nowMs),
          }),
          request.email && request.email !== request.displayName ? request.email : null,
          request.location
            ? t("noxilId.browserRequestLocation", { location: request.location })
            : null,
        ]
          .filter(Boolean)
          .join("\n"),
        meta: {
          status: t("noxilId.browserRequestUnverified"),
          context: t("noxilId.browserRequestContext", {
            browser: request.label,
            time: formatDurationHuman(request.expiresAt * 1000 - nowMs),
          }),
        },
        arrivedAtMs: request.requestedAt * 1000,
        action: {
          kind: "noxilIdBrowserApproval",
          remote: status.channel === "tunnel",
          label: t("noxilId.approveNewDevice"),
        },
      })),
      ...(link?.recoveryUses ?? []).map((use) => recoveryUseAttention(status.link.clawId, use)),
    ],
    nextChangeAt: (nowMs) => {
      const pending = [
        ...pendingAt(nowMs),
        ...pendingBrowsers(nowMs).map((request) => ({ decideByMs: request.expiresAt * 1000 })),
      ];
      return pending.length
        ? Math.min(
            ...pending.map((request) =>
              Math.min(request.decideByMs, nowMs + timeLeftRefreshMs(request.decideByMs - nowMs)),
            ),
          )
        : undefined;
    },
  };
}
