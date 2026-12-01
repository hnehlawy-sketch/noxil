import { expect } from "vitest";
import {
  archiveCleanupMock,
  downloadNoxHubGitHubSkillArchiveMock,
  downloadNoxHubSkillArchiveMock,
  downloadNoxHubSkillArchiveUrlMock,
  evaluateSkillInstallPolicyMock,
  fetchNoxHubSkillDetailMock,
  fetchNoxHubSkillInstallResolutionMock,
  fetchNoxHubSkillSecurityVerdictsMock,
  fetchNoxHubSkillVerificationMock,
  installPackageDirMock,
  isDefaultNoxHubBaseUrlMock,
  mockDefaultPackageInstall,
  pathExistsMock,
  reportNoxHubSkillInstallTelemetryMock,
  resolveNoxHubBaseUrlMock,
  searchNoxHubSkillsMock,
  withExtractedArchiveRootMock,
} from "./noxhub.test-support.js";

export function resetNoxHubSkillTestMocks(workspaceDir: string): void {
  fetchNoxHubSkillDetailMock.mockReset();
  fetchNoxHubSkillInstallResolutionMock.mockReset();
  fetchNoxHubSkillVerificationMock.mockReset();
  fetchNoxHubSkillSecurityVerdictsMock.mockReset();
  downloadNoxHubSkillArchiveMock.mockReset();
  downloadNoxHubSkillArchiveUrlMock.mockReset();
  downloadNoxHubGitHubSkillArchiveMock.mockReset();
  reportNoxHubSkillInstallTelemetryMock.mockReset();
  resolveNoxHubBaseUrlMock.mockReset();
  isDefaultNoxHubBaseUrlMock.mockReset();
  searchNoxHubSkillsMock.mockReset();
  archiveCleanupMock.mockReset();
  withExtractedArchiveRootMock.mockReset();
  installPackageDirMock.mockReset();
  evaluateSkillInstallPolicyMock.mockReset();
  pathExistsMock.mockReset();

  resolveNoxHubBaseUrlMock.mockImplementation((baseUrl?: string) =>
    (baseUrl ?? "https://noxhub.invalid").replace(/\/+$/, ""),
  );
  isDefaultNoxHubBaseUrlMock.mockImplementation(
    (baseUrl?: string) => !baseUrl || baseUrl.replace(/\/+$/, "") === "https://noxhub.invalid",
  );
  pathExistsMock.mockImplementation(async (input: string) => input.endsWith("SKILL.md"));
  fetchNoxHubSkillDetailMock.mockResolvedValue({
    skill: {
      slug: "agentreceipt",
      displayName: "AgentReceipt",
      createdAt: 1,
      updatedAt: 2,
    },
    latestVersion: {
      version: "1.0.0",
      createdAt: 3,
    },
  });
  fetchNoxHubSkillInstallResolutionMock.mockResolvedValue({
    ok: true,
    slug: "agentreceipt",
    installKind: "archive",
    archive: {
      version: "1.0.0",
      downloadUrl: "https://noxhub.invalid/api/v1/download?slug=agentreceipt&version=1.0.0",
    },
  });
  fetchNoxHubSkillVerificationMock.mockResolvedValue({
    schema: "noxhub.skill.verify.v1",
    ok: true,
    decision: "pass",
    reasons: [],
    card: { available: true, sha256: "card-sha" },
    artifact: { sourceFingerprint: "source-fp" },
    provenance: { source: "unavailable" },
    security: { status: "clean", signals: { staticScan: { engineVersion: "v2.4.24" } } },
    signature: { status: "unsigned" },
  });
  fetchNoxHubSkillSecurityVerdictsMock.mockImplementation(
    async (params: { items: Array<{ slug: string; ownerHandle?: string; version: string }> }) => ({
      schema: "noxhub.skill.security-verdicts.v1",
      items: params.items.map((item) => ({
        ok: true,
        decision: "pass",
        reasons: [],
        requestedSlug: item.slug,
        requestedVersion: item.version,
        slug: item.slug,
        version: item.version,
        displayName: "Agent Receipt",
        ...(item.ownerHandle ? { publisherHandle: item.ownerHandle } : {}),
        overview: "No security concerns found in this fixture release.",
        securityAuditUrl: `https://noxhub.invalid/${item.ownerHandle ?? "noxil"}/skills/${item.slug}/security-audit?version=${item.version}`,
        security: {
          status: "clean",
          passed: true,
        },
      })),
    }),
  );
  const archive = {
    archivePath: "/tmp/agentreceipt.zip",
    integrity: "sha256-test",
    sha256Hex: "a".repeat(64),
    artifact: "archive",
    cleanup: archiveCleanupMock,
  };
  downloadNoxHubSkillArchiveMock.mockResolvedValue(archive);
  downloadNoxHubSkillArchiveUrlMock.mockResolvedValue(archive);
  downloadNoxHubGitHubSkillArchiveMock.mockResolvedValue({
    ...archive,
    archivePath: "/tmp/github-agentreceipt.zip",
    integrity: "sha256-github-test",
    sha256Hex: "b".repeat(64),
  });
  reportNoxHubSkillInstallTelemetryMock.mockResolvedValue(undefined);
  archiveCleanupMock.mockResolvedValue(undefined);
  searchNoxHubSkillsMock.mockResolvedValue([]);
  withExtractedArchiveRootMock.mockImplementation(async (params) => {
    expect(params.rootMarkers).toEqual(["SKILL.md", "skill.md", "skills.md", "SKILL.MD"]);
    return await params.onExtracted("/tmp/extracted-skill");
  });
  mockDefaultPackageInstall(workspaceDir);
  evaluateSkillInstallPolicyMock.mockResolvedValue(undefined);
}
