import { onSettled } from "solid-js";
import { startNoxilIdFeatureLifetime } from "../../lib/noxil-id/feature-lifetime.ts";
import { bindOwnerApprovalNotifications } from "../../lib/noxil-id/owner-approval-notifications.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { bindJoinRequestPrompt } from "./join-request-prompt.tsx";

/**
 * Owns the enabled feature's mounted lifetime: approval notifications, join request prompts
 * and open dialogs end with it.
 */
export function NoxilIdNotifications() {
  const context = useApplication();
  onSettled(() => {
    const end = startNoxilIdFeatureLifetime();
    const unbind = bindOwnerApprovalNotifications(context.gateway);
    const unbindJoinRequests = bindJoinRequestPrompt(context);
    return () => {
      unbindJoinRequests();
      unbind();
      end();
    };
  });
  return null;
}
