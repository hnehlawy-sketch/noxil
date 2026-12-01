import CryptoKit
import Foundation
import Testing
@testable import NoxilKit

/// Member invite redemption against the TypeScript protocol vectors and a scripted Discovery.
struct NoxilIDMemberJoinTests {
    private struct Vectors {
        let json: NoxilIDCanonicalJSON
        let root: NoxilIDNodeIdentity

        init() throws {
            func load(_ name: String) throws -> NoxilIDCanonicalJSON {
                let url = try #require(Bundle.module.url(
                    forResource: name, withExtension: "json", subdirectory: "Fixtures"))
                return try NoxilIDCanonicalJSON.parse(Data(contentsOf: url))
            }
            self.json = try load("NoxilIDMemberJoin")
            guard case let .object(owner) = try load("NoxilIDOwnerEnrollment"), case let .object(kit)? = owner["kit"]
            else { throw NoxilIDNodeEnrollmentError.malformed }
            self.root = try NoxilIDNodeIdentity(seed: NoxilIDNodeIdentity.unhex(kit["root_seed_hex"]!.text()))
        }

        func value(_ path: String...) throws -> NoxilIDCanonicalJSON {
            var current = self.json
            for key in path {
                guard case let .object(fields) = current, let next = fields[key] else {
                    throw NoxilIDNodeEnrollmentError.malformed
                }
                current = next
            }
            return current
        }

        func text(_ path: String...) throws -> String {
            var current = self.json
            for key in path {
                guard case let .object(fields) = current, let next = fields[key] else {
                    throw NoxilIDNodeEnrollmentError.malformed
                }
                current = next
            }
            return try current.text()
        }

        func identity(_ key: String) throws -> NoxilIDNodeIdentity {
            try NoxilIDNodeIdentity(seed: NoxilIDNodeIdentity.unhex(self.text("keys", key)))
        }

        var now: Int64 {
            get throws { try self.value("now").number() }
        }
    }

    private static let session = NoxilIDDiscoverySession(
        token: "ds_fixture", accountID: "acct_bob", email: "bob@example.test", expiresAt: 9_999_999_999)

    @Test func `invite link and redemption match the TypeScript vectors`() throws {
        let vectors = try Vectors()
        var link = try NoxilIDInviteLink(vectors.text("invite", "link"))
        #expect(try link.hostname == vectors.text("hostname"))
        #expect(try link.inviteID == vectors.text("invite", "invite_id"))
        #expect(try link.rootFingerprint == vectors.text("invite", "root_fp"))
        #expect(try NoxilIDStatement.fingerprint(vectors.root.signingKey) == link.rootFingerprint)
        let device = try vectors.identity("device_seed_hex")
        let peer = try vectors.identity("peer_seed_hex")
        let redemption = try NoxilIDMemberJoinClient.redemption(
            link: &link, clawID: vectors.text("claw_id"), accountID: vectors.text("account_id"), device: device,
            peer: peer, label: vectors.text("label"), now: vectors.now)
        let expected = try vectors.value("redemption")
        // CryptoKit's Ed25519 signatures are randomized: both must verify over identical bytes.
        let fields: Set = ["v", "type", "body", "signer", "alg", "sig"]
        var mine = try redemption.fields(fields)
        var theirs = try expected.fields(fields)
        _ = try NoxilIDNodeTrust.envelope(redemption, type: "InviteRedemption", signer: device.signingKey)
        _ = try NoxilIDNodeTrust.envelope(expected, type: "InviteRedemption", signer: device.signingKey)
        mine["sig"] = nil
        theirs["sig"] = nil
        #expect(NoxilIDCanonicalJSON.object(mine).encoded == NoxilIDCanonicalJSON.object(theirs).encoded)
    }

    @Test func `only a whole https join link is an invite`() throws {
        let vectors = try Vectors()
        let link = try vectors.text("invite", "link")
        let fragment = try #require(link.split(separator: "#").last)
        #expect(try NoxilIDInviteLink("  \(link)\n").hostname == "team-k7x2q.crabd.me")
        #expect(try NoxilIDInviteLink(link + "&x=1").inviteID == vectors.text("invite", "invite_id"))
        for bad in [
            link.replacingOccurrences(of: "https://", with: "http://"),
            link.replacingOccurrences(of: "/join#", with: "/joined#"),
            link.replacingOccurrences(of: "/join#", with: "/join?x=1#"),
            link + "&r=" + String(repeating: "0", count: 64),
            "https://team-k7x2q.crabd.me/join#" + fragment.replacingOccurrences(of: "BwcH", with: "Bw"),
            "https://team-k7x2q.crabd.me/join#" + fragment.replacingOccurrences(of: "&r=", with: "&q="),
            "noxil-node://join#" + fragment,
        ] {
            #expect(throws: NoxilIDNodeEnrollmentError.invalidLink) { try NoxilIDInviteLink(bad) }
        }
    }

    @Test func `an invitee redeems through a join ticket and joins once an owner approves`() async throws {
        let vectors = try Vectors()
        let peer = try vectors.identity("peer_seed_hex")
        let discovery = try Discovery(vectors: vectors, peer: peer.peerKey)
        let trust = TrustStore()
        let client = try NoxilIDMemberJoinClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), trustStore: trust, http: discovery,
            now: { (try? vectors.now) ?? 0 })
        var link = try NoxilIDInviteLink(vectors.text("invite", "link"))
        let clawID = try await client.clawID(hostname: link.hostname, session: Self.session)
        #expect(try clawID == vectors.text("claw_id"))
        try await client.bind(
            session: Self.session, device: vectors.identity("device_seed_hex"), peer: peer, label: "Example Mac")
        try await client.redeem(
            &link, clawID: clawID, session: Self.session, device: vectors.identity("device_seed_hex"), peer: peer,
            label: "Example Mac")
        let devicePub = try vectors.text("keys", "device_pub")
        #expect(await discovery.bound == [devicePub])
        let mail = try #require(await discovery.mail.first)
        #expect(mail["to"] == .string("gateway"))
        let payload = try #require(mail["payload"]).fields(["kind", "redemption"])
        #expect(payload["kind"] == .string("invite_redemption"))
        let sent = try #require(payload["redemption"]).fields(["v", "type", "body", "signer", "alg", "sig"])["body"]
        #expect(try sent?.fields([
            "claw_id", "invite_id", "account_id", "device_pub", "peer_key", "label", "proof", "requested_at",
        ])["label"] == .string("Example Mac"))
        let redemption = try #require(payload["redemption"])
        _ = try NoxilIDNodeTrust.envelope(redemption, type: "InviteRedemption", signer: devicePub)
        // Pending: the account does not belong to the claw yet, then an approval lists W.
        let pending = try await client.admitted(
            hostname: link.hostname, clawID: clawID, rootFingerprint: link.rootFingerprint, session: Self.session,
            peer: peer)
        #expect(pending == nil)
        #expect(await trust.saved == nil)
        try await discovery.approve(role: "viewer")
        let joined = try await client.admitted(
            hostname: link.hostname, clawID: clawID, rootFingerprint: link.rootFingerprint, session: Self.session,
            peer: peer)
        #expect(joined?.role == "viewer")
        #expect(await trust.saved?.peerKey == peer.peerKey)
    }

    @Test func `a claw under another root never pins the member`() async throws {
        let vectors = try Vectors()
        let peer = try vectors.identity("peer_seed_hex")
        let discovery = try Discovery(vectors: vectors, peer: peer.peerKey)
        try await discovery.approve(role: "operator")
        let trust = TrustStore()
        let client = try NoxilIDMemberJoinClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), trustStore: trust, http: discovery,
            now: { (try? vectors.now) ?? 0 })
        await #expect(throws: NoxilIDNodeEnrollmentError.rootMismatch) {
            try await client.admitted(
                hostname: vectors.text("hostname"), clawID: vectors.text("claw_id"),
                rootFingerprint: "fp:" + String(repeating: "ab", count: 32), session: Self.session, peer: peer)
        }
        #expect(await trust.saved == nil)
    }

    @Test(arguments: [NoxilIDAdmission.member, .owner])
    func `a claw Discovery hides is a removal only for a member`(admission: NoxilIDAdmission) async throws {
        let vectors = try Vectors()
        let trust = TrustStore()
        try await trust.observe(hostname: vectors.text("hostname"), state: .init(
            clawID: vectors.text("claw_id"), rootFingerprint: vectors.text("invite", "root_fp"), bindingSequence: 1,
            snapshotSequence: 1, snapshotIssuedAt: vectors.now, snapshotBindingSequence: 1))
        let refresh = {
            try await NoxilIDDeviceRoute.refresh(
                hostname: vectors.text("hostname"),
                discoveryOrigin: #require(URL(string: "https://discovery.example")),
                peer: vectors.identity("peer_seed_hex"), admission: admission, node: nil, session: Self.session,
                store: trust, http: Hidden(), now: { (try? vectors.now) ?? 0 })
        }
        if admission == .member {
            await #expect(throws: NoxilIDNodeEnrollmentError.notAdmitted) { _ = try await refresh() }
        } else {
            await #expect(throws: NoxilIDNodeEnrollmentError.discoveryRejected(404)) {
                _ = try await refresh()
            }
        }
    }

    private struct Hidden: NoxilIDNodeEnrollmentHTTP {
        func send(_: URLRequest) async throws -> NoxilIDNodeEnrollmentHTTPResponse {
            .init(status: 404, body: Data(#"{"error":{"code":"not_found","message":"hidden"}}"#.utf8))
        }
    }

    private actor TrustStore: NoxilIDNodeTrustStore {
        var saved: NoxilIDNodeTrustTarget?
        var observed: NoxilIDNodeTrustState?
        func load(hostname _: String) -> NoxilIDNodeTrustState? {
            self.observed
        }

        func observe(hostname _: String, state: NoxilIDNodeTrustState) throws {
            self.observed = try NoxilIDNodeTrust.mergeObservation(state, with: self.observed)
        }

        func commit(_ target: NoxilIDNodeTrustTarget) throws {
            try NoxilIDNodeTrust.validateCommit(target.state, replacing: self.observed)
            self.observed = target.state
            self.saved = target
        }
    }

    /// A scripted Discovery: the account reaches the claw only through a join ticket until an owner
    /// approves, then lists it and serves its descriptor and a snapshot naming this W as a member.
    private actor Discovery: NoxilIDNodeEnrollmentHTTP {
        private let vectors: Vectors
        private let peer: String
        private let gateway = Curve25519.Signing.PrivateKey()
        private var role: String?
        private(set) var bound: [String] = []
        private(set) var mail: [[String: NoxilIDCanonicalJSON]] = []

        init(vectors: Vectors, peer: String) throws {
            self.vectors = vectors
            self.peer = peer
        }

        func approve(role: String) throws {
            self.role = role
        }

        func send(_ request: URLRequest) async throws -> NoxilIDNodeEnrollmentHTTPResponse {
            let clawID = try self.vectors.text("claw_id")
            let hostname = try self.vectors.text("hostname")
            let ok = { (body: NoxilIDCanonicalJSON) in
                NoxilIDNodeEnrollmentHTTPResponse(status: 200, body: body.encoded)
            }
            let hidden = NoxilIDNodeEnrollmentHTTPResponse(status: 404, body: Data())
            switch (request.httpMethod ?? "GET", request.url?.path ?? "") {
            case ("GET", "/v1/claws"):
                let claws: [NoxilIDCanonicalJSON] = self.role.map { role in [.object([
                    "claw_id": .string(clawID), "hostname": .string(hostname), "relationship": .string("member"),
                    "role": .string(role), "online": .bool(true),
                ])] } ?? []
                return ok(.object(["claws": .array(claws)]))
            case ("POST", "/v1/join-tickets"):
                let body = try NoxilIDCanonicalJSON.parse(request.httpBody ?? Data()).fields(["hostname"])
                guard body["hostname"] == .string(hostname) else { return hidden }
                return .init(status: 201, body: NoxilIDCanonicalJSON.object([
                    "ticket": .string("dt_unused"), "origin": .string("https://\(hostname)"),
                    "expires_at": .integer(1), "claw_id": .string(clawID),
                ]).encoded)
            case ("POST", "/v1/devices"):
                #expect(request.value(forHTTPHeaderField: "noxil-signature") != nil)
                let body = try NoxilIDCanonicalJSON.parse(request.httpBody ?? Data())
                    .fields(["device_pub", "peer_key", "label", "ts", "peer_key_proof"])
                try self.bound.append(body["device_pub"]!.text())
                return .init(status: 201, body: Data("{}".utf8))
            case let ("POST", path) where path == "/v1/claws/\(clawID)/mailbox":
                #expect(request.value(forHTTPHeaderField: "noxil-signature") != nil)
                let mail = try NoxilIDCanonicalJSON.parse(request.httpBody ?? Data())
                try self.mail.append(mail.fields(["to", "payload"]))
                return .init(status: 201, body: Data(#"{"message_id":"m","expires_at":1}"#.utf8))
            case let ("GET", path) where path.hasSuffix("/descriptor") && self.role != nil:
                return try ok(.object(["descriptor": self.descriptor()]))
            case let ("GET", path) where path.hasSuffix("/snapshot") && self.role != nil:
                return try ok(.object(["snapshot": self.snapshot()]))
            default:
                return hidden
            }
        }

        private func descriptor() throws -> NoxilIDCanonicalJSON {
            let now = try self.vectors.now
            let gateway = "ed25519:" + NoxilIDNodeIdentity.hex(self.gateway.publicKey.rawRepresentation)
            let binding = try NoxilIDStatement.sign("ServerBinding", body: .object([
                "claw_id": .string(self.vectors.text("claw_id")), "hostname": .string(self.vectors.text("hostname")),
                "k_srv": .string("iroh:" + String(repeating: "5", count: 64)), "k_gw": .string(gateway),
                "binding_seq": .integer(1), "root_epoch": .integer(1), "issued_at": .integer(now),
            ]), signer: self.vectors.root)
            return try .object([
                "v": .integer(1), "claw_id": .string(self.vectors.text("claw_id")), "transport": .string("iroh"),
                "relay_url": .string("https://relay.example.test"), "root_pub": .string(self.vectors.root.signingKey),
                "binding": binding, "published_at": .integer(now),
            ])
        }

        private func snapshot() throws -> NoxilIDCanonicalJSON {
            let body = try NoxilIDCanonicalJSON.object([
                "claw_id": .string(self.vectors.text("claw_id")), "seq": .integer(2), "binding_seq": .integer(1),
                "issued_at": .integer(self.vectors.now), "owner_devices": .array([]), "owner_peer_keys": .array([]),
                "node_peer_keys": .array([]),
                "members": .array([.object([
                    "account_id": .string("acct_bob"), "role": .string(self.role ?? "operator"),
                    "peer_keys": .array([.string(self.peer)]),
                ])]),
                "protocols": .object(["statement": .array([.integer(1)]), "descriptor": .array([.integer(1)])]),
            ])
            let signature = try self.gateway.signature(
                for: Data("noxil/MembershipSnapshot/v1\0".utf8) + body.encoded)
            return .object([
                "v": .integer(1), "type": .string("MembershipSnapshot"), "body": body,
                "signer": .string("ed25519:" + NoxilIDNodeIdentity.hex(self.gateway.publicKey.rawRepresentation)),
                "alg": .string("ed25519"), "sig": .string(NoxilIDNodeIdentity.base64URL(signature)),
            ])
        }
    }
}
