import CoreLocation
import Foundation
import NoxilKit

typealias NoxilCameraSnapResult = (format: String, base64: String, width: Int, height: Int)
typealias NoxilCameraClipResult = (format: String, base64: String, durationMs: Int, hasAudio: Bool)

struct NoxilCameraDeviceInfo: Codable, Sendable {
    var id: String
    var name: String
    var position: String
    var deviceType: String
}

protocol CameraServicing: Sendable {
    func listDevices() async -> [NoxilCameraDeviceInfo]
    func snap(
        params: NoxilCameraSnapParams,
        defaultFacing: NoxilCameraFacing) async throws -> NoxilCameraSnapResult
    func clip(
        params: NoxilCameraClipParams,
        defaultFacing: NoxilCameraFacing) async throws -> NoxilCameraClipResult
}

protocol ScreenRecordingServicing: Sendable {
    func record(
        screenIndex: Int?,
        durationMs: Int?,
        fps: Double?,
        includeAudio: Bool?,
        outPath: String?) async throws -> String
}

@MainActor
protocol LocationServicing: Sendable {
    func authorizationStatus() -> CLAuthorizationStatus
    func accuracyAuthorization() -> CLAccuracyAuthorization
    func authorizationSnapshot() -> LocationAuthorizationSnapshot
    func ensureAuthorization(
        mode: NoxilLocationMode,
        isCurrent: @MainActor () -> Bool) async -> CLAuthorizationStatus
    func currentLocation(
        params: NoxilLocationGetParams,
        desiredAccuracy: NoxilLocationAccuracy,
        maxAgeMs: Int?,
        timeoutMs: Int?) async throws -> CLLocation
    func setBackgroundLocationUpdatesEnabled(_ enabled: Bool)
    func setAuthorizationChangeHandler(
        _ handler: @escaping @MainActor @Sendable (LocationAuthorizationSnapshot) -> Void)
    func startMonitoringSignificantLocationChanges(onUpdate: @escaping @Sendable (CLLocation) -> Void)
    func stopMonitoringSignificantLocationChanges()
}

@MainActor
protocol DeviceStatusServicing: Sendable {
    func status() async throws -> NoxilDeviceStatusPayload
    func info() -> NoxilDeviceInfoPayload
}

protocol PhotosServicing: Sendable {
    func latest(params: NoxilPhotosLatestParams) async throws -> NoxilPhotosLatestPayload
}

protocol ContactsServicing: Sendable {
    func search(params: NoxilContactsSearchParams) async throws -> NoxilContactsSearchPayload
    func add(params: NoxilContactsAddParams) async throws -> NoxilContactsAddPayload
}

protocol CalendarServicing: Sendable {
    func events(params: NoxilCalendarEventsParams) async throws -> NoxilCalendarEventsPayload
    func add(params: NoxilCalendarAddParams) async throws -> NoxilCalendarAddPayload
}

protocol RemindersServicing: Sendable {
    func list(params: NoxilRemindersListParams) async throws -> NoxilRemindersListPayload
    func add(params: NoxilRemindersAddParams) async throws -> NoxilRemindersAddPayload
}

protocol MotionServicing: Sendable {
    func activities(params: NoxilMotionActivityParams) async throws -> NoxilMotionActivityPayload
    func pedometer(params: NoxilPedometerParams) async throws -> NoxilPedometerPayload
}

typealias WatchMessagingStatus = NoxilWatchStatusPayload

struct WatchExecApprovalResolveEvent: Codable, Equatable, Sendable {
    var replyId: String
    var approvalId: String
    var gatewayStableID: String?
    var decision: NoxilWatchExecApprovalDecision
    var sentAtMs: Int64?
    var transport: String
}

typealias WatchExecApprovalSnapshotRequestItem = NoxilWatchExecApprovalSnapshotRequestItem

struct WatchExecApprovalSnapshotRequestEvent: Equatable, Sendable {
    var requestId: String
    var gatewayStableID: String?
    var heldApprovals: [WatchExecApprovalSnapshotRequestItem] = []
    var sentAtMs: Int64?
    var transport: String
}

struct WatchAppSnapshotRequestEvent: Equatable, Sendable {
    var requestId: String
    var sentAtMs: Int64?
    var transport: String
}

struct WatchAppCommandEvent: Codable, Equatable, Sendable {
    var commandId: String
    var command: NoxilWatchAppCommand
    var sessionKey: String?
    var gatewayStableID: String?
    var text: String?
    var sentAtMs: Int64?
    var transport: String
}

typealias WatchNotificationSendResult = NoxilWatchNotifyPayload

protocol WatchMessagingServicing: AnyObject, Sendable {
    func status() async -> WatchMessagingStatus
    func setStatusHandler(_ handler: (@Sendable (WatchMessagingStatus) -> Void)?)
    func setChatDeliveryHandler(
        _ handler: (@Sendable (NoxilWatchChatDeliveryCommand) async throws -> Void)?)
    func setChatDeliveryReceiptAckHandler(
        _ handler: (@Sendable (NoxilWatchChatDeliveryReceiptAck) async throws -> Void)?)
    func setLegacyChatRejectedHandler(_ handler: (@Sendable () -> Void)?)
    func setExecApprovalResolveHandler(_ handler: (@Sendable (WatchExecApprovalResolveEvent) -> Void)?)
    func setExecApprovalSnapshotRequestHandler(
        _ handler: (@Sendable (WatchExecApprovalSnapshotRequestEvent) -> Void)?)
    func setAppSnapshotRequestHandler(_ handler: (@Sendable (WatchAppSnapshotRequestEvent) -> Void)?)
    func setAppCommandHandler(_ handler: (@Sendable (WatchAppCommandEvent) -> Void)?)
    func sendDirectNodeSetup(setupCode: String) async throws -> WatchNotificationSendResult
    func sendNotification(
        id: String,
        params: NoxilWatchNotifyParams,
        gatewayStableID: String?,
        chatDeliveryContext: NoxilWatchChatDeliveryContext?) async throws -> WatchNotificationSendResult
    func sendExecApprovalPrompt(
        _ message: NoxilWatchExecApprovalPromptMessage) async throws -> WatchNotificationSendResult
    func sendExecApprovalResolved(
        _ message: NoxilWatchExecApprovalResolvedMessage) async throws -> WatchNotificationSendResult
    func sendExecApprovalExpired(
        _ message: NoxilWatchExecApprovalExpiredMessage) async throws -> WatchNotificationSendResult
    func syncExecApprovalSnapshot(
        _ message: NoxilWatchExecApprovalSnapshotMessage) async throws -> WatchNotificationSendResult
    func syncAppSnapshot(
        _ message: NoxilWatchAppSnapshotMessage) async throws -> WatchNotificationSendResult
    func sendChatDeliveryReceipt(
        _ receipt: NoxilWatchChatDeliveryReceipt) async throws -> WatchNotificationSendResult
}
