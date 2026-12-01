import { redactSensitiveUrl } from "@noxil/net-policy/redact-sensitive-url";
import { isRecord } from "@noxil/normalization-core/record-coerce";
import { truncateUtf16Safe } from "@noxil/normalization-core/utf16-slice";
import {
  validatePluginUiCapabilities,
  type PluginUiCapability,
} from "../../packages/gateway-protocol/src/plugin-ui-capabilities.js";
import type { PluginDiscoveryDetail } from "../../packages/gateway-protocol/src/schema/plugins.js";
import {
  validatePluginRecommendedPrompts,
  type ExternalPluginCompatibility,
} from "../../packages/plugin-package-contract/src/index.js";
import {
  readNoxHubNonEmptyStringFields,
  readNoxHubStringArrayField,
  readNoxHubStringField,
  readRequiredNoxHubStringArrayField,
  readRequiredNoxHubStringField,
} from "./noxhub-client.js";

export type NoxHubPluginCapabilities = {
  contracts?: Record<string, string[]>;
  providers?: string[];
  channels?: string[];
  uiCapabilities?: PluginUiCapability[];
  recommendedPrompts?: string[];
};

export function parseNoxHubPluginCapabilities(
  summary: Record<string, unknown>,
): NoxHubPluginCapabilities {
  const result: NoxHubPluginCapabilities = {};
  const prompts = validatePluginRecommendedPrompts(summary.recommendedPrompts);
  if (prompts.ok && prompts.recommendedPrompts !== undefined) {
    result.recommendedPrompts = prompts.recommendedPrompts;
  }
  const ui = validatePluginUiCapabilities(summary.uiCapabilities);
  // Older readers ignored this advisory field; invalid UI metadata must not hide the package.
  if (ui.ok && ui.capabilities !== undefined) {
    result.uiCapabilities = ui.capabilities;
  }
  for (const field of ["providers", "channels"] as const) {
    const names = readNoxHubStringArrayField(summary, field, "plugin manifest summary");
    if (names) {
      result[field] = names;
    }
  }
  if (summary.contracts != null) {
    if (!isRecord(summary.contracts)) {
      throw new Error(
        "Malformed NoxHub plugin manifest summary: expected contracts to be an object.",
      );
    }
    const contracts = summary.contracts;
    result.contracts = Object.fromEntries(
      Object.keys(contracts)
        .toSorted()
        .map((family) => [
          family,
          readRequiredNoxHubStringArrayField(contracts, family, "plugin contracts"),
        ]),
    );
  }
  return result;
}

export type NoxHubPluginCompatibility = ExternalPluginCompatibility;

export function parseNoxHubPluginCompatibility(
  value: Record<string, unknown> | undefined,
  context: string,
): NoxHubPluginCompatibility | undefined {
  if (!value) {
    return undefined;
  }
  const compatibility = readNoxHubNonEmptyStringFields(
    value,
    ["pluginApiRange", "builtWithNoxilVersion", "pluginSdkVersion", "minGatewayVersion"],
    context,
  );
  return Object.keys(compatibility).length > 0 ? compatibility : undefined;
}

export function parseNoxHubPluginMcpServer(
  entry: unknown,
  index: number,
): NonNullable<PluginDiscoveryDetail["mcpServerDetails"]>[number] {
  const context = `plugin MCP server ${index}`;
  if (!isRecord(entry)) {
    throw new Error(`Malformed NoxHub ${context}: expected an object.`);
  }
  const name = readRequiredNoxHubStringField(entry, "name", context);
  const rawUrl = readNoxHubStringField(entry, "url", context);
  const scope = readNoxHubStringField(entry, "scope", context);
  const setup = readNoxHubStringField(entry, "setup", context);
  let url: string | undefined;
  let endpointRedacted = entry.endpointRedacted === true;
  if (rawUrl && !endpointRedacted) {
    try {
      const parsed = new URL(rawUrl);
      const host = parsed.hostname.replace(/\.$/u, "");
      // Public manifest metadata never exposes private endpoints or credential URLs.
      // The URL is display-only; any future network use still needs its own SSRF checks.
      if (
        rawUrl.length <= 2048 &&
        parsed.protocol === "https:" &&
        !parsed.username &&
        !parsed.password &&
        !parsed.hash &&
        !parsed.port &&
        host.includes(".") &&
        !/^[\d.]+$/u.test(host) &&
        !host.includes(":") &&
        !/(?:^|\.)(?:localhost|local|internal|test|invalid)$/u.test(host) &&
        redactSensitiveUrl(rawUrl) === rawUrl
      ) {
        url = rawUrl;
      }
    } catch {
      // Malformed external endpoints are withheld without hiding the server's other metadata.
    }
    endpointRedacted = !url;
  }
  return {
    name,
    ...(url ? { url } : {}),
    ...(entry.transport === "streamable-http" ||
    entry.transport === "sse" ||
    entry.transport === "stdio"
      ? { transport: entry.transport }
      : {}),
    ...(entry.auth === "oauth" || entry.auth === "api-key" || entry.auth === "none"
      ? { auth: entry.auth }
      : {}),
    ...(scope ? { scope: truncateUtf16Safe(scope, 1000) } : {}),
    ...(setup ? { setup: truncateUtf16Safe(setup, 2000) } : {}),
    ...(endpointRedacted ? { endpointRedacted } : {}),
  };
}
