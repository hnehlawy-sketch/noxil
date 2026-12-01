import Foundation
import NoxilKit
import NoxilProtocol

public enum NoxilChatSessionKey {
    public static func matchesIncludingDefaultMainAlias(_ incoming: String, _ current: String) -> Bool {
        let incoming = self.comparisonKey(incoming)
        let current = self.comparisonKey(current)
        if incoming == current {
            return true
        }
        return (incoming == "agent:main:main" && current == "main") ||
            (incoming == "main" && current == "agent:main:main")
    }

    /// Match the Control UI's session-key comparison without folding opaque channel identifiers.
    public static func comparisonKey(_ key: String) -> String {
        let raw = key.trimmingCharacters(in: .whitespacesAndNewlines)
        var parts = raw.components(separatedBy: ":")
        var start = 0
        while parts.count - start >= 3, parts[start].lowercased() == "agent" {
            parts[start] = "agent"
            parts[start + 1] = parts[start + 1].lowercased()
            start += 2
        }
        while start < parts.count, parts[start].trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            start += 1
        }
        guard start < parts.count else { return raw.lowercased() }
        let channel = parts[start].lowercased()
        if channel == "catalog" { return parts.joined(separator: ":") }
        guard start + 1 < parts.count else { return raw.lowercased() }
        let peer = parts[start + 1].lowercased()
        let matrix = channel == "matrix" && ["channel", "group"].contains(peer)
        guard matrix || (channel == "signal" && peer == "group") else { return raw.lowercased() }
        parts[start] = channel
        parts[start + 1] = peer
        if matrix {
            if let index = parts.indices.reversed().first(where: {
                $0 >= start + 2 && $0 < parts.count - 1 && parts[$0].lowercased() == "thread"
            }) { parts[index] = "thread" }
        } else if start + 2 < parts.count {
            parts[start + 2] = parts[start + 2].trimmingCharacters(in: .whitespacesAndNewlines)
            for index in (start + 3)..<parts.count {
                parts[index] = parts[index].lowercased()
            }
        }
        return parts.joined(separator: ":")
    }

    public static func agentID(from sessionKey: String?) -> String? {
        let parts = (sessionKey ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .split(separator: ":", omittingEmptySubsequences: false)
        guard parts.count >= 3, parts[0].lowercased() == "agent" else { return nil }
        let agentID = String(parts[1]).trimmingCharacters(in: .whitespacesAndNewlines)
        return agentID.isEmpty ? nil : agentID
    }

    static func catalogSource(_ key: String) -> [Data]? {
        let parts = key.components(separatedBy: ":")
        if parts.first == "agent", parts.count < 2 || parts[1].isEmpty { return nil }
        let source = parts.first == "agent" ? Array(parts.dropFirst(2)) : parts
        guard source.count == 4, source[0] == "catalog" else { return nil }
        let decoded = source.dropFirst().compactMap { part -> Data? in
            guard let value = part.removingPercentEncoding, !value.isEmpty else { return nil }
            // Opaque IDs use exact bytes, without Swift String's canonical Unicode equivalence.
            return Data(value.utf8)
        }
        return decoded.count == 3 ? decoded : nil
    }
}

/// Canonical gateway payload mapping shared by the native Apple chat transports.
public enum NoxilChatGatewayPayloadCodec {
    private enum SpeechError: LocalizedError {
        case emptyAudio

        var errorDescription: String? {
            "Gateway tts.speak returned empty audio"
        }
    }

    public static func decodeSpeechClip(_ data: Data) throws -> NoxilChatSpeechClip {
        let response = try JSONDecoder().decode(TtsSpeakResult.self, from: data)
        guard let audioData = Data(base64Encoded: response.audiobase64), !audioData.isEmpty else {
            throw SpeechError.emptyAudio
        }
        return NoxilChatSpeechClip(
            data: audioData,
            outputFormat: response.outputformat,
            mimeType: response.mimetype,
            fileExtension: response.fileextension)
    }

    public static func decodeReactionsList(_ data: Data) throws -> NoxilChatReactionsListResult {
        let result = try JSONDecoder().decode(SessionReactionsListResult.self, from: data)
        return try NoxilChatReactionsListResult(
            sessionID: result.sessionid,
            reactions: result.reactions.mapValues {
                try GatewayPayloadDecoding.decode($0, as: [NoxilChatReactionSummary].self)
            })
    }

