import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { expect, vi } from "vitest";

export function expectFailure<T extends { ok: true } | { ok: false; error: string }>(
  result: T,
): asserts result is Extract<T, { ok: false }> {
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error("expected failure");
  }
}
import { registerAgentWorkspaceAccess } from "../../agents/workspace-access.js";
import type {
  NoxHubSkillSecurityVerdictItem,
  NoxHubSkillVerificationResponse,
  NoxHubSkillInstallResolutionResponse,
} from "../../infra/noxhub-skills.js";
import { createTrackedTempDirs } from "../../test-utils/tracked-temp-dirs.js";

export const fetchNoxHubSkillDetailMock = vi.fn();
export const fetchNoxHubSkillInstallResolutionMock = vi.fn();
export const fetchNoxHubSkillVerificationMock = vi.fn();
export const fetchNoxHubSkillSecurityVerdictsMock = vi.fn();
export const downloadNoxHubSkillArchiveMock = vi.fn();
export const downloadNoxHubSkillArchiveUrlMock = vi.fn();
export const downloadNoxHubGitHubSkillArchiveMock = vi.fn();
export const reportNoxHubSkillInstallTelemetryMock = vi.fn();
export const resolveNoxHubBaseUrlMock = vi.fn(() => "https://noxhub.invalid");
export const isDefaultNoxHubBaseUrlMock = vi.fn((baseUrl?: string) => !baseUrl);
export const searchNoxHubSkillsMock = vi.fn();
export const archiveCleanupMock = vi.fn();
export const withExtractedArchiveRootMock = vi.fn();
export const installPackageDirMock = vi.fn();
export const evaluateSkillInstallPolicyMock = vi.fn();
export const pathExistsMock = vi.fn();
export const digestNoxHubSkillTreeMock = vi.fn(async () => `sha256:${"a".repeat(64)}`);
export const tempDirs = createTrackedTempDirs();

vi.mock("../../infra/noxhub-skills.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../infra/noxhub-skills.js")>()),
  fetchNoxHubSkillDetail: fetchNoxHubSkillDetailMock,
  fetchNoxHubSkillInstallResolution: fetchNoxHubSkillInstallResolutionMock,
  fetchNoxHubSkillVerification: fetchNoxHubSkillVerificationMock,
  fetchNoxHubSkillSecurityVerdicts: fetchNoxHubSkillSecurityVerdictsMock,
  reportNoxHubSkillInstallTelemetry: reportNoxHubSkillInstallTelemetryMock,
  searchNoxHubSkills: searchNoxHubSkillsMock,
}));

vi.mock("../../infra/noxhub-artifacts.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../infra/noxhub-artifacts.js")>()),
  downloadNoxHubSkillArchive: downloadNoxHubSkillArchiveMock,
  downloadNoxHubSkillArchiveUrl: downloadNoxHubSkillArchiveUrlMock,
  downloadNoxHubGitHubSkillArchive: downloadNoxHubGitHubSkillArchiveMock,
}));

vi.mock("../../infra/noxhub-client.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../infra/noxhub-client.js")>()),
  isDefaultNoxHubBaseUrl: isDefaultNoxHubBaseUrlMock,
  resolveNoxHubBaseUrl: resolveNoxHubBaseUrlMock,
}));

vi.mock("../../infra/install-flow.js", () => ({
  withExtractedArchiveRoot: withExtractedArchiveRootMock,
}));

vi.mock("../../infra/install-package-dir.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../infra/install-package-dir.js")>()),
  installPackageDir: installPackageDirMock,
}));

vi.mock("../../plugins/install-security-scan.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../plugins/install-security-scan.js")>();
  return {
    ...actual,
    evaluateSkillInstallPolicy: (...args: unknown[]) => evaluateSkillInstallPolicyMock(...args),
  };
});

vi.mock("../../infra/fs-safe.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../infra/fs-safe.js")>()),
  pathExists: pathExistsMock,
}));

vi.mock("./skill-tree-digest.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./skill-tree-digest.js")>()),
  digestNoxHubSkillTree: digestNoxHubSkillTreeMock,
}));

const { NoxHubRequestError } = await import("../../infra/noxhub-client.js");
const { applyExtractedSkillRoot } = await import("./archive-install.js");
const {
  preflightSkillOwnerState,
  resolveRequestedUpdateSlug,
  resolveTrackedUpdateTarget,
  resolveNoxHubSkillStatusLinkSync,
} = await import("./noxhub-status.js");
const {
  assertNoxHubSkillInstallState,
  readNoxHubSkillsLockfile,
  readNoxHubSkillsLockfileStatusSync,
  readInstalledNoxHubSkillFiles,
  recordNoxHubSkillInstall,
  untrackNoxHubSkill,
} = await import("./noxhub-store.js");

