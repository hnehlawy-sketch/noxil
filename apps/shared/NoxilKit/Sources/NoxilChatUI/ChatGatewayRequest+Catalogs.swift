#if os(macOS)
import Foundation
import NoxilProtocol

@MainActor
public protocol NoxilSidebarCatalogTransport {
    func catalogEvents() async -> AsyncStream<NoxilSidebarCatalogEvent>
}

public enum NoxilSidebarCatalogEvent: Sendable {
    case connected(NoxilSidebarCatalogConnection), disconnected, unavailable
}

@MainActor
public struct NoxilSidebarCatalogConnection {
    let profileID: String
    let allowsArchive: Bool
    let request: (NoxilChatGatewayRequest) async throws -> Data
    let isCurrent: () -> Bool
    let openSources: () -> Void

    public init(
        profileID: String,
        allowsArchive: Bool,
        request: @escaping @MainActor (NoxilChatGatewayRequest) async throws -> Data,
        isCurrent: @escaping @MainActor () -> Bool,
        openSources: @escaping @MainActor () -> Void)
    {
        self.profileID = profileID
        self.allowsArchive = allowsArchive
        self.request = request
        self.isCurrent = isCurrent
        self.openSources = openSources
    }
}

extension NoxilChatGatewayRequest {
    static func catalogList(agentID: String, catalogID: String? = nil, cursors: [String: String] = [:])
        -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = ["agentId": .init(agentID), "limitPerHost": .init(40)]
        if let catalogID { params["catalogId"] = .init(catalogID) }
        if !cursors.isEmpty {
            params["cursors"] = .init(cursors)
            params["hostIds"] = .init(cursors.keys.sorted())
        }
        return .init(method: "sessions.catalog.list", params: params, timeoutMs: 30000)
    }

    static func catalogArchive(agentID: String, catalogID: String, hostID: String, row: SessionCatalogSession)
        -> NoxilChatGatewayRequest
    {
        var params: [String: AnyCodable] = [
            "agentId": .init(agentID), "catalogId": .init(catalogID), "hostId": .init(hostID),
            "threadId": .init(row.threadid), "confirmNoOtherRunner": .init(true),
        ]
        if let home = row.sourcehomeid { params["sourceHomeId"] = .init(home) }
        return .init(method: "sessions.catalog.archive", params: params, timeoutMs: 30000)
    }
}
#endif
