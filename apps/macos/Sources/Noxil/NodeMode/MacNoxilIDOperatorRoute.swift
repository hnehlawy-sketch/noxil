import Foundation
import NoxilKit
import Synchronization

/// This Mac's Noxil ID access to one claw, as recorded by its enrollment owner. Selecting
/// the claw is synchronous so a saved primary connection is recognized before any dial.
struct MacNoxilIDOperatorEnrollment: Sendable {
    let id: UUID
    let hostname: String
    /// Loads the human key and its verification hook when a route starts.
    let credential: @Sendable () async throws -> MacNoxilIDOperatorCredential
}

/// The in-process owner or member peer key for a claw, and how to re-verify the claw before a
/// dial. The key never leaves the app process, and the node transport never receives it.
struct MacNoxilIDOperatorCredential: Sendable {
    let identity: NoxilIDNodeIdentity
    /// Returns the server key and relay from a binding re-verified for this dial.
    let verifiedTarget: @Sendable () async throws -> (serverKey: String, relayURL: URL)
    /// Releases enrollment-owned resources (such as a trust store) after the route retires.
    let close: @Sendable () async -> Void
}

/// One live operator route: the tunnel the primary Gateway connection uses directly, and the
/// loopback dashboard proxy the dashboard WebView reaches with a per-launch cookie.
struct MacNoxilIDOperatorLive: Sendable {
    let generation: UInt64
    let logicalOrigin: URL
    let sessionBox: WebSocketSessionBox
    let dashboardURL: URL
    let dashboardCookie: HTTPCookie
    /// For this device's own signed membership writes (Settings); never handed to the node worker.
    let tunnel: NoxilIDNodeTunnel
}

/// Owns the Mac's chat and dashboard access to its Noxil ID claw over the human key.
@MainActor
final class MacNoxilIDOperatorRoute {
    static let shared = MacNoxilIDOperatorRoute { MacNoxilIDDeviceStore.shared.operatorEnrollment() }

    /// Synchronous guard checked while a route is prepared and after it is published.
    private final class Authority: Sendable {
        private let current = Mutex(true)

        func revoke() {
            self.current.withLock { $0 = false }
        }

        func check() throws {
            try Task.checkCancellation()
            guard self.current.withLock({ $0 }) else { throw CancellationError() }
        }
    }

    private struct Resources: Sendable {
        let tunnel: NoxilIDNodeTunnel
        let proxy: MacNoxilIDDashboardProxy
        let credential: MacNoxilIDOperatorCredential
    }

    /// The enrollment owner's current device; nil while this Mac has no Noxil ID claw.
    var enrollment: @MainActor () -> MacNoxilIDOperatorEnrollment?
    private var generation: UInt64 = 0
    private var route: (
        enrollmentID: UUID,
        authority: Authority,
        task: Task<(MacNoxilIDOperatorLive, Resources), Error>)?
    /// Read synchronously by dashboard URL derivation, which runs off the main actor.
    private nonisolated static let published = Mutex<(host: String, live: MacNoxilIDOperatorLive)?>(nil)

    init(enrollment: @escaping @MainActor () -> MacNoxilIDOperatorEnrollment? = { nil }) {
        self.enrollment = enrollment
    }

    /// The claw hostname whose primary Gateway connection this route serves, if enrolled.
    var hostname: String? {
        self.enrollment()?.hostname
    }

    /// Whether a configured Gateway URL is this Mac's Noxil ID claw.
    func serves(_ url: URL) -> Bool {
        guard let hostname = self.hostname, let host = url.host else { return false }
        return host.lowercased() == hostname.lowercased()
    }

