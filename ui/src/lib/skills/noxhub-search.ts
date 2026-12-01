import type {
  SkillsCategoriesResult,
  SkillsSearchParams,
  SkillsSearchResult,
} from "@noxil/gateway-protocol";
import type { GatewayBrowserClient } from "../../api/gateway.ts";
import { formatUiError } from "../format-error.ts";

export type NoxHubSearchResult = SkillsSearchResult["results"][number];

export async function searchNoxHub(
  client: GatewayBrowserClient,
  params: SkillsSearchParams,
  signal?: AbortSignal,
): Promise<SkillsSearchResult> {
  return client.request<SkillsSearchResult>(
    "skills.search",
    { ...params, query: params.query?.trim() || undefined, limit: 20 },
    { signal },
  );
}

export type SkillCategoryDirectory = SkillsCategoriesResult & { error?: string };

export async function loadSkillCategories(
  client: GatewayBrowserClient,
): Promise<SkillCategoryDirectory> {
  try {
    return await client.request<SkillsCategoriesResult>("skills.categories", {});
  } catch (error) {
    // The optional taxonomy must not hold a usable, independently ranked feed.
    return { categories: [], error: formatUiError(error) };
  }
}
