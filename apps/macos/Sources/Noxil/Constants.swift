import Foundation

// Stable identifier used for both the macOS LaunchAgent label and Nix-managed defaults suite.
// nix-noxil writes app defaults into this suite to survive app bundle identifier churn.
let launchdLabel = "ai.noxil.mac"
var gatewayLaunchdLabel: String {
    AppProfile.current.gatewayLaunchAgentLabel
}

let nodeLaunchdLabel = "ai.noxil.node"
let onboardingVersionKey = "noxil.onboardingVersion"
let onboardingSeenKey = "noxil.onboardingSeen"
/// Fingerprint of the config file's `gateway` section at the moment the user chose "Set up later".
/// While it matches the file, the app has no primary Gateway; any other writer's edit retires it.
let primaryGatewayDeferredFingerprintKey = "noxil.primaryGatewayDeferredFingerprint"
let onboardingSystemAgentPendingKey = "noxil.onboardingSystemAgentPending"
// Pre-rename releases persisted pending activations under the Crestodian key.
let onboardingSystemAgentPendingRetiredKey = "noxil.onboardingCrestodianPending"
let currentOnboardingVersion = 8
let pauseDefaultsKey = "noxil.pauseEnabled"
let iconAnimationsEnabledKey = "noxil.iconAnimationsEnabled"
let swabbleEnabledKey = "noxil.swabbleEnabled"
let swabbleTriggersKey = "noxil.swabbleTriggers"
let voiceWakeTriggerChimeKey = "noxil.voiceWakeTriggerChime"
let voiceWakeSendChimeKey = "noxil.voiceWakeSendChime"
let showDockIconKey = "noxil.showDockIcon"
let nativeExperienceEnabledKey = "noxil.nativeExperienceEnabled"
let appIconStyleKey = "noxil.appIconStyle"
let defaultVoiceWakeTriggers = ["noxil"]
let voiceWakeMaxWords = 32
let voiceWakeMaxWordLength = 64
let voiceWakeMicKey = "noxil.voiceWakeMicID"
let voiceWakeMicNameKey = "noxil.voiceWakeMicName"
let voiceWakeLocaleKey = "noxil.voiceWakeLocaleID"
let voiceWakeAdditionalLocalesKey = "noxil.voiceWakeAdditionalLocaleIDs"
let voicePushToTalkEnabledKey = "noxil.voicePushToTalkEnabled"
let voiceWakeTriggersTalkModeKey = "noxil.voiceWakeTriggersTalkMode"
let talkEnabledKey = "noxil.talkEnabled"
let talkRealtimeRelayEnabledKey = "noxil.talkRealtimeRelayEnabled"
let talkPhaseSoundsEnabledKey = "noxil.talkPhaseSoundsEnabled"
let talkShiftToStopEnabledKey = "noxil.talkShiftToStopEnabled"
let iconOverrideKey = "noxil.iconOverride"
let connectionModeKey = "noxil.connectionMode"
let hostsLocalGatewayWithRemotePrimaryKey = "noxil.localGateway.hostWithRemotePrimary"
let remoteTargetKey = "noxil.remoteTarget"
let remoteIdentityKey = "noxil.remoteIdentity"
let remoteProjectRootKey = "noxil.remoteProjectRoot"
let remoteCliPathKey = "noxil.remoteCliPath"
let canvasEnabledKey = "noxil.canvasEnabled"
let quickChatEnabledKey = "noxil.quickChatEnabled"
let cameraEnabledKey = "noxil.cameraEnabled"
let desktopSharingEnabledKey = "noxil.desktopSharingEnabled"
let computerControlEnabledKey = "noxil.computerControlEnabled"
let computerControlProviderKey = "noxil.computerControlProvider"
let cookieSyncEnabledKey = "noxil.cookieSyncEnabled"
let cookieSyncIntoProfileKey = "noxil.cookieSyncIntoProfile"
let cookieSyncDomainsKey = "noxil.cookieSyncDomains"

func isTalkRealtimeRelayEnabled(defaults: UserDefaults = AppDefaults.standard) -> Bool {
    defaults.object(forKey: talkRealtimeRelayEnabledKey) as? Bool ?? false
}

func isComputerControlEnabled(
    defaults: UserDefaults = AppDefaults.standard,
    launchPlan: AppLaunchRuntimePlan = .current) -> Bool
{
    // object(forKey:) preserves an explicit false; bool(forKey:) would conflate it with an unset default.
    let storedValue = defaults.object(forKey: computerControlEnabledKey) as? Bool ?? true
    return launchPlan.resolveComputerControlEnabled(storedValue)
}

let activeComputerPresenceEnabledKey = "noxil.activeComputerPresenceEnabled"
let locationModeKey = "noxil.locationMode"
let locationPreciseKey = "noxil.locationPreciseEnabled"
let peekabooBridgeEnabledKey = "noxil.peekabooBridgeEnabled"
let deepLinkKeyKey = "noxil.deepLinkKey"
let cliInstallPromptedVersionKey = "noxil.cliInstallPromptedVersion"
let cliInstallPolicyKey = "noxil.cliInstallPolicy"
let cliManagedRestartPendingKey = "noxil.cliManagedRestartPending"
let postAppUpdateReceiptKey = "noxil.postAppUpdateReceipt"
let lastLaunchedAppVersionKey = "noxil.lastLaunchedAppVersion"
let cliValidatedExecutableKey = "noxil.cliValidatedExecutable"
let cliValidatedVersionKey = "noxil.cliValidatedVersion"
let macNodeIdentityProfileKey = "noxil.macNodeIdentityProfile"
let heartbeatsEnabledKey = "noxil.heartbeatsEnabled"
let debugPaneEnabledKey = "noxil.debugPaneEnabled"
let debugFileLogEnabledKey = "noxil.debug.fileLogEnabled"
let appLogLevelKey = "noxil.debug.appLogLevel"

let nativeConversationForcedKey = "noxil.chat.useNativeConversation"
