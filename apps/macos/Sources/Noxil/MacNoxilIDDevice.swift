import Foundation
import NoxilKit

/// This Mac as an Noxil ID device of one claw. Preferences select it; D, W and W_node live in
/// their own Keychain items and the pin and restart inputs in the native trust store.
struct MacNoxilIDDevice: Equatable {
    enum Approval: String { case device, recoveryKit, invite }

    let hostname: String
    let clawID: String
    let discoveryOrigin: URL
    /// Selects D, W and the device's trust row.
    let deviceEnrollmentID: UUID
    /// Selects W_node and its trust row while this Mac runs tools for the claw.
    var nodeEnrollmentID: UUID?
    let approvedWith: Approval
    /// The invite's role when this Mac joined as a member; nil for an owner device. Members have
    /// no node and none of the owner's device actions.
    var memberRole: String?
    /// The Noxil ID account a member device joined for. Only its Discovery session can tell that
    /// the claw no longer lists this member; another account's session is asked to sign in again.
    var memberAccountID: String?

    var admission: NoxilIDAdmission {
        self.memberRole == nil ? .owner : .member
    }
}

/// A member join waiting for an owner's approval. D and W are already in the Keychain under
/// `deviceEnrollmentID`; the redemption is with the claw's Gateway.
struct MacNoxilIDPendingJoin: Equatable {
    let hostname: String
    let clawID: String
    let rootFingerprint: String
    let discoveryOrigin: URL
    let deviceEnrollmentID: UUID
    /// The Noxil ID account the request was sent for; another account's sign-in does not resume it.
    let accountID: String
    let requestedAt: Date

    /// A redemption no owner decided on expires at the Gateway after seven days.
    func expired(now: Date = Date()) -> Bool {
        now.timeIntervalSince(self.requestedAt) >= 7 * 86400
    }
}

/// Owns which claw this Mac is an owner or member device of, its Discovery session and the Keychain keys.
/// The node worker only ever receives W_node through the node coordinator's selection.
@MainActor
final class MacNoxilIDDeviceStore {
    static let shared = MacNoxilIDDeviceStore(
        defaults: AppDefaults.standard,
        databaseURL: MacNodeNoxilIDSelectionStore.shared.databaseURL)

    private var localRemoval: UUID?
    private let defaults: UserDefaults
    private let removalKey = "noxil.mac.noxilID.lastRemoval"
    private let pendingKey = "noxil.mac.noxilID.pendingJoin"
    private let key = "noxil.mac.noxilID.device"
    let databaseURL: URL

    init(defaults: UserDefaults, databaseURL: URL) {
        self.defaults = defaults
        self.databaseURL = databaseURL
    }

    func load() -> MacNoxilIDDevice? {
        guard let fields = self.defaults.dictionary(forKey: self.key) as? [String: String],
              let hostname = fields["hostname"], let clawID = fields["clawID"],
              let origin = fields["discoveryOrigin"].flatMap(URL.init(string:)),
              let device = fields["deviceEnrollmentID"].flatMap(UUID.init(uuidString:)),
              let approval = fields["approvedWith"].flatMap(MacNoxilIDDevice.Approval.init(rawValue:))
        else { return nil }
        return .init(
            hostname: hostname,
            clawID: clawID,
            discoveryOrigin: origin,
            deviceEnrollmentID: device,
            nodeEnrollmentID: fields["nodeEnrollmentID"].flatMap(UUID.init(uuidString:)),
            approvedWith: approval,
            memberRole: fields["memberRole"],
            memberAccountID: fields["memberAccountID"])
    }

    func save(_ device: MacNoxilIDDevice?) {
        guard let device else {
            self.defaults.removeObject(forKey: self.key)
            return
        }
        var fields = [
            "hostname": device.hostname,
            "clawID": device.clawID,
            "discoveryOrigin": device.discoveryOrigin.absoluteString,
            "deviceEnrollmentID": device.deviceEnrollmentID.uuidString,
            "approvedWith": device.approvedWith.rawValue,
        ]
        fields["nodeEnrollmentID"] = device.nodeEnrollmentID?.uuidString
        fields["memberRole"] = device.memberRole
        fields["memberAccountID"] = device.memberAccountID
        self.defaults.set(fields, forKey: self.key)
        self.clearRemoval()
    }

