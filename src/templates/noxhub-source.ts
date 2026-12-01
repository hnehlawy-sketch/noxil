// NoxHub discovery and exact-artifact resolution for public Templates.
import fs from "node:fs/promises";
import { flattenMarkdownToPlainText } from "@noxil/normalization-core/markdown-plain-text";
import { isRecord as isJsonObject } from "@noxil/normalization-core/record-coerce";
import { stripFrontmatterBlock } from "../../packages/markdown-core/src/frontmatter.js";
import {
  downloadNoxHubPackageArchive,
  type NoxHubDownloadResult,
} from "../infra/noxhub-artifacts.js";
import { resolveNoxHubBaseUrl, type NoxHubFetchOptions } from "../infra/noxhub-client.js";
import { checkNoxHubPackageTrust } from "../infra/noxhub-install-trust.js";
import {
  fetchNoxHubPackageArtifact,
  fetchNoxHubPackageDetail,
  fetchNoxHubPackageSecurity,
  fetchNoxHubPackageVersion,
  fetchNoxHubTemplatesOverview,
  listNoxHubPackages,
  searchNoxHubPackages,
  type NoxHubTemplatesOverviewOptions,
} from "../infra/noxhub-packages.js";
import { withExtractedArchiveRoot } from "../infra/install-flow.js";
import { projectTemplateCatalogDependencies } from "./catalog-dependencies.js";
import {
  requirePublicTemplatePackage,
  projectCatalogEntry,
  projectPublicEntries,
  rankByInstalls,
} from "./noxhub-catalog-entry.js";
import type {
  NoxHubTemplateCatalogDetail,
  NoxHubTemplateCatalogEntry,
  NoxHubTemplateCatalogOverview,
} from "./noxhub-catalog-types.js";
import { parseTemplateManifestSummary } from "./noxhub-manifest-summary.js";
import {
  readNoxHubCatalogExcerpt,
  readNoxHubCatalogPreview,
  type NoxHubTemplateCatalogPreview,
} from "./noxhub-preview-content.js";
import {
  NOXHUB_TIMEOUT_MS,
  assertNoxHubDownloadIntegrity,
  readExactTemplateArtifact,
  type TemplateArtifactResponse,
  NoxHubSourceError,
  persistExtractedSource,
  readVerifiedArtifactSource,
  requireTemplateName,
  requireExactVersion,
  type ResolvedNoxHubSource,
} from "./noxhub-source-artifact.js";
import { templateDependencyInventory } from "./dependency-inventory.js";
import { measureTemplateAddStage, startTemplateAddStage } from "./timings.js";

export type {
  NoxHubTemplateCatalogDetail,
  NoxHubTemplateCatalogEntry,
  NoxHubTemplateCatalogOverview,
} from "./noxhub-catalog-types.js";
export type { NoxHubTemplateCatalogPreview } from "./noxhub-preview-content.js";
export { NoxHubSourceError };

const CATALOG_PAGE_SIZE = 100;
const MAX_CATALOG_PAGES = 20;
const MAX_CONTENT_EXCERPT_CHARS = 2048;

function toCatalogExcerpt(content: string | undefined): string {
  return content ? flattenMarkdownToPlainText(content).slice(0, MAX_CONTENT_EXCERPT_CHARS) : "";
}

export type NoxHubCoordinate = { packageName: string; version: string };
type AcceptedTrust = Extract<Awaited<ReturnType<typeof checkNoxHubPackageTrust>>, { ok: true }>;
export type NoxHubTemplateTrust = {
  trustWarning?: string;
  riskAcknowledgementRequired: boolean;
  trustRecord: AcceptedTrust["trustInstallRecordFields"];
};

