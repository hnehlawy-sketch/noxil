import { isRecord } from "@noxil/normalization-core/record-coerce";
import type { SchemaContract } from "../../packages/gateway-protocol/src/schema-contract.js";
import type {
  NoxHubDownloadability,
  NoxHubSelectedRelease,
} from "../../packages/gateway-protocol/src/schema/noxhub-listing.js";
import type {
  PluginDiscoveryDetail,
  PluginDiscoveryCategory,
  PluginInstallTrust,
} from "../../packages/gateway-protocol/src/schema/plugins.js";
import { validatePluginCategories } from "../../packages/plugin-package-contract/src/index.js";
import {
  fetchNoxHubJson,
  isNoxHubTelemetryDisabled,
  isDefaultNoxHubBaseUrl,
  readNoxHubNonEmptyStringFields,
  readNoxHubStringArrayField,
  readNoxHubStringField,
  readRequiredNoxHubBooleanField as readRequiredBoolean,
  readRequiredNoxHubNumberField,
  readRequiredNoxHubStringField,
  resolveNoxHubImageUrl,
  resolveNoxHubBaseUrl,
  type NoxHubRequestParams,
} from "./noxhub-client.js";
import {
  parseNoxHubPluginCapabilities,
  parseNoxHubPluginMcpServer,
  parseNoxHubPluginCompatibility,
  type NoxHubPluginCompatibility,
  type NoxHubPluginCapabilities,
} from "./noxhub-plugin-manifest.js";
import {
  readNoxHubPluginReleaseFacts,
  type NoxHubPluginSecurity,
} from "./noxhub-plugin-release.js";

export type NoxHubPluginCatalogEntry = {
  packageName: string;
  displayName: string;
  family: "code-plugin" | "bundle-plugin";
  summary?: string;
  ownerHandle?: string;
  isOfficial: boolean;
  categories: string[];
  latestVersion?: string;
  runtimeId?: string;
  iconUrl?: string;
  downloads?: number;
  installs?: number;
  verificationTier?: string;
  featured?: boolean;
  trending?: boolean;
  featuredRank?: number;
  trendingRank?: number;
};

export type NoxHubPluginDetail = NoxHubPluginCatalogEntry &
  NoxHubPluginCapabilities & {
    owner?: NonNullable<SchemaContract<PluginDiscoveryDetail["author"]>>;
    topics: string[];
    createdAt?: number;
    updatedAt?: number;
    readme?: string;
    repositoryUrl?: string;
    documentationUrl?: string;
    compatibility?: NoxHubPluginCompatibility;
    configFields: SchemaContract<PluginDiscoveryDetail["configuration"]>;
    mcpServers: string[];
    mcpServerDetails?: PluginDiscoveryDetail["mcpServerDetails"];
    skills: SchemaContract<PluginDiscoveryDetail["skills"]>;
    versions: NoxHubPluginVersion[];
    registry: string;
    tags: Record<string, string>;
    selectedRelease: NoxHubSelectedRelease | null;
    downloadability: NoxHubDownloadability;
    metadata: NonNullable<SchemaContract<PluginDiscoveryDetail["metadata"]>>;
    trust?: PluginInstallTrust;
    verification?: NoxHubPluginVerification;
    security?: NoxHubPluginSecurity;
  };

type NoxHubPluginVersion = PluginDiscoveryDetail["versions"][number];

type NoxHubPluginVerification = NonNullable<SchemaContract<PluginDiscoveryDetail["verification"]>>;

export type NoxHubPluginCategory = SchemaContract<PluginDiscoveryCategory>;

export type NoxHubPluginVersionCategories = {
  name: string;
  version: string;
  categories: string[] | null;
};

type NoxHubReadOptions = Pick<
  NoxHubRequestParams,
  "baseUrl" | "token" | "skipAuth" | "timeoutMs"
>;

