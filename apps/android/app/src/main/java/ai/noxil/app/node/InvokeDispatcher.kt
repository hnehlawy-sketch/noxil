package ai.noxil.app.node

import ai.noxil.app.gateway.InvokeResult
import ai.noxil.app.protocol.NoxilCalendarCommand
import ai.noxil.app.protocol.NoxilCallLogCommand
import ai.noxil.app.protocol.NoxilCameraCommand
import ai.noxil.app.protocol.NoxilCapability
import ai.noxil.app.protocol.NoxilContactsCommand
import ai.noxil.app.protocol.NoxilDeviceCommand
import ai.noxil.app.protocol.NoxilLocationCommand
import ai.noxil.app.protocol.NoxilMobileUiCommand
import ai.noxil.app.protocol.NoxilMotionCommand
import ai.noxil.app.protocol.NoxilNotificationsCommand
import ai.noxil.app.protocol.NoxilPhotosCommand
import ai.noxil.app.protocol.NoxilSmsCommand
import ai.noxil.app.protocol.NoxilSystemCommand
import ai.noxil.app.protocol.NoxilTalkCommand

/** Owns Android command bindings and their live advertised/invoke availability. */
class InvokeDispatcher(
  cameraHandler: CameraHandler,
  locationHandler: LocationHandler,
  deviceHandler: DeviceHandler,
  notificationsHandler: NotificationsHandler,
  systemHandler: SystemHandler,
  talkHandler: TalkHandler,
  photosHandler: PhotosHandler,
  contactsHandler: ContactsHandler,
  calendarHandler: CalendarHandler,
  motionHandler: MotionHandler,
  smsHandler: SmsHandler,
  debugHandler: DebugHandler,
  callLogHandler: CallLogHandler,
  mobileUiHandler: MobileUiHandler,
  private val isForeground: () -> Boolean,
  cameraEnabled: () -> Boolean,
  locationEnabled: () -> Boolean,
  sendSmsAvailable: () -> Boolean,
  private val readSmsAvailable: () -> Boolean,
  smsSearchPossible: () -> Boolean,
  callLogAvailable: () -> Boolean,
  photosAvailable: () -> Boolean,
  installedAppsSharingEnabled: () -> Boolean,
  debugBuild: () -> Boolean,
  motionActivityAvailable: () -> Boolean,
  motionPedometerAvailable: () -> Boolean,
  mobileUiAvailable: () -> Boolean,
  private val voiceWakeAvailable: () -> Boolean,
) {
  private class CommandGate(
    val isAvailable: () -> Boolean,
    val unavailable: InvokeResult,
    val isAdvertised: () -> Boolean = isAvailable,
  )

  private class Command(
    val name: String,
    val invoke: suspend (String?) -> InvokeResult,
    val gate: CommandGate? = null,
    val requiresForeground: Boolean = false,
  )

  private val cameraGate =
    CommandGate(cameraEnabled, nodeInvokeError("CAMERA_DISABLED", "enable Camera in Settings"))
  private val locationGate =
    CommandGate(locationEnabled, nodeInvokeError("LOCATION_DISABLED", "enable Location in Settings"))
  private val motionActivityGate =
    CommandGate(motionActivityAvailable, nodeInvokeError("MOTION_UNAVAILABLE", "accelerometer not available"))
  private val motionPedometerGate =
    CommandGate(motionPedometerAvailable, nodeInvokeError("PEDOMETER_UNAVAILABLE", "step counter not available"))
  private val smsUnavailable = nodeInvokeError("SMS_UNAVAILABLE", "SMS not available on this device")
  private val smsSendGate = CommandGate(sendSmsAvailable, smsUnavailable)
  private val smsSearchGate =
    CommandGate(
      isAvailable = { readSmsAvailable() || smsSearchPossible() },
      unavailable = smsUnavailable,
      // Search is advertised before READ_SMS is granted so its handler can request permission.
      isAdvertised = smsSearchPossible,
    )
  private val callLogGate =
    CommandGate(callLogAvailable, nodeInvokeError("CALL_LOG_UNAVAILABLE", "call log not available on this build"))
  private val photosGate =
    CommandGate(photosAvailable, nodeInvokeError("PHOTOS_UNAVAILABLE", "photos not available on this build"))
  private val installedAppsGate =
    CommandGate(installedAppsSharingEnabled, nodeInvokeError("INSTALLED_APPS_SHARING_DISABLED", "enable Installed Apps in Settings"))
  private val debugGate =
    CommandGate(debugBuild, nodeInvokeError("INVALID_REQUEST", "unknown command"))
  private val mobileUiGate =
    CommandGate(mobileUiAvailable, nodeInvokeError("MOBILE_UI_UNAVAILABLE", "accessibility service is not connected"))

  // Keep protocol ordering stable. The same entries advertise and dispatch each bound handler.
  private val commands =
    listOf(
      Command(NoxilSystemCommand.Notify.rawValue, systemHandler::handleSystemNotify),
      Command(NoxilTalkCommand.PttStart.rawValue, talkHandler::handlePttStart),
      Command(NoxilTalkCommand.PttStop.rawValue, talkHandler::handlePttStop),
      Command(NoxilTalkCommand.PttCancel.rawValue, talkHandler::handlePttCancel),
      Command(NoxilTalkCommand.PttOnce.rawValue, talkHandler::handlePttOnce, requiresForeground = true),
      Command(NoxilCameraCommand.List.rawValue, cameraHandler::handleList, cameraGate, requiresForeground = true),
      Command(NoxilCameraCommand.Snap.rawValue, cameraHandler::handleSnap, cameraGate, requiresForeground = true),
      Command(NoxilCameraCommand.Clip.rawValue, cameraHandler::handleClip, cameraGate, requiresForeground = true),
      Command(NoxilLocationCommand.Get.rawValue, locationHandler::handleLocationGet, locationGate),
      Command(NoxilDeviceCommand.Status.rawValue, deviceHandler::handleDeviceStatus),
      Command(NoxilDeviceCommand.Info.rawValue, deviceHandler::handleDeviceInfo),
      Command(NoxilDeviceCommand.Permissions.rawValue, deviceHandler::handleDevicePermissions),
      Command(NoxilDeviceCommand.Health.rawValue, deviceHandler::handleDeviceHealth),
      Command(NoxilDeviceCommand.Apps.rawValue, deviceHandler::handleDeviceApps, installedAppsGate),
      Command(NoxilNotificationsCommand.List.rawValue, notificationsHandler::handleNotificationsList),
      Command(NoxilNotificationsCommand.Actions.rawValue, notificationsHandler::handleNotificationsActions),
      Command(NoxilPhotosCommand.Latest.rawValue, photosHandler::handlePhotosLatest, photosGate),
      Command(NoxilContactsCommand.Search.rawValue, contactsHandler::handleContactsSearch),
      Command(NoxilContactsCommand.Add.rawValue, contactsHandler::handleContactsAdd),
      Command(NoxilCalendarCommand.Events.rawValue, calendarHandler::handleCalendarEvents),
      Command(NoxilCalendarCommand.Add.rawValue, calendarHandler::handleCalendarAdd),
      Command(NoxilMotionCommand.Activity.rawValue, motionHandler::handleMotionActivity, motionActivityGate),
      Command(NoxilMotionCommand.Pedometer.rawValue, motionHandler::handleMotionPedometer, motionPedometerGate),
      Command(NoxilSmsCommand.Send.rawValue, smsHandler::handleSmsSend, smsSendGate),
      Command(NoxilSmsCommand.Search.rawValue, smsHandler::handleSmsSearch, smsSearchGate),
      Command(NoxilCallLogCommand.Search.rawValue, callLogHandler::handleCallLogSearch, callLogGate),
      Command(NoxilMobileUiCommand.Observe.rawValue, mobileUiHandler::handleObserve, mobileUiGate),
      Command(NoxilMobileUiCommand.Act.rawValue, mobileUiHandler::handleAct, mobileUiGate),
      Command("debug.logs", { debugHandler.handleLogs() }, debugGate),
      Command("debug.ed25519", { debugHandler.handleEd25519() }, debugGate),
    )
  private val commandsByName = commands.associateBy(Command::name)

  suspend fun handleInvoke(
    command: String,
    paramsJson: String?,
  ): InvokeResult {
    val binding = commandsByName[command] ?: return nodeInvokeError("INVALID_REQUEST", "unknown command")
    if (binding.requiresForeground && !isForeground()) {
      return nodeInvokeError("NODE_BACKGROUND_UNAVAILABLE", "command requires foreground")
    }
    val gate = binding.gate
    if (gate != null && !gate.isAvailable()) return gate.unavailable
    return binding.invoke(paramsJson)
  }

  fun buildInvokeCommands(): List<String> = commands.filter { it.gate?.isAdvertised?.invoke() != false }.map(Command::name)

  fun buildCapabilities(): List<String> =
    buildList {
      add(NoxilCapability.Device.rawValue)
      add(NoxilCapability.Notifications.rawValue)
      add(NoxilCapability.System.rawValue)
      if (cameraGate.isAvailable()) add(NoxilCapability.Camera.rawValue)
      // A promptable search alone does not advertise the SMS capability.
      if (smsSendGate.isAvailable() || readSmsAvailable()) add(NoxilCapability.Sms.rawValue)
      add(NoxilCapability.Talk.rawValue)
      if (locationGate.isAvailable()) add(NoxilCapability.Location.rawValue)
      if (photosGate.isAvailable()) add(NoxilCapability.Photos.rawValue)
      add(NoxilCapability.Contacts.rawValue)
      add(NoxilCapability.Calendar.rawValue)
      if (motionActivityGate.isAvailable() || motionPedometerGate.isAvailable()) add(NoxilCapability.Motion.rawValue)
      if (callLogGate.isAvailable()) add(NoxilCapability.CallLog.rawValue)
      if (voiceWakeAvailable()) add(NoxilCapability.VoiceWake.rawValue)
      if (mobileUiGate.isAvailable()) add(NoxilCapability.MobileUI.rawValue)
    }
}

/** Talk-mode command adapter implemented by the voice subsystem. */
interface TalkHandler {
  /** Starts a push-to-talk capture session and keeps it open until stop or cancel. */
  suspend fun handlePttStart(paramsJson: String?): InvokeResult

  /** Finishes the active push-to-talk capture and submits recognized speech. */
  suspend fun handlePttStop(paramsJson: String?): InvokeResult

  /** Aborts the active push-to-talk capture without submitting speech. */
  suspend fun handlePttCancel(paramsJson: String?): InvokeResult

  /** Runs a bounded one-shot push-to-talk capture. */
  suspend fun handlePttOnce(paramsJson: String?): InvokeResult
}
