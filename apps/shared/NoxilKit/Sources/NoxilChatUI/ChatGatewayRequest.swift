import Foundation
import NoxilKit
import NoxilProtocol

public struct NoxilChatGatewayRequest: Sendable, Equatable {
    public let method: String
    public let params: [String: AnyCodable]
    public let timeoutMs: Double

    public init(method: String, params: [String: AnyCodable] = [:], timeoutMs: Double) {
        self.method = method
        self.params = params
        self.timeoutMs = timeoutMs
    }
}

public enum NoxilChatSessionUnreadPatch: Sendable, Equatable {
    case markUnread
    case read
    case automaticRead(expectedMarkedUnreadAt: Double?)

    public static func routed(
        unread: Bool?,
        expectedMarkedUnreadAt: Double??,
        supportsReadContract: Bool) -> Self?
    {
        guard let unread else { return nil }
        guard !unread else { return .markUnread }
        guard supportsReadContract else { return .read }
        if let expectedMarkedUnreadAt {
            return .automaticRead(expectedMarkedUnreadAt: expectedMarkedUnreadAt)
        }
        return .read
    }
}

public enum NoxilChatSessionTargetPolicy: Sendable {
    case preserveBareKeys
    case scopeBareKeysToSelectedAgent
}

public struct NoxilChatSessionTarget: Sendable, Hashable {
    public let sessionKey: String
    public let agentID: String?

    public init(sessionKey: String, agentID: String?) {
        self.sessionKey = sessionKey
        self.agentID = agentID
    }

    public static func resolve(
        _ rawSessionKey: String,
        selectedAgentID: String?,
        overrideAgentID: String? = nil,
        policy: NoxilChatSessionTargetPolicy) -> Self
    {
        let sessionKey = rawSessionKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let selected = selectedAgentID?.trimmedNonEmpty?.lowercased()
        let override = overrideAgentID?.trimmedNonEmpty?.lowercased()

        if NoxilChatSessionKey.agentID(from: sessionKey) != nil {
            return Self(sessionKey: sessionKey, agentID: override)
        }
        let lowercasedKey = sessionKey.lowercased()
        if lowercasedKey.hasPrefix("agent:") || lowercasedKey == "unknown" {
            return Self(sessionKey: sessionKey, agentID: nil)
        }
        if lowercasedKey == "global" {
            return Self(sessionKey: sessionKey, agentID: override ?? selected)
        }

        switch policy {
        case .preserveBareKeys:
            return Self(sessionKey: sessionKey, agentID: override)
        case .scopeBareKeysToSelectedAgent:
            guard let agentID = override ?? selected else {
                return Self(sessionKey: sessionKey, agentID: nil)
            }
            return Self(sessionKey: "agent:\(agentID):\(sessionKey)", agentID: nil)
        }
    }
}

public enum NoxilChatGatewayRequests {
    private static let defaultTimeoutMs: Double = 15000
    private static let mutationTimeoutMs: Double = 15000
    private static let archiveMutationTimeoutMs: Double = 10 * 60 * 1000
    private static let shortTimeoutMs: Double = 10000
    private static let compactionTimeoutMs: Double = 0

