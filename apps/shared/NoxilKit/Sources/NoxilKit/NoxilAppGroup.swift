import Foundation

public enum NoxilAppGroup {
    public static let canonicalIdentifier = "group.ai.noxilfoundation.app.shared"

    public static var identifier: String {
        let raw = Bundle.main.object(forInfoDictionaryKey: "NoxilAppGroupIdentifier") as? String
        return raw?.trimmedNonEmpty ?? self.canonicalIdentifier
    }
}
