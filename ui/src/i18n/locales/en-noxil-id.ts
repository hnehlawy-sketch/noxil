import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

const enNoxilId = {
  noxilId: {
    errorApprovalSignIn: "Sign in with Noxil ID to approve another browser.",
    errorApprovalBrowser:
      "This browser cannot approve another browser. Use a different approved owner browser or your recovery kit.",
    errorApprovalTab:
      "Another tab is waiting for browsers to approve. Use that tab, or close it and retry here.",
    errorApprovalExpired:
      "The other browser’s request expired or was canceled. Start a new request there.",
    errorApprovalWait:
      "Wait for the verification number on both screens. Approve only if the numbers match.",
    technicalDetails: "Technical details",
    errorRegistrationUnsettled:
      "This workspace's registration with Noxil ID isn't finished. Publish it first, then move to new keys.",
    errorNotPrepared: "Setup is not ready. Close this dialog and start again.",
    errorAlreadyLinked:
      "Remote access is already set up. Close this dialog and check its status in the account menu.",
    errorBindingUnpublished:
      "Noxil ID doesn't have this workspace's new keys yet. Publish them from the account menu, then unlink.",
    errorClawChanged: "This workspace changed since this warning. Close it and check again.",
    errorNotLinked:
      "Remote access is not set up. Turn it on from the computer that runs this workspace.",
    errorIssuerUnavailable: "Could not reach Noxil ID. Try again shortly.",
    errorIssuerInvalid:
      "Sign-in stopped because Noxil ID could not be verified. Ask the person who manages this workspace to check its setup.",
    errorAccountInvalid:
      "Sign-in stopped because your account could not be verified. Start sign-in again.",
    errorSignInExpired: "This sign-in expired or was already used. Start sign-in again.",
    errorSignedOut: "Your Noxil ID sign-in expired. Sign in again.",
    errorTokenExchange: "Could not finish signing in. Start again.",
    errorVerification:
      "This change stopped because the workspace or access request could not be verified. Review its details before trying again.",
    errorAddressMismatch:
      "Setup stopped because the workspace address did not match. Ask the person who manages this workspace to check its setup.",
    errorRegistrationMismatch:
      "Setup stopped because this workspace does not match the saved ownership details. Ask the person who manages it to check its setup.",
    errorNotOwner: "Use an approved owner browser to manage access to this workspace.",
    errorCapsEscalation:
      "This browser can't give another device more owner permissions than it has. Use your recovery kit to grant them.",
    errorLimitReached:
      "This workspace has reached its limit for owner devices or people. Remove one to add another.",
    errorExpired:
      "This access approval expired. Use an approved owner browser or your recovery kit.",
    errorNotYetValid:
      "This access approval is not valid yet. Check the date and time on your devices.",
    errorConcurrentChange:
      "Access changed while you were making this update. Refresh and review its status before trying again.",
    errorNotPending: "This request is no longer waiting for approval. Refresh to see its status.",
    errorNameTaken: "This workspace name is taken. Choose another name.",
    errorRemoteNotReady: "Remote access is not ready yet. Try again shortly.",
    errorConflict:
      "The saved setup or access details conflict with this request. Refresh and review them before trying again.",
    errorRequest: "The request could not be accepted. Check the details you entered and try again.",
    errorSignInLocal: "Sign in from Noxil on the computer that runs this workspace.",
    errorLinkCodeUnavailable: "Could not get a link code. Try again shortly.",
    errorUnavailable: "Could not finish remote access setup. Try again shortly.",
    error_setup:
      "Could not confirm that setup finished. Check remote access in the account menu before trying again.",
    error_signIn: "Sign-in did not finish. Try again.",
    error_linkCode:
      "Could not prepare setup automatically. Get a link code from Add a workspace and paste it below.",
    error_devices: "Could not load your devices. Close this dialog and try again.",
    error_remove:
      "Could not confirm that access was removed. Check Your devices before trying again.",
    error_approval:
      "Could not confirm the approval. Check Your devices. If the new browser has access, remove its access before starting a new request.",
    error_saveKit: "Could not save the kit this way. Use another option or copy it.",
    error_signOut: "Could not sign out of Noxil ID. Reload this page and try again.",
    error_open: "Could not open this. Try again.",
    menuTitle: "Noxil ID",
    approveNewDevice: "Approve a new device",
    approvalNotice: "A new device is asking for owner access",
    approvalMemberClaim: "This request says it’s from {member}.",
    browserRequestClaim: "Browser request from {name}",
    browserRequestUnverified: "Unverified request",
    browserRequestContext: "{browser} · {time} left",
    browserRequestMember: "a member",
    browserRequestLocation: "Location reported by Noxil ID: {location}",
    memberDeviceAddedNotice: "A member added a device",
    memberDeviceAddedNoticeBody:
      "It has the member’s existing role. Review or remove member devices in Remote access.",
    memberKitUsedNotice: "{name} used their recovery kit",
    memberKitUsedNoticeBody: "{device} was added. Review it in Remote access.",
    kitUsedNotice: "Your recovery kit was used to add {device}",
    kitUsedNoticeUnknown: "Your recovery kit was used to add a device",
    kitUsedNoticeBody:
      "If this wasn’t you, remove it in Your devices. Your recovery kit can still add devices: to stop it, relink this workspace as a new workspace on the computer that runs it.",
    signIn: "Sign in with Noxil ID",
    signInLocalOnly:
      "Sign in through Tailscale or another personal sign-in, or on the computer that runs this workspace.",
    errorSignInCancelled: "Sign-in was cancelled in Noxil ID.",
    errorDeviceSignInUnsupported:
      "Noxil ID can't sign in this browser yet. Sign in on the computer that runs this workspace.",
    signInUnconfigured:
      "Noxil ID is not set up for this workspace. Ask the person who manages it to finish setup.",
    signedIn: "Signed in to Noxil ID as {account}",
    signOut: "Sign out of Noxil ID",
    signOutReachability: "This workspace stays reachable for you and the people you've invited.",
    localOperator: "Local access",
    thisComputer: "This computer",
    accountFallback: "Noxil ID account",
    ownerRole: "Owner",
    memberRoleOnClaw: "{role} on {claw}",
    thisClaw: "this workspace",
    encryptedConnection: "End-to-end encrypted",
    thisDevice: "{label} · this device",
    unnamedDevice: "Approved browser",
    invitedBy: "Invited by {owner}",
    remoteAccessOn: "Remote access on",
    online: "Online",
    offline: "Offline",
    copyRemoteLink: "Copy workspace link",
    remoteLinkCopied: "Workspace link copied",
    remoteLinkCopyFailed: "Could not copy the workspace link. Try again.",
    yourDevices: "Your devices",
    reachOffer: "Signed in as {account}. Reach this workspace from anywhere?",
    makeReachableLocalOnly:
      "To turn on remote access, sign in as an admin through Tailscale or another personal sign-in, or open Noxil on the computer that runs this workspace.",
    makeReachableAdminOnly: "Only an admin can turn on remote access for this workspace.",
    needsLoaderDomain:
      "Remote access is not set up for this workspace. Ask the person who manages it to finish setup.",
    makeReachable: "Turn on remote access",
    roleOperator: "Operator",
    roleViewer: "Viewer",
    moveToNewKeys: "Move to new keys",
    unlinkFromNoxilId: "Unlink from Noxil ID",
    keyRecoverySignIn: "Sign in with Noxil ID from the account menu, then move to new keys.",
    keysMissing: "Remote access is off: a key file is missing",
    keysMismatch: "Remote access is off: a key file doesn't match",
    keysRefusedDetail:
      "Restore the original key files and restart, or move this workspace to new keys with your recovery kit.",
    bindingSuperseded: "Newer keys are in use for this workspace",
    bindingSupersededDetail:
      "Its keys were moved on another computer, or a restored backup is older. If you didn't move them, move to new keys now with your recovery kit.",
    needsLinkCode: "New keys aren't published yet",
    needsLinkCodeDetail: "Publish them so your devices can reach this workspace.",
    publishNewKeys: "Publish new keys",
    newKeysPublished: "New keys published",
    memberAskedToJoin: "{name} asked to join",
    nodeAskedToJoin: "{name} asked to join as a node",
    joinRequestDetail: "Approve or deny it in Access → People.",
    joinRequestTimeLeft: "{time} left to decide",
    joinRequestMore: "{count} more waiting",
    joinRequestLater: "Later",
    joinRequestReview: "Review",
    memberUsedRecoveryKit: "{name} used a recovery kit",
    memberRecoveryUseDetail: "{browser} was added. Review access in Access → People.",
  },
} satisfies TranslationMap;

/** Registers the Noxil ID account menu strings (loaded with the sidebar). */
export const registerNoxilIdEnglish = Object.assign(
  () => Object.assign(en.noxilId, enNoxilId.noxilId),
  { catalog: enNoxilId },
);
