import { safeParseJsonRecord } from "@noxil/normalization-core";
import { asOptionalRecord, isRecord } from "@noxil/normalization-core/record-coerce";

// Current and shipped dispatcher names. Kept local: tool-search-types pulls session types,
// and activity projection imports this display leaf (architecture import cycle).
const TOOL_CALL_DISPLAY_NAMES = new Set(["dispatch_action", "tool_call"]);

/** Transport prefix CLI harnesses use for loopback Noxil MCP tool names. */
const NOXIL_MCP_TOOL_PREFIX = "mcp__noxil__";
const GEMINI_NOXIL_MCP_TOOL_PREFIX = "mcp_noxil_";

/** Tool search dispatchers carry another tool's call; they are never the work itself. */
export function isToolCallDispatcherName(name: string | undefined): boolean {
  return TOOL_CALL_DISPLAY_NAMES.has(
    stripNoxilMcpToolPrefix(name ?? "")
      .trim()
      .toLowerCase(),
  );
}

/** Strips the loopback MCP transport prefix so observers see gateway tool names. */
export function stripNoxilMcpToolPrefix(toolName: string): string {
  return toolName.startsWith(NOXIL_MCP_TOOL_PREFIX)
    ? toolName.slice(NOXIL_MCP_TOOL_PREFIX.length)
    : toolName.startsWith(GEMINI_NOXIL_MCP_TOOL_PREFIX)
      ? toolName.slice(GEMINI_NOXIL_MCP_TOOL_PREFIX.length)
      : toolName;
}

/** Project the called tool for presentation without changing invocation identity or results. */
export function unwrapToolCallForDisplay<Name extends string | undefined>(call: {
  name: Name;
  args?: unknown;
}): { name: Name | string; args?: unknown } {
  // CLI history keeps the bridged name; present the gateway tool the live events show.
  const name = call.name === undefined ? call.name : stripNoxilMcpToolPrefix(call.name);
  const args = asOptionalRecord(call.args);
  const id = typeof args?.id === "string" ? args.id.trim() : "";
  if (!TOOL_CALL_DISPLAY_NAMES.has(name?.trim().toLowerCase() ?? "") || !id) {
    return name === call.name ? call : { name, args: call.args };
  }
  const innerArgs = args?.args;
  const prototype = isRecord(innerArgs) ? Object.getPrototypeOf(innerArgs) : undefined;
  return {
    // The catalog owns source:sourceName:toolName IDs; ordinary names pass through.
    name: id.match(/^(?:noxil|mcp|client):[^:]+:(.+)$/u)?.[1] ?? id,
    args: prototype === Object.prototype || prototype === null ? innerArgs : {},
  };
}

/** A dispatcher result wraps the called tool's result; present that inner output. */
export function unwrapToolResultTextForDisplay(text: string): string {
  const parsed = text.trimStart().startsWith("{") ? safeParseJsonRecord(text) : undefined;
  const content = asOptionalRecord(parsed?.result)?.content;
  if (!isRecord(parsed?.tool) || !Array.isArray(content)) {
    return text;
  }
  return content
    .flatMap((block) => {
      const item = asOptionalRecord(block);
      return item?.type === "text" && typeof item.text === "string" ? [item.text] : [];
    })
    .join("\n");
}