    /// Starts or joins the route. A refused or retired route throws; the next call retries.
    func current() async throws -> MacNoxilIDOperatorLive {
        guard let enrollment = self.enrollment() else { throw NoxilIDNodeEnrollmentError.notAdmitted }
        if let route = self.route, route.enrollmentID != enrollment.id {
            self.stop()
        }
        if self.route == nil {
            self.generation &+= 1
            let generation = self.generation
            let authority = Authority()
            let invalidate: @Sendable () -> Void = { [weak self] in
                guard let self else { return }
                Task { @MainActor in await self.invalidated(authority) }
            }
            let task = Task {
                try await Self.prepare(
                    enrollment: enrollment, generation: generation, authority: authority, onInvalidated: invalidate)
            }
            self.route = (enrollment.id, authority, task)
        }
        guard let route = self.route else { throw CancellationError() }
        do {
            let (live, _) = try await route.task.value
            try route.authority.check()
            Self.published.withLock { $0 = (enrollment.hostname.lowercased(), live) }
            return live
        } catch {
            if self.route?.authority === route.authority { self.stop() }
            throw error
        }
    }

    /// A tunnel or proxy failure retires only the route it belongs to, then re-resolves chat.
    private func invalidated(_ authority: Authority) async {
        guard self.route?.authority === authority else { return }
        self.stop()
        await GatewayEndpointStore.shared.refresh()
    }

    /// Retires the route; its tunnel, proxy and credential close in the background.
    func stop() {
        guard let route = self.route else { return }
        self.route = nil
        route.authority.revoke()
        route.task.cancel()
        Self.published.withLock { $0 = nil }
        Task {
            guard let (_, resources) = try? await route.task.value else { return }
            await resources.tunnel.shutdown()
            await resources.proxy.shutdown()
            await resources.credential.close()
        }
    }

    /// The dashboard proxy URL standing in for a Gateway URL on this route, with its cookie.
    nonisolated static func dashboardRoute(for gatewayURL: URL) -> (url: URL, cookie: HTTPCookie)? {
        self.published.withLock { published in
            guard let published, gatewayURL.host?.lowercased() == published.host else { return nil }
            return (published.live.dashboardURL, published.live.dashboardCookie)
        }
    }

    private nonisolated static func prepare(
        enrollment: MacNoxilIDOperatorEnrollment,
        generation: UInt64,
        authority: Authority,
        onInvalidated: @escaping @Sendable () -> Void) async throws
        -> (MacNoxilIDOperatorLive, Resources)
    {
        let credential = try await enrollment.credential()
        do {
            let relayURL = try await credential.verifiedTarget().relayURL
            guard let origin = URL(string: "wss://\(enrollment.hostname)/") else {
                throw NoxilIDNodeEnrollmentError.wrongHost
            }
            try authority.check()
            let endpoint = try await NoxilIDNodeNativeEndpoint.bind(
                identity: credential.identity, relayURL: relayURL)
            let tunnel = NoxilIDNodeTunnel(
                endpoint: endpoint,
                verifiedServerKey: {
                    let refreshed = try await credential.verifiedTarget()
                    // The endpoint and tunnel bind one relay; a moved relay needs a new route.
                    guard refreshed.relayURL == relayURL else {
                        onInvalidated()
                        throw NoxilIDNodeTransportError.closed
                    }
                    return refreshed.serverKey
                },
                relayURL: relayURL)
            do {
                let proxy = try await MacNoxilIDDashboardProxy.start(
                    tunnel: tunnel, logicalOrigin: origin, onUnexpectedStop: onInvalidated)
                do {
                    try authority.check()
                } catch {
                    await proxy.shutdown()
                    throw error
                }
                let live = MacNoxilIDOperatorLive(
                    generation: generation,
                    logicalOrigin: origin,
                    sessionBox: WebSocketSessionBox(session: NoxilIDNodeWebSocketSession(
                        tunnel: tunnel, logicalOrigin: origin, role: .operator)),
                    dashboardURL: proxy.baseURL,
                    dashboardCookie: proxy.cookie,
                    tunnel: tunnel)
                return (live, Resources(tunnel: tunnel, proxy: proxy, credential: credential))
            } catch {
                await tunnel.shutdown()
                throw error
            }
        } catch {
            await credential.close()
            throw error
        }
    }
}