    public static func agentsList(timeoutMs: Double = 15000) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(method: "agents.list", timeoutMs: timeoutMs)
    }

    public static func agentIdentity(agentID: String) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "agent.identity.get",
            params: ["agentId": AnyCodable(agentID.trimmingCharacters(in: .whitespacesAndNewlines))],
            timeoutMs: self.shortTimeoutMs)
    }

    public static func modelsList(agentID: String?, sessionKey: String? = nil) -> NoxilChatGatewayRequest {
        var params: [String: AnyCodable] = [:]
        self.add(agentID, to: &params, key: "agentId")
        self.add(sessionKey, to: &params, key: "sessionKey")
        if sessionKey != nil {
            params["view"] = AnyCodable("configured")
            params["includeDetails"] = AnyCodable(true)
        }
        return NoxilChatGatewayRequest(
            method: "models.list",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func composerSkillsStatus(agentID: String?) -> NoxilChatGatewayRequest {
        var params: [String: AnyCodable] = [:]
        self.add(agentID, to: &params, key: "agentId")
        return NoxilChatGatewayRequest(
            method: "skills.status",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func composerConfigGet() -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(method: "config.get", timeoutMs: self.defaultTimeoutMs)
    }

    public static func composerToolsEffective(
        sessionKey: String,
        agentID: String?) -> NoxilChatGatewayRequest
    {
        NoxilChatGatewayRequest(
            method: "tools.effective",
            params: self.sessionParams(sessionKey: sessionKey, agentID: agentID, key: "sessionKey"),
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func artifactDownload(
        sessionKey: String,
        agentID: String?,
        artifactId: String,
        previewWidth: Int? = nil) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID, key: "sessionKey")
        params["artifactId"] = AnyCodable(artifactId)
        if let previewWidth { params["previewWidth"] = AnyCodable(previewWidth) }
        return NoxilChatGatewayRequest(
            method: "artifacts.download",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func chatMetadata(
        sessionKey: String,
        fallbackAgentID: String?,
        includeSessionKey: Bool = false) -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [:]
        self.add(
            NoxilChatSessionKey.agentID(from: sessionKey) ?? fallbackAgentID,
            to: &params,
            key: "agentId")
        if includeSessionKey {
            self.add(sessionKey, to: &params, key: "sessionKey")
        }
        return NoxilChatGatewayRequest(
            method: "chat.metadata",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func questionList() -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(method: "question.list", timeoutMs: self.defaultTimeoutMs)
    }

    public static func questionGet(id: String) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "question.get",
            params: ["id": AnyCodable(id)],
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func resolveQuestion(
        id: String,
        answers: [String: [String]],
        secretStoreAllowedHosts: [String]? = nil) -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [
            "id": AnyCodable(id),
            "answers": AnyCodable(["answers": answers]),
        ]
        params["secretStoreAllowedHosts"] = secretStoreAllowedHosts.map(AnyCodable.init)
        return NoxilChatGatewayRequest(
            method: "question.resolve",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func cancelQuestion(id: String) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "question.resolve",
            params: [
                "id": AnyCodable(id),
                "cancel": AnyCodable(true),
            ],
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func sessionsList(
        limit: Int?,
        search: String?,
        archived: Bool,
        agentID: String? = nil,
        includeGlobal: Bool = true,
        includeUnknown: Bool = false,
        activeMinutes: Int? = nil,
        spawnedBy: String? = nil,
        offset: Int? = nil,
        configuredAgentsOnly: Bool? = nil,
        timeoutMs: Double = 15000) -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [
            "includeGlobal": AnyCodable(includeGlobal),
            "includeUnknown": AnyCodable(includeUnknown),
        ]
        self.add(agentID, to: &params, key: "agentId")
        params["limit"] = limit.map(AnyCodable.init)
        params["activeMinutes"] = activeMinutes.map(AnyCodable.init)
        self.add(spawnedBy, to: &params, key: "spawnedBy")
        params["offset"] = offset.map(AnyCodable.init)
        params["configuredAgentsOnly"] = configuredAgentsOnly.map(AnyCodable.init)
        self.add(search, to: &params, key: "search")
        if archived {
            params["archived"] = AnyCodable(true)
        }
        return NoxilChatGatewayRequest(
            method: "sessions.list",
            params: params,
            timeoutMs: timeoutMs)
    }

    public static func sessionGroupsList() -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "sessions.groups.list",
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func sessionGroupsPut(names: [String]) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "sessions.groups.put",
            params: ["names": AnyCodable(names)],
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func sessionGroupsRename(
        name: String,
        to: String) -> NoxilChatGatewayRequest
    {
        NoxilChatGatewayRequest(
            method: "sessions.groups.rename",
            params: [
                "name": AnyCodable(name),
                "to": AnyCodable(to),
            ],
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func sessionGroupsDelete(name: String) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "sessions.groups.delete",
            params: ["name": AnyCodable(name)],
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func createSession(
        key: String,
        agentID: String?,
        label: String?,
        parentSessionKey: String?,
        worktree: Bool?,
        worktreeBaseRef: String? = nil,
        category: String? = nil,
        cwd: String? = nil) -> NoxilChatGatewayRequest
    {
        var params = ["key": AnyCodable(key)]
        self.add(cwd, to: &params, key: "cwd")
        self.add(category, to: &params, key: "category")
        self.add(agentID, to: &params, key: "agentId")
        self.add(label, to: &params, key: "label", trim: false)
        self.add(parentSessionKey, to: &params, key: "parentSessionKey", trim: false)
        params["worktree"] = worktree.map(AnyCodable.init)
        self.add(worktreeBaseRef, to: &params, key: "worktreeBaseRef")
        return NoxilChatGatewayRequest(
            method: "sessions.create",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func abortRun(
        sessionKey: String,
        agentID: String?,
        runID: String,
        requestTimeoutMs: Int = 10000) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID, key: "sessionKey")
        params["runId"] = AnyCodable(runID)
        return NoxilChatGatewayRequest(
            method: "chat.abort",
            params: params,
            timeoutMs: Double(requestTimeoutMs))
    }

    public static func patchSessionSettings(
        sessionKey: String,
        agentID: String?,
        patch: NoxilChatSessionSettingsPatch,
        supportsSessionSettingsContract: Bool,
        supportsSessionSettingsCAS: Bool) throws -> NoxilChatGatewayRequest
    {
        guard !patch.requiresSessionSettingsContract || supportsSessionSettingsContract,
              !patch.requiresSessionSettingsCAS || supportsSessionSettingsCAS
        else { throw NoxilChatTransportSendError.notDispatched }
        return self.patchSessionSettings(
            sessionKey: sessionKey,
            agentID: agentID,
            expectedSessionID: patch.expectedSessionID,
            expectedPermissionMode: patch.expectedPermissionMode,
            expectedToolOverrides: patch.expectedToolOverrides,
            model: patch.model,
            thinkingLevel: patch.thinkingLevel,
            fastMode: patch.fastMode,
            verboseLevel: patch.verboseLevel,
            permissionMode: patch.permissionMode,
            toolOverrides: patch.toolOverrides,
            supportsSessionSettingsContract: supportsSessionSettingsContract,
            supportsSessionSettingsCAS: supportsSessionSettingsCAS)
    }

    public static func patchSessionSettings(
        sessionKey: String,
        agentID: String?,
        expectedSessionID: String? = nil,
        expectedPermissionMode: NoxilChatPermissionMode?? = nil,
        expectedToolOverrides: NoxilChatSessionToolOverrides?? = nil,
        model: String?? = nil,
        thinkingLevel: String?? = nil,
        fastMode: NoxilChatFastMode?? = nil,
        verboseLevel: String?? = nil,
        permissionMode: NoxilChatPermissionMode?? = nil,
        toolOverrides: NoxilChatSessionToolOverrides?? = nil,
        supportsSessionSettingsContract: Bool = false,
        supportsSessionSettingsCAS: Bool = false) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID)
        params["model"] = self.patchValue(model)
        params["thinkingLevel"] = self.patchValue(thinkingLevel)
        params["fastMode"] = self.patchValue(fastMode, encode: self.fastModeValue)
        params["verboseLevel"] = self.patchValue(verboseLevel)
        if supportsSessionSettingsContract {
            self.add(expectedSessionID, to: &params, key: "expectedSessionId")
            params["permissionMode"] = self.patchValue(permissionMode) { AnyCodable($0.rawValue) }
            params["toolOverrides"] = self.patchValue(toolOverrides, encode: self.toolOverridesValue)
        }
        if supportsSessionSettingsCAS {
            params["expectedToolOverrides"] = self.patchValue(expectedToolOverrides, encode: self.toolOverridesValue)
            params["expectedPermissionMode"] = self.patchValue(expectedPermissionMode) { AnyCodable($0.rawValue) }
        }
        return NoxilChatGatewayRequest(
            method: "sessions.patch",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    private static func fastModeValue(_ mode: NoxilChatFastMode) -> AnyCodable {
        switch mode {
        case .off: AnyCodable(false)
        case .on: AnyCodable(true)
        case .automatic: AnyCodable("auto")
        case .ultrafast: AnyCodable("ultrafast")
        }
    }

    private static func toolOverridesValue(_ overrides: NoxilChatSessionToolOverrides) -> AnyCodable {
        var value: [String: AnyCodable] = [:]
        if let webSearch = overrides.webSearch {
            value["webSearch"] = AnyCodable(webSearch)
        }
        if !overrides.skills.isEmpty {
            value["skills"] = AnyCodable(overrides.skills.mapValues(AnyCodable.init))
        }
        if !overrides.mcpServers.isEmpty {
            value["mcpServers"] = AnyCodable(overrides.mcpServers.mapValues(AnyCodable.init))
        }
        if !overrides.mcpToolsDeny.isEmpty {
            value["mcpToolsDeny"] = AnyCodable(overrides.mcpToolsDeny.mapValues { AnyCodable($0) })
        }
        return AnyCodable(value)
    }

    public static func patchSession(
        sessionKey: String,
        agentID: String?,
        expectedSessionID: String? = nil,
        label: String??,
        category: String??,
        color: String?? = nil,
        pinned: Bool?,
        archived: Bool?,
        snoozedUntil: NoxilChatSnoozePatch? = nil,
        unreadPatch: NoxilChatSessionUnreadPatch?) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID)
        self.add(expectedSessionID, to: &params, key: "expectedSessionId")
        params["label"] = self.patchValue(label)
        params["category"] = self.patchValue(category)
        params["color"] = self.patchValue(color)
        params["pinned"] = pinned.map(AnyCodable.init)
        params["archived"] = archived.map(AnyCodable.init)
        if let snoozedUntil {
            switch snoozedUntil {
            case let .until(wakeAt):
                params["snoozedUntil"] = AnyCodable(Int(wakeAt.timeIntervalSince1970 * 1000))
            case .wake:
                params["snoozedUntil"] = AnyCodable(NSNull())
            }
        }
        switch unreadPatch {
        case .markUnread:
            params["unread"] = AnyCodable(true)
        case .read:
            params["unread"] = AnyCodable(false)
        case let .automaticRead(expectedMarkedUnreadAt):
            params["unread"] = AnyCodable(false)
            params["expectedMarkedUnreadAt"] = expectedMarkedUnreadAt.map(AnyCodable.init) ?? AnyCodable(NSNull())
        case nil:
            break
        }
        return NoxilChatGatewayRequest(
            method: "sessions.patch",
            params: params,
            timeoutMs: archived == true ? self.archiveMutationTimeoutMs : self.mutationTimeoutMs)
    }

    public static func deleteSession(
        sessionKey: String,
        agentID: String?) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID)
        params["deleteTranscript"] = AnyCodable(true)
        return NoxilChatGatewayRequest(
            method: "sessions.delete",
            params: params,
            timeoutMs: self.archiveMutationTimeoutMs)
    }

    public static func forkSession(
        parentSessionKey: String,
        agentID: String?,
        fromLastCompleted: Bool = false) -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [
            "parentSessionKey": AnyCodable(parentSessionKey),
            "fork": AnyCodable(true),
        ]
        if fromLastCompleted {
            params["forkFrom"] = AnyCodable("last-completed")
        }
        self.add(agentID, to: &params, key: "agentId")
        return NoxilChatGatewayRequest(
            method: "sessions.create",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func rewindSession(
        sessionKey: String,
        agentID: String?,
        entryId: String) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(
            sessionKey: sessionKey,
            agentID: agentID,
            key: "sessionKey")
        self.add(entryId, to: &params, key: "entryId")
        return NoxilChatGatewayRequest(
            method: "sessions.rewind",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func forkAtMessage(
        sessionKey: String,
        agentID: String?,
        entryId: String) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(
            sessionKey: sessionKey,
            agentID: agentID,
            key: "sessionKey")
        self.add(entryId, to: &params, key: "entryId")
        return NoxilChatGatewayRequest(
            method: "sessions.fork",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func listSessionBranches(
        sessionKey: String,
        agentID: String?) -> NoxilChatGatewayRequest
    {
        let params = self.sessionParams(
            sessionKey: sessionKey,
            agentID: agentID,
            key: "sessionKey")
        return NoxilChatGatewayRequest(
            method: "sessions.branches.list",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func switchSessionBranch(
        sessionKey: String,
        agentID: String?,
        leafEntryId: String) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(
            sessionKey: sessionKey,
            agentID: agentID,
            key: "sessionKey")
        self.add(leafEntryId, to: &params, key: "leafEntryId")
        return NoxilChatGatewayRequest(
            method: "sessions.branches.switch",
            params: params,
            timeoutMs: self.mutationTimeoutMs)
    }

    public static func subscribeSessions(timeoutMs: Double = 10000) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "sessions.subscribe",
            timeoutMs: timeoutMs)
    }

    public static func setSessionObserverVisibility(
        _ visible: Bool,
        timeoutMs: Double = 10000) -> NoxilChatGatewayRequest
    {
        NoxilChatGatewayRequest(
            method: "sessions.observer.visibility",
            params: ["visible": AnyCodable(visible)],
            timeoutMs: timeoutMs)
    }

    public static func subscribeSessionMessages(
        sessionKey: String,
        agentID: String?) -> NoxilChatGatewayRequest
    {
        NoxilChatGatewayRequest(
            method: "sessions.messages.subscribe",
            params: self.sessionParams(sessionKey: sessionKey, agentID: agentID),
            timeoutMs: self.shortTimeoutMs)
    }

    public static func resetSession(
        sessionKey: String,
        agentID: String?) -> NoxilChatGatewayRequest
    {
        NoxilChatGatewayRequest(
            method: "sessions.reset",
            params: self.sessionParams(sessionKey: sessionKey, agentID: agentID),
            timeoutMs: self.shortTimeoutMs)
    }

    public static func compactSession(
        sessionKey: String,
        agentID: String?,
        maxLines: Int? = nil) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID)
        params["maxLines"] = maxLines.map(AnyCodable.init)
        return NoxilChatGatewayRequest(
            method: "sessions.compact",
            params: params,
            timeoutMs: self.compactionTimeoutMs)
    }

    public static func sessionPreview(sessionKey: String) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "sessions.preview",
            params: ["keys": AnyCodable([sessionKey]), "limit": AnyCodable(6), "maxChars": AnyCodable(1200)],
            timeoutMs: 4000)
    }

    public static func history(
        sessionKey: String,
        agentID: String?,
        limit: Int? = nil,
        maxChars: Int? = nil,
        inputRunIDs: [String]? = nil,
        cursor: String? = nil,
        maxBytes: Int? = nil,
        timeoutMs: Int? = nil) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID, key: "sessionKey")
        params["limit"] = limit.map(AnyCodable.init)
        params["maxChars"] = maxChars.map(AnyCodable.init)
        params["cursor"] = cursor.map(AnyCodable.init)
        params["maxBytes"] = maxBytes.map(AnyCodable.init)
        if let inputRunIDs, !inputRunIDs.isEmpty {
            params["inputRunIds"] = AnyCodable(inputRunIDs)
        }
        return NoxilChatGatewayRequest(
            method: "chat.history",
            params: params,
            timeoutMs: timeoutMs.map(Double.init) ?? self.defaultTimeoutMs)
    }

    public static func reactionsList(sessionKey: String, agentID: String?) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "session.reactions.list",
            params: self.sessionParams(sessionKey: sessionKey, agentID: agentID, key: "sessionKey"),
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func reactionsSet(
        sessionKey: String,
        agentID: String?,
        messageID: String,
        emoji: String,
        remove: Bool) -> NoxilChatGatewayRequest
    {
        var params = self.sessionParams(sessionKey: sessionKey, agentID: agentID, key: "sessionKey")
        params["messageId"] = AnyCodable(messageID)
        params["emoji"] = AnyCodable(emoji)
        params["remove"] = AnyCodable(remove)
        return NoxilChatGatewayRequest(
            method: "session.reactions.set",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    /// Replaces the set of sessions whose PRs this connection watches (src/gateway/server-methods/control-ui.ts).
    public static func sessionPullRequestsSubscribe(sessionKeys: [String]) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "controlUi.sessionPullRequests.subscribe",
            params: ["sessionKeys": AnyCodable(sessionKeys)],
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func progressCardGet(sessionKey: String, agentID: String?) -> NoxilChatGatewayRequest {
        self.progressCardRequest("progressCard.get", sessionKey: sessionKey, agentID: agentID)
    }

    /// A put without a card clears the saved one for every viewer; the revision keeps it off a newer card.
    public static func progressCardClear(
        sessionKey: String,
        agentID: String?,
        expectedRevision: Int) -> NoxilChatGatewayRequest
    {
        self.progressCardRequest(
            "progressCard.put",
            sessionKey: sessionKey,
            agentID: agentID,
            extra: ["expectedRevision": AnyCodable(expectedRevision)])
    }

    public static func progressCardRefresh(
        sessionKey: String,
        agentID: String?,
        idempotencyKey: String) -> NoxilChatGatewayRequest
    {
        self.progressCardRequest(
            "progressCard.refresh",
            sessionKey: sessionKey,
            agentID: agentID,
            extra: ["idempotencyKey": AnyCodable(idempotencyKey)])
    }

    private static func progressCardRequest(
        _ method: String,
        sessionKey: String,
        agentID: String?,
        extra: [String: AnyCodable] = [:]) -> NoxilChatGatewayRequest
    {
        let target = NoxilChatSessionTarget.resolve(
            sessionKey,
            selectedAgentID: nil,
            overrideAgentID: agentID,
            policy: .scopeBareKeysToSelectedAgent)
        var params = extra
        params["sessionKey"] = AnyCodable(target.sessionKey)
        // Released gateways reject extra fields; qualified keys already carry their owner.
        if target.agentID != NoxilChatSessionKey.agentID(from: target.sessionKey)?.lowercased() {
            self.add(target.agentID, to: &params, key: "agentId")
        }
        return NoxilChatGatewayRequest(
            method: method,
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func commandsList(
        sessionKey: String?,
        fallbackAgentID: String?) -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [
            "scope": AnyCodable("text"),
            "includeArgs": AnyCodable(true),
        ]
        self.add(
            sessionKey.flatMap(NoxilChatSessionKey.agentID) ?? fallbackAgentID,
            to: &params,
            key: "agentId")
        return NoxilChatGatewayRequest(
            method: "commands.list",
            params: params,
            timeoutMs: self.defaultTimeoutMs)
    }

    public static func sendMessage(
        sessionKey: String,
        agentID: String?,
        expectedSessionRoutingContract: String?,
        expectedSessionSettings: NoxilChatSessionSettingsExpectation? = nil,
        supportsSessionSettingsCAS: Bool = false,
        queueMode: NoxilChatQueueMode? = nil,
        message: String,
        thinking: String?,
        idempotencyKey: String,
        attachments: [NoxilChatAttachmentPayload],
        runTimeoutMs: Int? = nil,
        requestTimeoutMs: Int? = nil) -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [
            "sessionKey": AnyCodable(sessionKey),
            "message": AnyCodable(message),
            "idempotencyKey": AnyCodable(idempotencyKey),
        ]
        self.add(agentID, to: &params, key: "agentId")
        self.add(
            expectedSessionRoutingContract,
            to: &params,
            key: "expectedSessionRoutingContract")
        self.add(thinking, to: &params, key: "thinking")
        self.add(queueMode?.rawValue, to: &params, key: "queueMode")
        if supportsSessionSettingsCAS, let expectedSessionSettings {
            params["expectedPermissionMode"] = expectedSessionSettings.permissionMode
                .map { AnyCodable($0.rawValue) } ?? AnyCodable(NSNull())
            params["expectedToolOverrides"] = expectedSessionSettings.toolOverrides
                .map(self.toolOverridesValue) ?? AnyCodable(NSNull())
        }
        params["timeoutMs"] = runTimeoutMs.map(AnyCodable.init)
        if !attachments.isEmpty {
            let encoded = attachments.map { attachment in
                [
                    "type": attachment.type,
                    "mimeType": attachment.mimeType,
                    "fileName": attachment.fileName,
                    "content": attachment.content,
                ]
            }
            params["attachments"] = AnyCodable(encoded)
        }
        return NoxilChatGatewayRequest(
            method: "chat.send",
            params: params,
            timeoutMs: Double(requestTimeoutMs ?? self.sendTimeoutMs(attachments)))
    }

    private static func sendTimeoutMs(_ attachments: [NoxilChatAttachmentPayload]) -> Int {
        // Admission includes audio transcription; zero waits until the
        // captured connection closes, the caller cancels, or the ACK arrives.
        if attachments.contains(where: { $0.mimeType.lowercased().hasPrefix("audio/") }) { return 0 }
        // URLSession completes a WebSocket send once the frame is buffered, so the
        // deadline also covers the upload: allow 32 bytes/ms (256 kbit/s) for it.
        return 30000 + attachments.reduce(0) { $0 + $1.content.utf8.count } / 32
    }

    public static func agentWait(
        runID: String,
        timeoutMs: Int,
        requestGraceMs: Int = 5000) -> NoxilChatGatewayRequest
    {
        NoxilChatGatewayRequest(
            method: "agent.wait",
            params: [
                "runId": AnyCodable(runID),
                "timeoutMs": AnyCodable(timeoutMs),
            ],
            timeoutMs: Double(timeoutMs + requestGraceMs))
    }

    public static func health(timeoutMs: Int) -> NoxilChatGatewayRequest {
        NoxilChatGatewayRequest(
            method: "health",
            timeoutMs: Double(max(1, timeoutMs)))
    }

    private static func sessionParams(
        sessionKey: String,
        agentID: String?,
        key: String = "key") -> [String: AnyCodable]
    {
        var params = [key: AnyCodable(sessionKey)]
        self.add(agentID, to: &params, key: "agentId")
        return params
    }

    private static func patchValue<Value>(
        _ update: Value??,
        encode: (Value) -> AnyCodable = { AnyCodable($0) }) -> AnyCodable?
    {
        update.map { $0.map(encode) ?? AnyCodable(NSNull()) }
    }

    private static func add(
        _ value: String?,
        to params: inout [String: AnyCodable],
        key: String,
        trim: Bool = true)
    {
        let value = trim ? ChatPayloadDecoding.trimmedNonEmptyString(value) : value
        if let value {
            params[key] = AnyCodable(value)
        }
    }
}

extension GatewayNodeSession {
    public func request(
        _ request: NoxilChatGatewayRequest,
        ifCurrentRoute expectedRoute: GatewayNodeSessionRoute? = nil,
        distinguishPreDispatchRouteChange: Bool = false) async throws -> Data
    {
        try await self.request(
            method: request.method,
            params: request.params,
            timeoutMs: request.timeoutMs,
            ifCurrentRoute: expectedRoute,
            distinguishPreDispatchRouteChange: distinguishPreDispatchRouteChange)
    }
}
