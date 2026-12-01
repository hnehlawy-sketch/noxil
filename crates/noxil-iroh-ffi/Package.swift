// swift-tools-version: 6.3

import PackageDescription

/// Build scripts/build-apple.sh first. The binary is intentionally not checked in;
/// a missing artifact is a build prerequisite, never a transport fallback.
let package = Package(
    name: "NoxilIroh",
    platforms: [.macOS(.v15), .iOS(.v18)],
    products: [
        .library(name: "NoxilIroh", targets: ["NoxilIroh"]),
    ],
    targets: [
        .binaryTarget(
            name: "NoxilIrohFFI",
            path: "dist/apple/NoxilIrohFFI.xcframework"),
        .target(
            name: "NoxilIroh",
            dependencies: ["NoxilIrohFFI"],
            path: "generated",
            exclude: ["ai", "NoxilIrohFFI.h", "NoxilIrohFFI.modulemap"],
            sources: ["NoxilIroh.swift"],
            linkerSettings: [
                .linkedFramework("Security"),
                .linkedFramework("SystemConfiguration"),
                .linkedFramework("Network"),
                .linkedFramework("CoreWLAN", .when(platforms: [.macOS])),
            ]),
        .testTarget(
            name: "NoxilIrohTests",
            dependencies: ["NoxilIroh"],
            path: "swift-tests"),
    ])