    public static func decodeReactionsSet(_ data: Data) throws -> NoxilChatReactionsSetResult {
        let result = try JSONDecoder().decode(SessionReactionsSetResult.self, from: data)
        return try NoxilChatReactionsSetResult(
            messageID: result.messageid,
            reactions: result.reactions.map(self.reactionSummary))
    }

    private static func reactionSummary(_ summary: MessageReactionSummary) throws -> NoxilChatReactionSummary {
        try NoxilChatReactionSummary(
            emoji: summary.emoji,
            count: summary.count,
            identities: summary.identities.map {
                try GatewayPayloadDecoding.decode(AnyCodable($0), as: NoxilChatReactionIdentity.self)
            })
    }

    private static func reactionEvent(_ event: SessionReactionEvent) throws -> NoxilChatReactionEvent {
        try NoxilChatReactionEvent(
            sessionKey: event.sessionkey,
            agentID: event.agentid,
            sessionID: event.sessionid,
            messageID: event.messageid,
            reactions: event.reactions.map(self.reactionSummary))
    }

    public static func decodeSessionsList(_ data: Data, agentID: String?) throws -> NoxilChatSessionsListResponse {
        var decoded = try JSONDecoder().decode(NoxilChatSessionsListResponse.self, from: data)
        decoded.sessions = decoded.sessions.map { row in
            var row = row
            row.agentId = NoxilChatSessionKey.agentID(from: row.key) ?? row.agentId ?? agentID
            return row
        }
        return decoded
    }

    public static func decodeAgentsList(_ data: Data) throws -> NoxilChatAgentsListResponse {
        let result = try JSONDecoder().decode(AgentsListResult.self, from: data)
        return NoxilChatAgentsListResponse(
            defaultId: result.defaultid,
            agents: result.agents.filter(\.isSelectableAgent).map {
                NoxilChatAgentChoice(
                    id: $0.id,
                    name: NoxilChatAgentChoice.normalizedName($0.name)
                        ?? NoxilChatAgentChoice.normalizedName($0.identity?["name"]?.value as? String),
                    emoji: NoxilChatAgentChoice.textAvatar($0.identity?["emoji"]?.value as? String)
                        ?? NoxilChatAgentChoice.textAvatar($0.identity?["avatar"]?.value as? String),
                    avatar: NoxilChatAgentChoice.imageAvatar($0.identity?["avatarUrl"]?.value as? String)
                        ?? NoxilChatAgentChoice.imageAvatar($0.identity?["avatar"]?.value as? String),
                    workspaceGit: $0.workspacegit,
                    workspace: $0.workspace)
            },
            sessionRoutingContract: NoxilChatSessionRoutingContract.make(
                scope: result.scope.value as? String,
                mainKey: result.mainkey,
                defaultAgentID: result.defaultid))
    }

    public static func decodeProgressCard(_ data: Data, agentID: String?) throws -> ProgressCard? {
        let result = try JSONDecoder().decode(ProgressCardGetResult.self, from: data)
        guard !(result.card.value is NSNull) else { return nil }
        let card = try GatewayPayloadDecoding.decode(result.card, as: ProgressCard.self)
        if let agentID,
           NoxilChatSessionKey.agentID(from: card.sessionkey)?.lowercased() != agentID.lowercased()
        {
            throw NSError(domain: "NoxilChatTransport", code: 0, userInfo: [
                NSLocalizedDescriptionKey: "Progress card response belongs to another agent.",
            ])
        }
        return card
    }

    public static func decodeProgressCardRefresh(_ data: Data) throws -> NoxilChatProgressCardRefreshResult {
        let result = try JSONDecoder().decode(NoxilChatProgressCardRefreshResult.self, from: data)
        guard !result.runId.isEmpty, result.revision >= 1 else {
            throw DecodingError.dataCorrupted(.init(
                codingPath: [], debugDescription: "Progress refresh receipt was invalid"))
        }
        return result
    }

    public static func decodeQuestionAnswer(_ data: Data) throws -> QuestionAnswers {
        struct AnsweredQuestion: Decodable {
            enum Status: String, Decodable { case answered }
            let status: Status
            let answers: QuestionAnswers
        }
        return try JSONDecoder().decode(AnsweredQuestion.self, from: data).answers
    }

    private struct AgentWaitResponse: Decodable {
        var status: String?
        var endedAt: Double?
        var error: String?
        var stopReason: String?
        var livenessState: String?
        var yielded: Bool?
        var pendingError: Bool?
        var timeoutPhase: String?
        var providerStarted: Bool?
        var aborted: Bool?
    }

