import Foundation
import NoxilKit
import Testing
@testable import NoxilChatUI

private final class HapticRecorder: @unchecked Sendable {
    private let lock = NSLock()
    private var recordedEvents: [NoxilChatHaptics.Event] = []

    var events: [NoxilChatHaptics.Event] {
        self.lock.lock()
        defer { self.lock.unlock() }
        return self.recordedEvents
    }

    func record(_ event: NoxilChatHaptics.Event) {
        self.lock.lock()
        defer { self.lock.unlock() }
        self.recordedEvents.append(event)
    }
}

private final class HapticsTestTransport: @unchecked Sendable, NoxilChatTransport {
    private let response: NoxilChatSendResponse
    // History rows are built per fetch so fixtures can stamp timestamps at
    // request time; every fetch in the send flow happens after the optimistic
    // user echo exists, which keeps fixture rows ordered after the user turn
    // regardless of how long the test was starved before sending.
    private let historyMessages: @Sendable () -> [AnyCodable]

    init(status: String, historyMessages: @escaping @Sendable () -> [AnyCodable] = { [] }) {
        self.response = NoxilChatSendResponse(runId: "run-1", status: status)
        self.historyMessages = historyMessages
    }

    func requestHistory(sessionKey: String) async throws -> NoxilChatHistoryPayload {
        NoxilChatHistoryPayload(
            sessionKey: sessionKey,
            sessionId: "session-1",
            messages: self.historyMessages(),
            thinkingLevel: "off")
    }

    func sendMessage(
        sessionKey _: String,
        message _: String,
        thinking _: String,
        idempotencyKey _: String,
        attachments _: [NoxilChatAttachmentPayload]) async throws -> NoxilChatSendResponse
    {
        self.response
    }

    func requestHealth(timeoutMs _: Int) async throws -> Bool {
        true
    }

    func events() -> AsyncStream<NoxilChatTransportEvent> {
        AsyncStream { $0.finish() }
    }
}

private func makeHapticsViewModel(
    status: String,
    historyMessages: @escaping @Sendable () -> [AnyCodable] = { [] }) async -> (
    NoxilChatViewModel,
    HapticRecorder)
{
    let transport = HapticsTestTransport(status: status, historyMessages: historyMessages)
    let recorder = HapticRecorder()
    let haptics = NoxilChatHaptics(performer: recorder.record)
    let viewModel = await MainActor.run {
        NoxilChatViewModel(sessionKey: "main", transport: transport, haptics: haptics)
    }
    return (viewModel, recorder)
}

private func sendHapticsTestMessage(_ viewModel: NoxilChatViewModel) async throws {
    let send = await MainActor.run {
        viewModel.input = "hello"
        return viewModel.send()
    }
    try await #require(send).value
}

struct ChatHapticsTests {
    @Test func `completion fires once for duplicate terminal events`() async throws {
        let (viewModel, recorder) = await makeHapticsViewModel(status: "started")
        try await sendHapticsTestMessage(viewModel)
        #expect(recorder.events == [.messageSent])

        let final = NoxilChatTransportEvent.chat(NoxilChatEventPayload(
            runId: "run-1",
            sessionKey: "main",
            state: "final",
            message: nil,
            errorMessage: nil))
        let refreshes = await MainActor.run {
            (viewModel.handleTransportEvent(final), viewModel.handleTransportEvent(final))
        }
        await refreshes.0?.value
        await refreshes.1?.value
        #expect(recorder.events == [.messageSent, .runCompleted])
    }

    @Test(arguments: ["error", "aborted"])
    func `durable assistant failure fires run failed`(stopReason: String) async throws {
        // The run-failed drain only fires for assistant rows timestamped at or
        // after the optimistic user echo. Stamp the durable failure when history
        // is fetched (always post-send) instead of at test start, where a >1s
        // scheduling stall before send() left the row permanently "older" than
        // the user turn and the wait timed out on loaded CI runners.
        let (viewModel, recorder) = await makeHapticsViewModel(status: "started") {
            [AnyCodable([
                "role": "assistant",
                "content": [],
                "timestamp": Date().timeIntervalSince1970 * 1000,
                "stopReason": stopReason,
                "errorMessage": "provider failed",
            ] as [String: Any])]
        }
        try await sendHapticsTestMessage(viewModel)
        #expect(recorder.events == [.messageSent, .runFailed])
    }
}
