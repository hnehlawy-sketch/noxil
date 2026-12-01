import Foundation
import NoxilChatUI
import NoxilProtocol

enum AppleReviewDemoMode {
    static let setupCode = "APPLE-REVIEW-DEMO"
    static let gatewayName = "Apple Review Demo Gateway"
    static let gatewayAddress = "Local demo mode"
    static let gatewayID = "apple-review-demo"

    static func isSetupCode(_ value: String) -> Bool {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
            .localizedCaseInsensitiveCompare(self.setupCode) == .orderedSame
    }
}

struct LocalChatFixture {
    let sessionKey: String
    let defaultAgentID: String
    let sessionIDPrefix: String
    let displayName: String
    let subject: String
    let modelProvider: String
    let modelID: String
    let modelName: String
    let modelSelectionTarget: String
    let additionalModels: [NoxilChatModelChoice]
    let responsePrefix: String
    let seedMessages: [String]
    let agents: [AgentSummary]

    static let appleReviewDemo = LocalChatFixture(
        sessionKey: "main",
        defaultAgentID: "main",
        sessionIDPrefix: "apple-review-demo",
        displayName: "Apple Review Demo",
        subject: "Gateway review flow",
        modelProvider: "demo",
        modelID: "local-demo",
        modelName: "Apple Review Demo",
        modelSelectionTarget: "session",
        additionalModels: [],
        responsePrefix: "Demo mode is active.",
        seedMessages: [
            """
            Apple Review demo mode is active. This local chat transport lets reviewers inspect the iOS app \
            without a private Gateway.
            """,
        ],
        agents: [
            AgentSummary(
                id: "main",
                name: "Main",
                identity: ["emoji": AnyCodable("OC")],
                workspace: "Apple Review Demo",
                workspacegit: false,
                model: ["provider": AnyCodable("demo"), "model": AnyCodable("local-demo")],
                agentruntime: ["kind": AnyCodable("local")],
                thinkinglevels: nil,
                thinkingoptions: ["auto", "low", "medium"],
                thinkingdefault: "auto"),
        ])

    static let appScreenshots = LocalChatFixture(
        sessionKey: "main",
        defaultAgentID: "main",
        sessionIDPrefix: "screenshot-fixture",
        displayName: "Molty",
        subject: "Mobile command center",
        modelProvider: "openai",
        modelID: "gpt-5.6-sol",
        modelName: "GPT-5.6",
        modelSelectionTarget: "global",
        additionalModels: [
            NoxilChatModelChoice(
                modelID: "claude-opus-4-1",
                name: "Claude Opus 4.1",
                provider: "anthropic",
                contextWindow: 200_000),
        ],
        responsePrefix: "Noxil is connected to your gateway.",
        seedMessages: ProcessInfo.processInfo.arguments.contains("--noxil-empty-chat-fixture")
            ? []
            : [
                "Ready when you are. I can check a project, coordinate an agent, or prepare the next step.",
                """
                A small release workflow:

                ```mermaid
                flowchart TD
                  Draft --> Review
                  Review --> Ship
                ```
                """,
            ],
        agents: [
            AgentSummary(
                id: "main",
                name: "Molty",
                identity: ["emoji": AnyCodable("M")],
                workspace: "Noxil",
                workspacegit: false,
                model: ["provider": AnyCodable("openai"), "model": AnyCodable("gpt-5.6-sol")],
                agentruntime: ["kind": AnyCodable("gateway")],
                thinkinglevels: nil,
                thinkingoptions: ["auto", "low", "medium", "high"],
                thinkingdefault: "auto"),
            AgentSummary(
                id: "research",
                name: "Research",
                identity: ["emoji": AnyCodable("RS")],
                workspace: "Noxil",
                workspacegit: false,
                model: ["provider": AnyCodable("openai"), "model": AnyCodable("gpt-5.6-sol")],
                agentruntime: ["kind": AnyCodable("gateway")],
                thinkinglevels: nil,
                thinkingoptions: ["auto", "low", "medium", "high"],
                thinkingdefault: "medium"),
            AgentSummary(
                id: "automation",
                name: "Automation",
                identity: ["emoji": AnyCodable("AU")],
                workspace: "Noxil",
                workspacegit: false,
                model: ["provider": AnyCodable("openai"), "model": AnyCodable("gpt-5.6-sol")],
                agentruntime: ["kind": AnyCodable("gateway")],
                thinkinglevels: nil,
                thinkingoptions: ["auto", "low", "medium", "high"],
                thinkingdefault: "auto"),
        ])
}

struct LocalFixtureChatTransport: NoxilChatGoalTransport, NoxilChildStopTransport, ChatPRReaderTransport {
    func prepareChildStop(_ target: NoxilChildStopTarget) async -> NoxilChildStopAction? {
        guard ActivityPillsFixture.isEnabled, ActivityPillsFixture.child(forKey: target.key) != nil else { return nil }
        return NoxilChildStopAction(target: target) { try await self.store.stopChild(target) }
    }

    func pullRequestOverview(url: String, sessionKey _: String) async throws -> Data? {
        #if DEBUG
        let args = ProcessInfo.processInfo.arguments
        guard ActivityPillsFixture.isEnabled, let i = args.firstIndex(of: "--pr-reader-fixtures"), i + 1 < args.count,
              let docs = try JSONSerialization.jsonObject(with: Data(args[i + 1].utf8)) as? [[String: Any]],
              let doc = docs.first(where: { $0["url"] as? String == url }) else { return nil }
        return try JSONSerialization.data(withJSONObject: doc)
        #else
        return nil
        #endif
    }

    func goalControls() async -> (update: Bool, clear: Bool) {
        (true, true)
    }

    func mutateGoal(_ mutation: NoxilChatGoalMutation) async throws -> Data {
        if ActivityPillsFixture.failsReads { throw NoxilChatTransportSendError.notDispatched }
        return try await self.store.mutateGoal(mutation)
    }

    private let fixture: LocalChatFixture
    private let store: LocalFixtureChatStore
    private let reactionsRouteID = UUID()

    init(fixture: LocalChatFixture) {
        self.fixture = fixture
        self.store = LocalFixtureChatStore(fixture: fixture)
    }

    func createSession(
        key: String,
        label _: String?,
        parentSessionKey _: String?,
        worktree _: Bool?) async throws -> NoxilChatCreateSessionResponse
    {
        await self.store.createSession(key: key)
    }

    func createSession(
        key: String,
        label _: String?,
        agentID: String?,
        parentSessionKey _: String?,
        worktree: Bool?,
        worktreeBaseRef: String?) async throws -> NoxilChatCreateSessionResponse
    {
        let normalizedAgentID = agentID?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        let requestedAgentID = normalizedAgentID?.isEmpty == false
            ? normalizedAgentID
            : self.fixture.defaultAgentID
        guard self.fixture.agents.contains(where: { $0.id.lowercased() == requestedAgentID }) else {
            throw Self.newSessionOptionsError("The selected fixture agent is unavailable.")
        }
        // Fixtures advertise no Git workspaces. Reject advanced inputs instead
        // of reporting a session that ignored the selected worktree contract.
        guard worktree != true, worktreeBaseRef == nil else {
            throw Self.newSessionOptionsError("Worktree sessions are unavailable in local fixture mode.")
        }
        return await self.store.createSession(key: key)
    }

    func requestHistory(sessionKey: String) async throws -> NoxilChatHistoryPayload {
        if ActivityPillsFixture.nativeChildChat, ActivityPillsFixture.child(forKey: sessionKey) != nil {
            let state = await self.store.childSnapshot(sessionKey)
            if let child = try await ActivityPillsFixture.history(
                sessionKey: sessionKey,
                stopped: state.stopped,
                liveText: state.liveText) { return child }
        } else if let child = try await ActivityPillsFixture.history(sessionKey: sessionKey) { return child }
        return try await self.store.history(sessionKey: sessionKey)
    }