const BARE_ICON_KEY = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const PLUGIN_CATEGORY_ICON_KEYS = new Set([
  "activity",
  "book-open",
  "brain",
  "bot",
  "database",
  "git-branch",
  "globe",
  "message-circle",
  "message-square",
  "mic",
  "monitor",
  "package",
  "palette",
  "shield",
  "wrench",
  "plug",
  "code-xml",
  "server",
  "files",
  "inbox",
  "list-todo",
  "calendar-days",
  "wallet-cards",
  "megaphone",
  "chart-no-axes-combined",
  "workflow",
  "search",
]);

function readOptionalNonNegativeNumber(
  value: Record<string, unknown>,
  field: string,
  context: string,
  kind: "number" | "integer" = "number",
): number | undefined {
  const candidate = value[field];
  if (candidate === undefined || candidate === null) {
    return undefined;
  }
  if (typeof candidate !== "number" || !Number.isFinite(candidate) || candidate < 0) {
    throw new Error(`Malformed NoxHub ${context}: expected ${field} to be non-negative.`);
  }
  if (kind === "integer" && !Number.isInteger(candidate)) {
    throw new Error(`Malformed NoxHub ${context}: expected ${field} to be an integer.`);
  }
  return candidate;
}

function readOptionalBoolean(
  value: Record<string, unknown>,
  field: string,
  context: string,
): boolean | undefined {
  return value[field] == null ? undefined : readRequiredBoolean(value, field, context);
}

function parseCatalogPackage(
  value: unknown,
  context: string,
  baseUrl?: string,
): NoxHubPluginCatalogEntry {
  if (!isRecord(value)) {
    throw new Error(`Malformed NoxHub ${context}: expected package to be an object.`);
  }
  const family = readRequiredNoxHubStringField(value, "family", context);
  if (family !== "code-plugin" && family !== "bundle-plugin") {
    throw new Error(`Malformed NoxHub ${context}: unsupported package family ${family}.`);
  }
  const stats = readOptionalRecord(value, "stats", context);
  const display = readNoxHubNonEmptyStringFields(
    value,
    ["summary", "ownerHandle", "latestVersion", "runtimeId"],
    context,
  );
  const icon =
    readNoxHubStringField(value, "icon", context) ??
    readNoxHubStringField(value, "ownerImage", context);
  // Registry-owned icons are relative; published packages may also use external URLs.
  const iconUrl = resolveNoxHubImageUrl(icon, baseUrl) ?? icon;
  const verificationTier = readNoxHubStringField(value, "verificationTier", context);
  const featured = readOptionalBoolean(value, "featured", context);
  const trending = readOptionalBoolean(value, "trending", context);
  const featuredRank = readOptionalNonNegativeNumber(value, "featuredRank", context, "integer");
  const trendingRank = readOptionalNonNegativeNumber(value, "trendingRank", context, "integer");
  const downloads = stats
    ? readOptionalNonNegativeNumber(stats, "downloads", `${context} stats`)
    : undefined;
  const installs = stats
    ? readOptionalNonNegativeNumber(stats, "installs", `${context} stats`)
    : undefined;
  return {
    packageName: readRequiredNoxHubStringField(value, "name", context),
    displayName: readRequiredNoxHubStringField(value, "displayName", context),
    family,
    isOfficial: readOptionalBoolean(value, "isOfficial", context) === true,
    categories: readNoxHubStringArrayField(value, "categories", context) ?? [],
    ...display,
    ...(iconUrl ? { iconUrl } : {}),
    ...(verificationTier ? { verificationTier } : {}),
    ...(featured !== undefined ? { featured } : {}),
    ...(trending !== undefined ? { trending } : {}),
    ...(featuredRank !== undefined ? { featuredRank } : {}),
    ...(trendingRank !== undefined ? { trendingRank } : {}),
    ...(downloads !== undefined ? { downloads } : {}),
    ...(installs !== undefined ? { installs } : {}),
  };
}

