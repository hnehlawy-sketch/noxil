import NoxilChatUI

extension LocalFixtureChatTransport {
    var supportsComposerCapabilities: Bool {
        true
    }

    func loadComposerCapabilityCatalog(
        sessionKey _: String,
        agentID _: String?) async -> NoxilChatComposerCapabilityCatalog
    {
        NoxilChatComposerCapabilityCatalog(
            sessionSettingsAvailable: true,
            modelMutationAvailable: ScreenshotFixtureMode.modelSignInScenario != "read-only",
            effortMutationAvailable: true,
            verboseMutationAvailable: true,
            webSearchBaseEnabled: true,
            webSearchAvailable: true,
            skills: [
                NoxilChatComposerSkill(
                    key: "autoreview",
                    name: "Auto Review",
                    description: "Review a change before it lands.",
                    baseEnabled: true,
                    missingDependencies: false,
                    blocked: false),
                NoxilChatComposerSkill(
                    key: "release",
                    name: "Release Noxil",
                    description: "Cut, check, and publish a release.",
                    baseEnabled: true,
                    missingDependencies: false,
                    blocked: false),
                NoxilChatComposerSkill(
                    key: "disabled-fixture",
                    name: "Disabled Skill",
                    baseEnabled: false,
                    missingDependencies: false,
                    blocked: false),
            ],
            connectors: [
                NoxilChatComposerConnector(
                    name: "GitHub",
                    baseEnabled: true,
                    tools: [
                        NoxilChatComposerTool(
                            name: "search_code",
                            label: "Search code",
                            description: "Find code across the repositories you can read."),
                        NoxilChatComposerTool(
                            name: "create_issue",
                            label: "Create issue",
                            description: "Open an issue with a title and a body."),
                    ]),
                NoxilChatComposerConnector(
                    name: "Linear",
                    baseEnabled: true,
                    tools: [
                        NoxilChatComposerTool(name: "search_issues", label: "Search issues"),
                    ]),
            ],
            skillsAvailable: true,
            connectorsAvailable: true,
            toolAccessAvailable: true,
            permissionMutationAvailable: true,
            toolOverrideMutationAvailable: true,
            canSelectFullPermission: true)
    }
}
