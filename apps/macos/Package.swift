// swift-tools-version: 6.3
// Package manifest for the Noxil macOS companion (menu bar app + IPC library).

import PackageDescription

let package = Package(
    name: "Noxil",
    platforms: [
        .macOS("26.2"),
    ],
    products: [
        .library(name: "NoxilIPC", targets: ["NoxilIPC"]),
        .library(name: "NoxilDiscovery", targets: ["NoxilDiscovery"]),
        .executable(name: "Noxil", targets: ["Noxil"]),
        .executable(name: "noxil-mac", targets: ["NoxilMacCLI"]),
    ],
    dependencies: [
        .package(url: "https://github.com/sindresorhus/KeyboardShortcuts", exact: "3.1.0"),
        .package(url: "https://github.com/swiftlang/swift-subprocess.git", from: "1.0.0"),
        .package(url: "https://github.com/apple/swift-log.git", from: "1.15.1"),
        .package(url: "https://github.com/sparkle-project/Sparkle", exact: "2.10.1"),
        .package(url: "https://github.com/hnehlawy-sketch/Peekaboo.git", exact: "4.9.6"),
        .package(url: "https://github.com/pointfreeco/swift-concurrency-extras", from: "1.4.1"),
        .package(path: "../shared/NoxilKit"),
        .package(path: "../shared/NoxilMLXTTSProtocol"),
        .package(path: "../swabble"),
    ],
    targets: [
        .target(
            name: "NoxilCameraPTZNative",
            path: "Sources/NoxilCameraPTZNative",
            publicHeadersPath: "include",
            linkerSettings: [
                .linkedFramework("CoreFoundation"),
                .linkedFramework("IOKit"),
            ]),
        .target(
            name: "NoxilIPC",
            dependencies: [.product(name: "NoxilNativeState", package: "NoxilKit")],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .target(
            name: "NoxilDiscovery",
            dependencies: [
                .product(name: "NoxilKit", package: "NoxilKit"),
                .product(name: "Subprocess", package: "swift-subprocess"),
            ],
            path: "Sources/NoxilDiscovery",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .executableTarget(
            name: "Noxil",
            dependencies: [
                "NoxilIPC",
                "NoxilDiscovery",
                "NoxilCameraPTZNative",
                .product(name: "NoxilNativeState", package: "NoxilKit"),
                .product(name: "NoxilKit", package: "NoxilKit"),
                .product(name: "NoxilChatUI", package: "NoxilKit"),
                .product(name: "NoxilMLXTTSProtocol", package: "NoxilMLXTTSProtocol"),
                .product(name: "NoxilProtocol", package: "NoxilKit"),
                .product(name: "SwabbleKit", package: "swabble"),
                .product(name: "Subprocess", package: "swift-subprocess"),
                .product(name: "Logging", package: "swift-log"),
                .product(name: "Sparkle", package: "Sparkle"),
                .product(name: "PeekabooBridge", package: "Peekaboo"),
                .product(name: "PeekabooAutomationKit", package: "Peekaboo"),
                .product(name: "ConcurrencyExtras", package: "swift-concurrency-extras"),
                .product(name: "KeyboardShortcuts", package: "KeyboardShortcuts"),
            ],
            exclude: [
                "Resources/Info.plist",
                "Resources/Localizable.xcstrings",
            ],
            resources: [
                .copy("Resources/Noxil.icns"),
                .copy("Resources/NativeSessionCatalogs.json"),
                .copy("Resources/AppIcons"),
                .copy("Resources/DeviceModels"),
                .copy("Resources/ProviderIcons"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .executableTarget(
            name: "NoxilMacCLI",
            dependencies: [
                "NoxilIPC",
                "NoxilDiscovery",
                .product(name: "NoxilNativeState", package: "NoxilKit"),
                .product(name: "NoxilKit", package: "NoxilKit"),
                .product(name: "NoxilProtocol", package: "NoxilKit"),
            ],
            path: "Sources/NoxilMacCLI",
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
            ]),
        .target(
            name: "NoxilWebKitTestSupport",
            path: "Tests/NoxilWebKitTestSupport",
            publicHeadersPath: "include",
            linkerSettings: [
                .linkedFramework("WebKit"),
            ]),
        .testTarget(
            name: "NoxilIPCTests",
            dependencies: [
                "NoxilIPC",
                .product(name: "NoxilNativeState", package: "NoxilKit"),
                "Noxil",
                "NoxilMacCLI",
                "NoxilDiscovery",
                "NoxilWebKitTestSupport",
                .product(name: "NoxilChatUI", package: "NoxilKit"),
                .product(name: "NoxilKit", package: "NoxilKit"),
                .product(name: "NoxilMLXTTSProtocol", package: "NoxilMLXTTSProtocol"),
                .product(name: "NoxilProtocol", package: "NoxilKit"),
                .product(name: "SwabbleKit", package: "swabble"),
            ],
            swiftSettings: [
                .enableUpcomingFeature("StrictConcurrency"),
                .enableExperimentalFeature("SwiftTesting"),
            ]),
    ])