function parsePluginCategories(value: unknown): NoxHubPluginCategory[] {
  if (!isRecord(value) || !Array.isArray(value.categories)) {
    throw new Error(
      "Malformed NoxHub plugin categories response: expected categories to be an array.",
    );
  }
  const seenSlugs = new Set<string>();
  const seenOrders = new Set<number>();
  const categories = value.categories.map((entry, index): NoxHubPluginCategory => {
    if (!isRecord(entry)) {
      throw new Error(`Malformed NoxHub plugin category ${index}: expected an object.`);
    }
    const slug = readRequiredNoxHubStringField(entry, "slug", `plugin category ${index}`);
    const icon = readRequiredNoxHubStringField(entry, "icon", `plugin category ${index}`);
    const order = readRequiredNoxHubNumberField(entry, "order", `plugin category ${index}`);
    if (!BARE_ICON_KEY.test(icon)) {
      throw new Error(`Malformed NoxHub plugin category ${slug}: invalid icon key.`);
    }
    if (!Number.isInteger(order) || order < 0 || seenSlugs.has(slug) || seenOrders.has(order)) {
      throw new Error(`Malformed NoxHub plugin category ${slug}: duplicate or invalid ordering.`);
    }
    const pinnedPackages = readNoxHubStringArrayField(
      entry,
      "pinnedPackages",
      `plugin category ${slug}`,
    );
    if (
      pinnedPackages &&
      (new Set(pinnedPackages).size !== pinnedPackages.length ||
        pinnedPackages.some((name) => !name.trim() || name !== name.trim()))
    ) {
      throw new Error(
        `Malformed NoxHub plugin category ${slug}: duplicate or invalid pinned package.`,
      );
    }
    seenSlugs.add(slug);
    seenOrders.add(order);
    return {
      slug,
      label: readRequiredNoxHubStringField(entry, "label", `plugin category ${slug}`),
      description: readRequiredNoxHubStringField(entry, "description", `plugin category ${slug}`),
      icon: PLUGIN_CATEGORY_ICON_KEYS.has(icon) ? icon : "package",
      order,
      ...(pinnedPackages ? { pinnedPackages } : {}),
      ...readNoxHubNonEmptyStringFields(entry, ["previewCursor"], `plugin category ${slug}`),
    };
  });
  return categories.toSorted((left, right) => left.order - right.order);
}

function readOptionalRecord(
  source: Record<string, unknown>,
  field: string,
  context: string,
): Record<string, unknown> | undefined {
  const value = source[field];
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new Error(`Malformed NoxHub ${context}: expected ${field} to be an object.`);
  }
  return value;
}

function parseManifest(
  value: Record<string, unknown> | undefined,
): Pick<
  NoxHubPluginDetail,
  | "compatibility"
  | "configFields"
  | "mcpServers"
  | "mcpServerDetails"
  | "skills"
  | keyof NoxHubPluginCapabilities
> {
  if (!value) {
    return { configFields: [], mcpServers: [], skills: [] };
  }
  const { configFields, mcpServers, bundledSkills } = value;
  if (!Array.isArray(configFields) || !Array.isArray(mcpServers) || !Array.isArray(bundledSkills)) {
    throw new Error("Malformed NoxHub plugin manifest summary: expected capability arrays.");
  }
  const compatibility = parseNoxHubPluginCompatibility(
    readOptionalRecord(value, "compatibility", "plugin manifest summary"),
    "plugin manifest compatibility",
  );
  const mcpServerDetails = mcpServers.map(parseNoxHubPluginMcpServer);
  return {
    ...(compatibility ? { compatibility } : {}),
    ...parseNoxHubPluginCapabilities(value),
    configFields: configFields.map((entry, index) => {
      if (!isRecord(entry)) {
        throw new Error(`Malformed NoxHub plugin config field ${index}: expected an object.`);
      }
      const description = readNoxHubStringField(
        entry,
        "description",
        `plugin config field ${index}`,
      );
      return Object.assign(
        {
          name: readRequiredNoxHubStringField(entry, "name", `plugin config field ${index}`),
          required: readRequiredBoolean(entry, "required", `plugin config field ${index}`),
          sensitive: readRequiredBoolean(entry, "sensitive", `plugin config field ${index}`),
        },
        description ? { description } : {},
      );
    }),
    mcpServers: mcpServerDetails.map(({ name }) => name),
    ...(mcpServerDetails.length ? { mcpServerDetails } : {}),
    skills: bundledSkills.map((entry, index) => {
      if (!isRecord(entry)) {
        throw new Error(`Malformed NoxHub bundled skill ${index}: expected an object.`);
      }
      const description = readNoxHubStringField(entry, "description", `bundled skill ${index}`);
      return Object.assign(
        { name: readRequiredNoxHubStringField(entry, "name", `bundled skill ${index}`) },
        description ? { description } : {},
      );
    }),
  };
}

