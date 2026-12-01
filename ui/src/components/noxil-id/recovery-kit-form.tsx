import type { JSX } from "@solidjs/web";
import { createSignal, onSettled } from "solid-js";
import { registerNoxilIdDialogsEnglish } from "../../i18n/locales/en-noxil-id-dialogs.ts";
import type { RecoveryKitDetails } from "../../lib/noxil-id/kit-export.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { listen } from "../../lib/reactive/listener.ts";
import { clawNameFromHostname } from "./claw-name.ts";
import { OnePasswordKitSave } from "./onepassword-kit-save.tsx";

registerEnglishCatalog(registerNoxilIdDialogsEnglish);

/** Native credential form; submitting never substitutes for the owner's save confirmation. */
export function RecoveryKitForm(props: {
  details: RecoveryKitDetails;
  accountEmail?: string | null;
  saved: boolean;
  onContinue: () => void;
  children: JSX.Element;
}) {
  let retired = false;
  // A posted task, not a timer: native submit listeners have microtask checkpoints
  // between them. Finish the whole event before the flow unmounts and scrubs fields.
  const submitTask = new MessageChannel();
  onSettled(() => {
    const stop = listen(submitTask.port1, "message", () => props.onContinue(), { once: true });
    submitTask.port1.start();
    return () => {
      retired = true;
      stop();
      submitTask.port1.close();
      submitTask.port2.close();
    };
  });
  return (
    <>
      <OnePasswordKitSave details={props.details} accountEmail={props.accountEmail} />
      <form
        id="noxil-recovery-kit"
        name="noxil-recovery-kit"
        aria-label={t("noxilId.kitTitle")}
        onSubmit={(event) => {
          event.preventDefault();
          if (retired || !props.saved) {
            return;
          }
          retired = true;
          submitTask.port2.postMessage(null);
        }}
      >
        {props.children}
      </form>
    </>
  );
}

/** The visible account fact remains a native credential field for password managers. */
export function RecoveryAccountField(props: { accountEmail?: string | null; hostname: string }) {
  let input!: HTMLInputElement;
  // Scrub detached DOM too: password managers may retain references to these fields.
  onSettled(() => () => {
    input.value = "";
    input.defaultValue = "";
  });
  return (
    <label class="oc-dialog__row">
      <span class="oc-dialog__row-label">{t("noxilId.kitAccount")}</span>
      <input
        ref={(element) => (input = element)}
        id="noxil-recovery-kit-username"
        class="noxil-id-kit__account"
        name="username"
        type="text"
        autocomplete="username"
        readonly
        value={
          props.accountEmail ||
          t("noxilId.kitAccountFallback", { name: clawNameFromHostname(props.hostname) })
        }
      />
    </label>
  );
}

/** The importable OCK1 code, concealed until the owner explicitly reveals it. */
export function RecoveryCodeField(props: { code: string }) {
  const [shown, setShown] = createSignal(false);
  let input!: HTMLInputElement;
  // Do not clear on submit: extension listeners must see the exact code during that event.
  onSettled(() => () => {
    input.value = "";
    input.defaultValue = "";
    input.type = "password";
  });
  return (
    <div class="field">
      <label for="noxil-recovery-kit-password">{t("noxilId.kitRecoveryCode")}</label>
      <div class="row">
        <input
          ref={(element) => (input = element)}
          id="noxil-recovery-kit-password"
          name="password"
          class="settings-input secret-reveal__code noxil-id-kit__secret"
          type={shown() ? "text" : "password"}
          autocomplete="new-password"
          readonly
          spellcheck="false"
          value={props.code}
        />
        <button
          type="button"
          class="btn btn--sm"
          aria-controls="noxil-recovery-kit-password"
          onClick={() => setShown((value) => !value)}
        >
          {t(shown() ? "noxilId.kitHideCode" : "noxilId.kitShowCode")}
        </button>
      </div>
      <p class="muted">{t("noxilId.kitPasswordManagerHint")}</p>
    </div>
  );
}
