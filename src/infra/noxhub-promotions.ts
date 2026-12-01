import { isRecord as isJsonObject } from "@noxil/normalization-core/record-coerce";
import {
  fetchNoxHubJson,
  readNoxHubBooleanField,
  readNoxHubNonEmptyStringFields,
  readNoxHubStringArrayField,
  readNoxHubStringField,
  readRequiredNoxHubBooleanField,
  readRequiredNoxHubNumberField,
  readRequiredNoxHubStringField,
} from "./noxhub-client.js";
import { parseRegistryNpmSpec } from "./npm-registry-spec.js";

// The payload is declarative only: provider/authChoiceId/pluginNames are
// validated against the local provider catalog by the caller before any
// install/auth action, so a malformed or hostile record cannot execute code.

type NoxHubPromotionModel = {
  modelRef: string;
  alias?: string;
  suggestedDefault?: boolean;
};

export type NoxHubPromotion = {
  slug: string;
  title: string;
  blurb: string;
  sponsor?: string;
  status: string;
  active: boolean;
  startsAt: number;
  endsAt: number;
  provider?: string;
  authChoiceId?: string;
  pluginNames?: string[];
  models: NoxHubPromotionModel[];
  signupUrl?: string;
  docsUrl?: string;
  launchPageUrl?: string;
};

// Shell-safe contract for provider/model refs: they are echoed into
// copy-paste CLI commands, so whitespace and shell metacharacters must fail
// parsing rather than reach a terminal.
const NOXHUB_PROMOTION_MODEL_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

function parseNoxHubPromotionModel(value: unknown, context: string): NoxHubPromotionModel {
  if (!isJsonObject(value)) {
    throw new Error(`Malformed NoxHub ${context}: expected each model to be an object.`);
  }
  const modelRef = readRequiredNoxHubStringField(value, "modelRef", context);
  if (!NOXHUB_PROMOTION_MODEL_REF_RE.test(modelRef)) {
    throw new Error(`Malformed NoxHub ${context}: modelRef contains unsupported characters.`);
  }
  const model: NoxHubPromotionModel = {
    modelRef,
    ...readNoxHubNonEmptyStringFields(value, ["alias"], context),
  };
  const suggestedDefault = readNoxHubBooleanField(value, "suggestedDefault", context);
  if (suggestedDefault !== undefined) {
    model.suggestedDefault = suggestedDefault;
  }
  return model;
}

// NoxHub's server-side slug contract. Enforced here because slugs are echoed
// into copy-paste CLI commands; anything else would be a shell-injection path.
const NOXHUB_PROMOTION_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

const NOXHUB_PROMOTION_IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9._@/-]*$/;

function parseNoxHubPromotion(value: unknown): NoxHubPromotion {
  const context = "promotion";
  if (!isJsonObject(value)) {
    throw new Error(`Malformed NoxHub ${context}: expected an object.`);
  }
  const modelsRaw = value.models;
  if (!Array.isArray(modelsRaw) || modelsRaw.length === 0) {
    throw new Error(`Malformed NoxHub ${context}: expected models to be a non-empty array.`);
  }
  const slug = readRequiredNoxHubStringField(value, "slug", context);
  if (!NOXHUB_PROMOTION_SLUG_RE.test(slug)) {
    throw new Error(`Malformed NoxHub ${context}: slug must be lowercase [a-z0-9-].`);
  }
  const startsAt = readRequiredNoxHubNumberField(value, "startsAt", context);
  const endsAt = readRequiredNoxHubNumberField(value, "endsAt", context);
  if (endsAt <= startsAt) {
    throw new Error(`Malformed NoxHub ${context}: promotion window must end after it starts.`);
  }
  const promotion: Omit<NoxHubPromotion, "status" | "active"> = {
    slug,
    title: readRequiredNoxHubStringField(value, "title", context),
    blurb: readRequiredNoxHubStringField(value, "blurb", context),
    startsAt,
    endsAt,
    models: modelsRaw.map((entry) => parseNoxHubPromotionModel(entry, context)),
    ...readNoxHubNonEmptyStringFields(
      value,
      ["sponsor", "signupUrl", "docsUrl", "launchPageUrl"],
      context,
    ),
  };
  // Identifier fields are echoed into error messages and config; hold them to
  // a safe identifier grammar so remote payloads cannot smuggle terminal
  // controls or whitespace through failure paths.
  const identifierFields = ["provider", "authChoiceId"] as const;
  for (const field of identifierFields) {
    const parsed = readNoxHubStringField(value, field, context);
    if (!parsed) {
      continue;
    }
    if (!NOXHUB_PROMOTION_IDENTIFIER_RE.test(parsed)) {
      throw new Error(`Malformed NoxHub ${context}: ${field} contains unsupported characters.`);
    }
    promotion[field] = parsed;
  }
  const pluginNames = readNoxHubStringArrayField(value, "pluginNames", context);
  if (pluginNames && pluginNames.length > 0) {
    for (const name of pluginNames) {
      const parsed = parseRegistryNpmSpec(name);
      if (!parsed || parsed.selectorKind !== "none" || parsed.name !== name) {
        throw new Error(
          `Malformed NoxHub ${context}: pluginNames must contain npm package names.`,
        );
      }
    }
    promotion.pluginNames = pluginNames;
  }
  return {
    ...promotion,
    status: readRequiredNoxHubStringField(value, "status", context),
    active: readRequiredNoxHubBooleanField(value, "active", context),
  };
}

export async function fetchNoxHubPromotions(): Promise<NoxHubPromotion[]> {
  const response = await fetchNoxHubJson<unknown>({
    path: "/api/v1/promotions",
  });
  if (!isJsonObject(response) || !Array.isArray(response.promotions)) {
    throw new Error("Malformed NoxHub promotions response: expected a promotions array.");
  }
  return response.promotions.map((entry) => parseNoxHubPromotion(entry));
}

export async function fetchNoxHubPromotion(params: { slug: string }): Promise<NoxHubPromotion> {
  const response = await fetchNoxHubJson<unknown>({
    path: `/api/v1/promotions/${encodeURIComponent(params.slug)}`,
  });
  return parseNoxHubPromotion(response);
}
