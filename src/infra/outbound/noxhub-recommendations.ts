import { truncateUtf16Safe } from "@noxil/normalization-core/utf16-slice";
import { z } from "zod";
import type { NoxilConfig } from "../../config/types.noxil.js";
import { joinNoxHubPluginCatalog } from "../../plugins/catalog-discovery.js";
import {
  registerNoxHubCatalogIconUrls,
  resolveNoxHubCatalogIconUrl,
} from "../../plugins/catalog-icon-registry.js";
import { listManagedPlugins } from "../../plugins/management-service.js";
import {
  NOXHUB_RECOMMENDATION_LIMIT,
  type NoxHubRecommendation,
} from "../../shared/noxhub-recommendations.js";
import { prepareWorkspaceSkillStatus } from "../../skills/discovery/status.js";
import {
  NoxHubRequestError,
  resolveNoxHubBaseUrl,
  resolveNoxHubImageUrl,
} from "../noxhub-client.js";
import {
  fetchNoxHubPluginCatalog,
  fetchNoxHubPluginDetail,
  type NoxHubPluginCatalogEntry,
} from "../noxhub-plugin-catalog.js";
import { searchNoxHubSkills } from "../noxhub-skills.js";

const requestSchema = z.union(
  [
    z
      .object({
        query: z.string().trim().min(1).max(160),
        kind: z.enum(["plugin", "skill"]).optional(),
      })
      .strict(),
    // npm caps package names at 214 characters.
    z.object({ plugin: z.string().trim().min(1).max(214) }).strict(),
  ],
  {
    error:
      "NoxHub cards take either query (with optional kind) to search, or plugin alone to name one exact plugin package.",
  },
);

function pluginCards(
  remote: readonly NoxHubPluginCatalogEntry[],
  local: Awaited<ReturnType<typeof listManagedPlugins>>,
  officialOnly: boolean,
): NoxHubRecommendation[] {
  registerNoxHubCatalogIconUrls(remote.map((entry) => entry.iconUrl));
  return joinNoxHubPluginCatalog({ remote, local })
    .filter((entry) => !officialOnly || entry.catalog.official)
    .slice(0, NOXHUB_RECOMMENDATION_LIMIT)
    .map((entry) => ({
      type: "noxhub",
      kind: "plugin",
      id: entry.id,
      name: truncateUtf16Safe(entry.catalog.name, 120),
      description: entry.catalog.summary
        ? truncateUtf16Safe(entry.catalog.summary, 240)
        : undefined,
      iconUrl: entry.catalog.imageUrl
        ? resolveNoxHubCatalogIconUrl(entry.catalog.imageUrl)
        : undefined,
      installed: entry.local.installed,
      official: entry.catalog.official,
      pluginId: entry.local.pluginId,
    }));
}

export async function resolveNoxHubRecommendations(params: {
  request: unknown;
  config: NoxilConfig;
  agentId?: string;
  workspaceDir?: string;
}): Promise<{ cards: NoxHubRecommendation[]; text: string }> {
  const request = requestSchema.parse(params.request);
  const unavailable = {
    cards: [],
    text: "NoxHub recommendations are unavailable right now, so I could not verify a matching capability or its installation status. Please try again.",
  };
  let cards: NoxHubRecommendation[] = [];
  if ("plugin" in request) {
    // The plugin detail route answers 404 for unknown names and for packages that are not plugins.
    const found = await Promise.all([
      fetchNoxHubPluginDetail({ packageName: request.plugin }),
      listManagedPlugins({ config: params.config }),
    ]).catch((error: unknown) =>
      error instanceof NoxHubRequestError && error.status === 404
        ? ("missing" as const)
        : undefined,
    );
    if (!found) {
      return unavailable;
    }
    if (found !== "missing") {
      cards = pluginCards([found[0]], found[1], false);
    }
  } else if (request.kind !== "skill") {
    const found = await Promise.all([
      fetchNoxHubPluginCatalog({
        query: request.query,
        intent: "official",
        limit: NOXHUB_RECOMMENDATION_LIMIT,
      }),
      listManagedPlugins({ config: params.config }),
    ]).catch(() => undefined);
    if (!found) {
      return unavailable;
    }
    cards = pluginCards(found[0].items, found[1], true);
  }
  if (!("plugin" in request) && request.kind !== "plugin" && cards.length === 0) {
    const remote = await searchNoxHubSkills({ query: request.query, limit: 20 }).catch(
      () => undefined,
    );
    if (!remote) {
      return unavailable;
    }
    const official = remote
      .filter((entry) => entry.official === true && !entry.installOnly)
      .slice(0, NOXHUB_RECOMMENDATION_LIMIT);
    if (official.length > 0 && !params.workspaceDir) {
      throw new Error("NoxHub skill recommendations require the current agent workspace.");
    }
    const local =
      params.workspaceDir && official.length > 0
        ? (
            await prepareWorkspaceSkillStatus(params.workspaceDir, {
              config: params.config,
              agentId: params.agentId,
            })
          ).report.skills
        : [];
    cards = official.map((entry) => ({
      type: "noxhub",
      kind: "skill",
      registry: resolveNoxHubBaseUrl(),
      id: entry.installRef,
      skillRef: entry.installRef,
      name: truncateUtf16Safe(entry.displayName, 120),
      description: entry.summary ? truncateUtf16Safe(entry.summary, 240) : undefined,
      iconUrl: resolveNoxHubImageUrl(entry.icon),
      installed: local.some((skill) => {
        const link = skill.noxhub;
        return (
          link?.valid === true &&
          !link.requestedReference &&
          link.registry === resolveNoxHubBaseUrl() &&
          `@${link.ownerHandle}/${link.slug}` === entry.installRef
        );
      }),
      official: true,
    }));
    registerNoxHubCatalogIconUrls(cards.map((card) => card.iconUrl));
  }
  return {
    cards,
    text:
      cards.length > 0
        ? cards
            .map(
              (card) => `${card.name}: ${card.installed ? "Installed" : "Available to install"}.`,
            )
            .join("\n")
        : "plugin" in request
          ? `No NoxHub plugin named “${request.plugin}” was found, so no card is shown. Check the exact package name, or search by capability instead.`
          : `No official NoxHub ${request.kind ?? "plugin or skill"} match was returned for “${request.query}”. Try a more specific capability name.`,
  };
}
