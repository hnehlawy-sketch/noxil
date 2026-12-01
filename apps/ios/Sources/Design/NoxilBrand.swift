import Observation
import NoxilChatUI
import NoxilKit
import SwiftUI

enum AppAppearancePreference: String, CaseIterable, Identifiable {
    case system
    case light
    case dark

    static let storageKey = "appearance.preference"

    static var launchArgumentPreference: AppAppearancePreference? {
        let arguments = ProcessInfo.processInfo.arguments
        guard let flagIndex = arguments.firstIndex(of: "--noxil-appearance") else {
            return nil
        }
        let valueIndex = arguments.index(after: flagIndex)
        guard arguments.indices.contains(valueIndex) else { return nil }
        return AppAppearancePreference(rawValue: arguments[valueIndex].lowercased())
    }

    var id: String {
        self.rawValue
    }

    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

@MainActor
@Observable
final class AppAppearanceModel {
    private(set) var preference: AppAppearancePreference

    init(userDefaults: UserDefaults = .standard) {
        let storedPreference = userDefaults.string(forKey: AppAppearancePreference.storageKey)
            .flatMap(AppAppearancePreference.init(rawValue:))
        self.preference = AppAppearancePreference.launchArgumentPreference ?? storedPreference ?? .system
        if AppAppearancePreference.launchArgumentPreference != nil {
            userDefaults.set(self.preference.rawValue, forKey: AppAppearancePreference.storageKey)
        }
    }

    func select(_ preference: AppAppearancePreference, userDefaults: UserDefaults = .standard) {
        guard self.preference != preference else { return }
        userDefaults.set(preference.rawValue, forKey: AppAppearancePreference.storageKey)
        var transaction = Transaction()
        transaction.disablesAnimations = true
        withTransaction(transaction) {
            self.preference = preference
        }
    }
}

enum NoxilBrand {
    // Carapace semantic palette: these tokens are shared by voice surfaces that
    // need the web system's quieter ink/paper hierarchy in native SwiftUI.
    static let carapaceElevated = Color(red: 32 / 255.0, green: 32 / 255.0, blue: 36 / 255.0)
    static let carapaceCoral = Color(red: 245 / 255.0, green: 101 / 255.0, blue: 74 / 255.0)
    static let carapaceSea = Color(red: 79 / 255.0, green: 200 / 255.0, blue: 174 / 255.0)
    static let uiAccent = NoxilIOSBrand.accent
    static let uiAccentFill = uiAccent
    // periphery:ignore - Keep the legacy UIKit hot-accent fill name for source compatibility.
    static let uiAccentHot = uiAccentFill
    // periphery:ignore - Keep the legacy UIKit hot-accent foreground name for source compatibility.
    static let uiAccentHotForeground = uiAccent
    static let uiVoid = adaptiveUIColor(light: (247, 246, 245), dark: (27, 27, 26))
    static let uiObsidian = adaptiveUIColor(light: (251, 250, 250), dark: (43, 43, 41))
    static let uiTextSecondary = adaptiveUIColor(light: (94, 94, 88), dark: (160, 159, 152))
    static let uiOK = adaptiveUIColor(light: (22, 101, 52), dark: (95, 191, 127))
    static let uiWarn = adaptiveUIColor(light: (146, 64, 14), dark: (245, 158, 11))
    static let uiDanger = NoxilIOSBrand.danger
    static let uiInfo = adaptiveUIColor(light: (29, 78, 216), dark: (96, 165, 250))

