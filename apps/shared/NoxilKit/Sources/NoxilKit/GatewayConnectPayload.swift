import Foundation
import NoxilProtocol

enum GatewayConnectPayload {
    static func makeClient(
        options: GatewayConnectOptions,
        displayName: String,
        platform: String) -> [String: NoxilProtocol.AnyCodable]
    {
        var client: [String: NoxilProtocol.AnyCodable] = [
            "id": NoxilProtocol.AnyCodable(options.clientId),
            "displayName": NoxilProtocol.AnyCodable(displayName),
            "version": NoxilProtocol.AnyCodable(
                Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "dev"),
            "platform": NoxilProtocol.AnyCodable(platform),
            "mode": NoxilProtocol.AnyCodable(options.clientMode),
            "instanceId": NoxilProtocol.AnyCodable(InstanceIdentity.instanceId),
            "deviceFamily": NoxilProtocol.AnyCodable(InstanceIdentity.deviceFamily),
        ]
        if let model = InstanceIdentity.modelIdentifier {
            client["modelIdentifier"] = NoxilProtocol.AnyCodable(model)
        }
        return client
    }
}
