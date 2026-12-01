import {
  ErrorCodes,
  errorShape,
  validateTemplatesCatalogDetailParams,
  validateTemplatesCatalogPreviewParams,
  validateTemplatesCatalogSearchParams,
} from "../../../packages/gateway-protocol/src/index.js";
import { NoxHubRequestError } from "../../infra/noxhub-client.js";
import { createSubsystemLogger } from "../../logging/subsystem.js";
import { assertTemplatesEnabled, TemplatesDisabledError } from "../../templates/availability.js";
import {
  NoxHubSourceError,
  listNoxHubTemplates,
  readNoxHubTemplateDetail,
  readNoxHubTemplatePreview,
  readNoxHubTemplatesOverview,
  searchNoxHubTemplates,
} from "../../templates/noxhub-source.js";
import type { GatewayRequestHandlers } from "./types.js";
import { defineValidatedGatewayHandler } from "./validation.js";

const log = createSubsystemLogger("gateway/templates");

function mapNoxHubError(error: unknown) {
  if (error instanceof TemplatesDisabledError) {
    return errorShape(ErrorCodes.FORBIDDEN, error.message);
  }
  const message =
    error instanceof NoxHubSourceError
      ? error.message
      : error instanceof NoxHubRequestError && error.status === 404
        ? error.requestPath.includes("/versions/")
          ? "This Template version is not on NoxHub. Choose another version."
          : "This Template is not on NoxHub. Check the name or browse the catalog."
        : "NoxHub catalog is unavailable.";
  log.error(
    `NoxHub Template request failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  return errorShape(ErrorCodes.UNAVAILABLE, message);
}

export const templatesHandlers: GatewayRequestHandlers = {
  "templates.catalog.search": defineValidatedGatewayHandler(
    "templates.catalog.search",
    validateTemplatesCatalogSearchParams,
    async ({ params, respond, context }) => {
      assertTemplatesEnabled(context.getRuntimeConfig());
      if (params.overview && !params.query?.trim() && !params.category && !params.featured) {
        const overview = await readNoxHubTemplatesOverview({
          limit: params.limit ?? 8,
          includeCategoryEntries: params.includeCategoryEntries,
        });
        assertTemplatesEnabled(context.getRuntimeConfig());
        respond(true, { entries: [], ...(overview ? { overview } : {}) });
        return;
      }
      const entries = params.query?.trim()
        ? await searchNoxHubTemplates({
            query: params.query,
            ...(params.category ? { category: params.category } : {}),
            ...(params.limit ? { limit: params.limit } : {}),
          })
        : await listNoxHubTemplates({
            ...(params.category ? { category: params.category } : {}),
            ...(params.featured ? { featured: true } : {}),
          });
      assertTemplatesEnabled(context.getRuntimeConfig());
      respond(true, { entries: entries.slice(0, params.limit ?? entries.length) });
    },
    mapNoxHubError,
  ),
  "templates.catalog.detail": defineValidatedGatewayHandler(
    "templates.catalog.detail",
    validateTemplatesCatalogDetailParams,
    async ({ params, respond, context }) => {
      assertTemplatesEnabled(context.getRuntimeConfig());
      const detail = await readNoxHubTemplateDetail(params);
      assertTemplatesEnabled(context.getRuntimeConfig());
      respond(true, { detail });
    },
    mapNoxHubError,
  ),
  "templates.catalog.preview": defineValidatedGatewayHandler(
    "templates.catalog.preview",
    validateTemplatesCatalogPreviewParams,
    async ({ params, respond, context }) => {
      assertTemplatesEnabled(context.getRuntimeConfig());
      const preview = await readNoxHubTemplatePreview(params);
      assertTemplatesEnabled(context.getRuntimeConfig());
      respond(true, { preview });
    },
    mapNoxHubError,
  ),
};