export async function listNoxHubTemplates(
  params: NoxHubFetchOptions & { limit?: number; category?: string; featured?: boolean } = {},
): Promise<NoxHubTemplateCatalogEntry[]> {
  const entries = new Map<string, NoxHubTemplateCatalogEntry>();
  const finish = () => {
    const result = [...entries.values()];
    return params.category && !params.featured ? result.toSorted(rankByInstalls) : result;
  };
  const seenCursors = new Set<string>();
  const requestedLimit =
    !params.category && params.limit && params.limit > 0 ? params.limit : undefined;
  let cursor: string | undefined;
  for (let page = 0; page < MAX_CATALOG_PAGES; page += 1) {
    const result = await listNoxHubPackages({
      ...params,
      family: "template",
      category: params.category,
      featured: params.featured,
      limit: Math.min(
        CATALOG_PAGE_SIZE,
        requestedLimit ? requestedLimit - entries.size : CATALOG_PAGE_SIZE,
      ),
      ...(cursor ? { cursor } : {}),
    });
    for (const entry of projectPublicEntries(result.items, params.baseUrl)) {
      entries.set(entry.packageName, entry);
      if (requestedLimit && entries.size >= requestedLimit) {
        return finish();
      }
    }
    if (result.nextCursor === null) {
      return finish();
    }
    if (!result.nextCursor || seenCursors.has(result.nextCursor)) {
      throw new NoxHubSourceError(
        "noxhub_catalog_cursor_invalid",
        "NoxHub returned a repeating catalog cursor.",
      );
    }
    seenCursors.add(result.nextCursor);
    cursor = result.nextCursor;
  }
  throw new NoxHubSourceError(
    "noxhub_catalog_too_large",
    "NoxHub returned too many catalog pages for this request.",
  );
}

/** Only an unavailable endpoint or an explicitly incomplete overview uses legacy shelves. */
export async function readNoxHubTemplatesOverview(
  params: NoxHubTemplatesOverviewOptions = {},
): Promise<NoxHubTemplateCatalogOverview | undefined> {
  const result = await fetchNoxHubTemplatesOverview(params);
  if (isJsonObject(result) && result.complete === false) {
    return undefined;
  }
  if (
    !isJsonObject(result) ||
    result.complete !== true ||
    !Array.isArray(result.featured) ||
    !Array.isArray(result.sections) ||
    !result.sections.every(
      (section) =>
        isJsonObject(section) &&
        typeof section.category === "string" &&
        Array.isArray(section.items),
    )
  ) {
    throw new NoxHubSourceError(
      "noxhub_catalog_invalid",
      "NoxHub returned a malformed Template overview.",
    );
  }
  const { limit = 8, includeCategoryEntries } = params;
  return {
    featured: projectPublicEntries(result.featured, params.baseUrl).slice(0, limit),
    sections: result.sections.map(({ category, items }) => {
      const projected = projectPublicEntries(items, params.baseUrl);
      if (includeCategoryEntries !== true || result.completeCategoryEntries !== true) {
        return { category, entries: projected.toSorted(rankByInstalls).slice(0, limit) };
      }
      // Match the paginated category list: the last valid row for a package wins before ranking.
      const unique = new Map(projected.map((entry) => [entry.packageName, entry]));
      const ranked = [...unique.values()].toSorted(rankByInstalls);
      return { category, entries: ranked.slice(0, limit), additionalEntries: ranked.slice(limit) };
    }),
  };
}

export async function searchNoxHubTemplates(
  params: NoxHubFetchOptions & { query: string; limit?: number; category?: string },
): Promise<NoxHubTemplateCatalogEntry[]> {
  const query = params.query.trim();
  if (!query) {
    return await listNoxHubTemplates(params);
  }
  const results = await searchNoxHubPackages({
    ...params,
    query,
    family: "template",
    category: params.category,
    limit: params.limit ?? CATALOG_PAGE_SIZE,
  });
  const entries = projectPublicEntries(
    results.map((result) => result.package),
    params.baseUrl,
  );
  return params.category ? entries.toSorted(rankByInstalls) : entries;
}