    func pendingJoin() -> MacNoxilIDPendingJoin? {
        guard let fields = self.defaults.dictionary(forKey: self.pendingKey),
              let hostname = fields["hostname"] as? String, let clawID = fields["clawID"] as? String,
              let root = fields["rootFingerprint"] as? String,
              let origin = (fields["discoveryOrigin"] as? String).flatMap(URL.init(string:)),
              let device = (fields["deviceEnrollmentID"] as? String).flatMap(UUID.init(uuidString:)),
              let account = fields["accountID"] as? String, let requested = fields["requestedAt"] as? Double
        else { return nil }
        return .init(
            hostname: hostname,
            clawID: clawID,
            rootFingerprint: root,
            discoveryOrigin: origin,
            deviceEnrollmentID: device,
            accountID: account,
            requestedAt: Date(timeIntervalSince1970: requested))
    }

    func savePendingJoin(_ join: MacNoxilIDPendingJoin?) {
        guard let join else {
            self.defaults.removeObject(forKey: self.pendingKey)
            return
        }
        self.defaults.set([
            "hostname": join.hostname, "clawID": join.clawID, "rootFingerprint": join.rootFingerprint,
            "discoveryOrigin": join.discoveryOrigin.absoluteString,
            "deviceEnrollmentID": join.deviceEnrollmentID.uuidString, "accountID": join.accountID,
            "requestedAt": join.requestedAt.timeIntervalSince1970,
        ], forKey: self.pendingKey)
    }

    func lastRemoval() -> MacNoxilIDRemoval? {
        guard let fields = self.defaults.dictionary(forKey: self.removalKey),
              let hostname = fields["hostname"] as? String,
              let timestamp = fields["timestamp"] as? Double,
              let origin = (fields["origin"] as? String).flatMap(MacNoxilIDRemoval.Origin.init(rawValue:))
        else { return nil }
        return .init(
            hostname: hostname,
            date: Date(timeIntervalSince1970: timestamp),
            origin: origin,
            member: fields["member"] as? Bool ?? false)
    }

    func clearRemoval() {
        self.defaults.removeObject(forKey: self.removalKey)
    }

    /// Retain the local intent while the signed revocation and its lost-response verification run.
    func beginLocalRemoval(_ device: MacNoxilIDDevice) {
        self.localRemoval = device.deviceEnrollmentID
    }

    func endLocalRemoval(_ device: MacNoxilIDDevice) {
        if self.localRemoval == device.deviceEnrollmentID { self.localRemoval = nil }
    }

    /// Both local removal and a verified remote removal retire the same device-local state.
    func remove(
        _ device: MacNoxilIDDevice,
        origin: MacNoxilIDRemoval.Origin,
        now: Date = Date(),
        stopRoute: () -> Void = { MacNoxilIDOperatorRoute.shared.stop() },
        deselectNode: () -> Void = { MacNodeModeCoordinator.shared.selectNoxilIDTarget(nil) },
        forgetKeys: ((MacNoxilIDDevice) async -> Void)? = nil,
        clearPrimary: () -> Void = { try? AppStateStore.shared.setPrimaryGateway(.clear) }) async
    {
        guard let current = self.load(), current.deviceEnrollmentID == device.deviceEnrollmentID else { return }
        let device = current
        let removal = MacNoxilIDRemoval(
            hostname: device.hostname,
            date: now,
            origin: self.localRemoval == device.deviceEnrollmentID ? .here : origin,
            member: device.memberRole != nil)
        self.defaults.set([
            "hostname": removal.hostname, "shortName": removal.shortName,
            "timestamp": removal.date.timeIntervalSince1970, "origin": removal.origin.rawValue,
            "member": removal.member,
        ], forKey: self.removalKey)
        stopRoute()
        deselectNode()
        self.save(nil)
        if forgetKeys == nil { self.saveSession(nil) }
        clearPrimary()
        if let forgetKeys {
            await forgetKeys(device)
        } else {
            await self.forgetKeys(device)
        }
    }

    /// The node coordinator's selection for this device's W_node, if it runs tools.
    func nodeTarget(_ device: MacNoxilIDDevice) -> MacNodeNoxilIDTarget? {
        device.nodeEnrollmentID.map {
            MacNodeNoxilIDTarget(
                hostname: device.hostname,
                enrollmentID: $0,
                databaseURL: self.databaseURL,
                identityStore: NoxilIDNodeIdentityKeychainStore(enrollmentID: $0, purpose: .node))
        }
    }