    public static func decodeAgentWaitObservation(_ data: Data) throws -> NoxilChatRunObservation {
        let decoded = try JSONDecoder().decode(AgentWaitResponse.self, from: data)
        return NoxilChatRunObservation.fromWaitResponse(
            status: decoded.status,
            endedAt: decoded.endedAt,
            error: decoded.error,
            stopReason: decoded.stopReason,
            livenessState: decoded.livenessState,
            yielded: decoded.yielded,
            pendingError: decoded.pendingError,
            timeoutPhase: decoded.timeoutPhase,
            providerStarted: decoded.providerStarted,
            aborted: decoded.aborted)
    }

    public static func decodeModelChoices(_ data: Data) throws -> [NoxilChatModelChoice] {
        let decoded = try JSONDecoder().decode(ModelsListResult.self, from: data)
        return try decoded.models.map(self.modelChoice)
    }

    public static func decodeModelCatalog(_ data: Data) throws -> NoxilChatModelCatalogSnapshot {
        let decoded = try JSONDecoder().decode(ModelsListResult.self, from: data)
        return try NoxilChatModelCatalogSnapshot(
            choices: decoded.models.map(self.modelChoice),
            availabilityIsSessionScoped: true,
            refreshFailed: decoded.refreshfailed == true,
            modelSelectionPolicy: decoded.modelselectionpolicy.map {
                try GatewayPayloadDecoding.decode(AnyCodable($0))
            })
    }

    public static func decodeSessionRoutingIdentity(_ data: Data) throws -> NoxilChatSessionRoutingIdentity {
        let decoded = try JSONDecoder().decode(AgentsListResult.self, from: data)
        guard let identity = NoxilChatSessionRoutingIdentity(
            scope: decoded.scope.value as? String,
            mainSessionKey: decoded.mainkey,
            defaultAgentID: decoded.defaultid)
        else { throw CancellationError() }
        return identity
    }

    public static func modelChoice(_ model: ModelChoice) throws -> NoxilChatModelChoice {
        let name = model.name.trimmingCharacters(in: .whitespacesAndNewlines)
        return try NoxilChatModelChoice(
            modelID: model.id,
            name: name.isEmpty ? model.id : model.name,
            provider: model.provider,
            available: model.available,
            manualSelectionAllowed: model.manualselectionallowed,
            unavailableReason: model.unavailablereason?.value as? String,
            unavailableUntil: model.unavailableuntil,
            contextWindow: model.contextwindow,
            reasoning: model.reasoning,
            supportsFastMode: model.supportsfastmode,
            effectiveFastMode: model.effectivefastmode.map { try GatewayPayloadDecoding.decode($0) },
            thinkingLevels: model.thinkinglevels.map { try GatewayPayloadDecoding.decode(AnyCodable($0)) },
            thinkingDefault: model.thinkingdefault,
            input: model.input.map { try GatewayPayloadDecoding.decode(AnyCodable($0)) },
            agentRuntime: model.agentruntime.map { try GatewayPayloadDecoding.decode(AnyCodable($0)) },
            providerName: model.providername,
            serviceTiers: model.servicetiers)
    }