    static let accent = Color(uiColor: Self.uiAccent)
    static let accentFill = Color(uiColor: Self.uiAccentFill)
    // periphery:ignore - Keep the legacy SwiftUI hot-accent fill name for source compatibility.
    static let accentHot = Color(uiColor: Self.uiAccentHot)
    // periphery:ignore - Keep the legacy SwiftUI hot-accent foreground name for source compatibility.
    static let accentHotForeground = Color(uiColor: Self.uiAccentHotForeground)
    static let canvas = Color(uiColor: Self.uiVoid)
    static let surfaceRaised = Color(uiColor: Self.uiObsidian)
    static let surfaceMuted = Color(uiColor: adaptiveUIColor(light: (239, 238, 237), dark: (35, 35, 34)))
    static let sidebarSurface = Color(uiColor: adaptiveUIColor(light: (245, 244, 243), dark: (35, 35, 34)))
    static let selection = Color(uiColor: adaptiveUIColor(light: (227, 226, 225), dark: (50, 50, 49)))
    static let border = Color(uiColor: adaptiveUIColor(light: (233, 232, 231), dark: (50, 50, 49)))
    static let textStrong = Color(uiColor: adaptiveUIColor(light: (32, 32, 30), dark: (243, 243, 238)))
    static let text = Color(uiColor: adaptiveUIColor(light: (53, 53, 49), dark: (221, 221, 215)))
    static let textSecondary = Color(uiColor: Self.uiTextSecondary)
    static let textTertiary = Color(uiColor: adaptiveUIColor(light: (139, 138, 132), dark: (133, 132, 126)))
    // periphery:ignore - Keep the legacy SwiftUI name for the canvas color for source compatibility.
    static let void = canvas
    // periphery:ignore - Keep the legacy SwiftUI name for the raised surface color for source compatibility.
    static let obsidian = surfaceRaised
    static let danger = Color(uiColor: Self.uiDanger)
    static let ok = Color(uiColor: Self.uiOK)
    static let warn = Color(uiColor: Self.uiWarn)
    static let activationCanvas = canvas
    static let activationSurface = surfaceRaised
    static let activationInsetSurface = surfaceMuted
    static let activationNeutralSurface = surfaceRaised
    static let activationNeutralInsetSurface = surfaceMuted
    static let activationNeutralStroke = border
    static let activationNeutralDivider = border
    static let activationPrimaryAction = accentFill
    static let activationPrimaryActionText = Color.white
    static let activationHairline = border
    static let activationGlow = Color(uiColor: adaptiveUIColor(light: (228, 78, 67), dark: (255, 111, 96)))

    /// Keep the authored waveform and onboarding artwork colors independent of UI tint.
    fileprivate static let voiceWaveformAccent = Color(uiColor: adaptiveUIColor(
        light: (183, 56, 51),
        dark: (255, 107, 102)))
    private static let activationGradientAccent = Color(uiColor: adaptiveUIColor(
        light: (209, 54, 51),
        dark: (238, 82, 76)))

    static let sheetBackground = canvas

    static var activationCanvasGradient: LinearGradient {
        LinearGradient(
            colors: [
                activationCanvas,
                activationCanvas,
            ],
            startPoint: .topLeading,
            endPoint: .bottomTrailing)
    }

    static var activationInsetGradient: LinearGradient {
        LinearGradient(
            colors: [
                activationInsetSurface.opacity(0.94),
                activationInsetSurface,
                activationSurface.opacity(0.36),
            ],
            startPoint: .top,
            endPoint: .bottom)
    }

    static var activationNeutralGradient: LinearGradient {
        LinearGradient(
            colors: [
                activationNeutralInsetSurface,
                activationNeutralSurface,
            ],
            startPoint: .top,
            endPoint: .bottom)
    }

    static var activationPrimaryGradient: LinearGradient {
        LinearGradient(
            colors: [
                Color(red: 1.0, green: 0.42, blue: 0.34),
                activationGlow,
                activationGradientAccent,
                Color(red: 0.66, green: 0.12, blue: 0.12),
            ],
            startPoint: .topLeading,
            endPoint: .bottomTrailing)
    }

    private static func adaptiveUIColor(
        light: (red: CGFloat, green: CGFloat, blue: CGFloat),
        dark: (red: CGFloat, green: CGFloat, blue: CGFloat)) -> UIColor
    {
        UIColor { traits in
            let components = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(
                red: components.red / 255,
                green: components.green / 255,
                blue: components.blue / 255,
                alpha: 1)
        }
    }
}

extension TalkWaveformPalette {
    /// iOS app branding for shared voice contours. This lives with the palette
    /// owner so removing a presentation surface cannot remove the app theme.
    static let noxilBrand = TalkWaveformPalette(
        active: [
            NoxilBrand.carapaceCoral,
            NoxilBrand.carapaceSea,
            NoxilBrand.voiceWaveformAccent,
        ],
        inactive: [
            Color(uiColor: .systemGray2),
            Color(uiColor: .systemGray3),
            Color(uiColor: .systemGray4),
        ])
}

struct NoxilActivationGlyph: View {
    let size: CGFloat
    var mood: NoxilMascotMood = .idle
    /// Opt-in tap Easter eggs; leave off when the glyph sits inside a control.
    var interactive = false

