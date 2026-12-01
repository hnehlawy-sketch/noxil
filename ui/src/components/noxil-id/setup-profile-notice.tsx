// The note under Turn on remote access's steps when the admin's Noxil ID didn't link to
// their profile at commit. When a fresh sign-in can fix it, it offers Link your profile: a
// device sign-in with `link`, the same fallback Settings → Profile uses once the Gateway no
// longer holds this browser's sign-in (lib/noxil-id/link-profile.ts).
import { createSignal } from "solid-js";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { resolveControlUiPaths } from "../../app/browser.ts";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import { registerProfileEnglish } from "../../i18n/locales/en-profile.ts";
import { noxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { InlineAlert } from "../solid/inline-alert.tsx";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);
registerEnglishCatalog(registerProfileEnglish);

// The device sign-in dialog loads on demand.
const loadDeviceSignIn = () => import("./device-sign-in-dialog.tsx");

/** Why the admin's profile isn't linked after setup, and whether a sign-in here can link it. */
export type ProfileNotice = { message: string; canLink: boolean };

/**
 * The note for a profile-link outcome (commit's `profileLink` or a later link), or null once
 * linked. `sign_in_not_held` means the Gateway no longer holds this browser's sign-in, as after
 * a restart; a fresh device sign-in links the profile.
 */
export function profileNotice(outcome: string | null): ProfileNotice | null {
  switch (outcome) {
    case "linked":
      return null;
    case "sign_in_not_held":
      return { message: t("noxilId.profileLinkSignIn"), canLink: true };
    case "linked_elsewhere":
      return { message: t("profilePage.noxilId.linkedElsewhere"), canLink: false };
    case "profile_linked":
      return { message: t("profilePage.noxilId.profileLinked"), canLink: false };
    default:
      return { message: t("noxilId.stepProfileNotLinked"), canLink: false };
  }
}

/**
 * Shows `notice`, with Link your profile when it can link. Reports the link's outcome through
 * `onChange` while `active()`; closing the sign-in dialog first keeps the note. Once setup
 * has closed, a pending link opens no sign-in dialog.
 */
export function SetupProfileNotice(props: {
  notice: ProfileNotice;
  client: GatewayBrowserClient;
  active: () => boolean;
  onChange: (notice: ProfileNotice | null) => void;
}) {
  const [linking, setLinking] = createSignal(false);
  const link = async () => {
    if (linking() || !props.active()) {
      return;
    }
    setLinking(true);
    try {
      const { showDeviceSignInDialog } = await loadDeviceSignIn();
      if (!props.active()) {
        return;
      }
      const done = await showDeviceSignInDialog({
        client: props.client,
        basePath: resolveControlUiPaths(window.location.pathname)[0],
        link: true,
      });
      if (done && props.active()) {
        props.onChange(profileNotice(done.link ?? null));
      }
    } catch (error) {
      if (props.active()) {
        props.onChange({ message: noxilIdUiError(error, "signIn").message, canLink: true });
      }
    } finally {
      setLinking(false);
    }
  };
  return (
    <InlineAlert
      tone="warning"
      class="noxil-id-setup__profile"
      action={
        props.notice.canLink ? (
          <button
            type="button"
            class="btn btn--sm"
            disabled={linking()}
            onClick={() => void link()}
          >
            {t("noxilId.linkProfile")}
          </button>
        ) : undefined
      }
    >
      {props.notice.message}
    </InlineAlert>
  );
}
