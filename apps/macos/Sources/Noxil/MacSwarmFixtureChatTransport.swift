#if DEBUG
import Foundation
import NoxilChatUI
import NoxilProtocol

struct MacSwarmFixtureChatTransport: NoxilChatTransport {
    let sessionKey = "agent:main:swarm-fixture"

    func requestHistory(sessionKey: String) async throws -> NoxilChatHistoryPayload {
        NoxilChatHistoryPayload(
            sessionKey: sessionKey,
            sessionId: "mac-swarm-fixture",
            messages: [
                AnyCodable([
                    "role": "assistant",
                    "content": [["type": "text", "text": "Coordinating five independent research threads."]],
                    "timestamp": 1,
                ]),
            ],
            thinkingLevel: "medium")
    }

    func listModels(agentID _: String?) async throws -> [NoxilChatModelChoice] {
        [NoxilChatModelChoice(
            modelID: "gpt-6-astra",
            name: "GPT-6 Astra",
            provider: "openai",
            contextWindow: 400_000)]
    }

    func isSwarmEnabled(sessionKey _: String) async throws -> Bool {
        true
    }

    func sendMessage(
        sessionKey _: String,
        message _: String,
        thinking _: String,
        idempotencyKey: String,
        attachments _: [NoxilChatAttachmentPayload]) async throws -> NoxilChatSendResponse
    {
        try JSONDecoder().decode(
            NoxilChatSendResponse.self,
            from: Data("{\"runId\":\"\(idempotencyKey)\",\"status\":\"ok\"}".utf8))
    }

    func listSessions(
        limit _: Int?,
        search _: String?,
        archived _: Bool) async throws -> NoxilChatSessionsListResponse
    {
        NoxilChatSessionsListResponse(
            ts: 1,
            path: nil,
            count: 1,
            defaults: NoxilChatSessionsDefaults(
                modelProvider: "openai",
                model: "gpt-6-astra",
                contextTokens: 400_000,
                mainSessionKey: self.sessionKey),
            sessions: [self.session(
                key: self.sessionKey,
                label: "Swarm research",
                status: "running",
                groupID: nil)])
    }

    func listChildSessions(parentKey: String) async throws -> NoxilChatChildSessionsResult {
        let groupID = "swarm:\(parentKey):research"
        return NoxilChatChildSessionsResult(rows: [
            self.session(
                key: "polling",
                label: "National polling",
                status: "done",
                groupID: groupID,
                parentKey: parentKey),
            self.session(
                key: "work",
                label: "Work and labor",
                status: "running",
                groupID: groupID,
                parentKey: parentKey),
            self.session(key: "health", label: "Health", status: "running", groupID: groupID, parentKey: parentKey),
            self.session(
                key: "trust",
                label: "Governance and trust",
                status: nil,
                groupID: groupID,
                parentKey: parentKey,
                queued: true),
            self.session(
                key: "media",
                label: "Media signals",
                status: "failed",
                groupID: groupID,
                parentKey: parentKey),
        ], isComplete: true)
    }

    func requestHealth(timeoutMs _: Int) async throws -> Bool {
        true
    }

    func events() -> AsyncStream<NoxilChatTransportEvent> {
        AsyncStream { continuation in continuation.finish() }
    }

    func setActiveSessionKey(_: String) async throws {}

    private func session(
        key: String,
        label: String,
        status: String?,
        groupID: String?,
        parentKey: String? = nil,
        queued: Bool = false) -> NoxilChatSessionEntry
    {
        NoxilChatSessionEntry(
            key: key,
            kind: "direct",
            displayName: label,
            updatedAt: 1,
            modelProvider: "openai",
            model: "gpt-6-astra",
            contextTokens: 400_000,
            parentSessionKey: parentKey,
            spawnedBy: parentKey,
            status: status,
            hasActiveRun: status == "running",
            subagentRunState: queued ? "active" : nil,
            swarmGroupId: groupID,
            swarmPhase: groupID == nil ? nil : "Research",
            swarmPhaseRank: groupID == nil ? nil : 0,
            swarmLog: groupID == nil ? nil : "Comparing labor, education, health, trust, and media signals.")
    }
}
#endif