    public static func commandChoice(_ entry: CommandEntry) -> NoxilChatCommandChoice {
        let sourceValue = (entry.source.value as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        let source: NoxilChatCommandChoice.Source = switch sourceValue {
        case "native":
            .command
        case "skill":
            .skill
        case "plugin":
            .plugin
        default:
            .unknown
        }
        let aliases = (entry.textaliases ?? [])
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        let id = [
            source.rawValue,
            entry.name.trimmingCharacters(in: .whitespacesAndNewlines),
            aliases.first ?? "",
        ].joined(separator: ":")
        return NoxilChatCommandChoice(
            id: id,
            name: entry.name,
            textAliases: aliases,
            description: entry.description,
            source: source,
            acceptsArgs: entry.acceptsargs)
    }

    private struct PreferencesChangedPayload: Decodable { let keys: [String] }

    private struct MetadataChangedPayload: Decodable {
        let modelSelectionChanged: Bool?
        let modelCatalogChanged: Bool?
        let authChanged: Bool?
        let agentId: String?
    }

    /// One name registry drives both admission and the exhaustive decoder below.
    /// session.narration is intentionally absent: foreground chat uses full streams,
    /// and bounded narration tails cannot replace transcript messages.
    private enum EventKind: String {
        case tick
        case chatMetadataChanged = "chat.metadata.changed"
        case preferencesChanged = "users.prefs.changed"
        case configChanged = "config.changed"
        case sessionsChanged = "sessions.changed"
        case sessionReaction = "session.reaction"
        case sessionObserver = "session.observer"
        case seqGap
        case health
        case chat
        case sessionMessage = "session.message"
        case sessionTool = "session.tool"
        case agent
        case progressCardChanged = "progressCard.changed"
        case sessionPullRequestsChanged = "controlUi.sessionPullRequests.changed"
        case questionRequested = "question.requested"
        case questionResolved = "question.resolved"
    }

    /// Checks only the name, before a transport buffers or decodes the payload.
    /// Session, agent, reason, and stream selection remain with the event consumers.
    public static func acceptsEvent(_ frame: EventFrame) -> Bool {
        EventKind(rawValue: frame.event) != nil
    }

    public static func event(from frame: EventFrame) -> NoxilChatTransportEvent? {
        guard let kind = EventKind(rawValue: frame.event) else { return nil }
        func decode<T: Decodable>(_ type: T.Type) -> T? {
            frame.payload.flatMap { try? GatewayPayloadDecoding.decode($0, as: type) }
        }

        switch kind {
        case .tick:
            return .tick
        case .chatMetadataChanged:
            let payload = decode(MetadataChangedPayload.self)
            return payload?.modelSelectionChanged == true ? .modelSelectionChanged : .chatMetadataChanged(
                modelCatalogChanged: payload?.modelCatalogChanged != false || payload?.authChanged == true,
                agentID: payload?.agentId)
        case .preferencesChanged:
            return decode(PreferencesChangedPayload.self)?.keys
                .contains("ui.railShortcuts") == true ? .personalPinsChanged : nil
        case .configChanged:
            return .modelSelectionChanged
        case .sessionsChanged:
            return decode(NoxilChatSessionsChangedEvent.self).map(NoxilChatTransportEvent.sessionsChanged)
        case .sessionReaction:
            guard let event = decode(SessionReactionEvent.self),
                  let reaction = try? self.reactionEvent(event) else { return nil }
            return .sessionReaction(reaction)
        case .sessionObserver:
            return decode(SessionObserverDigest.self).map(NoxilChatTransportEvent.sessionObserver)
        case .seqGap:
            return .seqGap
        case .health:
            guard let payload = frame.payload else { return nil }
            let ok = (try? GatewayPayloadDecoding.decode(
                payload,
                as: NoxilGatewayHealthOK.self))?.ok ?? true
            return .health(ok: ok)
        case .chat:
            return decode(NoxilChatEventPayload.self).map(NoxilChatTransportEvent.chat)
        case .sessionMessage:
            return decode(NoxilSessionMessageEventPayload.self).map { .sessionMessage(self.canonicalized($0)) }
        // The Gateway mirrors the same tool payload under session.tool for attached viewers.
        case .agent, .sessionTool:
            return decode(NoxilAgentEventPayload.self).map(NoxilChatTransportEvent.agent)
        case .progressCardChanged:
            return decode(ProgressCardChangedEvent.self).map(NoxilChatTransportEvent.progressCardChanged)
        case .sessionPullRequestsChanged:
            return decode(NoxilSessionPullRequestsChangedEvent.self)
                .map(NoxilChatTransportEvent.sessionPullRequestsChanged)
        case .questionRequested:
            return decode(QuestionRecord.self).map(NoxilChatTransportEvent.questionRequested)
        case .questionResolved:
            return decode(NoxilQuestionResolvedEvent.self).map(NoxilChatTransportEvent.questionResolved)
        }
    }

    /// Live events carry durable transcript identity on their envelope. Preserve it on the row so history
    /// cannot replay the same message.
    private static func canonicalized(
        _ message: NoxilSessionMessageEventPayload) -> NoxilSessionMessageEventPayload
    {
        guard var canonicalMessage = message.message,
              canonicalMessage.transcriptMessageID?
                  .trimmingCharacters(in: .whitespacesAndNewlines).isEmpty != false,
                  let messageID = message.messageId?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !messageID.isEmpty
        else { return message }
        canonicalMessage.transcriptMessageID = messageID
        return NoxilSessionMessageEventPayload(
            sessionKey: message.sessionKey,
            agentId: message.agentId,
            message: canonicalMessage,
            messageId: message.messageId,
            messageSeq: message.messageSeq,
            hasActiveRun: message.hasActiveRun,
            activeRunIds: message.activeRunIds,
            activeRunIdsPresent: message.activeRunIdsPresent)
    }
}