export async function readNoxHubTemplateDetail(
  params: NoxHubFetchOptions & { packageName: string; version?: string },
): Promise<NoxHubTemplateCatalogDetail> {
  requireTemplateName(params.packageName);
  if (params.version !== undefined) {
    requireExactVersion(params.version);
  }
  const packagePromise = fetchNoxHubPackageDetail({ ...params, name: params.packageName }).then(
    (detail) => requirePublicTemplatePackage(detail, params.packageName),
  );
  const versionPromise =
    params.version !== undefined
      ? Promise.resolve(params.version)
      : packagePromise.then((pkg) => {
          if (!pkg.latestVersion) {
            throw new NoxHubSourceError(
              "noxhub_version_unavailable",
              "NoxHub has no published version.",
            );
          }
          requireExactVersion(pkg.latestVersion);
          return pkg.latestVersion;
        });
  const releasePromise = versionPromise.then((version) =>
    fetchNoxHubPackageVersion({ ...params, name: params.packageName, version }),
  );
  // The audit only informs the detail rail; Add enforces trust on its own read.
  const securityPromise = versionPromise
    .then((version) =>
      fetchNoxHubPackageSecurity({ ...params, name: params.packageName, version }),
    )
    .catch(() => undefined);
  // Each endpoint enforces current visibility. Fetch exact-release data concurrently,
  // but consume archive bytes only after checking every identity.
  const downloadAbort = new AbortController();
  const downloadPromise = versionPromise.then((version) =>
    downloadNoxHubPackageArchive({
      ...params,
      signal: params.signal
        ? AbortSignal.any([params.signal, downloadAbort.signal])
        : downloadAbort.signal,
      name: params.packageName,
      version,
      artifact: "clawpack",
      timeoutMs: params.timeoutMs ?? NOXHUB_TIMEOUT_MS,
    }),
  );
  try {
    const [pkg, release, download, version, security] = await Promise.all([
      packagePromise,
      releasePromise,
      downloadPromise,
      versionPromise,
      securityPromise,
    ]);
    if (release.package?.name !== pkg.name || release.package.family !== "template") {
      throw new NoxHubSourceError(
        "noxhub_identity_mismatch",
        "NoxHub release identity changed.",
      );
    }
    if (!release.version || release.version.version !== version) {
      throw new NoxHubSourceError(
        "noxhub_version_unavailable",
        "NoxHub release identity changed.",
      );
    }
    const summary = parseTemplateManifestSummary(release.version.templateManifestSummary);
    const categories = Array.isArray(pkg.categories)
      ? pkg.categories.filter((category) => typeof category === "string" && category.length > 0)
      : [];
    const { contents } = await readNoxHubTemplateContents(
      {
        ...params,
        packageName: pkg.name,
        version,
      },
      undefined,
      {
        download,
        artifact: { package: release.package, version, artifact: release.version.artifact },
      },
    );
    return {
      ...projectCatalogEntry({ ...pkg, icon: release.version.icon }, params.baseUrl),
      version,
      agentId: summary.id,
      ...(summary.name ? { agentName: summary.name } : {}),
      ...(summary.description ? { agentDescription: summary.description } : {}),
      workspaceFiles: contents.instructions.length,
      skills: contents.skills.length,
      plugins: contents.integrations.filter((item) => item.kind === "plugin").length,
      mcpServers: contents.integrations.filter((item) => item.kind === "mcpServer").length,
      scheduledJobs: contents.automations.length,
      contents,
      ...(Number.isFinite(pkg.createdAt) ? { createdAtMs: Math.max(0, pkg.createdAt) } : {}),
      ...(categories.length ? { categories } : {}),
      // A report for another package or release is not evidence about this one.
      ...(security?.package?.name === pkg.name && security.release?.version === version
        ? {
            security: {
              ...(security.verdict ? { verdict: security.verdict } : {}),
              auditUrl: security.securityAuditUrl,
            },
          }
        : {}),
    };
  } catch (error) {
    downloadAbort.abort(error);
    throw error;
  } finally {
    // Metadata can fail while the parallel download succeeds; always release it.
    await downloadPromise.then(
      (download) => download.cleanup(),
      () => undefined,
    );
  }
}

export async function readNoxHubTemplatePreview(
  params: NoxHubFetchOptions &
    NoxHubCoordinate & {
      kind: NoxHubTemplateCatalogPreview["kind"];
      name: string;
    },
): Promise<NoxHubTemplateCatalogPreview> {
  requireTemplateName(params.packageName);
  requireExactVersion(params.version);
  const detail = await fetchNoxHubPackageDetail({ ...params, name: params.packageName });
  // `@publisher/slug` may name an unscoped package; the artifact binds to the stored name.
  const pkg = requirePublicTemplatePackage(detail, params.packageName);
  const { preview } = await readNoxHubTemplateContents(
    { ...params, packageName: pkg.name },
    { kind: params.kind, name: params.name },
  );
  if (!preview) {
    throw new NoxHubSourceError(
      "noxhub_preview_unavailable",
      "This item is not in the Template release.",
    );
  }
  return preview;
}

