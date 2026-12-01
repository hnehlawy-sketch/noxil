import type { TranslationMap } from "../lib/types.ts";
import { en } from "./en.ts";

// Strings of the Noxil ID dialogs (Make reachable, Your devices, device sign-in) and the
// member welcome. They load with those views, not with the sidebar, and merge into the
// noxilId namespace.
const enNoxilIdDialogs = {
  noxilId: {
    approvalWaiting: "Waiting for the other device’s verification number…",
    approvalCompare:
      "Compare the verification number on both screens. Approve only a device you are setting up, and only if the numbers match. Never read the number to anyone.",
    approvalRunsTools:
      "{device} will also be able to run tools for {claw}: {surface}. Its own permissions still apply.",
    approvalNoTools: "no commands yet",
    approveNewDeviceFor: "Approve a new device for {claw}",
    yourClaw: "your workspace",
    runsTools: "Runs tools",
    revokeNode: "Its node goes too: {device} stops running tools for your workspace.",
    approvalDeny: "They do not match",
    approvalMemberRequest: "They are asking to add a browser to their access.",
    approvalMemberApprove: "Approve browser",
    approvalMemberDeny: "Deny request",
    approvalMemberCompare:
      "Approve only if {member} reads you the code over a channel you trust. If you were not expecting this, deny.",
    approvalMemberUncertain:
      "Could not confirm the approval. In Access, check {member}’s device list. If this browser has access, use Remove before starting a new request.",
    approvalMemberDevices: "Member devices in Access",
    approvalMemberCode: "Enter the code the member reads to you",
    approvalReportedLocation: "Location reported by Noxil ID: {location}",
    approvalApprove: "The numbers match",
    approvalEmpty:
      "No new devices are waiting for approval. Start “Approve from another device” on the new device.",
    approvalRequiresKey: "Use your recovery kit or another approved owner device",
    yourDevicesBody: "Browsers and Macs that can manage this workspace as you.",
    deviceLocal: "On this computer",
    deviceRemote: "Remote access",
    approvedByKit: "Approved with the recovery kit",
    approvedByDevice: "Approved by {device}",
    approvedByRemoved: "Approved by a device that was removed",
    revoke: "Remove access",
    revokeConfirm: "Remove access for {device}",
    revokeOne:
      "{device} disconnects now. To use it again, approve it from another device or use your recovery kit.",
    revokeCascade:
      "{device} loses access now, and so do the devices it approved: {devices}. To restore access, approve them from another device or use your recovery kit.",
    recoveryKitLine:
      "Keep your recovery kit safe. You need it if you lose access to all your devices.",
    signedInLinkCode: "Signed in as {account}.",
    welcomeTitle: "Welcome to {name}.",
    welcomeTitlePlain: "Welcome.",
    welcomeInvitedBy: "{inviter} invited you.",
    welcomeAccount: "You are signed in as {account}.",
    welcomeAskName: "What should people here call you?",
    welcomeName: "Your name",
    welcomeSkip: "Skip for now",
    welcomeNameFailed: "Your name was not saved. Try again.",
    welcomeAskPhoto: "Nice to meet you, {name}. Want to add a photo?",
    welcomePhoto: "Upload photo",
    welcomePhotoSkip: "Not now",
    welcomePhotoFailed: "That photo was not saved. Try again.",
    welcomePhotoInvalid: "That image could not be read. Choose a PNG, JPEG or WebP image.",
    welcomePhotoSourceTooLarge: "Choose an image that is 10 MB or smaller.",
    welcomePhotoTooLarge: "That image is still too large after resizing. Choose a simpler image.",
    welcomeDone: "People here see you as {name}. You can change this in Profile.",
    dialogTitle: "Turn on remote access",
    dialogDescription: "Open this workspace from your other devices.",
    enrollmentCode: "Link code",
    enrollmentCodeHint: "Paste the code from the Add a workspace page.",
    getLinkCode: "Get a link code",
    clawName: "Workspace name",
    clawNameHint:
      "Use lowercase letters, numbers, and single hyphens. Start with a letter and end with a letter or number.",
    nameAvailable: "Available: https://{host}",
    nameTaken: "https://{host} is taken. Choose another name.",
    continue: "Continue",
    ownerKeyTitle: "Protect your access",
    kitTitle: "Save your recovery kit",
    kitBody:
      "Save this kit somewhere safe. You need it to recover this workspace if you lose your devices. It appears only once.",
    kitOwnerFingerprint: "Recovery kit ID",
    kitClaw: "First workspace",
    kitCreated: "Created",
    kitWarning:
      "Anyone with this kit can control the workspaces it protects. Never share it or read it to anyone.",
    downloadKit: "Download as text file",
    printKit: "Print or save as PDF",
    kitAccount: "Account",
    kitAccountFallback: "Noxil recovery kit · {name}",
    kitRecoveryCode: "Recovery code",
    kitShowCode: "Show",
    kitHideCode: "Hide",
    kitPasswordManagerHint: "Your password manager can save this kit.",
    kitOtherPasswordManagers: "Other ways to save your kit are below.",
    kitOnePasswordNotes:
      "Workspace address: {url}\nRecovery kit ID: {id}\nTo restore access, choose Set up this browser on the Workspaces site, then use your recovery kit. Paste the saved password as the recovery code.",
    kitActionUnavailable: "Your browser didn't open that. Use another option or copy the kit.",
    kitSaved: "I've saved my recovery kit somewhere safe",
    thisBrowser: "This browser",
    linkingTitle: "Turning on remote access for {name}",
    step_sign: "Securing {name}",
    step_pin: "Setting up your access",
    step_reserve: "Setting up {host}",
    step_relay: "Connecting {name}",
    stepRelayOffline: "Remote access is not connected yet. This workspace will keep trying.",
    stepProfileNotLinked:
      "Your Noxil ID isn't linked to your profile yet. Link it in Settings → Profile.",
    profileLinkSignIn:
      "Your Noxil ID isn't linked to your profile yet. Sign in again to link it.",
    linkProfile: "Link your profile",
    doneBody: "Your workspace address is https://{host}. Keep your recovery kit safe.",
    publicationPending: "Setup is still in progress.",
    doneNeedsLinkCode:
      "A link code is needed to finish setup. Ask the person who manages this workspace to complete registration.",
    done: "Done",
    setupRetrying: "This workspace will keep trying to finish remote access setup.",
    publicationStopped:
      "Remote access setup could not finish. Check this workspace’s remote access settings on the computer that runs it.",
    securityDetails: "Security details",
    moveKeysBody:
      "This computer gets new keys for {host}. Your devices, people, nodes and invites stay. Connected devices disconnect for a moment and reconnect by themselves.",
    moveKeysKit: "Recovery code",
    moveKeysKitHint: "The code from your recovery kit. It stays in this browser.",
    moveKeysCheck: "Check",
    moveKeysConfirm: "Confirm the new keys",
    moveKeysRoot: "Owner key",
    moveKeysRootMatches: "matches your recovery kit",
    moveKeysEndpoint: "Endpoint key",
    moveKeysGateway: "Gateway key",
    moveKeysBinding: "Binding",
    moveKeysMove: "Move to new keys",
    moveKeysWrongKit:
      "This recovery kit is for another workspace (owner key {fp}). Use the kit made for {host}.",
    moveKeysUnverifiable:
      "The keys Noxil ID lists for this workspace don't match your recovery kit, so nothing was signed. Ask Noxil ID support for help.",
    moveKeysUnavailable:
      "Could not check the keys Noxil ID lists for this workspace. Try again shortly.",
    moveKeysBadKit: "That isn't a recovery code. Check it and try again.",
    moveKeysDone: "This workspace now uses new keys.",
    moveKeysFollowUpFailed:
      "Follow-up setup failed. Run {command} to check remote access. Do not move to new keys again.",
    unlinkTitle: "Unlink {host} from Noxil ID?",
    unlinkLoading: "Checking who has access…",
    unlinkLosesAccess:
      "{people} and {devices} lose access now. Every member is removed; linking again starts with no one.",
    unlinkPeopleOne: "1 person",
    unlinkPeopleMany: "{count} people",
    unlinkDevicesOne: "1 device",
    unlinkDevicesMany: "{count} devices",
    unlinkAddressStops: "https://{host} stops working at once.",
    unlinkNameRetired:
      "The name “{name}” can never be used again, by any account, including yours.",
    unlinkLocalStays:
      "Conversations and everything else on this computer stay. You can link it again later as a new workspace.",
    unlinkConfirm: "Unlink",
    unlinkDone: "{host} is unlinked from Noxil ID.",
    unlinkLocalOnly: "Noxil ID never registered this workspace, so it had no address to retire.",
    unlinkPending:
      "Noxil ID couldn't be reached. This computer sends the unlink as soon as it can.",
    unlinkRefused:
      "Noxil ID refused the unlink, so the address may still be listed. This computer no longer lets anyone in through it.",
    unlinkFollowUpFailed:
      "The workspace is unlinked. Restart the Gateway to finish closing remote sessions.",
    regenExpiry: "End this device's owner access after (days)",
    regenExpiryHint: "Leave empty for no expiry.",
    deviceSignInTitle: "Sign in with Noxil ID",
    deviceSignInBody: "Open Noxil ID, sign in, and confirm this code:",
    deviceSignInOpen: "Open Noxil ID",
    deviceSignInWaiting: "Waiting for you to confirm…",
  },
} satisfies TranslationMap;

/** Registers the Noxil ID dialog strings. */
export const registerNoxilIdDialogsEnglish = Object.assign(
  () => Object.assign(en.noxilId, enNoxilIdDialogs.noxilId),
  { catalog: enNoxilIdDialogs },
);
