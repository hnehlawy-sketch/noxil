import { sanitizeTerminalText } from "../../packages/terminal-core/src/safe-text.js";
import { formatTerminalLink } from "../../packages/terminal-core/src/terminal-link.js";
import { resolveNoxHubBaseUrl } from "../infra/noxhub-client.js";
import { encodeNoxHubPackagePath, formatNoxHubReleaseLabel } from "../infra/noxhub-display.js";
import type {
  NoxHubPackageCompatibility,
  NoxHubPackageDetail,
} from "../infra/noxhub-packages.js";
import type { PluginInstallLogger as BasePluginInstallLogger } from "./install-types.js";

export type PluginInstallLogger = BasePluginInstallLogger & {
  terminalLinks?: boolean;
};

export function formatNoxHubSpecifier(params: { name: string; version?: string }): string {
  return `noxhub:${params.name}${params.version ? `@${params.version}` : ""}`;
}

function resolveNoxHubPluginUrl(params: { baseUrl?: string; packageName: string }): string {
  return `${resolveNoxHubBaseUrl(params.baseUrl)}/plugins/${encodeNoxHubPackagePath(params.packageName)}`;
}

export { formatNoxHubReleaseLabel };

export function logNoxHubPackageSummary(params: {
  detail: NoxHubPackageDetail;
  version: string;
  compatibility?: NoxHubPackageCompatibility | null;
  baseUrl?: string;
  logger?: PluginInstallLogger;
}) {
  const pkg = params.detail.package;
  if (!pkg) {
    return;
  }
  const familyLabel = pkg.family === "code-plugin" ? "plugin" : pkg.family;
  const compatibilityParts = [
    params.compatibility?.pluginApiRange
      ? `pluginApi ${params.compatibility.pluginApiRange}`
      : null,
    params.compatibility?.minGatewayVersion
      ? `minGateway ${params.compatibility.minGatewayVersion}`
      : null,
  ].filter(Boolean);
  const pluginUrl = sanitizeTerminalText(
    resolveNoxHubPluginUrl({ baseUrl: params.baseUrl, packageName: pkg.name }),
  );
  params.logger?.info?.(
    [
      `  ${"Package".padEnd(9)} ${formatNoxHubReleaseLabel(pkg.name, params.version)}`,
      `  ${"Type".padEnd(9)} ${familyLabel}`,
      compatibilityParts.length > 0
        ? `  ${"Requires".padEnd(9)} ${compatibilityParts.join(" · ")}`
        : null,
      `  ${"NoxHub".padEnd(9)} ${formatTerminalLink("view plugin", pluginUrl, {
        fallback: pluginUrl,
        ...(params.logger?.terminalLinks !== undefined
          ? { force: params.logger.terminalLinks }
          : {}),
      })}`,
    ]
      .filter((line) => line !== null)
      .join("\n"),
  );
}
