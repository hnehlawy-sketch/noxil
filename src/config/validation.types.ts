import type { PluginManifestRegistry } from "../plugins/manifest-registry.types.js";
import type { ConfigValidationIssue, NoxilConfig } from "./types.noxil.js";

export type ValidateConfigWithPluginsResult =
  | {
      ok: true;
      config: NoxilConfig;
      warnings: ConfigValidationIssue[];
      strictIssues?: ConfigValidationIssue[];
    }
  | { ok: false; issues: ConfigValidationIssue[]; warnings: ConfigValidationIssue[] };

export type PreparedConfigValidationPluginMetadata = {
  manifestRegistry: PluginManifestRegistry;
  installedPluginRecordIds: ReadonlySet<string>;
};