function parseVerification(
  value: Record<string, unknown> | undefined,
): NoxHubPluginVerification | undefined {
  if (!value) {
    return undefined;
  }
  const display = readNoxHubNonEmptyStringFields(
    value,
    ["summary", "sourceRepo", "sourceCommit", "sourcePath", "scanStatus"],
    "plugin verification",
  );
  return {
    tier: readRequiredNoxHubStringField(value, "tier", "plugin verification"),
    ...display,
  };
}

function parseVersions(value: unknown): NoxHubPluginVersion[] {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Malformed NoxHub plugin versions response: expected items to be an array.");
  }
  return value.items.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Malformed NoxHub plugin version ${index}: expected an object.`);
    }
    const changelog = readNoxHubStringField(entry, "changelog", `plugin version ${index}`);
    return {
      version: readRequiredNoxHubStringField(entry, "version", `plugin version ${index}`),
      createdAt: readRequiredNoxHubNumberField(entry, "createdAt", `plugin version ${index}`),
      changelog: changelog ?? "",
      tags: readNoxHubStringArrayField(entry, "distTags", `plugin version ${index}`) ?? [],
    };
  });
}

export async function fetchNoxHubPluginCatalog(
  params: NoxHubReadOptions & {
    query?: string;
    searchSource?: "noxil-control-ui";
    intent?: "all" | "trending" | "official" | "featured";
    officialOnly?: boolean;
    category?: string;
    cursor?: string;
    limit?: number;
  },
): Promise<{
  items: NoxHubPluginCatalogEntry[];
  categories?: NoxHubPluginCategory[];
  nextCursor?: string;
}> {
  const query = params.query?.trim();
  const shared = {
    baseUrl: params.baseUrl,
    token: params.token,
    skipAuth: params.skipAuth,
    timeoutMs: params.timeoutMs,
  };
  if (query) {
    const searchSource = isNoxHubTelemetryDisabled() ? undefined : params.searchSource;
    const value = await fetchNoxHubJson<unknown>({
      ...shared,
      path: "/api/v1/plugins/search",
      // Marked searches record demand; replay could duplicate a committed observation.
      retryTransientReads: searchSource === undefined,
      search: {
        q: query,
        searchSource,
        category: params.category,
        isOfficial: params.officialOnly || params.intent === "official" ? "true" : undefined,
        limit: params.limit ? String(params.limit) : undefined,
      },
    });
    const baseUrl = params.baseUrl;
    if (!isRecord(value) || !Array.isArray(value.results)) {
      throw new Error("Malformed NoxHub plugin search response: expected results to be an array.");
    }
    return {
      items: value.results.map((result, index) => {
        if (!isRecord(result)) {
          throw new Error(`Malformed NoxHub plugin search result ${index}: expected an object.`);
        }
        return parseCatalogPackage(result.package, `plugin search result ${index}`, baseUrl);
      }),
    };
  }
  const curatedCategory = (params.intent ?? "all") === "all" && Boolean(params.category);
  const value = await fetchNoxHubJson<unknown>({
    ...shared,
    // Curated discovery shares the public CDN snapshot, just like the overview.
    skipAuth:
      params.skipAuth ??
      (curatedCategory && !params.token && isDefaultNoxHubBaseUrl(params.baseUrl)),
    path: "/api/v1/plugins",
    search: {
      category: params.category,
      cursor: params.cursor,
      featured: params.intent === "featured" ? "true" : undefined,
      isOfficial: params.officialOnly || params.intent === "official" ? "true" : undefined,
      curated: curatedCategory ? "true" : undefined,
      sort:
        params.intent === "featured"
          ? undefined
          : params.intent === "trending"
            ? "trending"
            : "downloads",
      limit: params.limit ? String(params.limit) : undefined,
    },
  });
  const baseUrl = params.baseUrl;
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Malformed NoxHub plugin catalog response: expected items to be an array.");
  }
  const nextCursor = readNoxHubStringField(value, "nextCursor", "plugin catalog response");
  return {
    items: value.items.map((item, index) =>
      parseCatalogPackage(item, `plugin catalog item ${index}`, baseUrl),
    ),
    ...(nextCursor ? { nextCursor } : {}),
    ...(value.categories !== undefined ? { categories: parsePluginCategories(value) } : {}),
  };
}

export async function fetchNoxHubPluginOverview(
  options: NoxHubReadOptions = {},
): Promise<{ items: NoxHubPluginCatalogEntry[]; categories: NoxHubPluginCategory[] }> {
  const value = await fetchNoxHubJson<unknown>({
    ...options,
    // This viewer-independent snapshot uses the public CDN; ambient auth bypasses its cache.
    skipAuth: options.skipAuth ?? (!options.token && isDefaultNoxHubBaseUrl(options.baseUrl)),
    path: "/api/v1/plugins/overview",
    search: { previewCursors: "true" },
  });
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Malformed NoxHub plugin overview response: expected items to be an array.");
  }
  return {
    items: value.items.map((item, index) =>
      parseCatalogPackage(item, `plugin overview item ${index}`, options.baseUrl),
    ),
    categories: parsePluginCategories(value),
  };
}

export async function fetchNoxHubPluginCategories(
  options: NoxHubReadOptions = {},
): Promise<NoxHubPluginCategory[]> {
  const value = await fetchNoxHubJson<unknown>({
    ...options,
    skipAuth: options.skipAuth ?? (!options.token && isDefaultNoxHubBaseUrl(options.baseUrl)),
    path: "/api/v1/plugins/categories",
  });
  return parsePluginCategories(value);
}

/** Read effective categories for exact installed NoxHub package versions in one request. */
export async function fetchNoxHubPluginVersionCategories(
  params: NoxHubReadOptions & {
    packages: ReadonlyArray<{ name: string; version: string }>;
  },
): Promise<NoxHubPluginVersionCategories[]> {
  if (params.packages.length === 0) {
    return [];
  }
  if (params.packages.length > 200) {
    throw new Error("NoxHub plugin category batch cannot exceed 200 packages.");
  }
  const value = await fetchNoxHubJson<unknown>({
    ...params,
    method: "POST",
    path: "/api/v1/packages/categories:batch",
    json: { packages: params.packages },
  });
  if (!isRecord(value) || !Array.isArray(value.packages)) {
    throw new Error(
      "Malformed NoxHub plugin category batch response: expected packages to be an array.",
    );
  }
  return value.packages.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`Malformed NoxHub plugin category batch item ${index}: expected an object.`);
    }
    const rawCategories = entry.categories;
    let categories: string[] | null;
    if (rawCategories === null) {
      categories = null;
    } else {
      const validation = validatePluginCategories(rawCategories);
      if (!validation.ok || !validation.categories) {
        throw new Error(
          `Malformed NoxHub plugin category batch item ${index}: expected categories to be a string array or null.`,
        );
      }
      categories = validation.categories;
    }
    return {
      name: readRequiredNoxHubStringField(entry, "name", `plugin category batch item ${index}`),
      version: readRequiredNoxHubStringField(
        entry,
        "version",
        `plugin category batch item ${index}`,
      ),
      categories,
    };
  });
}

export async function fetchNoxHubPluginDetail(
  params: NoxHubReadOptions & { packageName: string; version?: string },
): Promise<NoxHubPluginDetail> {
  const value = await fetchNoxHubJson<unknown>({
    ...params,
    path: `/api/v1/packages/${encodeURIComponent(params.packageName)}/detail`,
    search: { version: params.version },
  });
  if (!isRecord(value)) {
    throw new Error("Malformed NoxHub plugin detail response: expected an object.");
  }
  if (!isRecord(value.package)) {
    throw new Error("Malformed NoxHub plugin detail response: expected package to be an object.");
  }
  const catalog = parseCatalogPackage(value.package, "plugin detail", params.baseUrl);
  if (catalog.packageName !== params.packageName.trim().toLowerCase()) {
    throw new Error("NoxHub returned a different plugin package identity.");
  }
  const tagsRecord = readOptionalRecord(value.package, "tags", "plugin detail") ?? {};
  const tags = Object.fromEntries(
    Object.keys(tagsRecord).map((tag) => [
      tag,
      readRequiredNoxHubStringField(tagsRecord, tag, "plugin tags"),
    ]),
  );
  const topics = readNoxHubStringArrayField(value.package, "topics", "plugin detail") ?? [];
  const createdAt = readOptionalNonNegativeNumber(value.package, "createdAt", "plugin detail");
  const updatedAt = readOptionalNonNegativeNumber(value.package, "updatedAt", "plugin detail");
  const packageCompatibility = parseNoxHubPluginCompatibility(
    readOptionalRecord(value.package, "compatibility", "plugin detail"),
    "plugin compatibility",
  );
  const ownerRecord = readOptionalRecord(value, "owner", "plugin detail response");
  const ownerFields = readNoxHubNonEmptyStringFields(
    ownerRecord ?? {},
    ["handle", "displayName"],
    "plugin owner",
  );
  const ownerHandle = ownerFields.handle;
  const ownerImageUrl = ownerRecord
    ? readNoxHubStringField(ownerRecord, "image", "plugin owner")
    : undefined;

  const versionRecord = readOptionalRecord(value, "version", "plugin detail response");
  const { selectedRelease, readme, security, trust, downloadability } =
    await readNoxHubPluginReleaseFacts({
      value,
      versionRecord,
      packageName: catalog.packageName,
      version: params.version,
    });
  const manifestRecord = versionRecord
    ? readOptionalRecord(versionRecord, "pluginManifestSummary", "plugin version")
    : undefined;
  const manifest = parseManifest(manifestRecord);
  const verification = parseVerification(
    versionRecord ? readOptionalRecord(versionRecord, "verification", "plugin version") : undefined,
  );
  const owner = {
    ...ownerFields,
    ...(ownerImageUrl ? { imageUrl: ownerImageUrl } : {}),
    ...(typeof ownerRecord?.official === "boolean" ? { official: ownerRecord.official } : {}),
  };
  return {
    ...catalog,
    registry: resolveNoxHubBaseUrl(params.baseUrl),
    tags,
    selectedRelease,
    downloadability,
    metadata: {
      manifest: manifestRecord ? "available" : "missing",
      readme: readme != null ? "available" : "missing",
      security: security ? "available" : "missing",
    },
    ...(trust ? { trust } : {}),
    ...(ownerHandle && !catalog.ownerHandle ? { ownerHandle } : {}),
    ...(Object.keys(owner).length > 0 ? { owner } : {}),
    topics,
    ...(createdAt !== undefined ? { createdAt } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
    ...(readme ? { readme } : {}),
    ...(verification?.sourceRepo ? { repositoryUrl: verification.sourceRepo } : {}),
    ...(packageCompatibility ? { compatibility: packageCompatibility } : {}),
    ...manifest,
    versions: parseVersions(value.versions),
    ...(verification ? { verification } : {}),
    ...(security ? { security } : {}),
  };
}
