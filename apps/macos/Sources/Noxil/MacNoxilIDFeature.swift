import NoxilKit

/// Noxil ID entry points appear only in builds that package the native transport
/// (`NOXIL_IROH_NATIVE=1`); other builds hide the feature entirely.
enum MacNoxilIDFeature {
    static var isEnabled: Bool {
        NoxilIDNodeNativeEndpoint.isPackaged
    }
}
