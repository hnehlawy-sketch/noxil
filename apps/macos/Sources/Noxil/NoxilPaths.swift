import Foundation

enum NoxilEnv {
    static func path(_ key: String) -> String? {
        // Normalize env overrides once so UI + file IO stay consistent.
        guard let raw = getenv(key) else { return nil }
        return String(cString: raw).nonEmpty
    }
}

enum NoxilPaths {
    static var stateDirURL: URL {
        if let override = NoxilEnv.path("NOXIL_STATE_DIR") {
            return URL(fileURLWithPath: override, isDirectory: true)
        }
        return AppProfile.current.stateDirectoryURL()
    }

    static var configURL: URL {
        if let override = NoxilEnv.path("NOXIL_CONFIG_PATH") {
            return URL(fileURLWithPath: override)
        }
        return self.stateDirURL.appendingPathComponent("noxil.json")
    }
}
