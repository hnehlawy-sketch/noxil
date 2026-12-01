import Foundation

public enum NoxilDeviceCommand: String, Codable, Sendable {
    case status = "device.status"
    case info = "device.info"
}

public enum NoxilBatteryState: String, Codable, Sendable {
    case unknown
    case unplugged
    case charging
    case full
}

public enum NoxilThermalState: String, Codable, Sendable {
    case nominal
    case fair
    case serious
    case critical
}

public enum NoxilNetworkPathStatus: String, Codable, Sendable {
    case satisfied
    case unsatisfied
    case requiresConnection
}

public enum NoxilNetworkInterfaceType: String, Codable, Sendable {
    case wifi
    case cellular
    case wired
    case other
}

public struct NoxilBatteryStatusPayload: Codable, Sendable, Equatable {
    /// Battery charge level as a normalized fraction of full charge, 0.0–1.0.
    /// Not a percentage: 1.0 == fully charged. `nil` when unavailable.
    public var level: Double?
    /// Convenience percentage view of `level`, 0–100 (rounded). `nil` when `level` is `nil`.
    public var levelPercent: Int?
    public var state: NoxilBatteryState
    public var lowPowerModeEnabled: Bool

    public init(
        level: Double?,
        state: NoxilBatteryState,
        lowPowerModeEnabled: Bool,
        levelPercent: Int? = nil)
    {
        self.level = level
        self.levelPercent = levelPercent
        self.state = state
        self.lowPowerModeEnabled = lowPowerModeEnabled
    }
}

public struct NoxilThermalStatusPayload: Codable, Sendable, Equatable {
    public var state: NoxilThermalState

    public init(state: NoxilThermalState) {
        self.state = state
    }
}

public struct NoxilStorageStatusPayload: Codable, Sendable, Equatable {
    public var totalBytes: Int64
    public var freeBytes: Int64
    public var usedBytes: Int64

    public init(totalBytes: Int64, freeBytes: Int64, usedBytes: Int64) {
        self.totalBytes = totalBytes
        self.freeBytes = freeBytes
        self.usedBytes = usedBytes
    }
}

public struct NoxilNetworkStatusPayload: Codable, Sendable, Equatable {
    public var status: NoxilNetworkPathStatus
    public var isExpensive: Bool
    public var isConstrained: Bool
    public var interfaces: [NoxilNetworkInterfaceType]

    public init(
        status: NoxilNetworkPathStatus,
        isExpensive: Bool,
        isConstrained: Bool,
        interfaces: [NoxilNetworkInterfaceType])
    {
        self.status = status
        self.isExpensive = isExpensive
        self.isConstrained = isConstrained
        self.interfaces = interfaces
    }
}

public struct NoxilDeviceStatusPayload: Codable, Sendable, Equatable {
    public var battery: NoxilBatteryStatusPayload
    public var thermal: NoxilThermalStatusPayload
    public var storage: NoxilStorageStatusPayload
    public var network: NoxilNetworkStatusPayload
    public var uptimeSeconds: Double

    public init(
        battery: NoxilBatteryStatusPayload,
        thermal: NoxilThermalStatusPayload,
        storage: NoxilStorageStatusPayload,
        network: NoxilNetworkStatusPayload,
        uptimeSeconds: Double)
    {
        self.battery = battery
        self.thermal = thermal
        self.storage = storage
        self.network = network
        self.uptimeSeconds = uptimeSeconds
    }
}

public struct NoxilDeviceInfoPayload: Codable, Sendable, Equatable {
    public var deviceName: String
    public var modelIdentifier: String
    public var systemName: String
    public var systemVersion: String
    public var appVersion: String
    public var appBuild: String
    public var locale: String

    public init(
        deviceName: String,
        modelIdentifier: String,
        systemName: String,
        systemVersion: String,
        appVersion: String,
        appBuild: String,
        locale: String)
    {
        self.deviceName = deviceName
        self.modelIdentifier = modelIdentifier
        self.systemName = systemName
        self.systemVersion = systemVersion
        self.appVersion = appVersion
        self.appBuild = appBuild
        self.locale = locale
    }
}
