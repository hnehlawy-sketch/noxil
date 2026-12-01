import Foundation

public enum NoxilWatchCommand: String, Codable, Sendable {
    case status = "watch.status"
    case notify = "watch.notify"
}

public enum NoxilWatchPayloadType: String, Codable, Sendable, Equatable {
    case notify = "watch.notify"
    case directNodeSetup = "watch.node.setup"
    case reply = "watch.reply"
    case appSnapshot = "watch.app.snapshot"
    case appSnapshotRequest = "watch.app.snapshotRequest"
    case appCommand = "watch.app.command"
    case chatCompletion = "watch.chat.completion"
    case chatDeliveryCommand = "watch.chat.delivery.command"
    case chatDeliveryReceipt = "watch.chat.delivery.receipt"
    case chatDeliveryReceiptAck = "watch.chat.delivery.receiptAck"
    case execApprovalPrompt = "watch.execApproval.prompt"
    case execApprovalResolve = "watch.execApproval.resolve"
    case execApprovalResolved = "watch.execApproval.resolved"
    case execApprovalExpired = "watch.execApproval.expired"
    case execApprovalSnapshot = "watch.execApproval.snapshot"
    case execApprovalSnapshotRequest = "watch.execApproval.snapshotRequest"
}

public enum NoxilWatchRisk: String, Codable, Sendable, Equatable {
    case low
    case medium
    case high
}

public enum NoxilWatchExecApprovalDecision: String, Codable, Sendable, Equatable {
    case allowOnce = "allow-once"
    case deny
}

public enum NoxilWatchExecApprovalCloseReason: String, Codable, Sendable, Equatable {
    case expired
    case notFound = "not-found"
    case unavailable
    case replaced
    case resolved
}

public struct NoxilWatchAction: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var label: String
    public var style: String?

    public init(id: String, label: String, style: String? = nil) {
        self.id = id
        self.label = label
        self.style = style
    }
}

public struct NoxilWatchExecApprovalItem: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var gatewayStableID: String?
    public var commandText: String
    public var commandPreview: String?
    public var warningText: String?
    public var host: String?
    public var nodeId: String?
    public var agentId: String?
    public var expiresAtMs: Int64?
    public var allowedDecisions: [NoxilWatchExecApprovalDecision]
    public var risk: NoxilWatchRisk?

    public init(
        id: String,
        gatewayStableID: String? = nil,
        commandText: String,
        commandPreview: String? = nil,
        warningText: String? = nil,
        host: String? = nil,
        nodeId: String? = nil,
        agentId: String? = nil,
        expiresAtMs: Int64? = nil,
        allowedDecisions: [NoxilWatchExecApprovalDecision] = [],
        risk: NoxilWatchRisk? = nil)
    {
        self.id = id
        self.gatewayStableID = gatewayStableID
        self.commandText = commandText
        self.commandPreview = commandPreview
        self.warningText = warningText
        self.host = host
        self.nodeId = nodeId
        self.agentId = agentId
        self.expiresAtMs = expiresAtMs
        self.allowedDecisions = allowedDecisions
        self.risk = risk
    }
}

public struct NoxilWatchExecApprovalPromptMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var approval: NoxilWatchExecApprovalItem
    public var sentAtMs: Int64?
    public var resetResolutionAttemptId: String?

    public init(
        approval: NoxilWatchExecApprovalItem,
        sentAtMs: Int64? = nil,
        resetResolutionAttemptId: String? = nil)
    {
        self.type = .execApprovalPrompt
        self.approval = approval
        self.sentAtMs = sentAtMs
        self.resetResolutionAttemptId = resetResolutionAttemptId
    }
}

public struct NoxilWatchExecApprovalResolveMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var approvalId: String
    public var gatewayStableID: String?
    public var decision: NoxilWatchExecApprovalDecision
    public var replyId: String
    public var sentAtMs: Int64?

    public init(
        approvalId: String,
        gatewayStableID: String? = nil,
        decision: NoxilWatchExecApprovalDecision,
        replyId: String,
        sentAtMs: Int64? = nil)
    {
        self.type = .execApprovalResolve
        self.approvalId = approvalId
        self.gatewayStableID = gatewayStableID
        self.decision = decision
        self.replyId = replyId
        self.sentAtMs = sentAtMs
    }
}