    /// What the operator route dials with: W, re-verified against the pin before every dial. The
    /// node key and Discovery session are read again for each verification, so turning tools on or
    /// off, or signing in again, takes effect without replacing the route.
    func operatorEnrollment() -> MacNoxilIDOperatorEnrollment? {
        guard let device = self.load() else { return nil }
        let databaseURL = self.databaseURL
        return .init(id: device.deviceEnrollmentID, hostname: device.hostname) {
            let peer = try await NoxilIDNodeIdentity.loadOrCreate(store: NoxilIDNodeIdentityKeychainStore(
                enrollmentID: device.deviceEnrollmentID, purpose: .devicePeer))
            let store = NoxilIDNodeNativeTrustStore(
                databaseURL: databaseURL, enrollmentID: device.deviceEnrollmentID, assertCurrent: {})
            return MacNoxilIDOperatorCredential(
                identity: peer,
                verifiedTarget: {
                    let (nodeID, session) = await MainActor.run {
                        (self.load()?.nodeEnrollmentID, self.session(for: device))
                    }
                    let node = try await nodeID.asyncMap {
                        try await NoxilIDNodeIdentity.loadOrCreate(
                            store: NoxilIDNodeIdentityKeychainStore(enrollmentID: $0, purpose: .node))
                    }
                    do {
                        let target = try await NoxilIDDeviceRoute.refresh(
                            hostname: device.hostname,
                            discoveryOrigin: device.discoveryOrigin,
                            peer: peer,
                            admission: device.admission,
                            node: node,
                            session: session,
                            store: store)
                        return (target.serverKey, target.relayURL)
                    } catch NoxilIDNodeEnrollmentError.notAdmitted {
                        await self.remove(device, origin: .elsewhere)
                        throw NoxilIDNodeEnrollmentError.notAdmitted
                    }
                },
                close: { await store.close() })
        }
    }

    /// D for this device's own membership writes; it never crosses the node bridge.
    func deviceKey(_ device: MacNoxilIDDevice) async throws -> NoxilIDNodeIdentity {
        try await NoxilIDNodeIdentity.loadOrCreate(store: NoxilIDNodeIdentityKeychainStore(
            enrollmentID: device.deviceEnrollmentID, purpose: .device))
    }

    /// Deletes only the retired enrollment's keys, not a newly joined device's preferences.
    private func forgetKeys(_ device: MacNoxilIDDevice) async {
        await Self.forgetKeys(device: device.deviceEnrollmentID, node: device.nodeEnrollmentID)
    }

    /// Deletes D and W (and W_node) of one enrollment from the Keychain.
    static func forgetKeys(device: UUID, node: UUID? = nil) async {
        var stores = [
            NoxilIDNodeIdentityKeychainStore(enrollmentID: device, purpose: .device),
            NoxilIDNodeIdentityKeychainStore(enrollmentID: device, purpose: .devicePeer),
        ]
        if let node {
            stores.append(NoxilIDNodeIdentityKeychainStore(enrollmentID: node, purpose: .node))
        }
        for store in stores {
            try? await store.delete()
        }
    }

    // MARK: Discovery session (Keychain, device-only; it authenticates the person to Discovery only)

    private var sessionService: String {
        AppProfile.current.keychainService(base: "ai.noxil.noxil-id-session")
    }

    func session() -> NoxilIDDiscoverySession? {
        guard let text = GenericPasswordKeychainStore.loadString(service: self.sessionService, account: "discovery"),
              let fields = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let token = fields["token"] as? String, let account = fields["account_id"] as? String,
              let expires = (fields["expires_at"] as? NSNumber)?.int64Value,
              expires > Int64(Date().timeIntervalSince1970)
        else { return nil }
        return .init(token: token, accountID: account, email: fields["email"] as? String, expiresAt: expires)
    }

    /// The saved Discovery session when it may re-read this device's claw: a member device's own
    /// account only.
    func session(for device: MacNoxilIDDevice) -> NoxilIDDiscoverySession? {
        guard let session = self.session() else { return nil }
        if let account = device.memberAccountID, account != session.accountID { return nil }
        return session
    }

    func saveSession(_ session: NoxilIDDiscoverySession?) {
        guard let session else {
            GenericPasswordKeychainStore.delete(service: self.sessionService, account: "discovery")
            return
        }
        var fields: [String: Any] = [
            "token": session.token, "account_id": session.accountID, "expires_at": session.expiresAt,
        ]
        fields["email"] = session.email
        guard let data = try? JSONSerialization.data(withJSONObject: fields),
              let text = String(data: data, encoding: .utf8) else { return }
        GenericPasswordKeychainStore.saveString(text, service: self.sessionService, account: "discovery")
    }
}

extension Optional {
    fileprivate func asyncMap<T>(_ transform: (Wrapped) async throws -> T) async rethrows -> T? {
        guard let self else { return nil }
        return try await transform(self)
    }
}
