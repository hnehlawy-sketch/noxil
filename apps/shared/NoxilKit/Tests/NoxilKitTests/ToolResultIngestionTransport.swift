@testable import NoxilChatUI

struct ToolResultIngestionTransport: NoxilChatTransport {
    func requestHistory(sessionKey: String) async throws -> NoxilChatHistoryPayload {
        .init(sessionKey: sessionKey, sessionId: nil, messages: [], thinkingLevel: nil)
    }

    func sendMessage(
        sessionKey: String,
        message: String,
        thinking: String,
        idempotencyKey: String,
        attachments: [NoxilChatAttachmentPayload]) async throws -> NoxilChatSendResponse
    {
        .init(runId: idempotencyKey, status: "started")
    }

    func requestHealth(timeoutMs: Int) async throws -> Bool {
        true
    }

    func events() -> AsyncStream<NoxilChatTransportEvent> {
        AsyncStream { $0.finish() }
    }
}
