import { definePluginEntry } from "noxil/plugin-sdk/plugin-entry";

/**
 * Noxil ID Access page. The plugin only ships a Control UI page;
 * invites, approvals and removals are owner-signed statements it sends to the
 * Gateway's own noxilId.* methods, so it registers nothing on the Gateway.
 */
export default definePluginEntry({
  id: "noxil-id-access",
  name: "Noxil ID people",
  description: "Invite people to this claw, approve their requests, see and remove members.",
  register() {},
});
