import Foundation

public enum NoxilSystemCommand: String, Codable, Sendable {
    case run = "system.run"
    case which = "system.which"
    case notify = "system.notify"
    case execApprovalsGet = "system.execApprovals.get"
    case execApprovalsSet = "system.execApprovals.set"
}

public enum NoxilFileSystemCommand: String, Codable, Sendable {
    case listDir = "fs.listDir"
}

public enum NoxilNotificationPriority: String, Codable, Sendable {
    case passive
    case active
    case timeSensitive
}

public enum NoxilNotificationDelivery: String, Codable, Sendable {
    case system
    case overlay
    case auto
}

public struct NoxilSystemNotifyParams: Codable, Sendable, Equatable {
    public var title: String
    public var body: String
    public var sound: String?
    public var priority: NoxilNotificationPriority?
    public var delivery: NoxilNotificationDelivery?

    public init(
        title: String,
        body: String,
        sound: String? = nil,
        priority: NoxilNotificationPriority? = nil,
        delivery: NoxilNotificationDelivery? = nil)
    {
        self.title = title
        self.body = body
        self.sound = sound
        self.priority = priority
        self.delivery = delivery
    }
}