    func watchSessionPullRequests(sessionKeys: [String]) async throws -> Bool? {
        guard ActivityPillsFixture.isEnabled, !ActivityPillsFixture.goalOnly,
              let key = sessionKeys.first, ActivityPillsFixture.child(forKey: key) == nil else { return nil }
        let store = self.store
        Task {
            // After the view model records the watch, as a Gateway's first push would arrive.
            try? await Task.sleep(for: .milliseconds(300))
            await store.publish(.sessionPullRequestsChanged(NoxilSessionPullRequestsChangedEvent(
                sessions: [key: ScreenshotFixtureMode.chatInfoEnabled
                    ? .init(pullRequests: Array(ActivityPillsFixture.pullRequests().pullRequests.prefix(1)))
                    : ActivityPillsFixture.pullRequests()])))
        }
        return true
    }

    func gatewayAdvertisesMethod(_ method: String) async -> Bool? {
        guard ScreenshotFixtureMode.progressCardEnabled || ActivityPillsFixture.isEnabled,
              ["progressCard.get", "progressCard.refresh"].contains(method)
        else { return nil }
        return true
    }

    func fetchProgressCard(sessionKey: String, agentID _: String?) async throws -> ProgressCard? {
        if let card = ActivityPillsFixture.progressCard(sessionKey: sessionKey) { return card }
        guard ScreenshotFixtureMode.progressCardEnabled || ScreenshotFixtureMode.progressBarEnabled else { return nil }
        return ProgressCard(
            sessionkey: sessionKey,
            revision: 1,
            updatedat: 0,
            markdown: ScreenshotFixtureMode.progressCardEnabled ? nil : """
            <progress aria-label="Sample tasks · 3/5" value="3" max="5"></progress>

            Now: reading the sample diff.
            """,
            steps: ScreenshotFixtureMode.progressCardEnabled ? [
                ProgressCardStep(step: "Collect the sample data", status: .completed),
                ProgressCardStep(step: "Draft the summary", status: .inProgress),
                ProgressCardStep(step: "Share the result", status: .pending),
            ] : [])
    }

    func acquireReactionsRouteLease() async -> NoxilChatReactionsRouteLease? {
        guard ScreenshotFixtureMode.reactionsEnabled else { return nil }
        let store = self.store
        return NoxilChatReactionsRouteLease(
            routeID: self.reactionsRouteID,
            access: NoxilChatReactionAccess(
                role: "operator",
                scopes: ["operator.admin"],
                sessionCap: "write",
                methods: ["session.reactions.list", "session.reactions.set"],
                userID: "fixture-you"),
            isCurrent: { true },
            list: { sessionKey, _ in
                await store.listReactions(sessionKey: sessionKey)
            },
            set: { sessionKey, agentID, messageID, emoji, remove in
                try await store.setReaction(
                    sessionKey: sessionKey,
                    agentID: agentID,
                    messageID: messageID,
                    emoji: emoji,
                    remove: remove)
            })
    }

    func acquireModelSignInContext(agentID: String?) async -> NoxilChatModelSignInContext? {
        guard self.fixture.sessionIDPrefix == "screenshot-fixture",
              ScreenshotFixtureMode.modelSignInScenario != nil,
              await ModelSignInFixture.shared.supportsSignIn
        else { return nil }
        return await ModelSignInFixture.shared.context(agentID: agentID ?? self.fixture.defaultAgentID)
    }