public enum NoxilWatchExecApprovalOutcome: String, Codable, Sendable, Equatable {
    case allowedOnce
    case allowedAlways
    case denied
}

public struct NoxilWatchExecApprovalResolvedMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var approvalId: String
    public var gatewayStableID: String?
    public var decision: NoxilWatchExecApprovalDecision?
    public var outcome: NoxilWatchExecApprovalOutcome?
    public var resolvedAtMs: Int64?
    public var source: String?
    public var outcomeText: String?

    public init(
        approvalId: String,
        gatewayStableID: String? = nil,
        decision: NoxilWatchExecApprovalDecision? = nil,
        outcome: NoxilWatchExecApprovalOutcome? = nil,
        resolvedAtMs: Int64? = nil,
        source: String? = nil,
        outcomeText: String? = nil)
    {
        self.type = .execApprovalResolved
        self.approvalId = approvalId
        self.gatewayStableID = gatewayStableID
        self.decision = decision
        self.outcome = outcome
        self.resolvedAtMs = resolvedAtMs
        self.source = source
        self.outcomeText = outcomeText
    }
}

public struct NoxilWatchExecApprovalExpiredMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var approvalId: String
    public var gatewayStableID: String?
    public var reason: NoxilWatchExecApprovalCloseReason
    public var expiredAtMs: Int64?

    public init(
        approvalId: String,
        gatewayStableID: String? = nil,
        reason: NoxilWatchExecApprovalCloseReason,
        expiredAtMs: Int64? = nil)
    {
        self.type = .execApprovalExpired
        self.approvalId = approvalId
        self.gatewayStableID = gatewayStableID
        self.reason = reason
        self.expiredAtMs = expiredAtMs
    }
}

public struct NoxilWatchExecApprovalSnapshotMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var approvals: [NoxilWatchExecApprovalItem]
    public var gatewayStableID: String?
    public var sentAtMs: Int64?
    public var snapshotId: String?
    public var requestId: String?
    public var requestGatewayStableID: String?

    public init(
        approvals: [NoxilWatchExecApprovalItem],
        gatewayStableID: String? = nil,
        sentAtMs: Int64? = nil,
        snapshotId: String? = nil,
        requestId: String? = nil,
        requestGatewayStableID: String? = nil)
    {
        self.type = .execApprovalSnapshot
        self.approvals = approvals
        self.gatewayStableID = gatewayStableID
        self.sentAtMs = sentAtMs
        self.snapshotId = snapshotId
        self.requestId = requestId
        self.requestGatewayStableID = requestGatewayStableID
    }
}

public struct NoxilWatchExecApprovalSnapshotRequestItem: Codable, Sendable, Equatable {
    public var approvalId: String
    public var activeResolutionAttemptId: String?

    public init(
        approvalId: String,
        activeResolutionAttemptId: String? = nil)
    {
        self.approvalId = approvalId
        self.activeResolutionAttemptId = activeResolutionAttemptId
    }
}

public struct NoxilWatchExecApprovalSnapshotRequestMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var requestId: String
    public var sentAtMs: Int64?
    public var gatewayStableID: String?
    public var heldApprovals: [NoxilWatchExecApprovalSnapshotRequestItem]

    public init(
        requestId: String,
        sentAtMs: Int64? = nil,
        gatewayStableID: String? = nil,
        heldApprovals: [NoxilWatchExecApprovalSnapshotRequestItem] = [])
    {
        self.type = .execApprovalSnapshotRequest
        self.requestId = requestId
        self.sentAtMs = sentAtMs
        self.gatewayStableID = gatewayStableID
        self.heldApprovals = heldApprovals
    }
}

public struct NoxilWatchChatItem: Codable, Sendable, Equatable, Identifiable {
    public var id: String
    public var role: String
    public var text: String
    public var timestampMs: Int64?

    public init(
        id: String,
        role: String,
        text: String,
        timestampMs: Int64? = nil)
    {
        self.id = id
        self.role = role
        self.text = text
        self.timestampMs = timestampMs
    }
}

public struct NoxilWatchChatCompletionMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var commandId: String
    public var replyText: String
    public var sentAtMs: Int64?

    public init(commandId: String, replyText: String, sentAtMs: Int64? = nil) {
        self.type = .chatCompletion
        self.commandId = commandId
        self.replyText = replyText
        self.sentAtMs = sentAtMs
    }
}

public enum NoxilWatchAppStatusCode: String, Codable, Sendable, Equatable {
    case gatewayConnected
    case gatewayConnecting
    case gatewayReconnecting
    case gatewayOffline
    case gatewayProblem
    case gatewayProblemWithRequestID
    case talkOff
    case talkReady
    case talkConnecting
    case talkListening
    case talkThinking
    case talkSpeaking
    case talkOffline
    case talkPermissionRequired
    case talkRequestingApproval
    case talkApprovalRequested
    case talkAPIKeyMissing
    case talkFailure
    case chatConnectIPhone
    case chatNoMessages
    case chatUnavailable
    case legacy
}

public struct NoxilWatchAppStatus: Codable, Sendable, Equatable {
    public var code: NoxilWatchAppStatusCode
    public var localizationKey: String?
    public var arguments: [String]
    public var verbatim: String?

    public init(
        code: NoxilWatchAppStatusCode,
        localizationKey: String? = nil,
        arguments: [String] = [],
        verbatim: String? = nil)
    {
        self.code = code
        self.localizationKey = localizationKey
        self.arguments = arguments
        self.verbatim = verbatim
    }

    public static func decode<Key: CodingKey>(
        from container: KeyedDecodingContainer<Key>,
        forKey key: Key,
        fallbackText: String?) -> NoxilWatchAppStatus?
    {
        if let status = try? container.decode(Self.self, forKey: key) {
            return status
        }
        guard container.contains(key), let fallbackText, !fallbackText.isEmpty else { return nil }
        return Self(code: .legacy, verbatim: fallbackText)
    }

    public static func decodeLegacyGateway(
        text: String?,
        connected: Bool) -> NoxilWatchAppStatus
    {
        if connected {
            return NoxilWatchAppStatus(code: .gatewayConnected)
        }
        guard let text, !text.isEmpty else {
            return NoxilWatchAppStatus(code: .gatewayOffline)
        }
        return NoxilWatchAppStatus(code: .legacy, verbatim: text)
    }

    public static func decodeLegacyTalk(
        text: String?,
        enabled: Bool,
        listening: Bool,
        speaking: Bool) -> NoxilWatchAppStatus
    {
        if speaking {
            return NoxilWatchAppStatus(code: .talkSpeaking)
        }
        if listening {
            return NoxilWatchAppStatus(code: .talkListening)
        }
        if !enabled {
            return NoxilWatchAppStatus(code: .talkOff)
        }
        guard let text, !text.isEmpty else {
            return NoxilWatchAppStatus(code: .talkReady)
        }
        return NoxilWatchAppStatus(code: .legacy, verbatim: text)
    }

    public static func decodeLegacyChat(
        code: String?,
        text: String?) -> NoxilWatchAppStatus?
    {
        let statusCode: NoxilWatchAppStatusCode? = switch code {
        case "connectIPhone":
            NoxilWatchAppStatusCode.chatConnectIPhone
        case "noMessages":
            NoxilWatchAppStatusCode.chatNoMessages
        case "unavailable":
            NoxilWatchAppStatusCode.chatUnavailable
        default:
            nil
        }
        if let statusCode {
            return NoxilWatchAppStatus(code: statusCode)
        }
        guard let text, !text.isEmpty else { return nil }
        return NoxilWatchAppStatus(code: .legacy, verbatim: text)
    }
}

public struct NoxilWatchAppSnapshotMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var gatewayStatus: NoxilWatchAppStatus
    // iPhone and Watch updates are staggered; keep encoding the shipped text fields
    // until every supported Watch build decodes semantic statuses.
    public var gatewayStatusText: String
    public var gatewayConnected: Bool
    public var agentName: String
    public var agentAvatarURL: String?
    public var agentAvatarText: String?
    public var sessionKey: String
    public var gatewayStableID: String?
    public var talkStatus: NoxilWatchAppStatus
    public var talkStatusText: String
    public var talkEnabled: Bool
    public var talkListening: Bool
    public var talkSpeaking: Bool
    public var pendingApprovalCount: Int
    public var chatItems: [NoxilWatchChatItem]?
    public var chatStatus: NoxilWatchAppStatus?
    public var chatStatusText: String?
    public var sentAtMs: Int64?
    public var snapshotId: String?
    public var chatDeliveryContext: NoxilWatchChatDeliveryContext?

    public init(
        gatewayStatus: NoxilWatchAppStatus,
        gatewayStatusText: String,
        gatewayConnected: Bool,
        agentName: String,
        agentAvatarURL: String? = nil,
        agentAvatarText: String? = nil,
        sessionKey: String,
        gatewayStableID: String? = nil,
        talkStatus: NoxilWatchAppStatus,
        talkStatusText: String,
        talkEnabled: Bool,
        talkListening: Bool,
        talkSpeaking: Bool,
        pendingApprovalCount: Int,
        chatItems: [NoxilWatchChatItem]? = nil,
        chatStatus: NoxilWatchAppStatus? = nil,
        chatStatusText: String? = nil,
        sentAtMs: Int64? = nil,
        snapshotId: String? = nil,
        chatDeliveryContext: NoxilWatchChatDeliveryContext? = nil)
    {
        self.type = .appSnapshot
        self.gatewayStatus = gatewayStatus
        self.gatewayStatusText = gatewayStatusText
        self.gatewayConnected = gatewayConnected
        self.agentName = agentName
        self.agentAvatarURL = agentAvatarURL
        self.agentAvatarText = agentAvatarText
        self.sessionKey = sessionKey
        self.gatewayStableID = gatewayStableID
        self.talkStatus = talkStatus
        self.talkStatusText = talkStatusText
        self.talkEnabled = talkEnabled
        self.talkListening = talkListening
        self.talkSpeaking = talkSpeaking
        self.pendingApprovalCount = pendingApprovalCount
        self.chatItems = chatItems
        self.chatStatus = chatStatus
        self.chatStatusText = chatStatusText ?? chatStatus.map(Self.legacyText)
        self.sentAtMs = sentAtMs
        self.snapshotId = snapshotId
        self.chatDeliveryContext = chatDeliveryContext
    }

    public init(
        gatewayStatusText: String,
        gatewayConnected: Bool,
        agentName: String,
        agentAvatarURL: String? = nil,
        agentAvatarText: String? = nil,
        sessionKey: String,
        gatewayStableID: String? = nil,
        talkStatusText: String,
        talkEnabled: Bool,
        talkListening: Bool,
        talkSpeaking: Bool,
        pendingApprovalCount: Int,
        chatItems: [NoxilWatchChatItem]? = nil,
        chatStatusText: String? = nil,
        sentAtMs: Int64? = nil,
        snapshotId: String? = nil,
        chatDeliveryContext: NoxilWatchChatDeliveryContext? = nil)
    {
        // Preserve the shipped source API while producers migrate to semantic statuses.
        self.init(
            gatewayStatus: NoxilWatchAppStatus.decodeLegacyGateway(
                text: gatewayStatusText,
                connected: gatewayConnected),
            gatewayStatusText: gatewayStatusText,
            gatewayConnected: gatewayConnected,
            agentName: agentName,
            agentAvatarURL: agentAvatarURL,
            agentAvatarText: agentAvatarText,
            sessionKey: sessionKey,
            gatewayStableID: gatewayStableID,
            talkStatus: NoxilWatchAppStatus.decodeLegacyTalk(
                text: talkStatusText,
                enabled: talkEnabled,
                listening: talkListening,
                speaking: talkSpeaking),
            talkStatusText: talkStatusText,
            talkEnabled: talkEnabled,
            talkListening: talkListening,
            talkSpeaking: talkSpeaking,
            pendingApprovalCount: pendingApprovalCount,
            chatItems: chatItems,
            chatStatus: NoxilWatchAppStatus.decodeLegacyChat(code: nil, text: chatStatusText),
            chatStatusText: chatStatusText,
            sentAtMs: sentAtMs,
            snapshotId: snapshotId,
            chatDeliveryContext: chatDeliveryContext)
    }

    private enum LegacyCodingKeys: String, CodingKey {
        case chatStatusCode
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.type = try container.decode(NoxilWatchPayloadType.self, forKey: .type)
        self.gatewayConnected = try container.decode(Bool.self, forKey: .gatewayConnected)
        self.agentName = try container.decode(String.self, forKey: .agentName)
        self.agentAvatarURL = try container.decodeIfPresent(String.self, forKey: .agentAvatarURL)
        self.agentAvatarText = try container.decodeIfPresent(String.self, forKey: .agentAvatarText)
        self.sessionKey = try container.decode(String.self, forKey: .sessionKey)
        self.gatewayStableID = try container.decodeIfPresent(String.self, forKey: .gatewayStableID)
        self.talkEnabled = try container.decode(Bool.self, forKey: .talkEnabled)
        self.talkListening = try container.decode(Bool.self, forKey: .talkListening)
        self.talkSpeaking = try container.decode(Bool.self, forKey: .talkSpeaking)
        self.pendingApprovalCount = try container.decode(Int.self, forKey: .pendingApprovalCount)
        self.chatItems = try container.decodeIfPresent([NoxilWatchChatItem].self, forKey: .chatItems)
        self.sentAtMs = try container.decodeIfPresent(Int64.self, forKey: .sentAtMs)
        self.snapshotId = try container.decodeIfPresent(String.self, forKey: .snapshotId)
        self.chatDeliveryContext = try container.decodeIfPresent(
            NoxilWatchChatDeliveryContext.self, forKey: .chatDeliveryContext)

        let gatewayStatusText = try container.decodeIfPresent(String.self, forKey: .gatewayStatusText)
        self.gatewayStatus = NoxilWatchAppStatus.decode(
            from: container,
            forKey: .gatewayStatus,
            fallbackText: gatewayStatusText) ?? NoxilWatchAppStatus.decodeLegacyGateway(
            text: gatewayStatusText,
            connected: self.gatewayConnected)
        self.gatewayStatusText = gatewayStatusText ?? Self.legacyText(for: self.gatewayStatus)
        let talkStatusText = try container.decodeIfPresent(String.self, forKey: .talkStatusText)
        self.talkStatus = NoxilWatchAppStatus.decode(
            from: container,
            forKey: .talkStatus,
            fallbackText: talkStatusText) ?? NoxilWatchAppStatus.decodeLegacyTalk(
            text: talkStatusText,
            enabled: self.talkEnabled,
            listening: self.talkListening,
            speaking: self.talkSpeaking)
        self.talkStatusText = talkStatusText ?? Self.legacyText(for: self.talkStatus)
        let chatStatusText = try container.decodeIfPresent(String.self, forKey: .chatStatusText)
        let chatStatusCode = try decoder.container(keyedBy: LegacyCodingKeys.self)
            .decodeIfPresent(String.self, forKey: .chatStatusCode)
        self.chatStatus = (try? container.decode(
            NoxilWatchAppStatus.self,
            forKey: .chatStatus)) ?? NoxilWatchAppStatus.decodeLegacyChat(
            code: chatStatusCode,
            text: chatStatusText)
        self.chatStatusText = chatStatusText ?? self.chatStatus.map(Self.legacyText)
    }

    private static func legacyText(for status: NoxilWatchAppStatus) -> String {
        let defaultText = switch status.code {
        case .gatewayConnected: "Connected"
        case .gatewayConnecting: "Connecting…"
        case .gatewayReconnecting: "Reconnecting…"
        case .gatewayOffline, .talkOffline: "Offline"
        case .gatewayProblem, .gatewayProblemWithRequestID: "Gateway unavailable"
        case .talkOff: "Off"
        case .talkReady: "Ready"
        case .talkConnecting: "Connecting"
        case .talkListening: "Listening"
        case .talkThinking: "Thinking"
        case .talkSpeaking: "Speaking"
        case .talkPermissionRequired: "Gateway permission required"
        case .talkRequestingApproval: "Requesting Talk approval"
        case .talkApprovalRequested: "Approval requested"
        case .talkAPIKeyMissing: "API key missing"
        case .talkFailure: "Talk unavailable"
        case .chatConnectIPhone: "Connect iPhone chat to read messages"
        case .chatNoMessages: "No chat messages yet"
        case .chatUnavailable: "Chat unavailable"
        case .legacy: "Unavailable"
        }
        return [status.verbatim, status.localizationKey]
            .compactMap(\.self)
            .first { !$0.isEmpty } ?? defaultText
    }
}

public struct NoxilWatchAppSnapshotRequestMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var requestId: String
    public var sentAtMs: Int64?

    public init(requestId: String, sentAtMs: Int64? = nil) {
        self.type = .appSnapshotRequest
        self.requestId = requestId
        self.sentAtMs = sentAtMs
    }
}

public enum NoxilWatchAppCommand: String, Codable, Sendable, Equatable {
    case refresh
    case openChat = "open-chat"
    case sendChat = "send-chat"
    case startTalk = "start-talk"
    case stopTalk = "stop-talk"
}

public struct NoxilWatchAppCommandMessage: Codable, Sendable, Equatable {
    public var type: NoxilWatchPayloadType
    public var command: NoxilWatchAppCommand
    public var commandId: String
    public var sessionKey: String?
    public var gatewayStableID: String?
    public var text: String?
    public var sentAtMs: Int64?

    public init(
        command: NoxilWatchAppCommand,
        commandId: String,
        sessionKey: String? = nil,
        gatewayStableID: String? = nil,
        text: String? = nil,
        sentAtMs: Int64? = nil)
    {
        self.type = .appCommand
        self.command = command
        self.commandId = commandId
        self.sessionKey = sessionKey
        self.gatewayStableID = gatewayStableID
        self.text = text
        self.sentAtMs = sentAtMs
    }
}

