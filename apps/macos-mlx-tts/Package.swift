// swift-tools-version: 6.3
// Isolated MLX TTS helper package. Keep this out of apps/macos/Package.swift so
// normal macOS app tests do not compile the full MLX audio stack.

import PackageDescription

let package = Package(
    name: "NoxilMLXTTS",
    platforms: [
        .macOS(.v15),
    ],
    products: [
        .executable(name: "noxil-mlx-tts", targets: ["NoxilMLXTTSHelper"]),
    ],
    dependencies: [
        .package(
            url: "https://github.com/Blaizzy/mlx-audio-swift",
            revision: "d60236dee82de1173fc20757dad82a5116db1ddf"),
        .package(path: "../shared/NoxilMLXTTSProtocol"),
    ],
    targets: [
        .target(
            name: "NoxilMLXTTSRuntime",
            dependencies: [
                .product(name: "MLXAudioCore", package: "mlx-audio-swift"),
                .product(name: "MLXAudioTTS", package: "mlx-audio-swift"),
                .product(name: "NoxilMLXTTSProtocol", package: "NoxilMLXTTSProtocol"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .executableTarget(
            name: "NoxilMLXTTSHelper",
            dependencies: [
                "NoxilMLXTTSRuntime",
                .product(name: "NoxilMLXTTSProtocol", package: "NoxilMLXTTSProtocol"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .testTarget(
            name: "NoxilMLXTTSRuntimeTests",
            dependencies: [
                "NoxilMLXTTSRuntime",
                .product(name: "NoxilMLXTTSProtocol", package: "NoxilMLXTTSProtocol"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
    ])