const { guardTrackedSkillLocalState, planNoxHubSkillUninstall, applyNoxHubSkillUninstall } =
  await import("./noxhub-uninstall.js");

export function bindHostWorkspace(gateway: string, host: string) {
  const onHost =
    <P extends { workspaceDir: string }, R>(run: (params: P) => R) =>
    (params: P) =>
      run({ ...params, workspaceDir: host });
  return registerAgentWorkspaceAccess(gateway, {
    bridge: { readFile: vi.fn(), writeFile: vi.fn(), stat: vi.fn() },
    loadSkills: vi.fn(),
    applySkillRoot: onHost(applyExtractedSkillRoot),
    noxHubSkills: {
      planNoxHubSkillUninstall: async (params) => {
        const result = await planNoxHubSkillUninstall({ ...params, workspaceDir: host });
        return result.ok ? { ...result, plan: { ...result.plan, workspaceDir: gateway } } : result;
      },
      applyNoxHubSkillUninstall: (plan, options) =>
        applyNoxHubSkillUninstall({ ...plan, workspaceDir: host }, options),
      resolveNoxHubSkillVerificationTarget: onHost(resolveNoxHubSkillVerificationTarget),
      readNoxHubSkillsLockfile: () => readNoxHubSkillsLockfile(host),
      resolveRequestedUpdateSlug: onHost(resolveRequestedUpdateSlug),
      resolveTrackedUpdateTarget: onHost(resolveTrackedUpdateTarget),
      guardTrackedSkillLocalState: onHost(guardTrackedSkillLocalState),
      preflightSkillOwnerState: onHost(preflightSkillOwnerState),
      assertNoxHubSkillInstallState: onHost(assertNoxHubSkillInstallState),
      readInstalledNoxHubSkillFiles,
      recordNoxHubSkillInstall: onHost(recordNoxHubSkillInstall),
    },
  });
}

const {
  installSkillFromNoxHub,
  preflightSkillFromNoxHub,
  readTrackedNoxHubSkillSlugs,
  readVerifiedNoxHubSkillSourceUrl,
  resolveNoxHubSkillVerificationTarget,
  updateSkillsFromNoxHub,
} = await import("./noxhub.js");

export function expectInstalledSkill(
  result: Awaited<ReturnType<typeof installSkillFromNoxHub>>,
  expected: { slug?: string; version?: string; targetDir?: string } = {},
) {
  expect(result).toMatchObject({ ok: true, ...expected });
}

export function installTestSkill(
  workspaceDir: string,
  slug: string,
  params: Omit<Parameters<typeof installSkillFromNoxHub>[0], "workspaceDir" | "slug"> = {},
) {
  return installSkillFromNoxHub({ workspaceDir, slug, ...params });
}

export function updateTestSkill(
  workspaceDir: string,
  slug?: string,
  params: Omit<Parameters<typeof updateSkillsFromNoxHub>[0], "workspaceDir" | "slug"> = {},
) {
  return updateSkillsFromNoxHub({ workspaceDir, ...(slug ? { slug } : {}), ...params });
}

export function mockDefaultPackageInstall(testWorkspaceDir: string) {
  installPackageDirMock.mockImplementation(
    async (params: {
      targetDir: string;
      afterBackup?: (backupDir: string) => Promise<{ ok: boolean; error?: string; code?: string }>;
    }) => {
      const backup = await params.afterBackup?.(params.targetDir);
      if (backup && !backup.ok) {
        return backup;
      }
      return { ok: true, targetDir: path.join(testWorkspaceDir, "skills", "agentreceipt") };
    },
  );
}

export function mockArchiveInstallResolution(slug: string, version: string, downloadUrl: string) {
  fetchNoxHubSkillInstallResolutionMock.mockResolvedValueOnce({
    ok: true,
    slug,
    installKind: "archive",
    archive: { version, downloadUrl },
  });
}

export function mockGitHubInstallResolution(
  params: { slug: string } & Extract<
    NoxHubSkillInstallResolutionResponse,
    { installKind: "github" }
  >["github"],
) {
  const { slug, ...github } = params;
  fetchNoxHubSkillInstallResolutionMock.mockResolvedValueOnce({
    ok: true,
    slug,
    installKind: "github",
    github,
  });
}

export function mockSkillSecurityVerdict(item: NoxHubSkillSecurityVerdictItem) {
  fetchNoxHubSkillSecurityVerdictsMock.mockResolvedValueOnce({
    schema: "noxhub.skill.security-verdicts.v1",
    items: [
      {
        ...item,
        overview: item.overview ?? "No security concerns found in this fixture release.",
        securityAuditUrl:
          item.securityAuditUrl ??
          `${item.skillUrl ?? `https://noxhub.invalid/${item.publisherHandle ?? "noxil"}/skills/${item.requestedSlug}`}/security-audit?version=${item.requestedVersion}`,
      },
    ],
  });
}

