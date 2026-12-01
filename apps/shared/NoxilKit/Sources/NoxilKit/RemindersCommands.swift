import Foundation

public enum NoxilRemindersCommand: String, Codable, Sendable {
    case list = "reminders.list"
    case add = "reminders.add"
}

public enum NoxilReminderStatusFilter: String, Codable, Sendable {
    case incomplete
    case completed
    case all
}

public struct NoxilRemindersListParams: Codable, Sendable, Equatable {
    public var status: NoxilReminderStatusFilter?
    public var limit: Int?

    public init(status: NoxilReminderStatusFilter? = nil, limit: Int? = nil) {
        self.status = status
        self.limit = limit
    }
}

public struct NoxilRemindersAddParams: Codable, Sendable, Equatable {
    public var title: String
    public var dueISO: String?
    public var notes: String?
    public var listId: String?
    public var listName: String?

    public init(
        title: String,
        dueISO: String? = nil,
        notes: String? = nil,
        listId: String? = nil,
        listName: String? = nil)
    {
        self.title = title
        self.dueISO = dueISO
        self.notes = notes
        self.listId = listId
        self.listName = listName
    }
}

public struct NoxilReminderPayload: Codable, Sendable, Equatable {
    public var identifier: String
    public var title: String
    public var dueISO: String?
    public var completed: Bool
    public var listName: String?
    public var notes: String?

    public init(
        identifier: String,
        title: String,
        dueISO: String? = nil,
        completed: Bool,
        listName: String? = nil,
        notes: String? = nil)
    {
        self.identifier = identifier
        self.title = title
        self.dueISO = dueISO
        self.completed = completed
        self.listName = listName
        self.notes = notes
    }
}

public struct NoxilRemindersListPayload: Codable, Sendable, Equatable {
    public var reminders: [NoxilReminderPayload]

    public init(reminders: [NoxilReminderPayload]) {
        self.reminders = reminders
    }
}

public struct NoxilRemindersAddPayload: Codable, Sendable, Equatable {
    public var reminder: NoxilReminderPayload

    public init(reminder: NoxilReminderPayload) {
        self.reminder = reminder
    }
}