async function readNoxHubTemplateContents(
  params: NoxHubFetchOptions & NoxHubCoordinate,
  requestedPreview?: Pick<NoxHubTemplateCatalogPreview, "kind" | "name">,
  prepared?: {
    download: NoxHubDownloadResult;
    artifact: TemplateArtifactResponse;
  },
): Promise<{
  contents: NoxHubTemplateCatalogDetail["contents"];
  preview?: NoxHubTemplateCatalogPreview;
}> {
  const artifactResponse =
    prepared?.artifact ??
    (await fetchNoxHubPackageArtifact({
      ...params,
      name: params.packageName,
    }));
  const expected = readExactTemplateArtifact(artifactResponse, params);
  const download =
    prepared?.download ??
    (await downloadNoxHubPackageArchive({
      name: params.packageName,
      version: params.version,
      artifact: "clawpack",
      ...(params.baseUrl ? { baseUrl: params.baseUrl } : {}),
      ...(params.token ? { token: params.token } : {}),
      timeoutMs: params.timeoutMs ?? NOXHUB_TIMEOUT_MS,
    }));
  try {
    assertNoxHubDownloadIntegrity(download, expected);
    const artifactByteLength = (await fs.stat(download.archivePath)).size;
    const extracted = await withExtractedArchiveRoot({
      archivePath: download.archivePath,
      tempDirPrefix: "noxil-template-catalog-",
      timeoutMs: params.timeoutMs ?? NOXHUB_TIMEOUT_MS,
      rootMarkers: ["package.json", "CLAW.md"],
      onExtracted: async (rootDir) => {
        const verified = await readVerifiedArtifactSource({
          sourceRoot: rootDir,
          packageName: params.packageName,
          version: params.version,
          artifactSha256: expected.sha256,
          artifactByteLength,
        });
        const manifest = verified.manifest;
        const instructions = [
          ...Object.entries(manifest.workspace.bootstrapFiles)
            .filter(([, declaration]) => Boolean(declaration))
            .map(([name, declaration]) => ({ name, source: declaration!.source })),
          ...manifest.workspace.files.map((file) => ({ name: file.path, source: file.source })),
        ];
        // Native first-run instructions are seeded outside the managed workspace declarations.
        if (verified.packageBootstrap) {
          instructions.push({ name: "BOOTSTRAP.md", source: verified.packageBootstrap.sourcePath });
        }
        if (
          verified.templateMarkdownBody &&
          !instructions.some((file) => file.name === "SOUL.md")
        ) {
          instructions.push({ name: "SOUL.md", source: "CLAW.md#body" });
        }
        const { skills, integrations } = projectTemplateCatalogDependencies(
          manifest,
          verified.snapshot.bundledSources,
        );
        const [describedInstructions, describedSkills] = requestedPreview
          ? [instructions, skills]
          : await Promise.all([
              Promise.all(
                instructions.map(async (instruction) => {
                  const preview = await readNoxHubCatalogExcerpt({
                    params,
                    requested: { kind: "instruction", name: instruction.name },
                    instructions,
                    skills,
                    verified,
                    rootDir,
                  });
                  const excerpt = toCatalogExcerpt(preview?.content);
                  return { ...instruction, ...(excerpt ? { excerpt } : {}) };
                }),
              ),
              Promise.all(
                skills.map(async (skill) => {
                  const preview = await readNoxHubCatalogPreview({
                    params,
                    requested: { kind: "skill", name: skill.name },
                    instructions,
                    skills,
                    verified,
                    rootDir,
                  }).catch(() => undefined);
                  const excerpt = toCatalogExcerpt(
                    preview?.content ? stripFrontmatterBlock(preview.content) : undefined,
                  );
                  return { ...skill, ...(excerpt ? { excerpt } : {}) };
                }),
              ),
            ]);
        const preview = await readNoxHubCatalogPreview({
          params,
          requested: requestedPreview,
          instructions,
          skills,
          verified,
          rootDir,
        });
        return {
          ok: true as const,
          value: {
            contents: {
              instructions: describedInstructions,
              skills: describedSkills,
              integrations,
              automations: manifest.automations.map((job) => ({
                name: job.name || job.id,
                enabled: job.enabled ?? true,
                schedule: job.schedule.cron,
                timezone: job.schedule.timezone,
                message: job.message,
              })),
            },
            ...(preview ? { preview } : {}),
          },
        };
      },
    });
    if (!extracted.ok || !("value" in extracted)) {
      throw new NoxHubSourceError("noxhub_extract_failed", extracted.error);
    }
    return extracted.value;
  } finally {
    if (!prepared) {
      await download.cleanup();
    }
  }
}