public struct NoxilWatchStatusPayload: Codable, Sendable, Equatable {
    public var supported: Bool
    public var paired: Bool
    public var appInstalled: Bool
    public var reachable: Bool
    public var activationState: String

    public init(
        supported: Bool,
        paired: Bool,
        appInstalled: Bool,
        reachable: Bool,
        activationState: String)
    {
        self.supported = supported
        self.paired = paired
        self.appInstalled = appInstalled
        self.reachable = reachable
        self.activationState = activationState
    }
}

public struct NoxilWatchNotifyParams: Codable, Sendable, Equatable {
    public var title: String
    public var body: String
    public var priority: NoxilNotificationPriority?
    public var promptId: String?
    public var sessionKey: String?
    public var gatewayStableID: String?
    public var kind: String?
    public var details: String?
    public var expiresAtMs: Int64?
    public var risk: NoxilWatchRisk?
    public var actions: [NoxilWatchAction]?

    public init(
        title: String,
        body: String,
        priority: NoxilNotificationPriority? = nil,
        promptId: String? = nil,
        sessionKey: String? = nil,
        gatewayStableID: String? = nil,
        kind: String? = nil,
        details: String? = nil,
        expiresAtMs: Int64? = nil,
        risk: NoxilWatchRisk? = nil,
        actions: [NoxilWatchAction]? = nil)
    {
        self.title = title
        self.body = body
        self.priority = priority
        self.promptId = promptId
        self.sessionKey = sessionKey
        self.gatewayStableID = gatewayStableID
        self.kind = kind
        self.details = details
        self.expiresAtMs = expiresAtMs
        self.risk = risk
        self.actions = actions
    }
}

public struct NoxilWatchNotifyPayload: Codable, Sendable, Equatable {
    public var deliveredImmediately: Bool
    public var queuedForDelivery: Bool
    public var transport: String

    public init(deliveredImmediately: Bool, queuedForDelivery: Bool, transport: String) {
        self.deliveredImmediately = deliveredImmediately
        self.queuedForDelivery = queuedForDelivery
        self.transport = transport
    }
}
