// swift-tools-version: 6.3

import PackageDescription

let package = Package(
    name: "NoxilMLXTTSProtocol",
    platforms: [
        .macOS(.v15),
    ],
    products: [
        .library(name: "NoxilMLXTTSProtocol", targets: ["NoxilMLXTTSProtocol"]),
    ],
    targets: [
        .target(name: "NoxilMLXTTSProtocol"),
        .testTarget(
            name: "NoxilMLXTTSProtocolTests",
            dependencies: ["NoxilMLXTTSProtocol"]),
    ])
