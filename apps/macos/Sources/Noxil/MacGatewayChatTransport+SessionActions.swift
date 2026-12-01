import Foundation
import NoxilChatUI

extension MacGatewayChatTransport {
    func loadAgents(onUpdate: @escaping NoxilChatAgentCatalogUpdate) async throws {
        // The window's first catalog load can precede its event subscription connecting.
        let serverLease = try await self.connection.acquireServerLease()
        try await self.requireCurrentOutboxGateway()
        try await self.loadAgents(ifCurrentServerLease: serverLease, onUpdate: onUpdate)
    }

    private func loadAgents(
        ifCurrentServerLease serverLease: GatewayConnection.ServerLease,
        onUpdate: NoxilChatAgentCatalogUpdate) async throws
    {
        try await NoxilChatAgentsListResponse.load(
            request: self.leasedRequest(serverLease),
            isCurrent: { await self.connection.isCurrentServerLease(serverLease) },
            onUpdate: onUpdate)
    }

    func createSession(
        key: String,
        label: String?,
        agentID: String?,
        parentSessionKey: String?,
        worktree: Bool?,
        worktreeBaseRef: String?) async throws -> NoxilChatCreateSessionResponse
    {
        guard let lease = await self.acquireNewSessionRouteLease() else {
            throw NoxilChatTransportSendError.notDispatched
        }
        return try await lease.createSession(
            key: key,
            label: label,
            agentID: agentID,
            parentSessionKey: parentSessionKey,
            worktree: worktree,
            worktreeBaseRef: worktreeBaseRef)
    }

    func acquireNewSessionRouteLease() async -> NoxilChatNewSessionRouteLease? {
        guard let serverLease = await self.connection.captureServerLease() else { return nil }
        guard await self.currentOutboxGatewayMatchesConnection() else { return nil }
        let request = self.leasedRequest(serverLease)
        return NoxilChatNewSessionRouteLease(
            loadAgents: { onUpdate in
                try await self.loadAgents(ifCurrentServerLease: serverLease, onUpdate: onUpdate)
            },
            createSession: { key, label, explicitAgentID, parentSessionKey, worktree, worktreeBaseRef in
                let agentID = explicitAgentID
                    ?? NoxilChatSessionKey.agentID(from: key)
                    ?? parentSessionKey.flatMap { NoxilChatSessionKey.agentID(from: $0) }
                let createRequest = NoxilChatGatewayRequests.createSession(
                    key: key,
                    agentID: agentID,
                    label: label,
                    parentSessionKey: parentSessionKey,
                    worktree: worktree,
                    worktreeBaseRef: worktreeBaseRef)
                let data = try await request(createRequest)
                return try JSONDecoder().decode(NoxilChatCreateSessionResponse.self, from: data)
            })
    }

    func acquireSessionGroupsRouteLease() async -> NoxilChatSessionGroupsRouteLease? {
        guard let serverLease = await self.connection.captureServerLease() else { return nil }
        guard await self.currentOutboxGatewayMatchesConnection() else { return nil }
        let request = self.leasedRequest(serverLease)
        return NoxilChatSessionGroupsRouteLease(
            listGroups: {
                let data = try await request(NoxilChatGatewayRequests.sessionGroupsList())
                return try JSONDecoder().decode(NoxilChatSessionGroupsResponse.self, from: data)
            },
            putGroups: { names in
                let data = try await request(NoxilChatGatewayRequests.sessionGroupsPut(names: names))
                return try JSONDecoder().decode(NoxilChatSessionGroupsMutationResponse.self, from: data)
            },
            renameGroup: { name, to in
                let data = try await request(NoxilChatGatewayRequests.sessionGroupsRename(name: name, to: to))
                return try JSONDecoder().decode(NoxilChatSessionGroupsMutationResponse.self, from: data)
            },
            deleteGroup: { name in
                let data = try await request(NoxilChatGatewayRequests.sessionGroupsDelete(name: name))
                return try JSONDecoder().decode(NoxilChatSessionGroupsMutationResponse.self, from: data)
            })
    }

    func acquireSessionMutationRouteLease() async -> NoxilChatSessionMutationRouteLease? {
        guard let serverLease = await self.connection.captureServerLease() else { return nil }
        guard await self.currentOutboxGatewayMatchesConnection() else { return nil }
        let unreadAckContract = await self.connection.supportsServerCapability(
            .sessionUnreadAckContract,
            ifCurrentServerLease: serverLease)
        let transport = self
        return await NoxilChatSessionMutationRouteLease(
            sessionTarget: { transport.sessionTarget(for: $0) },
            unreadAckContract: unreadAckContract,
            allowPinWrites: self.connection.supportsServerCapability(
                .personalSessionPins,
                ifCurrentServerLease: serverLease) == true,
            receivesPatchReceipts: true,
            request: self.leasedRequest(serverLease))
    }

    func requestChatSessionAction(_ request: NoxilChatGatewayRequest) async throws -> Data {
        guard let serverLease = await self.connection.captureServerLease() else {
            throw NoxilChatTransportSendError.notDispatched
        }
        try await self.requireCurrentOutboxGateway()
        return try await self.connection.request(
            request,
            ifCurrentServerLease: serverLease)
    }

    private func leasedRequest(
        _ serverLease: GatewayConnection.ServerLease)
        -> @Sendable (NoxilChatGatewayRequest) async throws -> Data
    {
        { request in
            try await self.connection.request(request, ifCurrentServerLease: serverLease)
        }
    }
}