    func listModels(agentID _: String?) async throws -> [NoxilChatModelChoice] {
        if ScreenshotFixtureMode.modelSignInScenario == "provider-detail" {
            return try NoxilChatGatewayPayloadCodec.decodeModelChoices(Data(#"""
            {"models":[
              {"id":"claude-sonnet-4","name":"Claude Sonnet 4","provider":"claude-cli","available":true},
              {"id":"claude-sonnet-4","name":"Claude Sonnet 4","provider":"anthropic","available":true},
              {"id":"openai/gpt-4.1","name":"GPT-4.1","provider":"clawrouter","available":true},
              {"id":"anthropic/claude-sonnet-4","name":"Claude Sonnet 4","provider":"clawrouter","available":true}
            ]}
            """#.utf8))
        }
        if ScreenshotFixtureMode.modelSignInScenario == "empty" { return [] }
        if ProcessInfo.processInfo.arguments.contains("--noxil-unavailable-model-fixture") {
            return try NoxilChatGatewayPayloadCodec.decodeModelChoices(Data(#"""
            {"models":[
              {"id":"gpt-5.6-sol","name":"GPT-5.6","provider":"openai",
               "available":true,"contextWindow":128000},
              {"id":"claude-opus-4-1","name":"Claude Opus 4.1","provider":"anthropic",
               "available":false,"unavailableReason":"missing-auth","contextWindow":200000}
            ]}
            """#.utf8))
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-selected-model-auth-failure-fixture") {
            return try NoxilChatGatewayPayloadCodec.decodeModelChoices(Data(#"""
            {"models":[
              {"id":"gpt-5.6-sol","name":"GPT-5.6","provider":"openai",
               "available":false,"unavailableReason":"auth-failed","contextWindow":128000},
              {"id":"claude-opus-4-1","name":"Claude Opus 4.1","provider":"anthropic",
               "available":true,"contextWindow":200000}
            ]}
            """#.utf8))
        }
        var choices = [
            NoxilChatModelChoice(
                modelID: self.fixture.modelID,
                name: self.fixture.modelName,
                provider: self.fixture.modelProvider,
                contextWindow: 128_000,
                supportsFastMode: true),
        ] + self.fixture.additionalModels
        if ScreenshotFixtureMode.composerModelLayout {
            choices += [
                NoxilChatModelChoice(
                    modelID: "atlas-extended",
                    name: "Atlas Extended Context Research Preview",
                    provider: "openai",
                    contextWindow: nil,
                    reasoning: false,
                    supportsFastMode: true),
                NoxilChatModelChoice(
                    modelID: "nova-extended",
                    name: "Nova Extended Context Research Preview",
                    provider: "openai",
                    contextWindow: nil,
                    reasoning: false,
                    supportsFastMode: false),
            ]
        }
        if ScreenshotFixtureMode.modelSignInScenario != nil,
           await ModelSignInFixture.shared.providersNeedingSignIn.contains("xai")
        {
            choices += try NoxilChatGatewayPayloadCodec.decodeModelChoices(Data(#"""
            {"models":[{"id":"grok-5","name":"Grok 5","provider":"xai",
              "available":false,"unavailableReason":"missing-auth","contextWindow":256000}]}
            """#.utf8))
        } else if ScreenshotFixtureMode.modelSignInScenario != nil {
            choices.append(NoxilChatModelChoice(
                modelID: "grok-5", name: "Grok 5", provider: "xai", contextWindow: 256_000))
        }
        return choices
    }

    func loadModelCatalog(
        sessionKey _: String,
        agentID: String?) async throws -> NoxilChatModelCatalogSnapshot
    {
        if ScreenshotFixtureMode.slowModelCatalogEnabled {
            try await Task.sleep(for: .seconds(6))
        }
        let choices = try await self.listModels(agentID: agentID)
        return NoxilChatModelCatalogSnapshot(
            choices: choices,
            availabilityIsSessionScoped: true)
    }

    func isSwarmEnabled(sessionKey _: String) async throws -> Bool {
        ProcessInfo.processInfo.arguments.contains("--noxil-swarm-chat-fixture")
    }

    func sendMessage(
        sessionKey: String,
        message: String,
        thinking _: String,
        idempotencyKey: String,
        attachments _: [NoxilChatAttachmentPayload]) async throws -> NoxilChatSendResponse
    {
        if ScreenshotFixtureMode.failsSends { throw ScreenshotFixtureMode.sendTimeoutError }
        if let delay = ScreenshotFixtureMode.replyDelay {
            try await Task.sleep(for: delay)
        }
        return await self.store.sendMessage(
            sessionKey: sessionKey,
            message: message,
            runId: idempotencyKey)
    }

    func abortRun(sessionKey: String, runId: String) async throws {
        await self.store.abortRun(sessionKey: sessionKey, runId: runId)
    }

    func listSessions(
        limit _: Int?,
        search: String?,
        archived: Bool) async throws -> NoxilChatSessionsListResponse
    {
        let response = try await store.sessions()
        var sessions = response.sessions
        if self.fixture.sessionIDPrefix == "screenshot-fixture",
           ProcessInfo.processInfo.arguments.contains("--noxil-subagent-wait-fixture")
        {
            sessions[0].hasActiveSubagentRun = true
            sessions.append(NoxilChatSessionEntry(
                key: "agent:main:subagent:fixture-helper",
                displayName: "Project helper",
                parentSessionKey: self.fixture.sessionKey,
                status: "running",
                hasActiveRun: true))
        }
        await ActivityPillsFixture.decorate(sessions: &sessions, stoppedAt: self.store.stoppedChildAt)
        if ScreenshotFixtureMode.groupControlsEnabled { sessions += await DrawerGroupFixture.store.sessions() }
        if ScreenshotFixtureMode.sessionStatesEnabled { sessions += ScreenshotFixtureMode.sessionStateRows() }
        if ScreenshotFixtureMode.toolFailuresEnabled {
            sessions += ScreenshotFixtureMode.toolFailureChats.map { chat in
                var entry = NoxilChatSessionEntry(key: chat.key, parentSessionKey: self.fixture.sessionKey)
                entry.label = chat.label
                return entry
            }
        }
        if archived {
            sessions = []
        }
        if let search {
            sessions = NoxilChatSessionListOrganizer.filter(sessions, search: search)
        }
        return NoxilChatSessionsListResponse(
            ts: response.ts,
            path: response.path,
            count: sessions.count,
            defaults: response.defaults,
            sessions: sessions)
    }

    func loadAgents(onUpdate: @escaping NoxilChatAgentCatalogUpdate) async throws {
        await onUpdate(NoxilChatAgentsListResponse(
            defaultId: self.fixture.defaultAgentID,
            agents: self.fixture.agents.map {
                NoxilChatAgentChoice(
                    id: $0.id,
                    name: $0.name,
                    workspaceGit: $0.workspacegit)
            }))
    }

    func listChildSessions(parentKey: String) async throws -> NoxilChatChildSessionsResult {
        if let children = try await ActivityPillsFixture.childSessions(
            parentKey: parentKey,
            stoppedAt: self.store.stoppedChildAt) { return children }
        guard ProcessInfo.processInfo.arguments.contains("--noxil-swarm-chat-fixture") else {
            return NoxilChatChildSessionsResult(rows: [], isComplete: true)
        }
        let groupID = "swarm:\(parentKey):research"
        return NoxilChatChildSessionsResult(rows: [
            self.swarmChild("polling", "National polling", status: "done", groupID: groupID, parentKey: parentKey),
            self.swarmChild("work", "Work and labor", status: "running", groupID: groupID, parentKey: parentKey),
            self.swarmChild("health", "Health", status: "running", groupID: groupID, parentKey: parentKey),
            self.swarmChild(
                "trust",
                "Governance and trust",
                status: nil,
                groupID: groupID,
                parentKey: parentKey,
                queued: true),
            self.swarmChild("media", "Media signals", status: "failed", groupID: groupID, parentKey: parentKey),
        ], isComplete: true)
    }

    private func swarmChild(
        _ key: String,
        _ label: String,
        status: String?,
        groupID: String,
        parentKey: String,
        queued: Bool = false) -> NoxilChatSessionEntry
    {
        NoxilChatSessionEntry(
            key: "agent:main:subagent:\(key)",
            kind: "direct",
            displayName: label,
            updatedAt: 1,
            modelProvider: self.fixture.modelProvider,
            model: self.fixture.modelID,
            contextTokens: 128_000,
            parentSessionKey: parentKey,
            spawnedBy: parentKey,
            status: status,
            hasActiveRun: status == "running",
            subagentRunState: queued ? "active" : nil,
            swarmGroupId: groupID,
            swarmPhase: "Research",
            swarmPhaseRank: 0,
            swarmLog: "Comparing labor, education, health, trust, and media signals.")
    }

    func setSessionModel(sessionKey: String, model: String?) async throws {
        _ = try await self.store.patchSessionSettings(
            sessionKey: sessionKey,
            patch: NoxilChatSessionSettingsPatch(model: .some(model)))
    }

    func setSessionThinking(sessionKey: String, thinkingLevel: String) async throws {
        _ = try await self.store.patchSessionSettings(
            sessionKey: sessionKey,
            patch: NoxilChatSessionSettingsPatch(thinkingLevel: .some(thinkingLevel)))
    }

    func patchSessionSettings(
        sessionKey: String,
        agentID _: String?,
        patch: NoxilChatSessionSettingsPatch) async throws -> NoxilChatModelPatchResult?
    {
        try await self.store.patchSessionSettings(sessionKey: sessionKey, patch: patch)
    }

    func requestHealth(timeoutMs _: Int) async throws -> Bool {
        true
    }

    /// The held screenshot run resolves only when the real composer aborts it.
    func waitForRunCompletion(runId: String, timeoutMs _: Int) async -> NoxilChatRunObservation {
        await self.store.runObservation(runId: runId)
    }

    func events() -> AsyncStream<NoxilChatTransportEvent> {
        AsyncStream { continuation in
            continuation.yield(.health(ok: true))
            Task {
                await self.store.setEventContinuation(continuation)
            }
        }
    }

    func resetSession(sessionKey _: String) async throws {
        await self.store.reset()
    }

    func compactSession(sessionKey _: String) async throws {}

    private static func newSessionOptionsError(_ description: String) -> NSError {
        NSError(
            domain: "LocalFixtureChatTransport",
            code: 1,
            userInfo: [NSLocalizedDescriptionKey: description])
    }
}

actor LocalFixtureChatStore {
    private let fixture: LocalChatFixture
    var messages: [NoxilChatMessage]
    private var modelID: String
    private var thinkingLevel: String?
    private var fastMode: NoxilChatFastMode?
    private var verboseLevel: String?
    private var permissionMode: NoxilChatPermissionMode? = .guarded
    private var toolOverrides: NoxilChatSessionToolOverrides?
    private var reactionOverrides: [String: [NoxilChatReactionSummary]] = [:]
    private var nestedSuccessPending = false

    init(fixture: LocalChatFixture) {
        self.fixture = fixture
        self.messages = PhotoAlbumFixture.messages ?? Self.seedMessages(fixture: fixture)
        self.modelID = fixture.modelID
        if Self.playsToolRunFixture || Self.commandStretchModel != nil {
            self.activeRunID = Self.toolRunID
            self.messages = Self.toolRunSeed()
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-goal-running-fixture") {
            self.activeRunID = "fixture-goal-run"
        }
    }

    func createSession(key: String) -> NoxilChatCreateSessionResponse {
        NoxilChatCreateSessionResponse(ok: true, key: key, sessionId: "\(self.fixture.sessionIDPrefix)-\(key)")
    }

    func history(sessionKey: String) throws -> NoxilChatHistoryPayload {
        let owner = ScreenshotFixtureMode.progressCardEnabled || ScreenshotFixtureMode.progressBarEnabled
            || ActivityPillsFixture.isEnabled
            ? self.fixture.defaultAgentID : nil
        let normalizedSessionKey = Self.normalizedSessionKey(sessionKey, fallback: self.fixture.sessionKey)
        var startupSnapshot = self.toolRunSnapshot(sessionKey: normalizedSessionKey)
        if ProcessInfo.processInfo.arguments.contains("--noxil-startup-status-fixture"),
           let runID = self.activeRunID
        {
            let wire = try JSONSerialization.data(withJSONObject: [[
                "runId": runID,
                "seq": 1,
                "stream": "run_status",
                "data": ["phase": "starting_model"],
            ]])
            let events = try JSONDecoder().decode([NoxilAgentEventPayload].self, from: wire)
            startupSnapshot = NoxilChatInFlightRun(runId: runID, text: "", events: events)
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-external-run-fixture"),
           let runID = self.activeRunID
        {
            startupSnapshot = NoxilChatInFlightRun(runId: runID, text: "", events: self.externalRunEvents)
        }
        if Self.playsWorkingLineFixture, let runID = self.activeRunID {
            startupSnapshot = NoxilChatInFlightRun(runId: runID, text: "", events: self.fixtureToolEvents)
        }
        let historyMessages: [NoxilChatMessage] = if self.fixture.sessionIDPrefix == "screenshot-fixture",
                                                        ProcessInfo.processInfo.arguments
                                                            .contains("--noxil-subagent-wait-fixture"),
                                                            normalizedSessionKey == "agent:main:subagent:fixture-helper"
        {
            [Self.message(
                role: "assistant",
                text: "NOXIL_HELPER_SESSION",
                timestamp: 1,
                transcriptMessageID: "fixture-helper-answer")]
        } else if ScreenshotFixtureMode.chatSwitchEnabled {
            Self.chatSwitchTranscript(
                secondSession: normalizedSessionKey == ScreenshotFixtureMode.chatSwitchSecondSessionKey)
        } else {
            self.messages
        }
        var historyWireMessages = try ScreenshotFixtureMode.turnPresentationEnabled
            ? ToolActivityFixtures.turnPresentation()
            : ScreenshotFixtureMode.toolFailuresEnabled
            ? ToolActivityFixtures.toolFailures()
            : JSONDecoder().decode([AnyCodable].self, from: JSONEncoder().encode(historyMessages))
        if ProcessInfo.processInfo.arguments.contains("--noxil-image-review-tools-fixture") {
            historyWireMessages = try ToolActivityFixtures.imageReview()
        }
        let arguments = ProcessInfo.processInfo.arguments
        if arguments.contains("--noxil-long-chat-fixture") ||
            (arguments.contains("--noxil-step-labels-fixture") && !arguments
                .contains("--noxil-nested-tools-fixture"))
        {
            // These fixtures exercise Worked, which folds only when the recorded author is OpenAI.
            historyWireMessages = historyWireMessages.map { row in
                guard var message = row.dictionaryValue, message["role"]?.stringValue == "assistant" else {
                    return row
                }
                message["provider"] = AnyCodable("openai")
                message["model"] = AnyCodable("gpt-5.4")
                return AnyCodable(message)
            }
        }
        if let stretch = try self.commandStretchHistory(sessionKey: normalizedSessionKey) {
            (historyWireMessages, startupSnapshot) = stretch
        }
        historyWireMessages += self.importedToolRows
        var historyActivity = try self.importedToolRows.isEmpty ? nil : Self.importedHistoryActivity()
        if ProcessInfo.processInfo.arguments.contains("--noxil-step-labels-fixture") {
            historyActivity = try ToolActivityFixtures.stepLabels()
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-nested-tools-fixture") {
            let nested = try ToolActivityFixtures.nestedTools(successPending: self.nestedSuccessPending)
            historyWireMessages.insert(contentsOf: nested.messages, at: 0)
            historyActivity = (historyActivity ?? []) + nested.activity
        }
        if let sent = try ToolActivityFixtures.sentMessageHistory() {
            historyWireMessages = sent
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-single-command-fixture") {
            historyWireMessages = try ToolActivityFixtures.singleCommand()
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-reaction-tool-fixture") {
            historyActivity = try JSONDecoder().decode([NoxilChatHistoryActivity].self, from: Data(
                #"[{"messageId":"reaction-call","items":[]}]"#.utf8))
        }
        if let clockMedia = try ScreenshotFixtureMode.clockMediaHistory() {
            historyWireMessages = clockMedia
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-reaction-tool-fixture") {
            historyActivity = try JSONDecoder().decode([NoxilChatHistoryActivity].self, from: Data(
                #"[{"messageId":"reaction-call","items":[]}]"#.utf8))
        }
        return try NoxilChatHistoryPayload(
            sessionKey: normalizedSessionKey,
            sessionId: "\(self.fixture.sessionIDPrefix)-\(normalizedSessionKey)",
            messages: historyWireMessages,
            thinkingLevel: self.thinkingLevel,
            // The progress card is read only for a session whose owner the history names.
            sessionInfo: NoxilChatSessionInfo(
                hasActiveRun: self.activeRunID != nil,
                activeRunIds: self.activeRunID.map { [$0] },
                key: owner.map { "agent:\($0):\(normalizedSessionKey)" },
                agentId: owner),
            inFlightRun: startupSnapshot ?? self.duplicateReplaySessionKey.flatMap { _ in
                self.activeRunID.map { NoxilChatInFlightRun(runId: $0, text: "") }
            } ?? (ProcessInfo.processInfo.arguments.contains("--noxil-streaming-layout-fixture")
                ? self.activeRunID.map {
                    NoxilChatInFlightRun(
                        runId: $0,
                        text: String(repeating: "Streaming layout response. ", count: 12))
                } : nil),
            activity: historyActivity)
    }

    func sendMessage(
        sessionKey: String,
        message: String,
        runId: String) -> NoxilChatSendResponse
    {
        if self.fixture.sessionIDPrefix == "screenshot-fixture",
           ProcessInfo.processInfo.arguments.contains("--noxil-screenshot-mode"),
           ProcessInfo.processInfo.arguments.contains("--noxil-nested-tools-fixture"),
           ["main", "agent:main:main"].contains(sessionKey),
           message == "Transition the nested success fixture to pending"
        {
            // This store owns both history content and its canonical descriptor. The normal
            // terminal-ok send refresh reads the changed history; no timer or model poke.
            self.nestedSuccessPending = true
            return NoxilChatSendResponse(runId: runId, status: "ok")
        }
        let now = Date().timeIntervalSince1970 * 1000
        let userMessage = Self.message(
            role: "user",
            text: message,
            timestamp: now,
            transcriptMessageID: "\(runId):user",
            idempotencyKey: "\(runId):user")
        if ScreenshotFixtureMode.composerModelLayout { self.sentComposerDraftKey = sessionKey }
        self.messages.append(userMessage)
        self.publishReactions(for: userMessage, sessionKey: sessionKey)
        if ProcessInfo.processInfo.arguments.contains("--noxil-dup-filter-fixture"),
           self.fixture.sessionIDPrefix == "screenshot-fixture"
        {
            self.activeRunID = runId
            self.duplicateReplaySessionKey = sessionKey
            self.duplicateReplayStarted = false
            return NoxilChatSendResponse(runId: runId, status: "pending")
        }
        if Self.playsWorkingLineFixture, self.fixture.sessionIDPrefix == "screenshot-fixture" {
            self.activeRunID = runId
            Task { await self.playWorkingLine(sessionKey: sessionKey, runId: runId) }
            return NoxilChatSendResponse(runId: runId, status: "started")
        }
        let trimmed = message.trimmingCharacters(in: .whitespacesAndNewlines)
        let subject = trimmed.isEmpty ? "that request" : "\"\(trimmed)\""
        if ScreenshotFixtureMode.holdsInitialChatRun,
           self.fixture.sessionIDPrefix == "screenshot-fixture",
           !self.heldInitialRun
        {
            self.heldInitialRun = true
            self.activeRunID = runId
            if ProcessInfo.processInfo.arguments.contains("--noxil-startup-status-fixture") {
                let wire = try? JSONSerialization.data(withJSONObject: [
                    "runId": runId,
                    "sessionKey": sessionKey,
                    "state": "status",
                    "phase": "starting_model",
                    "seq": 1,
                ])
                if let wire, let event = try? JSONDecoder().decode(NoxilChatEventPayload.self, from: wire) {
                    self.publish(.chat(event))
                }
            }
            return NoxilChatSendResponse(runId: runId, status: "started")
        }
        let assistantMessage = Self.message(
            role: "assistant",
            text: """
            \(self.fixture.responsePrefix) I can help with \(subject), summarize current project context, \
            prepare agent actions, and keep the mobile workflow connected to the gateway.
            """,
            timestamp: now + 1,
            transcriptMessageID: "\(runId):assistant")
        self.messages.append(assistantMessage)
        self.publishReactions(for: assistantMessage, sessionKey: sessionKey)
        return NoxilChatSendResponse(runId: runId, status: "ok")
    }

    private var duplicateReplaySessionKey: String?
    private var duplicateReplayStarted = false

    /// Replay begins from the run owner, after the send acknowledgment/history refresh.
    /// History carries no live text: only the assistant event can supply the second copy.
    private func replayDuplicateReply(sessionKey: String, runId: String, timestamp: Double) {
        let text = "The cobalt lighthouse is ready."
        let saved = Self.message(
            role: "assistant",
            text: text,
            timestamp: timestamp + 1,
            transcriptMessageID: "\(runId):assistant")
        self.messages.append(saved)
        self.publish(.sessionMessage(NoxilSessionMessageEventPayload(
            sessionKey: sessionKey, message: saved, messageId: saved.transcriptMessageID, messageSeq: nil)))
        func emit(_ seq: Int, _ stream: String, _ data: [String: Any]) {
            self.emitFixtureAgentEvent(
                runId: runId, seq: seq, stream: stream, timestamp: timestamp + Double(seq + 1), data: data)
        }
        emit(1, "assistant", ["text": text])
        emit(2, "tool", [
            "phase": "start", "name": "read", "toolCallId": "dup-filter-receipt",
            "args": ["path": "dup-filter-inputs-received"],
        ])
        // The receipt is complete before retry: the working row should return to the retry phase.
        emit(
            3,
            "tool",
            ["phase": "result", "name": "read", "toolCallId": "dup-filter-receipt", "result": ["text": text]])
        emit(4, "usage", ["outputTokens": 485])
        emit(5, "run_status", ["phase": "retrying", "attempt": 2, "maxAttempts": 3])
    }

    var fixtureToolEvents: [NoxilAgentEventPayload] = []

    private(set) var stoppedChildAt: [String: Double] = [:]
    var childLiveText: [String: String] = [:]
    var scheduledChildDelta: Set<String> = []

    private var sentComposerDraftKey: String?
    private var heldInitialRun = false
    var activeRunID: String?
    private var goal = ActivityPillsFixture.initialGoal

    private var eventContinuations: [UUID: AsyncStream<NoxilChatTransportEvent>.Continuation] = [:]

    func setEventContinuation(_ continuation: AsyncStream<NoxilChatTransportEvent>.Continuation) {
        // Chat and its session sidebar independently subscribe to the fixture transport.
        let id = UUID()
        self.eventContinuations[id] = continuation
        if self.fixture.sessionIDPrefix == "screenshot-fixture",
           ProcessInfo.processInfo.arguments.contains("--noxil-external-run-fixture"),
           !self.externalRunStarted
        {
            self.externalRunStarted = true
            Task {
                try? await Task.sleep(for: .seconds(4))
                self.publishExternalRunStatus()
                try? await Task.sleep(for: .seconds(8))
                self.publishExternalRunTool()
                try? await Task.sleep(for: .seconds(6))
                self.finishExternalRunTool()
            }
        }
        continuation.onTermination = { [weak self] _ in
            Task { await self?.removeEventContinuation(id) }
        }
    }

    var importedToolRows: [AnyCodable] = []
    var toolRunReplayStarted = false

    private var externalRunStarted = false
    private var externalRunEvents: [NoxilAgentEventPayload] = []

    private func publishExternalRunStatus() {
        self.activeRunID = "fixture-external-run"
        let wire = Data(#"""
        {"runId":"fixture-external-run","sessionKey":"main","state":"status",
         "phase":"starting_model","seq":1}
        """#.utf8)
        if let event = try? JSONDecoder().decode(NoxilChatEventPayload.self, from: wire) {
            let statusWire = Data(#"""
            {"runId":"fixture-external-run","seq":1,"stream":"run_status","data":{"phase":"starting_model"}}
            """#.utf8)
            if let status = try? JSONDecoder().decode(NoxilAgentEventPayload.self, from: statusWire) {
                self.externalRunEvents.append(status)
            }
            self.publish(.chat(event))
        }
    }

    private func publishExternalRunTool() {
        let wire = Data(#"""
        {"runId":"fixture-external-run","seq":2,"stream":"tool",
         "data":{"phase":"start","name":"read","toolCallId":"external-read",
                 "args":{"path":"external-fixture.txt"}}}
        """#.utf8)
        if let event = try? JSONDecoder().decode(NoxilAgentEventPayload.self, from: wire) {
            self.externalRunEvents.append(event)
            self.publish(.agent(event))
        }
    }

    private func removeEventContinuation(_ id: UUID) {
        self.eventContinuations[id] = nil
    }

    func publish(_ event: NoxilChatTransportEvent) {
        for continuation in self.eventContinuations.values {
            continuation.yield(event)
        }
    }

    func recordChildEnd(key: String, runID: String, error: String? = nil) {
        let end = Date().timeIntervalSince1970 * 1000
        self.stoppedChildAt[key] = end
        self.publish(.sessionsChanged(.init(
            sessionKey: key,
            agentId: "main",
            reason: "run",
            status: error == nil ? "aborted" : "failed",
            hasActiveRun: false,
            activeRunIds: [],
            endedAt: end)))
        self.publish(.chat(.init(
            runId: runID,
            sessionKey: key,
            state: error == nil ? "aborted" : "error",
            message: nil,
            errorMessage: error)))
    }

    func runObservation(runId: String) -> NoxilChatRunObservation {
        if ActivityPillsFixture.nativeChildChat,
           let child = ActivityPillsFixture.children.first(where: { runId == "fixture-run-\($0.id)" })
        {
            return self.stoppedChildAt[child.key] == nil && child
                .status == "running" ? .checkAgain : .terminal(.completed)
        }
        if self.activeRunID == runId,
           let sessionKey = self.duplicateReplaySessionKey,
           !self.duplicateReplayStarted,
           !self.eventContinuations.isEmpty
        {
            self.duplicateReplayStarted = true
            self.replayDuplicateReply(
                sessionKey: sessionKey, runId: runId, timestamp: Date().timeIntervalSince1970 * 1000)
        }
        return self.activeRunID == runId ? .checkAgain : .terminal(.completed)
    }

    func abortRun(sessionKey: String, runId: String) {
        if ActivityPillsFixture.nativeChildChat, let child = ActivityPillsFixture.child(forKey: sessionKey),
           child.status == "running",
           self.stoppedChildAt[sessionKey] == nil, runId == "fixture-run-\(child.id)"
        {
            self.recordChildEnd(key: sessionKey, runID: runId)
            return
        }
        guard self.activeRunID == runId else { return }
        self.activeRunID = nil
        self.duplicateReplaySessionKey = nil
        self.duplicateReplayStarted = false
        self.publish(.chat(NoxilChatEventPayload(
            runId: runId,
            sessionKey: sessionKey,
            state: "aborted",
            message: nil,
            errorMessage: nil)))
    }

    private var selectedModelProvider: String {
        self.fixture.additionalModels.first {
            $0.selectionID == self.modelID || $0.modelID == self.modelID
        }?.provider ?? self.fixture.modelProvider
    }

    func sessions() throws -> NoxilChatSessionsListResponse {
        var entry = NoxilChatSessionEntry(
            key: fixture.sessionKey,
            kind: "chat",
            displayName: self.fixture.displayName,
            surface: "ios",
            subject: self.fixture.subject,
            updatedAt: Date().timeIntervalSince1970 * 1000,
            sessionId: "\(self.fixture.sessionIDPrefix)-\(self.fixture.sessionKey)",
            systemSent: true,
            abortedLastRun: false,
            thinkingLevel: self.thinkingLevel,
            verboseLevel: self.verboseLevel,
            totalTokens: 24000,
            totalTokensFresh: true,
            modelProvider: self.selectedModelProvider,
            model: self.modelID,
            contextTokens: 128_000,
            thinkingLevels: Self.thinkingLevels,
            thinkingOptions: Self.thinkingOptions,
            thinkingDefault: "auto",
            fastMode: self.fastMode,
            effectiveFastMode: self.fastMode,
            permissionMode: self.permissionMode,
            toolOverrides: self.toolOverrides)
        entry.goal = self.goal
        entry.visibility = .shared
        entry.sharingRole = .owner
        var sessions = [entry]
        if let key = self.sentComposerDraftKey, key != entry.key {
            sessions.append(NoxilChatSessionEntry(
                key: key,
                displayName: "Hello",
                sessionId: "\(self.fixture.sessionIDPrefix)-\(key)",
                modelProvider: self.selectedModelProvider,
                model: self.modelID))
        }
        if ScreenshotFixtureMode.chatSwitchEnabled {
            sessions[0].displayName = "Release checklist"
            var launchPlan = NoxilChatSessionEntry(
                key: ScreenshotFixtureMode.chatSwitchSecondSessionKey,
                kind: "chat",
                displayName: ScreenshotFixtureMode.chatSwitchSecondSessionTitle,
                surface: "ios",
                updatedAt: Date().timeIntervalSince1970 * 1000 - 60000,
                sessionId: "\(self.fixture.sessionIDPrefix)-launch-plan",
                modelProvider: self.fixture.modelProvider,
                model: self.modelID,
                contextTokens: 128_000)
            if ProcessInfo.processInfo.arguments.contains("--noxil-long-project-title-fixture") {
                launchPlan
                    .displayName = "Launch plan for a field recording trip across the coast, including tide tables, " +
                    "microphone tests, backup locations and recording notes for the return journey"
                launchPlan.spawnedCwd = "/projects/Fieldnotes"
            }
            ScreenshotFixtureMode.decorateChatInfo(&launchPlan)
            sessions.append(launchPlan)
        }
        return NoxilChatSessionsListResponse(
            ts: Date().timeIntervalSince1970 * 1000,
            path: nil,
            count: sessions.count,
            defaults: NoxilChatSessionsDefaults(
                modelProvider: self.fixture.modelProvider,
                model: self.fixture.modelID,
                contextTokens: 128_000,
                thinkingLevels: Self.thinkingLevels,
                thinkingOptions: Self.thinkingOptions,
                thinkingDefault: "auto",
                mainSessionKey: self.fixture.sessionKey,
                modelSelectionTarget: self.fixtureModelSelectionTarget),
            sessions: sessions)
    }

    private var fixtureModelSelectionTarget: String {
        let arguments = ProcessInfo.processInfo.arguments
        switch arguments.drop(while: { $0 != "--noxil-model-selection-target" }).dropFirst().first {
        case let value? where ["session", "agent", "global"].contains(value): return value
        default: return self.fixture.modelSelectionTarget
        }
    }

    func reset() {
        self.duplicateReplaySessionKey = nil
        self.duplicateReplayStarted = false
        self.messages = PhotoAlbumFixture.messages ?? Self.seedMessages(fixture: self.fixture)
        self.nestedSuccessPending = false
        self.reactionOverrides.removeAll()
        self.modelID = self.fixture.modelID
        self.thinkingLevel = nil
        self.fastMode = nil
        self.verboseLevel = nil
        self.permissionMode = .guarded
        self.toolOverrides = nil
    }

    func patchSessionSettings(
        sessionKey: String,
        patch: NoxilChatSessionSettingsPatch) throws -> NoxilChatModelPatchResult
    {
        let key = Self.normalizedSessionKey(sessionKey, fallback: self.fixture.sessionKey)
        let sessionID = "\(self.fixture.sessionIDPrefix)-\(key)"
        if let expectedSessionID = patch.expectedSessionID, expectedSessionID != sessionID {
            throw NSError(
                domain: "LocalFixtureChatTransport",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "The fixture session changed before the update."])
        }
        if let model = patch.model {
            self.modelID = model ?? self.fixture.modelID
        }
        if let thinkingLevel = patch.thinkingLevel {
            self.thinkingLevel = thinkingLevel
        }
        if let fastMode = patch.fastMode {
            self.fastMode = fastMode
        }
        if let verboseLevel = patch.verboseLevel {
            self.verboseLevel = verboseLevel
        }
        if let permissionMode = patch.permissionMode {
            self.permissionMode = permissionMode
        }
        if let toolOverrides = patch.toolOverrides {
            self.toolOverrides = toolOverrides
        }
        return NoxilChatModelPatchResult(
            key: key,
            modelProvider: self.selectedModelProvider,
            model: self.modelID,
            thinkingLevel: self.thinkingLevel,
            thinkingLevels: Self.thinkingLevels,
            fastMode: self.fastMode,
            effectiveFastMode: self.fastMode,
            verboseLevel: self.verboseLevel,
            permissionMode: self.permissionMode,
            toolOverrides: self.toolOverrides)
    }

    func listReactions(sessionKey: String) -> NoxilChatReactionsListResult {
        let key = Self.normalizedSessionKey(sessionKey, fallback: self.fixture.sessionKey)
        var reactions: [String: [NoxilChatReactionSummary]] = [:]
        for message in self.messages {
            guard let messageID = message.transcriptMessageID else { continue }
            reactions[messageID] = self.reactions(for: message)
        }
        return NoxilChatReactionsListResult(
            sessionID: "\(self.fixture.sessionIDPrefix)-\(key)",
            reactions: reactions)
    }

    func setReaction(
        sessionKey: String,
        agentID: String?,
        messageID: String,
        emoji: String,
        remove: Bool) throws -> NoxilChatReactionsSetResult
    {
        guard let message = self.messages.first(where: { $0.transcriptMessageID == messageID }) else {
            throw NSError(
                domain: "LocalFixtureChatTransport",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: String(localized: "The saved fixture message is unavailable.")])
        }
        let viewer = NoxilChatReactionIdentity(id: "fixture-you", label: "Alex")
        var reactions = self.reactions(for: message)
        let index = reactions.firstIndex(where: { $0.emoji == emoji })
        var identities = index.map { reactions[$0].identities } ?? []
        identities.removeAll { $0.id == viewer.id }
        if !remove {
            identities.append(viewer)
        }
        if let index {
            reactions.remove(at: index)
        }
        if !identities.isEmpty {
            reactions.insert(
                NoxilChatReactionSummary(emoji: emoji, count: identities.count, identities: identities),
                at: index ?? reactions.count)
        }
        self.reactionOverrides[messageID] = reactions
        self.publishReactions(for: message, sessionKey: sessionKey, agentID: agentID)
        return NoxilChatReactionsSetResult(messageID: messageID, reactions: reactions)
    }

    private func publishReactions(for message: NoxilChatMessage, sessionKey: String, agentID: String? = nil) {
        guard ScreenshotFixtureMode.reactionsEnabled, let messageID = message.transcriptMessageID else { return }
        let key = Self.normalizedSessionKey(sessionKey, fallback: self.fixture.sessionKey)
        self.publish(.sessionReaction(NoxilChatReactionEvent(
            sessionKey: key,
            agentID: agentID ?? self.fixture.defaultAgentID,
            sessionID: "\(self.fixture.sessionIDPrefix)-\(key)",
            messageID: messageID,
            reactions: self.reactions(for: message))))
    }

    private func reactions(for message: NoxilChatMessage) -> [NoxilChatReactionSummary] {
        if let messageID = message.transcriptMessageID, let reactions = self.reactionOverrides[messageID] {
            return reactions
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-reaction-tool-fixture") {
            guard message.transcriptMessageID == "reaction-prompt" else { return [] }
            return [.init(emoji: "👍", count: 1, identities: [.init(id: "fixture-agent", label: "Assistant")])]
        }
        let casey = NoxilChatReactionIdentity(id: "fixture-casey", label: "Casey")
        if message.role == "user" {
            return [
                NoxilChatReactionSummary(emoji: "👍", count: 2, identities: [
                    NoxilChatReactionIdentity(id: "fixture-you", label: "Alex"), casey,
                ]),
                NoxilChatReactionSummary(emoji: "🚀", count: 1, identities: [
                    NoxilChatReactionIdentity(id: "fixture-morgan", label: "Morgan"),
                ]),
            ]
        }
        return [NoxilChatReactionSummary(emoji: "🎉", count: 1, identities: [casey])]
    }

    private static var thinkingOptions: [String] {
        ["auto", "low", "medium", "high"]
    }

    private static var thinkingLevels: [NoxilChatThinkingLevelOption] {
        [
            NoxilChatThinkingLevelOption(id: "auto", label: "Auto"),
            NoxilChatThinkingLevelOption(id: "low", label: "Low"),
            NoxilChatThinkingLevelOption(id: "medium", label: "Medium"),
            NoxilChatThinkingLevelOption(id: "high", label: "High"),
        ]
    }

    private static func seedMessages(fixture: LocalChatFixture) -> [NoxilChatMessage] {
        let now = Date().timeIntervalSince1970 * 1000
        if ProcessInfo.processInfo.arguments.contains("--noxil-reaction-tool-fixture") {
            return Self.reactionToolMessages(now: now)
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-goal-controls-fixture") {
            return [Self.message(
                role: "user",
                text: "Summarize the release plan in 500 characters.",
                timestamp: now - 31000,
                transcriptMessageID: "fixture-release-request")]
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-external-run-fixture") {
            return [Self.message(
                role: "user",
                text: "Read external-fixture.txt. Sent from another client.",
                timestamp: now,
                transcriptMessageID: "fixture-external-user")]
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-system-notices-fixture") {
            return [
                NoxilChatMessage(
                    role: "user",
                    content: [NoxilChatMessageContent(type: "text", text: """
                    CONTEXT_START: A synthetic continuation summary.
                    The earlier question asked for a release checklist.
                    The changelog is ready; screenshot review remains open.
                    No private session or Gateway is used by this fixture.
                    CONTEXT_END: Keep the full summary available on request.
                    """)],
                    timestamp: now,
                    provenance: NoxilChatInputProvenance(
                        kind: "internal_system", sourceTool: "cli_harness_context")),
                NoxilChatMessage(
                    role: "user",
                    content: [NoxilChatMessageContent(type: "text", text: """
                    TASK_START: A synthetic background task finished.
                    The screenshot checklist was checked without changing files.
                    TASK_END: The complete task result remains available.
                    """)],
                    timestamp: now + 1,
                    provenance: NoxilChatInputProvenance(
                        kind: "internal_system", sourceTool: "claude_cli_task_notification")),
                self.message(
                    role: "assistant",
                    text: "Notice fixture ready.",
                    timestamp: now + 2,
                    transcriptMessageID: "fixture-notice-answer"),
            ]
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-voice-consult-rows-fixture") {
            // Persisted realtime-voice renditions beside consult answers, in both arrival orders.
            let voice = NoxilChatInputProvenance(kind: "realtime_voice", sourceChannel: "talk")
            func row(_ text: String, at offset: Double, spoken: Bool) -> NoxilChatMessage {
                NoxilChatMessage(
                    role: "assistant",
                    content: [NoxilChatMessageContent(type: "text", text: text)],
                    timestamp: now + offset,
                    model: spoken ? "realtime-voice" : "consult-model",
                    stopReason: "stop",
                    provenance: spoken ? voice : nil,
                    phase: spoken ? nil : "final_answer")
            }
            return [
                self.message(
                    role: "user",
                    text: "Which build is on my phone?",
                    timestamp: now,
                    transcriptMessageID: "fixture-voice-prompt-1"),
                row("VOICE_SPOKEN_FIRST: The latest build is on your phone.", at: 1, spoken: true),
                row("CONSULT_AFTER: The build went on at about 14:15.", at: 2, spoken: false),
                self.message(
                    role: "user",
                    text: "And the one before?",
                    timestamp: now + 3,
                    transcriptMessageID: "fixture-voice-prompt-2"),
                row("CONSULT_FIRST: The previous build went on yesterday.", at: 4, spoken: false),
                row("VOICE_SPOKEN_AFTER: The one before went on yesterday.", at: 5, spoken: true),
            ]
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-anthropic-work-chunks-fixture") {
            return self.anthropicWorkChunkMessages(now: now)
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-step-labels-fixture") {
            return self.stepLabelMessages(now: now)
        }
        if ProcessInfo.processInfo.arguments.contains("--noxil-long-chat-fixture") {
            return [
                self.message(
                    role: "user",
                    text: "Prepare a detailed project review.",
                    timestamp: now,
                    transcriptMessageID: "fixture-long-prompt"),
                NoxilChatMessage(
                    role: "assistant",
                    content: [.init(
                        type: "toolCall",
                        id: "fixture-long-review",
                        name: "read",
                        arguments: AnyCodable(["path": "project-review.txt"]))],
                    timestamp: now + 1,
                    transcriptMessageID: "fixture-long-call",
                    stopReason: "toolUse"),
                NoxilChatMessage(
                    role: "toolResult",
                    content: [.init(type: "text", text: String(repeating: "Earlier response context. ", count: 120))],
                    timestamp: now + 2,
                    transcriptMessageID: "fixture-long-result",
                    toolCallId: "fixture-long-review",
                    toolName: "read"),
                self.message(
                    role: "assistant",
                    text: "NOXIL_LONG_CHAT_LATEST",
                    timestamp: now + 3,
                    transcriptMessageID: "fixture-long-latest"),
            ]
        }
        return ScreenshotFixtureMode.numberedPrompt(at: now) ?? fixture.seedMessages.enumerated().map { i, text in
            self.message(
                role: "assistant",
                text: text,
                timestamp: now + Double(i),
                transcriptMessageID: "\(fixture.sessionIDPrefix)-seed-\(i)")
        }
    }

    private static func anthropicWorkChunkMessages(now: Double) -> [NoxilChatMessage] {
        // Synthetic Anthropic-style envelopes: narration and tool_use share each
        // assistant message; tool results separate the two narration boundaries.
        [
            self.message(
                role: "user",
                text: "Check the sample project.",
                timestamp: now,
                transcriptMessageID: "work-chunks-user"),
            NoxilChatMessage(
                role: "assistant",
                content: [
                    .init(type: "text", text: "I will read the sample file."),
                    .init(
                        type: "tool_use",
                        id: "work-chunks-read",
                        name: "read",
                        arguments: AnyCodable(["path": "sample.txt"])),
                ],
                timestamp: now + 1,
                transcriptMessageID: "work-chunks-first",
                stopReason: "tool_use"),
            NoxilChatMessage(
                role: "toolResult",
                content: [.init(type: "text", text: "Sample configuration is valid.")],
                timestamp: now + 2,
                transcriptMessageID: "work-chunks-read-result",
                toolCallId: "work-chunks-read",
                toolName: "read"),
            NoxilChatMessage(
                role: "assistant",
                content: [
                    .init(type: "text", text: "The file looks good. I will run the check."),
                    .init(
                        type: "tool_use",
                        id: "work-chunks-exec",
                        name: "exec",
                        arguments: AnyCodable(["command": "printf checked"])),
                ],
                timestamp: now + 3,
                transcriptMessageID: "work-chunks-second",
                stopReason: "tool_use"),
            NoxilChatMessage(
                role: "toolResult",
                content: [.init(type: "text", text: "checked")],
                timestamp: now + 4,
                transcriptMessageID: "work-chunks-exec-result",
                toolCallId: "work-chunks-exec",
                toolName: "exec"),
            self.message(
                role: "assistant",
                text: "All checks passed.",
                timestamp: now + 5,
                transcriptMessageID: "work-chunks-final"),
        ]
    }

    private static func reactionToolMessages(now: Double) -> [NoxilChatMessage] {
        [
            self.message(role: "user", text: "Hello", timestamp: now - 5000, transcriptMessageID: "hello"),
            self.message(
                role: "assistant",
                text: "Hi! I’m here.",
                timestamp: now - 4000,
                transcriptMessageID: "reply"),
            self.message(role: "user", text: "Great", timestamp: now - 3000, transcriptMessageID: "thanks"),
            self.message(
                role: "user",
                text: "React to my message with an emoji",
                timestamp: now - 2000,
                transcriptMessageID: "reaction-prompt"),
            NoxilChatMessage(
                role: "assistant",
                content: [.init(
                    type: "toolCall",
                    id: "reaction",
                    name: "message",
                    arguments: AnyCodable([
                        "action": "react",
                        "emoji": "👍",
                    ]))],
                timestamp: now - 1000,
                transcriptMessageID: "reaction-call",
                stopReason: "toolUse"),
            NoxilChatMessage(
                role: "toolResult",
                content: [.init(type: "text", text: #"{"ok":true,"changed":true,"remove":false,"dryRun":false}"#)],
                timestamp: now,
                transcriptMessageID: "reaction-result",
                toolCallId: "reaction",
                toolName: "message"),
        ]
    }

    private static func stepLabelMessages(now: Double) -> [NoxilChatMessage] {
        [
            self.message(
                role: "user",
                text: "Check local readiness.",
                timestamp: now,
                transcriptMessageID: "fixture-step-prompt"),
            NoxilChatMessage(
                role: "assistant",
                content: [
                    NoxilChatMessageContent(
                        type: "toolCall",
                        id: "fixture-exec",
                        name: "exec",
                        arguments: AnyCodable(
                            ProcessInfo.processInfo.arguments.contains("--noxil-command-purpose-fixture")
                                ? ["command": "printf ready", "title": "Check local readiness"]
                                : ["command": "printf ready"])),
                    NoxilChatMessageContent(
                        type: "tool_result",
                        content: AnyCodable([["type": "text", "text": "ready"]]),
                        id: "fixture-exec",
                        name: "exec"),
                    NoxilChatMessageContent(
                        type: "toolCall",
                        id: "fixture-no-result",
                        name: "exec",
                        arguments: AnyCodable(["command": "printf missing"])),
                    NoxilChatMessageContent(
                        type: "toolCall",
                        id: "fixture-success",
                        name: "exec",
                        arguments: AnyCodable(["command": "printf complete"])),
                ],
                timestamp: now + 1,
                transcriptMessageID: "fixture-step-call",
                stopReason: "toolUse"),
            NoxilChatMessage(
                role: "toolResult",
                content: [NoxilChatMessageContent(type: "text", text: "complete")],
                timestamp: now + 3,
                transcriptMessageID: "fixture-success-result",
                toolCallId: "fixture-success",
                toolName: "exec"),
            self.message(
                role: "assistant",
                text: "Local readiness checked.",
                timestamp: now + 4,
                transcriptMessageID: "fixture-step-answer"),
        ]
    }

    /// Each chat is several screens tall; its first and latest rows carry markers.
    private static func chatSwitchTranscript(secondSession: Bool) -> [NoxilChatMessage] {
        let id = secondSession ? "B" : "A"
        let topic = secondSession ? "launch plan" : "release checklist"
        let paragraph = String(repeating: "Notes for the \(topic), kept here for later review. ", count: 14)
        var messages: [NoxilChatMessage] = []
        for turn in 0..<8 {
            messages.append(self.message(
                role: "user",
                text: turn == 0 ? "NOXIL_SWITCH_\(id)_FIRST" : "Next step \(turn) for the \(topic)?",
                timestamp: Double(1_800_000_000_000 + turn * 2000),
                transcriptMessageID: "fixture-switch-\(id)-user-\(turn)"))
            messages.append(self.message(
                role: "assistant",
                text: paragraph,
                timestamp: Double(1_800_000_001_000 + turn * 2000),
                transcriptMessageID: "fixture-switch-\(id)-answer-\(turn)"))
        }
        messages.append(self.message(
            role: "assistant",
            text: "NOXIL_SWITCH_\(id)_LATEST",
            timestamp: 1_800_000_100_000,
            transcriptMessageID: "fixture-switch-\(id)-latest"))
        return messages
    }

    private static func message(
        role: String,
        text: String,
        timestamp: Double,
        transcriptMessageID: String,
        idempotencyKey: String? = nil) -> NoxilChatMessage
    {
        NoxilChatMessage(
            role: role,
            content: [
                NoxilChatMessageContent(
                    type: "text",
                    text: text),
            ],
            timestamp: timestamp,
            transcriptMessageID: transcriptMessageID,
            idempotencyKey: idempotencyKey,
            stopReason: role == "assistant" ? "stop" : nil)
    }

    private static func normalizedSessionKey(_ value: String, fallback: String) -> String {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? fallback : trimmed
    }
}

extension LocalFixtureChatStore {
    fileprivate func mutateGoal(_ mutation: NoxilChatGoalMutation) throws -> Data {
        struct Receipt: Encodable {
            let action: String
            let operationId: String
            let sessionId: String
            let goalId: String
            let status: String
            let goal: NoxilChatSessionGoal?
            let runId: String?
        }
        guard let goal, goal.id == mutation.goalID, let status = goal.status, let objective = goal.objective,
              let createdAt = goal.createdAt else { throw NoxilChatTransportSendError.notDispatched }
        let now = Date().timeIntervalSince1970 * 1000
        let nextStatus: NoxilChatSessionGoal.Status = switch mutation.action {
        case .pause: .paused
        case .resume: .active
        default: status
        }
        let nextObjective: String = if case let .edit(text) = mutation.action {
            text
        } else { objective }
        self.goal = mutation.action == .clear ? nil : NoxilChatSessionGoal(
            id: mutation.goalID,
            objective: nextObjective,
            status: nextStatus,
            createdAt: createdAt,
            updatedAt: now,
            tokensUsed: goal.tokensUsed ?? 0,
            tokenBudget: goal.tokenBudget,
            lastStatusNote: goal.lastStatusNote,
            statusAt: nextStatus == status ? goal.statusChangedAt : now)
        if mutation.action == .resume { self.activeRunID = mutation.operationID }
        return try JSONEncoder().encode(Receipt(
            action: mutation.action.name,
            operationId: mutation.operationID,
            sessionId: mutation.sessionID,
            goalId: mutation.goalID,
            status: mutation.action == .clear ? "cleared" : mutation
                .action == .resume ? "started" : "updated",
            goal: self.goal,
            runId: mutation.action == .resume ? self.activeRunID : nil))
    }
}