    var body: some View {
        NoxilMascotView(floats: false, mood: self.mood, interactive: self.interactive)
            .frame(width: self.size, height: self.size)
            .shadow(
                color: NoxilBrand.activationGlow.opacity(0.18),
                radius: self.size * 0.12,
                x: 0,
                y: self.size * 0.05)
            .accessibilityHidden(true)
    }
}

extension View {
    func noxilSheetChrome() -> some View {
        self
            .noxilSheetHeaderEdge()
            .tint(NoxilBrand.accent)
            .background {
                NoxilBrand.sheetBackground
                    .ignoresSafeArea()
            }
    }

    func noxilCraftSurface(cornerRadius: CGFloat = 24) -> some View {
        self
            .background {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(NoxilBrand.activationSurface)
                    .shadow(
                        color: Color.black.opacity(0.07),
                        radius: 16,
                        x: 0,
                        y: 8)
            }
            .overlay(alignment: .top) {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .stroke(Color.white.opacity(0.36), lineWidth: 0.5)
                    .blendMode(.plusLighter)
            }
            .overlay {
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .stroke(NoxilBrand.activationHairline, lineWidth: 0.5)
            }
    }
}

/// Capsule surface shared by the branded button styles, using system
/// Liquid Glass (prominent is tinted).
/// No gradients, sheens, or shadows: they turn into a muddy halo on dark surfaces.
enum NoxilButtonSurfaceKind {
    case prominent
    case secondary
}

private struct NoxilButtonSurfaceModifier: ViewModifier {
    let kind: NoxilButtonSurfaceKind
    let isEnabled: Bool

    private var isFilled: Bool {
        self.kind == .prominent && self.isEnabled
    }

    func body(content: Content) -> some View {
        content.glassEffect(self.glass, in: .capsule)
    }

    private var glass: Glass {
        self.isFilled ? .regular.tint(NoxilBrand.accentFill).interactive() : .regular.interactive(self.isEnabled)
    }
}

extension View {
    func noxilButtonSurface(
        _ kind: NoxilButtonSurfaceKind,
        isEnabled: Bool) -> some View
    {
        self.modifier(NoxilButtonSurfaceModifier(kind: kind, isEnabled: isEnabled))
    }

    /// System prominent button with the branded fill.
    func noxilProminentButton() -> some View {
        self.buttonStyle(.borderedProminent).tint(NoxilBrand.accentFill)
    }
}

struct NoxilPrimaryActionButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    var height: CGFloat = 54

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(NoxilType.subheadSemiBold)
            .foregroundStyle(self.isEnabled ? NoxilBrand.activationPrimaryActionText : Color.secondary)
            // Spinners inside the label must not inherit the red app tint over the red fill.
            .tint(self.isEnabled ? NoxilBrand.activationPrimaryActionText : Color.secondary)
            .multilineTextAlignment(.center)
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: self.height)
            .noxilButtonSurface(.prominent, isEnabled: self.isEnabled)
            .contentShape(Capsule(style: .continuous))
    }
}

struct NoxilSecondaryActionButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled
    var height: CGFloat = 50

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(NoxilType.subheadSemiBold)
            // Neutral ink: the accent belongs to the one primary action on the screen.
            .foregroundStyle(self.isEnabled ? Color.primary : Color.secondary)
            .multilineTextAlignment(.center)
            .lineLimit(2)
            .minimumScaleFactor(0.8)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: self.height)
            .noxilButtonSurface(.secondary, isEnabled: self.isEnabled)
            .contentShape(Capsule(style: .continuous))
    }
}
