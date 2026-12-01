// Persistent local-owner notifications reuse the sidebar's admitted Gateway lifetime.
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import type { ApplicationGateway } from "../../app/gateway.ts";
import { registerNoxilIdEnglish } from "../../i18n/locales/en-noxil-id.ts";
import { registerEnglishCatalog, t } from "../reactive/i18n.ts";
import { showToast } from "../toast.ts";
import { noxilIdErrorToast } from "./ui-error.ts";

/** Installs notification delivery without mounting approval dialogs or retaining any owner keys. */
export function bindOwnerApprovalNotifications(gateway: ApplicationGateway) {
  registerEnglishCatalog(registerNoxilIdEnglish);
  let disposed = false;
  let stop = () => {};
  const failed = (error: unknown) =>
    showToast({ severity: "error", message: noxilIdErrorToast(error, "open") });
  // Toasts outlive this binding; once the feature is off they open nothing.
  const openDevices = (client: GatewayBrowserClient) => {
    if (disposed) {
      return;
    }
    void import("../../components/noxil-id/owner-devices-dialog.tsx")
      .then(({ showOwnerDevicesDialog }) =>
        disposed ? undefined : showOwnerDevicesDialog({ client }),
      )
      .catch(failed);
  };
  const openApproval = (client: GatewayBrowserClient) => {
    if (disposed) {
      return;
    }
    void import("../../components/noxil-id/owner-approval-dialog.tsx")
      .then(({ showOwnerApprovalDialog }) => {
        if (!disposed) {
          void showOwnerApprovalDialog({ client, onDevices: () => openDevices(client) });
        }
      })
      .catch(failed);
  };
  void import("./owner-approval-lifetime.ts")
    .then(({ bindOwnerApproval }) => {
      if (disposed) {
        return;
      }
      stop = bindOwnerApproval(
        gateway,
        (client, request) =>
          showToast({
            severity: "info",
            message: request.member
              ? t("noxilId.approvalMemberClaim", { member: request.member.name })
              : t("noxilId.approvalNotice"),
            actionLabel: t("noxilId.approveNewDevice"),
            durationMs: 30_000,
            onAction: () => openApproval(client),
          }),
        // The Gateway mails owners when the recovery kit added a device.
        (client, device) =>
          showToast({
            severity: "warning",
            message: device
              ? t("noxilId.kitUsedNotice", { device })
              : t("noxilId.kitUsedNoticeUnknown"),
            description: t("noxilId.kitUsedNoticeBody"),
            actionLabel: t("noxilId.yourDevices"),
            durationMs: 30_000,
            onAction: () => openDevices(client),
          }),
        (use) =>
          showToast({
            severity: "info",
            message: use
              ? t("noxilId.memberKitUsedNotice", { name: use.memberName })
              : t("noxilId.memberDeviceAddedNotice"),
            description: use
              ? t("noxilId.memberKitUsedNoticeBody", { device: use.deviceLabel })
              : t("noxilId.memberDeviceAddedNoticeBody"),
            durationMs: 30_000,
          }),
      );
    })
    .catch((error: unknown) => {
      if (!disposed) {
        failed(error);
      }
    });
  return () => {
    disposed = true;
    stop();
  };
}
