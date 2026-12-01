import Foundation
import NoxilKit
import Synchronization

/// Restart inputs select the existing enrollment and identity, never grant a dial.
struct MacNodeNoxilIDTarget: Sendable {
    let hostname: String
    let enrollmentID: UUID
    let databaseURL: URL
    let identityStore: any NoxilIDNodeIdentityStore
}

/// Synchronous guard shared with SQLite while the coordinator retires a route.
final class MacNodeNoxilIDRouteAuthority: Sendable {
    private let current = Mutex(true)

    func revoke() {
        self.current.withLock { $0 = false }
    }

    func check() throws {
        try Task.checkCancellation()
        guard self.current.withLock({ $0 }) else { throw CancellationError() }
    }
}

/// Resources for one node route. The node coordinator owns their lifetime; operator
/// connections never receive this session or the node's identity.
final class MacNodeNoxilIDTransport: Sendable {
    let logicalOrigin: URL
    let clawID: String
    let sessionBox: WebSocketSessionBox
    let workerGatewayURL: String
    private let tunnel: NoxilIDNodeTunnel
    private let bridge: MacNodeNoxilIDBridge
    private let trustStore: NoxilIDNodeNativeTrustStore

    private init(
        logicalOrigin: URL,
        clawID: String,
        tunnel: NoxilIDNodeTunnel,
        bridge: MacNodeNoxilIDBridge,
        trustStore: NoxilIDNodeNativeTrustStore)
    {
        self.logicalOrigin = logicalOrigin
        self.clawID = clawID
        self.trustStore = trustStore
        self.tunnel = tunnel
        self.bridge = bridge
        self.workerGatewayURL = bridge.gatewayURL
        self.sessionBox = WebSocketSessionBox(session: NoxilIDNodeWebSocketSession(
            tunnel: tunnel, logicalOrigin: logicalOrigin))
    }

    /// Saved enrollment selects W and its pinned target, but is not dialing authority.
    /// The store's lifecycle guard remains authoritative throughout preparation.
    static func prepare(
        selection: MacNodeNoxilIDTarget,
        authority: MacNodeNoxilIDRouteAuthority,
        onInvalidated: @escaping @Sendable () -> Void) async throws -> MacNodeNoxilIDTransport
    {
        let store = NoxilIDNodeNativeTrustStore(
            databaseURL: selection.databaseURL,
            enrollmentID: selection.enrollmentID,
            assertCurrent: { try authority.check() })
        do {
            return try await self.prepare(
                selection: selection, trustStore: store, onInvalidated: onInvalidated)
        } catch {
            await store.close()
            throw error
        }
    }

    private static func prepare(
        selection: MacNodeNoxilIDTarget,
        trustStore: NoxilIDNodeNativeTrustStore,
        onInvalidated: @escaping @Sendable () -> Void) async throws -> MacNodeNoxilIDTransport
    {
        let hostname = selection.hostname
        guard let enrollment = try await trustStore.savedEnrollment(hostname: hostname),
              enrollment.enrollmentID == selection.enrollmentID
        else {
            throw NoxilIDNodeEnrollmentError.notAdmitted
        }
        let identity = try await NoxilIDNodeIdentity.loadOrCreate(store: selection.identityStore)
        let client = NoxilIDNodeEnrollmentClient(trustStore: trustStore)
        let target = try await client.refresh(hostname: hostname, enrollment: enrollment, identity: identity)
        guard let origin = URL(string: "wss://\(target.hostname)/") else {
            throw NoxilIDNodeEnrollmentError.wrongHost
        }
        try Task.checkCancellation()
        let endpoint = try await NoxilIDNodeNativeEndpoint.bind(identity: identity, relayURL: target.relayURL)
        let tunnel = self.makeTunnel(
            endpoint: endpoint,
            relayURL: target.relayURL,
            verifiedTarget: {
                let refreshed = try await client.refresh(hostname: hostname, enrollment: enrollment, identity: identity)
                return (refreshed.serverKey, refreshed.relayURL)
            }, onInvalidated: onInvalidated)
        do {
            let bridge = try await MacNodeNoxilIDBridge.start(
                tunnel: tunnel,
                logicalOrigin: origin,
                onUnexpectedStop: onInvalidated)
            do {
                try Task.checkCancellation()
                return MacNodeNoxilIDTransport(
                    logicalOrigin: origin,
                    clawID: target.state.clawID,
                    tunnel: tunnel,
                    bridge: bridge,
                    trustStore: trustStore)
            } catch {
                await bridge.shutdown()
                throw error
            }
        } catch {
            await tunnel.shutdown()
            throw error
        }
    }

    static func makeTunnel(
        endpoint: any NoxilIDNodeEndpoint,
        relayURL: URL,
        verifiedTarget: @escaping @Sendable () async throws -> (serverKey: String, relayURL: URL),
        onInvalidated: @escaping @Sendable () -> Void) -> NoxilIDNodeTunnel
    {
        NoxilIDNodeTunnel(
            endpoint: endpoint,
            verifiedServerKey: {
                let refreshed = try await verifiedTarget()
                // The endpoint and tunnel bind one relay; the coordinator must replace both.
                guard refreshed.relayURL == relayURL else {
                    onInvalidated()
                    throw NoxilIDNodeTransportError.closed
                }
                return refreshed.serverKey
            }, relayURL: relayURL)
    }

    func shutdown() async {
        // Release upstream reads before draining the local bridge's accepted handlers.
        await self.tunnel.shutdown()
        await self.bridge.shutdown()
        await self.trustStore.close()
    }
}
