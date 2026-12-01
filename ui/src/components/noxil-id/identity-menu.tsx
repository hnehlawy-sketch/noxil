import { createMemo, createSignal, onSettled, refresh } from "solid-js";
import type { GatewayEventListener } from "../../api/gateway.ts";
import type {
  NoxilIdPeopleLink,
  NoxilIdPublication,
  NoxilIdStatusResult,
} from "../../lib/noxil-id/types.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { createTimeout } from "../../lib/reactive/timers.ts";
import {
  renderSidebarIdentityMenu as SidebarIdentityMenu,
  type SidebarIdentityMenuParams,
} from "../app-sidebar-identity-menu.tsx";
import {
  noxilIdMenuEntries,
  noxilIdMenuIdentity,
  noxilIdSignOutEntries,
  selectNoxilIdMenuValue,
} from "./account-menu.tsx";

/** The enabled-only account adapter; off renders the ordinary menu without this module. */
export function NoxilIdIdentityMenu(props: SidebarIdentityMenuParams) {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const connection = createMemo(
    () => {
      const { snapshot, connectionRevision } = gateway.read();
      return snapshot.phase === "connected" && snapshot.client
        ? { client: snapshot.client, revision: connectionRevision }
        : null;
    },
    { equals: (a, b) => a?.client === b?.client && a?.revision === b?.revision },
  );
  const status = createMemo(
    async () =>
      connection()
        ?.client.request<NoxilIdStatusResult>("noxilId.status", {})
        .catch(() => null) ?? null,
    { loadingValue: null },
  );
  // A failed reread retains this owner's warning; retiring its scope disposes that projection.
  const publication = createMemo(() => {
    const owner = connection();
    const current = status();
    if (!owner || current?.channel !== "local_operator" || !current.owner || !current.link.linked) {
      return null;
    }
    const read = createMemo<NoxilIdPublication | null>(
      (previous) =>
        owner.client
          .request<{ link: NoxilIdPeopleLink }>("noxilId.people", {})
          .then(({ link }) => link.publication ?? null)
          .catch(() => previous),
      { loadingValue: null },
    );
    const onGatewayEvent: GatewayEventListener = (event) => {
      if (event.event === "noxilId.people.changed") {
        void refresh(read);
      }
    };
    onSettled(() => context.gateway.subscribeEvents(onGatewayEvent));
    return read;
  });
  const [copied, setCopied] = createSignal(false);
  const resetCopied = createTimeout(() => setCopied(false), 2200);
  const extension = createMemo(() => {
    const current = status();
    if (!current || current.status.state === "off") {
      return undefined;
    }
    return {
      identity: noxilIdMenuIdentity(current),
      entries: noxilIdMenuEntries(current, publication()?.(), copied),
      signOut: noxilIdSignOutEntries(current),
      onSelect: (value: string) =>
        selectNoxilIdMenuValue(value, {
          status: status(),
          client: context.gateway.snapshot.client,
          basePath: props.basePath,
          onLinkCopied: () => {
            setCopied(true);
            resetCopied.schedule();
          },
          onKeysChanged: () => context.sidebarAttention.refreshNoxilId(),
        }),
    };
  });
  return <SidebarIdentityMenu {...props} extension={extension()} />;
}
