import Foundation

public enum NoxilCameraCommand: String, Codable, Sendable {
    case list = "camera.list"
    case snap = "camera.snap"
    case clip = "camera.clip"
    case ptzStatus = "camera.ptz.status"
    case ptzControl = "camera.ptz.control"
}

public enum NoxilCameraPTZOperation: String, Codable, Sendable {
    case set
    case move
    case home
}

public struct NoxilCameraPTZAxisValues: Codable, Sendable, Equatable {
    public var panDegrees: Double?
    public var tiltDegrees: Double?
    public var zoomPercent: Double?

    public init(
        panDegrees: Double? = nil,
        tiltDegrees: Double? = nil,
        zoomPercent: Double? = nil)
    {
        self.panDegrees = panDegrees
        self.tiltDegrees = tiltDegrees
        self.zoomPercent = zoomPercent
    }
}

public struct NoxilCameraPTZStatusParams: Codable, Sendable, Equatable {
    public var deviceId: String

    public init(deviceId: String) {
        self.deviceId = deviceId
    }
}

public struct NoxilCameraPTZControlParams: Codable, Sendable, Equatable {
    public var deviceId: String
    public var operation: NoxilCameraPTZOperation
    public var target: NoxilCameraPTZAxisValues?
    public var delta: NoxilCameraPTZAxisValues?

    public init(
        deviceId: String,
        operation: NoxilCameraPTZOperation,
        target: NoxilCameraPTZAxisValues? = nil,
        delta: NoxilCameraPTZAxisValues? = nil)
    {
        self.deviceId = deviceId
        self.operation = operation
        self.target = target
        self.delta = delta
    }
}

public enum NoxilCameraFacing: String, Codable, Sendable {
    case back
    case front
}

public enum NoxilCameraImageFormat: String, Codable, Sendable {
    case jpg
    case jpeg
}

public enum NoxilCameraVideoFormat: String, Codable, Sendable {
    case mp4
}

public struct NoxilCameraSnapParams: Codable, Sendable, Equatable {
    public var facing: NoxilCameraFacing?
    public var maxWidth: Int?
    public var quality: Double?
    public var format: NoxilCameraImageFormat?
    public var deviceId: String?
    public var delayMs: Int?

    public init(
        facing: NoxilCameraFacing? = nil,
        maxWidth: Int? = nil,
        quality: Double? = nil,
        format: NoxilCameraImageFormat? = nil,
        deviceId: String? = nil,
        delayMs: Int? = nil)
    {
        self.facing = facing
        self.maxWidth = maxWidth
        self.quality = quality
        self.format = format
        self.deviceId = deviceId
        self.delayMs = delayMs
    }
}

public struct NoxilCameraClipParams: Codable, Sendable, Equatable {
    public var facing: NoxilCameraFacing?
    public var durationMs: Int?
    public var includeAudio: Bool?
    public var format: NoxilCameraVideoFormat?
    public var deviceId: String?

    public init(
        facing: NoxilCameraFacing? = nil,
        durationMs: Int? = nil,
        includeAudio: Bool? = nil,
        format: NoxilCameraVideoFormat? = nil,
        deviceId: String? = nil)
    {
        self.facing = facing
        self.durationMs = durationMs
        self.includeAudio = includeAudio
        self.format = format
        self.deviceId = deviceId
    }
}
