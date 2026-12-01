// Shapes the public Template catalog projects from NoxHub listings and exact releases.
import type { TemplatesCatalogDetailResult } from "../../packages/gateway-protocol/src/schema/templates.js";

export type NoxHubTemplateCatalogEntry = {
  packageName: string;
  displayName: string;
  summary?: string;
  iconUrl?: string;
  latestVersion?: string;
  channel: "official" | "community";
  official: boolean;
  ownerHandle: string;
  downloads: number;
  installs: number;
  featuredAt?: number;
  updatedAtMs: number;
};
export type NoxHubTemplateCatalogOverview = {
  featured: NoxHubTemplateCatalogEntry[];
  sections: Array<{
    category: string;
    entries: NoxHubTemplateCatalogEntry[];
    /** Present (even if empty) only when the registry supplied the whole category. */
    additionalEntries?: NoxHubTemplateCatalogEntry[];
  }>;
};
export type NoxHubTemplateCatalogDetail = NoxHubTemplateCatalogEntry & {
  version: string;
  /** The Template's own agent id; Add derives the new agent's id from it. */
  agentId: string;
  agentName?: string;
  agentDescription?: string;
  workspaceFiles: number;
  skills: number;
  plugins: number;
  mcpServers: number;
  scheduledJobs: number;
  contents: NonNullable<TemplatesCatalogDetailResult["detail"]["contents"]>;
  createdAtMs?: number;
  categories?: string[];
  security?: NonNullable<TemplatesCatalogDetailResult["detail"]["security"]>;
};
