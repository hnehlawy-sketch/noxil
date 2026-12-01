import { isRecord } from "@noxil/normalization-core/record-coerce";
import type { SkillsCategoriesResult } from "../../packages/gateway-protocol/src/schema/skills-search.js";
import {
  NoxHubRequestError,
  fetchNoxHubJson,
  isDefaultNoxHubBaseUrl,
  readNoxHubStringField,
  readRequiredNoxHubStringField,
  type NoxHubFetchOptions,
} from "./noxhub-client.js";

export async function fetchNoxHubSkillCategories(
  params: NoxHubFetchOptions = {},
): Promise<SkillsCategoriesResult> {
  let value: unknown;
  try {
    value = await fetchNoxHubJson<unknown>({
      ...params,
      path: "/api/v1/skills/-/categories",
      skipAuth: !params.token && isDefaultNoxHubBaseUrl(params.baseUrl),
    });
  } catch (error) {
    if (error instanceof NoxHubRequestError && error.status === 404) {
      return { categories: [] };
    }
    throw error;
  }
  if (!isRecord(value) || !Array.isArray(value.categories)) {
    throw new Error("Malformed NoxHub skill categories: expected a category array.");
  }
  return {
    categories: value.categories.map((row) => {
      if (!isRecord(row)) {
        throw new Error("Malformed NoxHub skill category: expected an object.");
      }
      return {
        slug: readRequiredNoxHubStringField(row, "slug", "skill category"),
        label: readRequiredNoxHubStringField(row, "label", "skill category"),
        description: readNoxHubStringField(row, "description", "skill category") || undefined,
        icon: readNoxHubStringField(row, "icon", "skill category") || undefined,
      };
    }),
  };
}
