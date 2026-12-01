import Foundation

public struct NoxilCanvasNavigateParams: Codable, Sendable, Equatable {
    public var url: String

    public init(url: String) {
        self.url = url
    }
}

public struct NoxilCanvasPlacement: Codable, Sendable, Equatable {
    public var x: Double?
    public var y: Double?
    public var width: Double?
    public var height: Double?
}

public struct NoxilCanvasPresentParams: Codable, Sendable, Equatable {
    public var url: String?
    public var placement: NoxilCanvasPlacement?

    public init(url: String? = nil, placement: NoxilCanvasPlacement? = nil) {
        self.url = url
        self.placement = placement
    }
}
