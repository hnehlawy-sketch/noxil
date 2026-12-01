// The recovery kit as Make reachable shows it once: the kit
// code and its facts, save options (download, print/PDF, copy) and
// the "saved" checkbox. A save action that succeeds counts as saved.
import { createSignal, Show } from "solid-js";
import {
  downloadRecoveryKit,
  printRecoveryKit,
  type RecoveryKitDetails,
} from "../../lib/noxil-id/kit-export.ts";
import { noxilIdUiError, type NoxilIdUiError } from "../../lib/noxil-id/ui-error.ts";
import { t } from "../../lib/reactive/i18n.ts";
import { handleCopyButton } from "../copy-button-state.ts";
import { Checkbox } from "../solid/checkbox.tsx";
import { Icon } from "../solid/icon.tsx";
import { NoxilIdErrorMessage } from "./error-message.tsx";
import { RecoveryAccountField, RecoveryCodeField } from "./recovery-kit-form.tsx";

/** The kit, its save options and the "I've saved it" checkbox. */
export function RecoveryKitPanel(props: {
  details: RecoveryKitDetails;
  accountEmail?: string | null;
  saved: boolean;
  onSaved: (saved: boolean) => void;
  statusRef?: (element: HTMLDivElement) => void;
}) {
  let copyLabel!: HTMLSpanElement;
  const [note, setNote] = createSignal<NoxilIdUiError | null>(null);
  const [downloaded, setDownloaded] = createSignal(false);
  const [printed, setPrinted] = createSignal(false);
  // Marks the kit saved after a save action, as ticking the box does.
  const save = async (action: () => boolean | Promise<boolean>, onSuccess?: () => void) => {
    setNote(null);
    try {
      if (await action()) {
        onSuccess?.();
        props.onSaved(true);
      } else {
        setNote({ message: t("noxilId.kitActionUnavailable"), detail: "" });
      }
    } catch (error) {
      setNote(noxilIdUiError(error, "saveKit"));
    }
  };
  return (
    <>
      <div class="noxil-id-kit">
        <RecoveryCodeField code={props.details.kit.text} />
        <div class="oc-dialog__rows">
          <RecoveryAccountField
            accountEmail={props.accountEmail}
            hostname={props.details.hostname}
          />
          <div class="oc-dialog__row">
            <span class="oc-dialog__row-label">{t("noxilId.kitOwnerFingerprint")}</span>
            <span>{props.details.kit.rootFingerprint}</span>
          </div>
          <div class="oc-dialog__row">
            <span class="oc-dialog__row-label">{t("noxilId.kitClaw")}</span>
            <span>https://{props.details.hostname}</span>
          </div>
          <div class="oc-dialog__row">
            <span class="oc-dialog__row-label">{t("noxilId.kitCreated")}</span>
            <span>{props.details.createdAt.toLocaleDateString()}</span>
          </div>
        </div>
      </div>
      <p class="noxil-id-kit__warning">{t("noxilId.kitWarning")}</p>
      <div class="noxil-id-kit__actions">
        <button
          type="button"
          class="btn btn--sm"
          onClick={() =>
            void save(
              () => {
                downloadRecoveryKit(props.details);
                return true;
              },
              () => setDownloaded(true),
            )
          }
        >
          <Show when={downloaded()}>
            <span class="noxil-id-kit__exported">
              <Icon name="check" />
            </span>
          </Show>
          {t("noxilId.downloadKit")}
        </button>
        <button
          type="button"
          class="btn btn--sm"
          onClick={() =>
            void save(
              () => printRecoveryKit(props.details),
              () => setPrinted(true),
            )
          }
        >
          <Show when={printed()}>
            <span class="noxil-id-kit__exported">
              <Icon name="check" />
            </span>
          </Show>
          {t("noxilId.printKit")}
        </button>
        <button
          type="button"
          class="btn btn--sm"
          onClick={(event) =>
            void save(() =>
              handleCopyButton(event, props.details.kit.text, t("common.copy"), {
                label: copyLabel,
              }),
            )
          }
        >
          <span ref={(element) => (copyLabel = element)}>{t("common.copy")}</span>
        </button>
      </div>
      <div class="noxil-id-setup__status" ref={props.statusRef} role="status">
        <Show when={note()}>{(message) => <NoxilIdErrorMessage error={message()} />}</Show>
      </div>
      <label class="field checkbox noxil-id-kit__saved">
        <Checkbox
          checked={props.saved}
          onChange={(event) => props.onSaved(event.currentTarget.checked)}
        />
        <span>{t("noxilId.kitSaved")}</span>
      </label>
    </>
  );
}