type PersistNoxHubSource = () => Promise<ResolvedNoxHubSource>;

type NoxHubSourceRequest = NoxHubFetchOptions & {
  coordinate: { packageName: string; version?: string };
  mode: "preview" | "apply";
  acknowledgeNoxHubRisk?: boolean;
};

type FetchedNoxHubSource = {
  packageName: string;
  version: string;
  resolvedArtifact: ReturnType<typeof readExactTemplateArtifact>;
  trust: NoxHubTemplateTrust;
  download: NoxHubDownloadResult;
};

/** Registry reads for one exact release: identity, then trust, then the archive. */
async function fetchNoxHubSource(params: NoxHubSourceRequest): Promise<FetchedNoxHubSource> {
  const requestedName = params.coordinate.packageName;
  requireTemplateName(requestedName);
  if (params.coordinate.version !== undefined) {
    requireExactVersion(params.coordinate.version);
  }
  // Exact releases can fetch independent metadata together; latest needs the catalog version first.
  const [detail, exactArtifact] = await measureTemplateAddStage("source.metadata", () =>
    Promise.all([
      measureTemplateAddStage("source.metadata.detail", () =>
        fetchNoxHubPackageDetail({ ...params, name: requestedName }),
      ),
      params.coordinate.version === undefined
        ? Promise.resolve(undefined)
        : fetchNoxHubPackageArtifact({
            ...params,
            name: requestedName,
            version: params.coordinate.version,
          }),
    ]),
  );

  // `@publisher/slug` may name an unscoped package; exact-release identity, trust
  // and archive checks all bind to the stored name.
  const pkg = requirePublicTemplatePackage(detail, requestedName);
  const packageName = pkg.name;
  const version = params.coordinate.version ?? pkg.latestVersion;
  if (!version) {
    throw new NoxHubSourceError(
      "noxhub_version_unavailable",
      "NoxHub has no published version.",
    );
  }
  requireExactVersion(version);
  const artifact =
    exactArtifact ?? (await fetchNoxHubPackageArtifact({ ...params, name: packageName, version }));
  const resolvedArtifact = readExactTemplateArtifact(artifact, { packageName, version });
  const trust = await measureTemplateAddStage("source.trust", () =>
    checkNoxHubPackageTrust({
      subject: { kind: "template", packageName },
      version,
      expectedTemplateArtifact: {
        sha256: resolvedArtifact.sha256,
        npmIntegrity: resolvedArtifact.npmIntegrity,
        ...(resolvedArtifact.npmShasum !== undefined
          ? { npmShasum: resolvedArtifact.npmShasum }
          : {}),
      },
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs,
    }),
  );
  if (!trust.ok) {
    throw new NoxHubSourceError(trust.code ?? "noxhub_trust_failed", trust.error, trust.warning);
  }
  const riskAcknowledgementRequired =
    trust.trustInstallRecordFields.noxhubTrustDisposition === "review-required";
  if (params.mode === "apply" && riskAcknowledgementRequired && !params.acknowledgeNoxHubRisk) {
    throw new NoxHubSourceError(
      "noxhub_risk_acknowledgement_required",
      "Explicit acknowledgement is required for this NoxHub release.",
      trust.warning,
    );
  }
  const download = await measureTemplateAddStage("source.download", () =>
    downloadNoxHubPackageArchive({
      name: packageName,
      version,
      artifact: "clawpack",
      baseUrl: params.baseUrl,
      token: params.token,
      timeoutMs: params.timeoutMs ?? NOXHUB_TIMEOUT_MS,
      ...(params.signal ? { signal: params.signal } : {}),
    }),
  );
  return {
    packageName,
    version,
    resolvedArtifact,
    trust: {
      ...(trust.warning ? { trustWarning: trust.warning } : {}),
      riskAcknowledgementRequired,
      trustRecord: trust.trustInstallRecordFields,
    },
    download,
  };
}

