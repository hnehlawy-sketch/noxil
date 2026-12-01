import CryptoKit
import Foundation
import Synchronization
import Testing
@testable import NoxilKit

/// Sign-in-first owner enrollment against the TypeScript protocol vectors and a scripted Discovery.
struct NoxilIDOwnerEnrollmentTests {
    private struct Vectors {
        let json: [String: NoxilIDCanonicalJSON]
        let node: [String: NoxilIDCanonicalJSON]

        init() throws {
            func load(_ name: String) throws -> [String: NoxilIDCanonicalJSON] {
                let url = try #require(Bundle.module.url(
                    forResource: name, withExtension: "json", subdirectory: "Fixtures"))
                guard case let .object(fields) = try NoxilIDCanonicalJSON.parse(Data(contentsOf: url)) else {
                    throw NoxilIDNodeEnrollmentError.malformed
                }
                return fields
            }
            self.json = try load("NoxilIDOwnerEnrollment")
            self.node = try load("NoxilIDNodeEnrollment")
        }

        func text(_ path: String...) throws -> String {
            try self.value(path).text()
        }

        func value(_ path: [String]) throws -> NoxilIDCanonicalJSON {
            var current = NoxilIDCanonicalJSON.object(self.json)
            for key in path {
                guard case let .object(fields) = current, let next = fields[key] else {
                    throw NoxilIDNodeEnrollmentError.malformed
                }
                current = next
            }
            return current
        }

        var now: Int64 {
            get throws { try self.value(["now"]).number() }
        }

        func identity(_ key: String) throws -> NoxilIDNodeIdentity {
            try NoxilIDNodeIdentity(seed: NoxilIDNodeIdentity.unhex(self.text("keys", key)))
        }

        var keys: NoxilIDOwnerDeviceKeys {
            get throws {
                try .init(
                    device: self.identity("device_seed_hex"),
                    peer: self.identity("peer_seed_hex"),
                    node: self.identity("node_seed_hex"))
            }
        }

        var description: NoxilIDNodeEnrollmentDescription {
            get throws {
                try .init(
                    displayName: "Example Mac", platform: "macos", commands: ["system.run", "screen.snapshot"],
                    caps: ["screen"])
            }
        }

        var claw: NoxilIDDiscoveryClaw {
            .init(
                id: "0123456789abcdef0123456789abcdef", hostname: "studio-k7x2q.crabd.me", relationship: "owner",
                role: nil, online: true)
        }
    }

    @Test func `recovery kit and root match the TypeScript vectors`() throws {
        let vectors = try Vectors()
        let text = try vectors.text("kit", "text")
        #expect(try NoxilIDNodeIdentity.hex(NoxilIDRecoveryKit.decode(text)) == vectors.text("kit", "secret_hex"))
        let root = try NoxilIDRecoveryKit.root(" " + text.lowercased().replacingOccurrences(of: "-", with: " "))
        #expect(try root.signingKey == vectors.text("kit", "root_pub"))
        #expect(try NoxilIDStatement.fingerprint(root.signingKey) == vectors.text("kit", "root_fp"))
        var typo = Array(text)
        typo[7] = typo[7] == "1" ? "2" : "1"
        #expect(throws: NoxilIDNodeEnrollmentError.malformed) { try NoxilIDRecoveryKit.decode(String(typo)) }
        #expect(throws: NoxilIDNodeEnrollmentError.malformed) {
            try NoxilIDRecoveryKit.decode("OCK2-" + text.dropFirst(5))
        }
    }

    @Test func `SAS start commitment code and handoff match the TypeScript vectors`() throws {
        let vectors = try Vectors()
        let start = try NoxilIDOwnerEnrollmentClient.sasStart(
            requestID: vectors.text("sas", "start", "request_id"), clawID: vectors.claw.id, keys: vectors.keys,
            label: "Example Mac", node: vectors.description)
        #expect(try start.encoded == vectors.value(["sas", "start"]).encoded)
        let attempt = try NoxilIDSASNewDevice(
            start: start, requestID: vectors.text("sas", "start", "request_id"),
            ephemeral: Curve25519.KeyAgreement.PrivateKey(
                rawRepresentation: NoxilIDNodeIdentity.unhex(vectors.text("sas", "eph_n_seed_hex"))))
        #expect(try attempt.commit == vectors.text("sas", "commit"))
        #expect(try attempt.ephemeralPublicHex == vectors.text("sas", "eph_n_pub_hex"))
        guard case let .object(data) = attempt.startData else { throw NoxilIDNodeEnrollmentError.malformed }
        #expect(data["request_id"] == nil && data["commit"] == .string(attempt.commit) && data["node"] != nil)
        let accepted = try attempt.accepted(
            ephemeralE: vectors.text("sas", "eph_e_pub_hex"), devicePubE: vectors.text("keys", "approver_pub"))
        #expect(try NoxilIDNodeIdentity.hex(accepted.transcript) == vectors.text("sas", "transcript_hex"))
        #expect(try NoxilIDNodeIdentity.hex(accepted.sharedSecret) == vectors.text("sas", "shared_secret_hex"))
        #expect(try accepted.code == vectors.text("sas", "code"))
        let opened = try accepted.open(
            nonce: vectors.text("sas", "sealed", "nonce"), ciphertext: vectors.text("sas", "sealed", "ciphertext"))
        #expect(try opened?.encoded == vectors.value(["sas", "handoff"]).encoded)
        // Another approver's key changes the transcript: the handoff no longer opens.
        let other = try attempt.accepted(
            ephemeralE: vectors.text("sas", "eph_e_pub_hex"), devicePubE: vectors.text("keys", "device_pub"))
        #expect(try other.open(
            nonce: vectors.text("sas", "sealed", "nonce"), ciphertext: vectors.text("sas", "sealed", "ciphertext")) ==
            nil)
    }

    @Test func `kit and device statements match the TypeScript vectors`() throws {
        let vectors = try Vectors()
        let keys = try vectors.keys
        let root = try NoxilIDRecoveryKit.root(vectors.text("kit", "text"))
        let expectedCert = try vectors.value(["kit_enrollment", "cert"])
        let cert = try NoxilIDStatement.sign("OwnerDeviceCert", body: .object([
            "device_pub": .string(keys.device.signingKey),
            "peer_keys": .array([.string(keys.peer.peerKey)]),
            "label": .string("Example Mac"),
            "scope": .string("owner"),
            "caps": .array(NoxilIDOwnerEnrollmentClient.ownerCapabilities.map { .string($0) }),
            "issued_at": .integer(vectors.now),
            "expires_at": .null,
            "root_epoch": .integer(1),
        ]), signer: root)
        try Self.expectSameStatement(cert, expectedCert, type: "OwnerDeviceCert")
        let change = try NoxilIDOwnerEnrollmentClient.addOwnerDevice(
            clawID: vectors.claw.id, seq: 8, cert: expectedCert, nodeKey: keys.node, label: "Example Mac",
            node: vectors.description, issuedAt: vectors.now)
        #expect(try change.encoded == vectors.value(["kit_enrollment", "change", "body"]).encoded)
        let revocation = try NoxilIDOwnerDeviceActions.revocation(
            clawID: vectors.claw.id, seq: 9, device: keys.device, issuedAt: vectors.now)
        try Self.expectSameStatement(revocation, vectors.value(["revocation"]), type: "Revocation")
        // The TypeScript proof verifies over the bytes this port signs, and so does this port's.
        let ts = try vectors.value(["peer_key_proof", "ts"]).number()
        let account = try vectors.text("peer_key_proof", "account_id")
        let input = Data("noxil/peer-key-proof/v1\0".utf8) + NoxilIDCanonicalJSON.object([
            "account_id": .string(account), "device_pub": .string(keys.device.signingKey),
            "peer_key": .string(keys.peer.peerKey), "ts": .integer(ts),
        ]).encoded
        let peerPublic = try Curve25519.Signing.PublicKey(
            rawRepresentation: NoxilIDNodeIdentity.unhex(keys.peer.signingKey, prefix: "ed25519:"))
        #expect(try peerPublic.isValidSignature(
            NoxilIDNodeIdentity.decodeBase64URL(vectors.text("peer_key_proof", "proof"), count: 64), for: input))
        #expect(try peerPublic.isValidSignature(
            NoxilIDNodeIdentity.decodeBase64URL(
                NoxilIDStatement.peerKeyProof(accountID: account, device: keys.device, peer: keys.peer, ts: ts),
                count: 64),
            for: input))
    }

    @Test func `handoff must name this claw and this device`() throws {
        let vectors = try Vectors()
        let keys = try vectors.keys
        let response = try #require(vectors.node["response"])
        let descriptor = try #require(response.fields(["descriptor", "snapshot"])["descriptor"])
        let binding = try #require(descriptor.fields([
            "v", "claw_id", "transport", "relay_url", "root_pub", "binding", "published_at",
        ])["binding"])
        let cert = try NoxilIDStatement.sign(
            "OwnerDeviceCert",
            body: Self.certBody(keys, now: vectors.now),
            signer: keys.device)
        let handoff = try NoxilIDCanonicalJSON.object([
            "root_pub": .string(vectors.text("kit", "root_pub")), "binding": binding, "cert": cert,
        ])
        #expect(try NoxilIDOwnerEnrollmentClient.verifyHandoff(handoff, claw: vectors.claw, keys: keys) ==
            vectors.text("kit", "root_fp"))
        let elsewhere = NoxilIDDiscoveryClaw(
            id: vectors.claw.id, hostname: "other-k7x2q.crabd.me", relationship: "owner", role: nil, online: true)
        #expect(throws: NoxilIDOwnerEnrollmentError.handoffInvalid) {
            try NoxilIDOwnerEnrollmentClient.verifyHandoff(handoff, claw: elsewhere, keys: keys)
        }
        let stranger = NoxilIDOwnerDeviceKeys(device: keys.peer, peer: keys.device, node: nil)
        #expect(throws: NoxilIDOwnerEnrollmentError.handoffInvalid) {
            try NoxilIDOwnerEnrollmentClient.verifyHandoff(handoff, claw: vectors.claw, keys: stranger)
        }
        // A member's devices add each other without a certificate; each kind refuses the other's handoff.
        let member = NoxilIDDiscoveryClaw(
            id: vectors.claw.id, hostname: vectors.claw.hostname, relationship: "member", role: "operator",
            online: true)
        let memberHandoff = try NoxilIDCanonicalJSON.object([
            "root_pub": .string(vectors.text("kit", "root_pub")), "binding": binding, "cert": .null,
        ])
        #expect(try NoxilIDOwnerEnrollmentClient.verifyHandoff(memberHandoff, claw: member, keys: keys) ==
            vectors.text("kit", "root_fp"))
        #expect(throws: NoxilIDOwnerEnrollmentError.handoffInvalid) {
            try NoxilIDOwnerEnrollmentClient.verifyHandoff(handoff, claw: member, keys: keys)
        }
        #expect(throws: NoxilIDOwnerEnrollmentError.handoffInvalid) {
            try NoxilIDOwnerEnrollmentClient.verifyHandoff(memberHandoff, claw: vectors.claw, keys: keys)
        }
    }

    @Test func `kit enrollment re-signs after seq conflict and pins only the listed device`() async throws {
        let vectors = try Vectors()
        let keys = try vectors.keys
        let discovery = try Discovery(vectors: vectors)
        let deviceStore = TrustStore()
        let nodeStore = TrustStore()
        let client = try NoxilIDOwnerEnrollmentClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), deviceStore: deviceStore,
            nodeStore: nodeStore, http: discovery, now: { (try? vectors.now) ?? 0 }, sleep: { _ in })
        await discovery.onRootStatement { change, discovery in
            let seq = try change.fields(["v", "type", "body", "signer", "alg", "sig"])["body"]!
                .fields(["claw_id", "seq", "target", "issued_at"])["seq"]!.number()
            if seq == 3 {
                // The Gateway was at 3 already: it refuses, republishes and tells this device.
                try await discovery.publish(seq: 3, listed: false)
                try await discovery.mail(.object([
                    "message_id": .string("1"), "to": .string(NoxilIDStatement.fingerprint(keys.device.signingKey)),
                    "payload": .object([
                        "kind": .string("notice"),
                        "event": .string("seq_conflict"),
                        "ref": .string("3"),
                    ]),
                ]))
            } else {
                try await discovery.publish(seq: seq, listed: true)
            }
        }
        let enrolled = try await client.approveWithRecoveryKit(
            vectors.text("kit", "text"), session: Self.session, claw: vectors.claw, keys: keys, label: "Example Mac",
            node: vectors.description)
        #expect(try enrolled.rootFingerprint == vectors.text("kit", "root_fp"))
        let changes = await discovery.rootStatements
        #expect(changes.count == 2)
        let root = try NoxilIDRecoveryKit.root(vectors.text("kit", "text"))
        for (change, seq) in zip(changes, [Int64(3), 4]) {
            let body = try change.fields(["v", "type", "body", "signer", "alg", "sig"])
            #expect(body["signer"] == .string(root.signingKey))
            let fields = try #require(body["body"]).fields(["claw_id", "seq", "target", "issued_at"])
            #expect(fields["seq"] == .integer(seq))
            let target = try #require(fields["target"]).fields(["op", "cert", "node"])
            #expect(try target["node"]!.fields(["peer_key", "label", "description"])["peer_key"] ==
                .string(#require(keys.node?.peerKey)))
            _ = try NoxilIDNodeTrust.envelope(change, type: "MembershipChange", signer: root.signingKey)
        }
        #expect(await deviceStore.saved?.peerKey == keys.peer.peerKey)
        #expect(await nodeStore.saved?.peerKey == keys.node?.peerKey)
        #expect(await discovery.bound == [keys.device.signingKey])
    }

    @Test func `kit preflight crossing the deadline sends no root statement`() async throws {
        let vectors = try Vectors()
        let clock = try Mutex(vectors.now)
        let discovery = try Discovery(vectors: vectors)
        await discovery.onBind { clock.withLock { $0 += 120 } }
        let client = try NoxilIDOwnerEnrollmentClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), deviceStore: TrustStore(),
            nodeStore: nil, http: discovery, now: { clock.withLock { $0 } })
        await #expect(throws: NoxilIDOwnerEnrollmentError.expired) {
            try await client.approveWithRecoveryKit(
                vectors.text("kit", "text"), session: Self.session, claw: vectors.claw,
                keys: vectors.keys, label: "Example Mac", node: nil)
        }
        #expect(await discovery.bound.count == 1)
        #expect(await discovery.rootStatements.isEmpty)
    }

    @Test func `a kit for another claw signs nothing`() async throws {
        let vectors = try Vectors()
        let discovery = try Discovery(vectors: vectors)
        let deviceStore = TrustStore()
        let client = try NoxilIDOwnerEnrollmentClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), deviceStore: deviceStore,
            nodeStore: nil, http: discovery, now: { (try? vectors.now) ?? 0 }, sleep: { _ in })
        await #expect(throws: NoxilIDOwnerEnrollmentError.wrongKit) {
            try await client.approveWithRecoveryKit(
                Self.kitText(Data(repeating: 7, count: 16)), session: Self.session, claw: vectors.claw,
                keys: vectors.keys, label: "Example Mac", node: nil)
        }
        await #expect(throws: NoxilIDOwnerEnrollmentError.kitInvalid) {
            try await client.approveWithRecoveryKit(
                "OCK1-NOT-A-KIT", session: Self.session, claw: vectors.claw, keys: vectors.keys,
                label: "Example Mac", node: nil)
        }
        #expect(await discovery.rootStatements.isEmpty)
        #expect(await discovery.bound.isEmpty)
        #expect(await deviceStore.saved == nil)
    }

    /// The handoff arrives either way; only the person's match on this Mac lets it be opened and pinned.
    @Test(arguments: [true, false])
    func `SAS enrollment opens the approver's handoff only after the code is confirmed here`(
        matches: Bool) async throws
    {
        let vectors = try Vectors()
        let keys = try vectors.keys
        let discovery = try Discovery(vectors: vectors)
        let deviceStore = TrustStore()
        let client = try NoxilIDOwnerEnrollmentClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), deviceStore: deviceStore,
            nodeStore: TrustStore(), http: discovery, now: { (try? vectors.now) ?? 0 }, sleep: { _ in })
        let approver = try vectors.identity("device_seed_hex")
        let cert = try NoxilIDStatement.sign(
            "OwnerDeviceCert", body: Self.certBody(keys, now: vectors.now), signer: approver)
        await discovery.onEnrollment(Self.approve(vectors: vectors, approver: approver, cert: cert, memberRole: nil))
        let codes = Codes()
        // Undecided for the first polls, while the sealed handoff is already waiting.
        let answers = Answers(pending: 3, then: matches)
        let attempt = { try await client.approveFromDevice(
            session: Self.session, claw: vectors.claw, keys: keys, label: "Example Mac",
            node: vectors.description, onCode: { await codes.append($0) }, confirmed: { await answers.next() }) }
        if matches {
            let enrolled = try await attempt()
            #expect(try enrolled.rootFingerprint == vectors.text("kit", "root_fp"))
            #expect(enrolled.memberRole == nil)
            #expect(await deviceStore.saved?.peerKey == keys.peer.peerKey)
        } else {
            await #expect(throws: NoxilIDOwnerEnrollmentError.denied) { try await attempt() }
            #expect(await deviceStore.saved == nil)
            #expect(await discovery.steps.last == "abort")
        }
        #expect(await discovery.recipients.first == "owners")
        #expect(await codes.values.count == 1)
        #expect(await codes.values.first?.count == 6)
        #expect(await answers.asked >= 3)
    }

    @Test func `a member's other device adds this one to their account with no certificate or node`() async throws {
        let vectors = try Vectors()
        let full = try vectors.keys
        let keys = NoxilIDOwnerDeviceKeys(device: full.device, peer: full.peer, node: nil)
        let discovery = try Discovery(vectors: vectors)
        let deviceStore = TrustStore()
        let client = try NoxilIDOwnerEnrollmentClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), deviceStore: deviceStore,
            nodeStore: nil, http: discovery, now: { (try? vectors.now) ?? 0 }, sleep: { _ in })
        let claw = NoxilIDDiscoveryClaw(
            id: vectors.claw.id, hostname: vectors.claw.hostname, relationship: "member", role: "operator",
            online: true)
        let approver = try NoxilIDNodeIdentity(seed: Data(repeating: 8, count: 32))
        await discovery.onEnrollment(Self.approve(
            vectors: vectors, approver: approver, cert: .null, memberRole: "operator"))
        let enrolled = try await client.approveFromDevice(
            session: Self.session, claw: claw, keys: keys, label: "Example Mac", node: nil,
            onCode: { _ in }, confirmed: { true })
        #expect(try enrolled.rootFingerprint == vectors.text("kit", "root_fp"))
        #expect(enrolled.memberRole == "operator")
        #expect(await deviceStore.saved?.peerKey == keys.peer.peerKey)
        // The request goes to the member's own devices, never to the owners.
        #expect(await discovery.recipients.first == "self")
        guard case let .object(start) = await discovery.start else { throw NoxilIDNodeEnrollmentError.malformed }
        #expect(start["node"] == nil)
    }

    /// Plays the approving device E: accept, check the commitment, admit N at the Gateway (listed
    /// as an owner device, or under the member's account with `memberRole`), then seal `cert`.
    private static func approve(
        vectors: Vectors,
        approver: NoxilIDNodeIdentity,
        cert: NoxilIDCanonicalJSON,
        memberRole: String?) -> Discovery.EnrollmentHook
    {
        let ephemeralE = Curve25519.KeyAgreement.PrivateKey()
        return { step, data, requestID, discovery in
            switch step {
            case "start":
                await discovery.mail(Self.enrollment(requestID, "accept", [
                    "eph_pub": .string(NoxilIDNodeIdentity.hex(ephemeralE.publicKey.rawRepresentation)),
                    "device_pub": .string(approver.signingKey),
                ]))
                await discovery.remember(start: data)
            case "key":
                // E: check the commitment, admit N at the Gateway, then seal.
                guard case var .object(start) = await discovery.start else { return }
                let commit = try start["commit"]!.text()
                start["commit"] = nil
                start["request_id"] = .string(requestID)
                let ephN = try NoxilIDNodeIdentity.unhex(data["eph_pub"]!.text())
                #expect(NoxilIDNodeIdentity
                    .hex(SHA256.hash(data: ephN + NoxilIDCanonicalJSON.object(start).encoded)) == commit)
                let shared = try ephemeralE.sharedSecretFromKeyAgreement(
                    with: .init(rawRepresentation: ephN)).withUnsafeBytes { Data($0) }
                let transcript = Data(SHA256.hash(data: NoxilIDCanonicalJSON.object([
                    "start": .object(start), "commit": .string(commit),
                    "eph_e": .string(NoxilIDNodeIdentity.hex(ephemeralE.publicKey.rawRepresentation)),
                    "eph_n": .string(NoxilIDNodeIdentity.hex(ephN)), "device_pub_e": .string(approver.signingKey),
                ]).encoded))
                let key = HKDF<SHA256>.deriveKey(
                    inputKeyMaterial: SymmetricKey(data: shared), salt: Data(),
                    info: Data(("noxil/sas-mac/v1" + NoxilIDNodeIdentity.hex(transcript)).utf8),
                    outputByteCount: 32)
                let binding = try vectors.node["response"]!.fields(["descriptor", "snapshot"])["descriptor"]!
                    .fields([
                        "v",
                        "claw_id",
                        "transport",
                        "relay_url",
                        "root_pub",
                        "binding",
                        "published_at",
                    ])["binding"]!
                let handoff = try NoxilIDCanonicalJSON.object([
                    "root_pub": .string(vectors.text("kit", "root_pub")), "binding": binding, "cert": cert,
                ])
                let box = try AES.GCM.seal(handoff.encoded, using: key)
                try await discovery.publish(seq: 3, listed: true, memberRole: memberRole)
                await discovery.mail(Self.enrollment(requestID, "sealed", [
                    "nonce": .string(NoxilIDNodeIdentity.hex(box.nonce)),
                    "ciphertext": .string(NoxilIDNodeIdentity.hex(box.ciphertext + box.tag)),
                ]))
            default: break
            }
        }
    }

    @Test func `a declined SAS request ends without a pin`() async throws {
        let vectors = try Vectors()
        let discovery = try Discovery(vectors: vectors)
        let deviceStore = TrustStore()
        let client = try NoxilIDOwnerEnrollmentClient(
            discoveryOrigin: #require(URL(string: "https://discovery.example")), deviceStore: deviceStore,
            nodeStore: nil, http: discovery, now: { (try? vectors.now) ?? 0 }, sleep: { _ in })
        await discovery.onEnrollment { step, _, requestID, discovery in
            if step == "start" {
                await discovery.mail(Self.enrollment(requestID, "abort", ["reason": .string("sas_mismatch")]))
            }
        }
        await #expect(throws: NoxilIDOwnerEnrollmentError.denied) {
            try await client.approveFromDevice(
                session: Self.session, claw: vectors.claw, keys: vectors.keys, label: "Example Mac", node: nil,
                onCode: { _ in }, confirmed: { nil })
        }
        #expect(await deviceStore.saved == nil)
    }

    // MARK: helpers

    private static let session = NoxilIDDiscoverySession(
        token: "ds_fixture", accountID: "acct_fixture", email: "owner@example.test", expiresAt: 9_999_999_999)

    private static func certBody(_ keys: NoxilIDOwnerDeviceKeys, now: Int64) -> NoxilIDCanonicalJSON {
        .object([
            "device_pub": .string(keys.device.signingKey), "peer_keys": .array([.string(keys.peer.peerKey)]),
            "label": .string("Example Mac"), "scope": .string("owner"),
            "caps": .array(NoxilIDOwnerEnrollmentClient.ownerCapabilities.map { .string($0) }),
            "issued_at": .integer(now), "expires_at": .null, "root_epoch": .integer(1),
        ])
    }

    private static func enrollment(_ requestID: String, _ step: String, _ data: [String: NoxilIDCanonicalJSON])
        -> NoxilIDCanonicalJSON
    {
        .object([
            "message_id": .string(UUID().uuidString), "to": .string("fp:x"),
            "payload": .object([
                "kind": .string("enrollment"), "request_id": .string(requestID), "step": .string(step),
                "data": .object(data),
            ]),
        ])
    }

    /// Encodes a kit secret as `OCK1-…` text (test-only; the app only decodes kits).
    private static func kitText(_ secret: Data) -> String {
        let body = Data([1]) + secret
        let payload = body + Data(SHA256.hash(data: body).prefix(2))
        let alphabet = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")
        var out = ""
        var buffer = 0
        var bits = 0
        for byte in payload {
            buffer = (buffer << 8) | Int(byte)
            bits += 8
            while bits >= 5 {
                bits -= 5
                out.append(alphabet[(buffer >> bits) & 31])
            }
            buffer &= (1 << bits) - 1
        }
        if bits > 0 { out.append(alphabet[(buffer << (5 - bits)) & 31]) }
        return "OCK1-" + out
    }

    private static func expectSameStatement(
        _ actual: NoxilIDCanonicalJSON,
        _ expected: NoxilIDCanonicalJSON,
        type: String) throws
    {
        let fields: Set = ["v", "type", "body", "signer", "alg", "sig"]
        var mine = try actual.fields(fields)
        var theirs = try expected.fields(fields)
        // CryptoKit's Ed25519 signatures are randomized; both must verify over the same bytes.
        let signer = try mine["signer"]!.text()
        _ = try NoxilIDNodeTrust.envelope(actual, type: type, signer: signer)
        _ = try NoxilIDNodeTrust.envelope(expected, type: type, signer: signer)
        mine["sig"] = nil
        theirs["sig"] = nil
        #expect(NoxilIDCanonicalJSON.object(mine).encoded == NoxilIDCanonicalJSON.object(theirs).encoded)
    }

    private actor Answers {
        private var pending: Int
        private let answer: Bool
        private(set) var asked = 0

        init(pending: Int, then answer: Bool) {
            self.pending = pending
            self.answer = answer
        }

        func next() -> Bool? {
            self.asked += 1
            guard self.pending == 0 else {
                self.pending -= 1
                return nil
            }
            return self.answer
        }
    }

    private actor Codes {
        var values: [String] = []
        func append(_ code: String) {
            self.values.append(code)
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

    /// A scripted Discovery: the fixture claw's descriptor, a snapshot it re-signs with the fixture
    /// K_gw, device mail, and hooks that play the Gateway and the approving device.
    private actor Discovery: NoxilIDNodeEnrollmentHTTP {
        typealias RootHook = @Sendable (NoxilIDCanonicalJSON, Discovery) async throws -> Void
        typealias EnrollmentHook = @Sendable (String, [String: NoxilIDCanonicalJSON], String, Discovery) async throws
            -> Void

        private let descriptor: NoxilIDCanonicalJSON
        private var snapshot: NoxilIDCanonicalJSON
        private let gateway: Curve25519.Signing.PrivateKey
        private let keys: NoxilIDOwnerDeviceKeys
        private let now: Int64
        private var inbox: [NoxilIDCanonicalJSON] = []
        private var cursor = 0
        private var bindHook: (@Sendable () -> Void)?
        private var rootHook: RootHook?
        private var enrollmentHook: EnrollmentHook?
        private(set) var rootStatements: [NoxilIDCanonicalJSON] = []
        private(set) var bound: [String] = []
        private(set) var start: NoxilIDCanonicalJSON?
        private(set) var steps: [String] = []
        private(set) var recipients: [String] = []

        init(vectors: Vectors) throws {
            let response = try vectors.node["response"]!.fields(["descriptor", "snapshot"])
            self.descriptor = response["descriptor"]!
            self.snapshot = response["snapshot"]!
            self.gateway = try Curve25519.Signing.PrivateKey(
                rawRepresentation: NoxilIDNodeIdentity.unhex(vectors.node["gateway_seed_hex"]!.text()))
            self.keys = try vectors.keys
            self.now = try vectors.now
        }

        func onBind(_ hook: @escaping @Sendable () -> Void) {
            self.bindHook = hook
        }

        func onRootStatement(_ hook: @escaping RootHook) {
            self.rootHook = hook
        }

        func onEnrollment(_ hook: @escaping EnrollmentHook) {
            self.enrollmentHook = hook
        }

        func remember(start: [String: NoxilIDCanonicalJSON]) {
            self.start = .object(start)
        }

        func mail(_ message: NoxilIDCanonicalJSON) {
            self.inbox.append(message)
        }

        /// Re-signs the snapshot at `seq`, listing this Mac's W and W_node as an owner device when
        /// admitted, or its W under a member account with `memberRole`.
        func publish(seq: Int64, listed: Bool, memberRole: String? = nil) throws {
            guard case var .object(body) = try self.snapshot.fields([
                "v",
                "type",
                "body",
                "signer",
                "alg",
                "sig",
            ])["body"]!
            else { return }
            body["seq"] = .integer(seq)
            body["issued_at"] = .integer(self.now)
            if listed, let memberRole {
                body["members"] = try .array(body["members"]!.list() + [.object([
                    "account_id": .string("acct_fixture"), "role": .string(memberRole),
                    "peer_keys": .array([.string(self.keys.peer.peerKey)]),
                ])])
            } else if listed {
                body["owner_devices"] = try .array(body["owner_devices"]!.list() + [.object([
                    "device_pub": .string(self.keys.device.signingKey),
                    "caps": .array(NoxilIDOwnerEnrollmentClient.ownerCapabilities.map { .string($0) }),
                ])])
                body["owner_peer_keys"] = try .array(body["owner_peer_keys"]!
                    .list() + [.string(self.keys.peer.peerKey)])
                body["node_peer_keys"] = try .array(body["node_peer_keys"]!.list() + [.string(self.keys.node!.peerKey)])
            }
            let signature = try self.gateway.signature(
                for: Data("noxil/MembershipSnapshot/v1\0".utf8) + NoxilIDCanonicalJSON.object(body).encoded)
            self.snapshot = .object([
                "v": .integer(1), "type": .string("MembershipSnapshot"), "body": .object(body),
                "signer": .string("ed25519:" + NoxilIDNodeIdentity.hex(self.gateway.publicKey.rawRepresentation)),
                "alg": .string("ed25519"), "sig": .string(NoxilIDNodeIdentity.base64URL(signature)),
            ])
        }

        func send(_ request: URLRequest) async throws -> NoxilIDNodeEnrollmentHTTPResponse {
            let path = request.url?.path ?? ""
            let ok = { (body: NoxilIDCanonicalJSON) in NoxilIDNodeEnrollmentHTTPResponse(
                status: 200,
                body: body.encoded) }
            switch (request.httpMethod ?? "GET", path) {
            case let ("GET", path)
                where path.hasSuffix("/descriptor"): return ok(.object(["descriptor": self.descriptor]))
            case let ("GET", path) where path.hasSuffix("/snapshot"): return ok(.object(["snapshot": self.snapshot]))
            case ("POST", "/v1/devices"):
                let body = try NoxilIDCanonicalJSON.parse(request.httpBody ?? Data())
                    .fields(["device_pub", "peer_key", "label", "ts", "peer_key_proof"])
                #expect(request.value(forHTTPHeaderField: "noxil-signature") != nil)
                try self.bound.append(body["device_pub"]!.text())
                self.bindHook?()
                return .init(status: 201, body: Data("{}".utf8))
            case let ("POST", path) where path.hasSuffix("/mailbox"):
                let mail = try NoxilIDCanonicalJSON.parse(request.httpBody ?? Data()).fields(["to", "payload"])
                let payload = try mail["payload"]!.fields(
                    ["kind"],
                    optional: ["statements", "request_id", "step", "data"])
                switch try payload["kind"]!.text() {
                case "root_statement":
                    let change = try payload["statements"]!.list()[0]
                    self.rootStatements.append(change)
                    try await self.rootHook?(change, self)
                case "enrollment":
                    try self.steps.append(payload["step"]!.text())
                    try self.recipients.append(mail["to"]!.text())
                    guard case let .object(data) = payload["data"]! else { break }
                    try await self.enrollmentHook?(
                        payload["step"]!.text(), data, payload["request_id"]!.text(), self)
                default: break
                }
                return .init(status: 201, body: Data(#"{"message_id":"m","expires_at":1}"#.utf8))
            case let ("GET", path) where path.hasSuffix("/mailbox/device"):
                // A real mailbox long-polls; answering an empty poll at once would spin the client.
                if self.cursor == self.inbox.count { try await Task.sleep(for: .milliseconds(20)) }
                let pending = Array(self.inbox[self.cursor...])
                self.cursor = self.inbox.count
                return ok(.object(["messages": .array(pending), "cursor": .string(String(self.cursor))]))
            default:
                return .init(status: 404, body: Data())
            }
        }
    }
}
