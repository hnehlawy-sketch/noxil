import SwiftUI

struct ChatAssistantIntroCard: View {
    let text: String
    let prompts: [NoxilChatView.StarterPrompt]
    let onPrompt: (NoxilChatView.StarterPrompt) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(self.text)
                .font(NoxilChatTypography.body)
                .foregroundStyle(NoxilChatTheme.assistantText)
                .multilineTextAlignment(.leading)
                .padding(.vertical, 10)
                .padding(.horizontal, 14)
                .background(
                    RoundedRectangle(cornerRadius: 18, style: .continuous)
                        .fill(NoxilChatTheme.assistantBubble))

            ForEach(self.prompts) { prompt in
                Button {
                    self.onPrompt(prompt)
                } label: {
                    HStack(spacing: 8) {
                        Text(prompt.title)
                            .font(NoxilChatTypography.body(size: 15, weight: .semibold, relativeTo: .callout))
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 8)
                        Image(systemName: "arrow.up.right")
                            .font(NoxilChatTypography.captionSemiBold)
                            .foregroundStyle(.secondary)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .background(
                        RoundedRectangle(cornerRadius: 14, style: .continuous)
                            .fill(NoxilChatTheme.subtleCard))
                }
                .buttonStyle(.plain)
                .accessibilityIdentifier("chat-starter-\(prompt.id)")
            }
        }
        .frame(maxWidth: 340, alignment: .leading)
        .padding(.top, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

#if os(macOS)
/// macOS chat windows: opening a chat shows nothing at first, because most loads finish within the
/// delay; a slower load then shows a plain centered spinner. iOS draws `ChatTranscriptSkeleton`.
struct ChatDelayedLoadingIndicator: View {
    static let delay: Duration = .milliseconds(1500)
    @State private var isVisible = false

    var body: some View {
        ZStack {
            if self.isVisible {
                // Neutral ink: the app tint is the accent red, reserved for the primary action.
                ProgressView()
                    .tint(.secondary)
                    .transition(.opacity)
            }
        }
        .task {
            do {
                try await Task.sleep(for: Self.delay)
            } catch {
                return
            }
            withAnimation(.easeIn(duration: 0.2)) { self.isVisible = true }
        }
    }
}
#endif

struct ChatNoticeCard: View {
    let systemImage: String
    let title: String
    let message: String
    let actionTitle: String?
    let action: (() -> Void)?

    var body: some View {
        ContentUnavailableView {
            Label(self.title, systemImage: self.systemImage)
                .font(NoxilChatTypography.headline)
        } description: {
            Text(self.message)
                .font(NoxilChatTypography.body)
        } actions: {
            if let actionTitle, let action {
                Button(action: action) {
                    Text(actionTitle)
                        .font(NoxilChatTypography.body(size: 15, weight: .semibold, relativeTo: .subheadline))
                }
                .buttonStyle(.borderedProminent)
                .tint(NoxilChatTheme.accent)
                .controlSize(.large)
            }
        }
    }
}

struct ChatNoticeBanner: View {
    let systemImage: String
    let title: String
    let message: String
    let tint: Color
    let dismiss: () -> Void
    let refresh: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: self.systemImage)
                .font(NoxilChatTypography.display(size: 15, weight: .semibold, relativeTo: .subheadline))
                .foregroundStyle(self.tint)
                .padding(.top, 1)

            VStack(alignment: .leading, spacing: 3) {
                Text(self.title)
                    .font(NoxilChatTypography.captionSemiBold)

                Text(self.message)
                    .font(NoxilChatTypography.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }

            Spacer(minLength: 0)

            Button(action: self.refresh) {
                Image(systemName: "arrow.clockwise")
            }
            .buttonStyle(.bordered)
            .controlSize(.small)
            .help("Refresh")

            Button(action: self.dismiss) {
                Image(systemName: "xmark")
            }
            .buttonStyle(.plain)
            .foregroundStyle(.secondary)
            .help("Dismiss")
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 10)
        .background(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .fill(NoxilChatTheme.subtleCard)
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .strokeBorder(Color.white.opacity(0.12), lineWidth: 1)))
    }
}
