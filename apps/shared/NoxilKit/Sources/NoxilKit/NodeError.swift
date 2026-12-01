import Foundation

public enum NoxilNodeErrorCode: String, Codable, Sendable {
    case notPaired = "NOT_PAIRED"
    case unauthorized = "UNAUTHORIZED"
    case backgroundUnavailable = "NODE_BACKGROUND_UNAVAILABLE"
    case invalidRequest = "INVALID_REQUEST"
    case unavailable = "UNAVAILABLE"
    /// Rejected before a command handler or progress frame; safe for bounded admission recovery.
    case notReady = "NODE_NOT_READY"
    case systemRunDenied = "SYSTEM_RUN_DENIED"
    case permissionMissing = "PERMISSION_MISSING"
}

public enum NoxilPermissionState: String, Codable, Sendable {
    case notDetermined = "not-determined"
    case denied
    case restartRequired = "restart-required"
    case staleGrant = "stale-grant"
    case disabledInNoxil = "disabled-in-noxil"
}

public struct NoxilPermissionDetails: Codable, Sendable, Equatable {
    public var capabilities: [String]
    public var state: NoxilPermissionState

    public init(capabilities: [String], state: NoxilPermissionState) {
        self.capabilities = capabilities
        self.state = state
    }
}

public struct NoxilNodeError: Error, Codable, Sendable, Equatable {
    public var code: NoxilNodeErrorCode
    public var message: String
    public var retryable: Bool?
    public var retryAfterMs: Int?
    public var details: NoxilPermissionDetails?

    public init(
        code: NoxilNodeErrorCode,
        message: String,
        retryable: Bool? = nil,
        retryAfterMs: Int? = nil,
        details: NoxilPermissionDetails? = nil)
    {
        self.code = code
        self.message = message
        self.retryable = retryable
        self.retryAfterMs = retryAfterMs
        self.details = details
    }
}