export function mockSkillVerification(response: NoxHubSkillVerificationResponse) {
  fetchNoxHubSkillVerificationMock.mockResolvedValueOnce(response);
}

export const unverifiedWeatherVerification: NoxHubSkillVerificationResponse = {
  schema: "noxhub.skill.verify.v1",
  ok: true,
  decision: "pass",
  reasons: [],
  skill: null,
  publisher: null,
  version: null,
  card: null,
  artifact: null,
  security: null,
  signature: null,
  provenance: {
    source: "unavailable",
    url: "https://github.com/hnehlawy-sketch/skills/tree/unverified/weather",
  },
};

export const missingWeatherVersionVerification: NoxHubSkillVerificationResponse = {
  ...unverifiedWeatherVerification,
  ok: false,
  decision: "fail",
  reasons: ["version.not_found"],
  slug: "weather",
  displayName: "Weather",
  pageUrl: "https://noxhub.invalid/demo-owner/skills/weather",
  publisherHandle: "demo-owner",
  publisherDisplayName: "Demo Owner",
  createdAt: 123,
  skill: { slug: "weather", displayName: "Weather" },
  publisher: { handle: "demo-owner", displayName: "Demo Owner" },
  card: { available: true },
  provenance: { source: "unavailable" },
};

export function captureWarnings() {
  const messages: string[] = [];
  return {
    logger: { warn: (message: string) => messages.push(message) },
    warnings: () => messages.join("\n"),
  };
}

export function mockInstalledSkillFile(content: string) {
  installPackageDirMock.mockImplementationOnce(async (params: { targetDir: string }) => {
    await fs.mkdir(params.targetDir, { recursive: true });
    await fs.writeFile(path.join(params.targetDir, "SKILL.md"), content, "utf8");
    return { ok: true, targetDir: params.targetDir };
  });
}

export async function readJson<T>(filePath: string): Promise<T> {
  return JSON.parse(await fs.readFile(filePath, "utf8")) as T;
}

export async function writeTrackedSkill(
  workspaceDir: string,
  slug: string,
  params: {
    originSlug?: string;
    ownerHandle?: string;
    requestedReference?: string;
    trustState?: string;
    registry?: string;
    installedVersion?: string;
    installedAt?: number;
    writeLock?: boolean;
    skillMd?: string;
    skillFile?: { path: string; sha256: string };
    fileTreeSha256?: string;
    originFields?: Record<string, unknown>;
    lockFields?: Record<string, unknown>;
  } = {},
) {
  const skillDir = path.join(workspaceDir, "skills", slug);
  const registry = params.registry ?? "https://private.example.com/noxhub";
  const installedVersion = params.installedVersion ?? "1.2.3";
  const installedAt = params.installedAt ?? 123;
  const skillFile =
    params.skillFile ??
    (params.skillMd !== undefined
      ? { path: "SKILL.md", sha256: createHash("sha256").update(params.skillMd).digest("hex") }
      : undefined);
  const fileTreeSha256 =
    params.fileTreeSha256 ??
    (params.skillMd !== undefined ? `sha256:${"a".repeat(64)}` : undefined);
  const shared = {
    registry,
    installedAt,
    skillFile,
    fileTreeSha256,
    ownerHandle: params.ownerHandle || undefined,
    requestedReference: params.requestedReference || undefined,
    trustState: params.trustState || undefined,
  };
  const writeJson = (file: string, value: unknown) =>
    fs.writeFile(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await fs.mkdir(path.join(skillDir, ".noxhub"), { recursive: true });
  if (params.skillMd !== undefined) {
    await fs.writeFile(path.join(skillDir, "SKILL.md"), params.skillMd, "utf8");
  }
  await writeJson(path.join(skillDir, ".noxhub", "origin.json"), {
    version: 1,
    slug: params.originSlug ?? slug,
    installedVersion,
    ...shared,
    ...params.originFields,
  });
  if (params.writeLock !== false) {
    await fs.mkdir(path.join(workspaceDir, ".noxhub"), { recursive: true });
    await writeJson(path.join(workspaceDir, ".noxhub", "lock.json"), {
      version: 1,
      skills: { [slug]: { version: installedVersion, ...shared, ...params.lockFields } },
    });
  }
  return skillDir;
}

export {
  applyExtractedSkillRoot,
  readNoxHubSkillsLockfileStatusSync,
  resolveNoxHubSkillStatusLinkSync,
  NoxHubRequestError,
  readNoxHubSkillsLockfile,
  untrackNoxHubSkill,
  preflightSkillFromNoxHub,
  readTrackedNoxHubSkillSlugs,
  readVerifiedNoxHubSkillSourceUrl,
  resolveNoxHubSkillVerificationTarget,
  updateSkillsFromNoxHub,
};