/** Registry reads started ahead of their consumer, which owns the downloaded archive. */
export type PrefetchedNoxHubSource = {
  /** The one consumer takes the fetched release; its cleanup then belongs to that consumer. */
  claim: () => Promise<FetchedNoxHubSource>;
  /** Cancel an unclaimed fetch and remove anything it downloaded. */
  discard: () => Promise<void>;
};

/**
 * Start the registry reads of an Add before its other preparation finishes. The archive
 * is only downloaded here: `withResolvedNoxHubSource` still verifies and extracts it.
 */
export function prefetchNoxHubSource(params: NoxHubSourceRequest): PrefetchedNoxHubSource {
  const abort = new AbortController();
  const fetched = fetchNoxHubSource({
    ...params,
    signal: params.signal ? AbortSignal.any([params.signal, abort.signal]) : abort.signal,
  });
  fetched.catch(() => undefined);
  let claimed = false;
  return {
    claim: () => {
      claimed = true;
      return fetched;
    },
    discard: async () => {
      if (claimed) {
        return;
      }
      claimed = true;
      abort.abort();
      await fetched.then(
        (source) => source.download.cleanup(),
        () => undefined,
      );
    },
  };
}

export async function withResolvedNoxHubSource<T>(
  params: NoxHubSourceRequest & {
    stateDir?: string;
    /** Registry reads this request already started; used instead of fetching again. */
    prefetched?: PrefetchedNoxHubSource;
    run: (
      source: ResolvedNoxHubSource,
      trust: NoxHubTemplateTrust,
      persistSource: PersistNoxHubSource,
    ) => Promise<T>;
  },
): Promise<{ value: T } & NoxHubTemplateTrust> {
  const {
    packageName,
    version,
    resolvedArtifact,
    trust: trustProjection,
    download,
  } = await (params.prefetched ? params.prefetched.claim() : fetchNoxHubSource(params));
  const expectedSha256 = resolvedArtifact.sha256;
  try {
    assertNoxHubDownloadIntegrity(download, resolvedArtifact);
    const artifactByteLength = (await fs.stat(download.archivePath)).size;
    using extraction = startTemplateAddStage("source.extract");
    const extracted = await withExtractedArchiveRoot({
      archivePath: download.archivePath,
      tempDirPrefix: "noxil-template-source-",
      timeoutMs: params.timeoutMs ?? NOXHUB_TIMEOUT_MS,
      rootMarkers: ["package.json", "CLAW.md"],
      onExtracted: async (rootDir) => {
        extraction.end("ok");
        const artifactSource = await measureTemplateAddStage("source.verify", () =>
          readVerifiedArtifactSource({
            sourceRoot: rootDir,
            packageName,
            version,
            artifactSha256: expectedSha256,
            artifactByteLength,
          }),
        );
        if (
          params.baseUrl !== undefined &&
          resolveNoxHubBaseUrl(params.baseUrl) !== resolveNoxHubBaseUrl() &&
          templateDependencyInventory(artifactSource.manifest).length > 0
        ) {
          throw new NoxHubSourceError(
            "noxhub_registry_mismatch",
            "NoxHub Template dependencies require the configured registry.",
          );
        }
        let persistedSource: Promise<ResolvedNoxHubSource> | undefined;
        const persistSource: PersistNoxHubSource = async () => {
          if (params.mode !== "apply") {
            throw new NoxHubSourceError(
              "noxhub_preview_persistence_forbidden",
              "A NoxHub preview cannot persist package content.",
            );
          }
          persistedSource ??= (async () => {
            const sourceRoot = await measureTemplateAddStage("source.persist", () =>
              persistExtractedSource({
                rootDir,
                archivePath: download.archivePath,
                artifactSha256: expectedSha256,
                artifactByteLength,
                stateDir: params.stateDir,
              }),
            );
            return await measureTemplateAddStage("source.verify", () =>
              readVerifiedArtifactSource({
                sourceRoot,
                packageName,
                version,
                artifactSha256: expectedSha256,
                artifactByteLength,
              }),
            );
          })();
          return await persistedSource;
        };
        return {
          ok: true as const,
          value: await params.run(artifactSource, trustProjection, persistSource),
        };
      },
    });
    if (!extracted.ok || !("value" in extracted)) {
      throw new NoxHubSourceError("noxhub_extract_failed", extracted.error);
    }
    return { value: extracted.value, ...trustProjection };
  } finally {
    await download.cleanup();
  }
}
